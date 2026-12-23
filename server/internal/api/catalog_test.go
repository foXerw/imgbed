package api

import (
	"encoding/json"
	"fmt"
	"imgserver/internal/config"
	"imgserver/internal/storage"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestCatalogLifecycle(t *testing.T) {
	cfg := config.Default()
	cfg.Token = "owner-only"
	cfg.UploadToken = "write-only"
	cfg.StorageDir = t.TempDir()
	cfg.AllowedOrigins = []string{"https://editor.example"}
	st := storage.New(cfg.StorageDir, cfg.BaseURL)
	handler := New(cfg, st)
	call := func(method, path, key, body string, want int) string {
		t.Helper()
		r := httptest.NewRequest(method, path, strings.NewReader(body))
		r.Header.Set("X-Auth-Token", key)
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		out := w.Body.String()
		if w.Code != want || strings.Contains(out, cfg.Token) || strings.Contains(out, cfg.UploadToken) {
			t.Fatalf("%s %s: got %d, want %d, body %.160s", method, path, w.Code, want, out)
		}
		return out
	}
	if !strings.Contains(call("GET", "/admin/", "", "", 200), `data-mode="server"`) {
		t.Fatal("missing admin login shell")
	}
	call("GET", "/admin/app.js", "", "", 200)
	call("GET", "/api/admin/library", "", "", 401)
	call("POST", "/api/admin/upload", cfg.UploadToken, "", 401)
	call("POST", "/api/admin/edit", cfg.UploadToken, "", 401)
	call("POST", "/api/references", cfg.Token, "", 401)
	id, err := st.Save(validPNG(t), "png")
	if err != nil {
		t.Fatal(err)
	}
	library := func() catalog {
		var response struct {
			Catalog catalog
			Files   []storage.Image
		}
		err := json.Unmarshal([]byte(call("GET", "/api/admin/library", cfg.Token, "", 200)), &response)
		if err != nil {
			t.Fatal(err)
		}
		return response.Catalog
	}
	edit := func(action string, rev int64, extra string, status int) {
		t.Helper()
		call("POST", "/api/admin/edit", cfg.Token, fmt.Sprintf(`{"ids":[%q],"revision":%d,"action":%q%s}`, id, rev, action, extra), status)
	}
	edit("edit", 0, `,"favorite":true,"tags":["green"],"album":"旅行","name":"Spring"`, 200)
	edit("trash", 0, "", 409)
	edit("purge", 1, "", 409)
	handler = New(cfg, st)
	a := library().Images[id]
	if !a.Favorite || a.Album != "旅行" || len(a.Tags) != 1 || a.Name != "Spring" {
		t.Fatalf("metadata after restart: %+v", a)
	}
	call("GET", "/"+catalogPath, "", "", 404)
	key := strings.Repeat("a", 64)
	refs := func(ids string, want int) {
		t.Helper()
		call("POST", "/api/references", cfg.UploadToken, fmt.Sprintf(`{"version":1,"updates":[{"key":%q,"title":"article","link":"https://github.com/user/repo/blob/main/a.md","images":%s}]}`, key, ids), want)
	}
	refs(`["../secret.jpg"]`, 400)
	refs(`[".imgbed/index.png"]`, 400)
	refs("null", 400)
	refs(fmt.Sprintf("[%q]", id), 200)
	c := library()
	if len(c.Sources) != 1 || c.Sources[key].Images[0] != id {
		t.Fatalf("missing source: %+v", c)
	}
	edit("trash", c.Revision, "", 409)
	call("DELETE", "/api/images/"+id, cfg.Token, "", 409)
	refs(`["other.jpg"]`, 200)
	edit("trash", library().Revision, "", 200)
	if library().Images[id].TrashedAt == "" {
		t.Fatal("not in trash")
	}
	call("GET", "/"+id, "", "", 200)
	if !strings.Contains(call("GET", "/api/images", cfg.Token, "", 200), `"total":0`) {
		t.Fatal("trash appeared in active list")
	}
	edit("restore", library().Revision, "", 200)
	if library().Images[id].TrashedAt != "" {
		t.Fatal("restore failed")
	}
	edit("trash", library().Revision, "", 200)
	refs(fmt.Sprintf("[%q]", id), 200)
	edit("purge", library().Revision, "", 409)
	refs("[]", 200)
	if len(library().Sources) != 0 {
		t.Fatal("stale source")
	}
	refs(`["other.jpg"]`, 200)
	unlink := fmt.Sprintf(`{"revision":%d,"key":%q}`, library().Revision, key)
	call("POST", "/api/admin/unlink", cfg.UploadToken, unlink, 401)
	call("POST", "/api/admin/unlink", cfg.Token, unlink, 200)
	call("POST", "/api/admin/unlink", cfg.Token, unlink, 409)
	if len(library().Sources) != 0 {
		t.Fatal("manual unlink did not persist")
	}
	edit("purge", library().Revision, "", 200)
	call("GET", "/"+id, "", "", 404)
	if len(library().Images) != 0 {
		t.Fatal("purge left metadata")
	}
	cfg.TrackReferences = false
	refs("[]", 403)
	if err := os.WriteFile(filepath.Join(cfg.StorageDir, catalogPath), []byte("invalid"), 0600); err != nil {
		t.Fatal(err)
	}
	call("GET", "/api/admin/library", cfg.Token, "", 500)
	call("DELETE", "/api/images/"+id, cfg.Token, "", 500)
}
