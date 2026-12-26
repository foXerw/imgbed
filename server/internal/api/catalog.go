package api

import (
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"imgserver/internal/storage"
)

type attributes struct {
	Name      string   `json:"name,omitempty"`
	Album     string   `json:"album,omitempty"`
	Tags      []string `json:"tags,omitempty"`
	Favorite  bool     `json:"favorite,omitempty"`
	TrashedAt string   `json:"trashedAt,omitempty"`
}
type source struct {
	Key       string   `json:"key"`
	Title     string   `json:"title"`
	Link      string   `json:"link"`
	Images    []string `json:"images"`
	UpdatedAt string   `json:"updatedAt"`
}

type catalog struct {
	Version  int                   `json:"version"`
	Revision int64                 `json:"revision"`
	Images   map[string]attributes `json:"images"`
	Sources  map[string]source     `json:"sources"`
}

const catalogPath = ".imgbed/catalog.json"

var sourceKey = regexp.MustCompile("^[a-f0-9]{64}$")
var githubLink = regexp.MustCompile("^https://github[.]com/[a-zA-Z0-9-]+/[a-zA-Z0-9_.-]+/blob/[^[:space:]]+$")

// Single server process. Serialize edits with image creation and deletion.
// Publish metadata only after the complete new snapshot is durable.
func (s *server) readCatalog() (*catalog, error) {
	c := &catalog{Version: 1, Images: map[string]attributes{}, Sources: map[string]source{}}
	data, err := os.ReadFile(filepath.Join(s.cfg.StorageDir, catalogPath))
	if errors.Is(err, os.ErrNotExist) {
		return c, nil
	}
	if err != nil {
		return nil, err
	}
	if json.Unmarshal(data, c) != nil || c.Version != 1 || c.Images == nil || c.Sources == nil {
		return nil, errors.New("invalid catalog")
	}
	for key, src := range c.Sources {
		if !sourceKey.MatchString(key) || src.Key != key || len(src.Images) == 0 {
			return nil, errors.New("invalid catalog source")
		}
		for _, id := range src.Images {
			if !validID(id) {
				return nil, errors.New("invalid catalog image")
			}
		}
	}
	return c, nil
}
func (s *server) writeCatalog(c *catalog) error {
	c.Revision++
	dest := filepath.Join(s.cfg.StorageDir, catalogPath)
	dir := filepath.Dir(dest)
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	f, err := os.CreateTemp(dir, "index-")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	err = json.NewEncoder(f).Encode(c)
	if err == nil {
		err = f.Sync()
	}
	if e := f.Close(); err == nil {
		err = e
	}
	if err != nil {
		return err
	}
	return os.Rename(f.Name(), dest)
}
func (c *catalog) referenced() map[string]bool {
	ids := map[string]bool{}
	for _, ref := range c.Sources {
		for _, id := range ref.Images {
			ids[id] = true
		}
	}
	return ids
}
func respond(w http.ResponseWriter, data any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	_ = json.NewEncoder(w).Encode(data)
}
func readRequest(w http.ResponseWriter, r *http.Request, obj any) bool {
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20))
	d.DisallowUnknownFields()
	if d.Decode(obj) != nil || d.Decode(&struct{}{}) != io.EOF {
		writeErr(w, 400, "invalid request")
		return false
	}
	return true
}
func (s *server) handleLibrary(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	c, err := s.readCatalog()
	if err != nil {
		writeErr(w, 500, "catalog unavailable")
		return
	}
	files, err := s.st.List()
	if err != nil {
		writeErr(w, 500, "cannot read library")
		return
	}
	respond(w, map[string]any{"catalog": c, "files": files, "config": map[string]any{
		"baseURL": s.cfg.BaseURL, "maxSizeMB": s.cfg.MaxSizeMB, "maxDimension": s.cfg.MaxDimension, "allowedTypes": s.cfg.AllowedTypes,
		"convertWebp": s.cfg.ConvertWebp, "allowedOrigins": s.cfg.AllowedOrigins, "uploads": s.cfg.UploadToken != "", "references": s.cfg.TrackReferences && s.cfg.UploadToken != ""}})
}
func validID(id string) bool {
	return len(id) <= 480 && fs.ValidPath(id) && filepath.IsLocal(id) && !strings.ContainsAny(id, "\\:\x00") && !strings.HasPrefix(id, ".") && !strings.Contains(id, "/.") && storage.IsImage(id)
}
func validText(s string, n int) bool { return len(s) <= n && !strings.ContainsAny(s, "\r\n\x00") }

type editRequest struct {
	Action   string    `json:"action"`
	Revision *int64    `json:"revision"`
	IDs      []string  `json:"ids"`
	Name     *string   `json:"name"`
	Tags     *[]string `json:"tags"`
	Album    *string   `json:"album"`
	Favorite *bool     `json:"favorite"`
}

func (s *server) handleEdit(w http.ResponseWriter, r *http.Request) {
	var op editRequest
	if !readRequest(w, r, &op) {
		return
	}
	if len(op.IDs) < 1 || len(op.IDs) > 200 || op.Revision == nil ||
		(op.Name != nil && (len(op.IDs) != 1 || !validText(*op.Name, 250))) ||
		(op.Album != nil && !validText(*op.Album, 120)) {
		writeErr(w, 400, "invalid edit")
		return
	}
	if op.Tags != nil {
		if len(*op.Tags) > 20 {
			writeErr(w, 400, "too many tags")
			return
		}
		for _, t := range *op.Tags {
			if !validText(t, 90) {
				writeErr(w, 400, "tag too long")
				return
			}
		}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	c, err := s.readCatalog()
	if err != nil {
		writeErr(w, 500, "catalog unavailable")
		return
	}
	if *op.Revision != c.Revision {
		writeErr(w, 409, "library changed")
		return
	}
	used := c.referenced()
	seen := map[string]bool{}
	for _, id := range op.IDs {
		if !validID(id) || seen[id] {
			writeErr(w, 400, "invalid image id")
			return
		}
		seen[id] = true
		f, err := os.Lstat(filepath.Join(s.cfg.StorageDir, id))
		if err != nil || !f.Mode().IsRegular() {
			writeErr(w, 404, "missing image")
			return
		}
		meta := c.Images[id]
		switch op.Action {
		case "edit":
			if op.Name != nil {
				meta.Name = *op.Name
			}
			if op.Album != nil {
				meta.Album = *op.Album
			}
			if op.Tags != nil {
				meta.Tags = *op.Tags
			}
			if op.Favorite != nil {
				meta.Favorite = *op.Favorite
			}
		case "trash", "purge":
			if used[id] {
				writeErr(w, 409, "image is referenced")
				return
			}
			if op.Action == "purge" {
				if meta.TrashedAt == "" {
					writeErr(w, 409, "trash first")
					return
				}
				delete(c.Images, id)
				continue
			}
			meta.TrashedAt = time.Now().UTC().Format(time.RFC3339)
		case "restore":
			meta.TrashedAt = ""
		default:
			writeErr(w, 400, "unknown action")
			return
		}
		c.Images[id] = meta
	}
	if op.Action == "purge" {
		for _, id := range op.IDs {
			if err := s.st.Delete(id); err != nil {
				writeErr(w, 500, "delete interrupted")
				return
			}
		}
	}
	if err := s.writeCatalog(c); err != nil {
		writeErr(w, 500, "catalog write failed")
		return
	}
	respond(w, map[string]any{"revision": c.Revision})
}

// OnePost can replace the references for a source, never read the library.
func (s *server) handleReferences(w http.ResponseWriter, r *http.Request) {
	if !s.cfg.TrackReferences || !matches(r, s.cfg.UploadToken) {
		writeErr(w, 403, "tracking disabled")
		return
	}
	var batch struct {
		Version int      `json:"version"`
		Updates []source `json:"updates"`
	}
	if !readRequest(w, r, &batch) {
		return
	}
	if batch.Version != 1 || len(batch.Updates) < 1 || len(batch.Updates) > 32 {
		writeErr(w, 400, "invalid updates")
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	c, err := s.readCatalog()
	if err != nil {
		writeErr(w, 500, "catalog unavailable")
		return
	}
	for _, update := range batch.Updates {
		if !sourceKey.MatchString(update.Key) || update.Images == nil || len(update.Images) > 512 || !validText(update.Title, 800) || len(update.Link) > 2048 ||
			(update.Link != "" && !githubLink.MatchString(update.Link)) {
			writeErr(w, 400, "invalid source")
			return
		}
		for _, id := range update.Images {
			if !validID(id) {
				writeErr(w, 400, "invalid image id")
				return
			}
		}
		if len(update.Images) == 0 {
			delete(c.Sources, update.Key)
			continue
		}
		update.UpdatedAt = time.Now().UTC().Format(time.RFC3339)
		if _, exists := c.Sources[update.Key]; !exists && len(c.Sources) >= 50000 {
			writeErr(w, 507, "reference capacity reached")
			return
		}
		c.Sources[update.Key] = update
	}
	if raw, e := json.Marshal(c.Sources); e != nil || len(raw) > 16<<20 {
		writeErr(w, 507, "reference capacity reached")
		return
	}
	if err := s.writeCatalog(c); err != nil {
		writeErr(w, 500, "catalog write failed")
		return
	}
	respond(w, map[string]bool{"ok": true})
}

// Only an administrator can remove a stale source from the library UI.
func (s *server) handleUnlink(w http.ResponseWriter, r *http.Request) {
	var op struct {
		Key      string `json:"key"`
		Revision *int64 `json:"revision"`
	}
	if !readRequest(w, r, &op) {
		return
	}
	if !sourceKey.MatchString(op.Key) || op.Revision == nil {
		writeErr(w, 400, "invalid source")
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	c, err := s.readCatalog()
	if err != nil {
		writeErr(w, 500, "catalog unavailable")
		return
	}
	if _, ok := c.Sources[op.Key]; !ok || c.Revision != *op.Revision {
		writeErr(w, 409, "library changed")
		return
	}
	delete(c.Sources, op.Key)
	if err = s.writeCatalog(c); err != nil {
		writeErr(w, 500, "catalog write failed")
		return
	}
	respond(w, map[string]any{"revision": c.Revision})
}
