package api

import (
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
	"sync"

	"github.com/go-chi/chi/v5"

	"imgserver/internal/config"
	"imgserver/internal/storage"
)

// noListFileSystem 阻止 http.FileServer 输出目录列表，防止图片 ID 被枚举。
type noListFileSystem struct {
	fs http.Dir
}

func (n noListFileSystem) Open(name string) (http.File, error) {
	if strings.Contains("/"+name, "/.") {
		return nil, os.ErrNotExist
	}
	switch strings.ToLower(path.Ext(name)) {
	case ".png", ".webp", ".jpg", ".jpeg", ".gif", ".svg":
	default:
		return nil, os.ErrNotExist
	}
	// Refuse symbolic links in legacy storage, including parent directories.
	clean := path.Clean("/" + name)
	local := string(n.fs)
	for _, part := range strings.Split(strings.TrimPrefix(clean, "/"), "/") {
		local = filepath.Join(local, part)
		entry, err := os.Lstat(local)
		if err != nil || entry.Mode()&os.ModeSymlink != 0 {
			return nil, os.ErrNotExist
		}
	}
	f, err := n.fs.Open(clean)
	if err != nil {
		return nil, err
	}
	info, err := f.Stat()
	if err != nil {
		f.Close()
		return nil, err
	}
	if info.IsDir() {
		f.Close()
		return nil, os.ErrNotExist
	}
	return f, nil
}

type server struct {
	limits  limits
	uploads chan struct{}
	mu      sync.Mutex
	cfg     *config.Config
	st      *storage.Store
}

func New(cfg *config.Config, st *storage.Store) http.Handler {
	s := &server{cfg: cfg, st: st, uploads: make(chan struct{}, 2)}
	r := chi.NewRouter()
	r.Use(s.audit)
	r.Get("/healthz", func(w http.ResponseWriter, r *http.Request) { respond(w, map[string]bool{"ok": true}) })
	s.uploadRoute(r, http.MethodPost, "/api/upload", s.handleUpload)
	s.uploadRoute(r, http.MethodGet, "/api/upload/info", s.handleInfo)
	r.Get("/api/images", s.requireToken(s.handleList))
	r.Delete("/api/images/*", s.requireToken(s.handleDelete))
	s.adminRoutes(r)
	s.uploadRoute(r, http.MethodPost, "/api/references", s.handleReferences)
	files := http.StripPrefix("/", http.FileServer(noListFileSystem{http.Dir(cfg.StorageDir)}))
	r.HandleFunc("/*", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Content-Security-Policy", "default-src 'none'; sandbox")
		files.ServeHTTP(w, r)
	})
	return r
}
