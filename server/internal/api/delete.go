package api

import (
	"net/http"
	"path"
	"strings"

	"github.com/go-chi/chi/v5"
)

func (s *server) handleDelete(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "*")
	if id == "" {
		writeErr(w, http.StatusBadRequest, "missing id")
		return
	}
	if p := path.Clean(id); p == ".." || strings.HasPrefix(p, "../") || path.IsAbs(id) {
		writeErr(w, http.StatusBadRequest, "invalid id")
		return
	}
	if !validID(id) {
		writeErr(w, 400, "invalid image id")
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	c, err := s.readCatalog()
	if err != nil {
		writeErr(w, 500, "catalog unavailable")
		return
	}
	if c.referenced()[id] {
		writeErr(w, 409, "image is referenced")
		return
	}
	if err := s.st.Delete(id); err != nil {
		writeErr(w, http.StatusNotFound, "not found")
		return
	}
	delete(c.Images, id)
	if err := s.writeCatalog(c); err != nil {
		writeErr(w, 500, "catalog write failed")
		return
	}
	respond(w, map[string]bool{"ok": true})
}
