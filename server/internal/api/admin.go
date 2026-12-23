package api

import (
	"bytes"
	"embed"
	"io/fs"
	"net/http"

	"github.com/go-chi/chi/v5"
)

//go:embed web/admin
var adminFiles embed.FS

func (s *server) adminRoutes(r chi.Router) {
	assets, err := fs.Sub(adminFiles, "web/admin")
	if err != nil {
		panic(err)
	}
	files := http.StripPrefix("/admin/", http.FileServer(http.FS(assets)))
	r.Get("/admin", func(w http.ResponseWriter, r *http.Request) { http.Redirect(w, r, "/admin/", http.StatusFound) })
	r.Get("/admin/*", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Content-Security-Policy", "default-src 'none'; img-src 'self' data: blob: https:; connect-src 'self' https://api.github.com; script-src 'self'; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
		w.Header().Set("Cache-Control", "no-cache")
		if r.URL.Path == "/admin/" || r.URL.Path == "/admin/index.html" {
			html, _ := fs.ReadFile(assets, "index.html")
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			_, _ = w.Write(bytes.Replace(html, []byte(`data-mode="pages"`), []byte(`data-mode="server"`), 1))
			return
		}
		if r.URL.Path[len(r.URL.Path)-1] == '/' {
			http.NotFound(w, r)
			return
		}
		files.ServeHTTP(w, r)
	})
	r.Get("/api/admin/library", s.requireToken(s.handleLibrary))
	r.Post("/api/admin/unlink", s.requireToken(s.handleUnlink))
	r.Post("/api/admin/edit", s.requireToken(s.handleEdit))
	r.Post("/api/admin/upload", s.requireToken(s.handleUpload))
}
