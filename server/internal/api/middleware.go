package api

import (
	"crypto/subtle"
	"encoding/json"
	"net/http"
	"slices"
	"strings"

	"github.com/go-chi/chi/v5"
)

func (s *server) requireToken(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		if !matches(r, s.cfg.Token) {
			writeErr(w, http.StatusUnauthorized, "unauthorized")
			return
		}
		next(w, r)
	}
}

func writeErr(w http.ResponseWriter, code int, msg string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_, _ = w.Write([]byte(`{"error":"` + msg + `"}`))
}

func matches(r *http.Request, secret string) bool {
	return secret != "" && subtle.ConstantTimeCompare([]byte(r.Header.Get("X-Auth-Token")), []byte(secret)) == 1
}

// Allow browser uploads and write-only reference updates. Never grant CORS on admin operations.
func (s *server) uploadRoute(router chi.Router, method, route string, next http.HandlerFunc) {
	handle := func(w http.ResponseWriter, r *http.Request) {
		w.Header().Add("Vary", "Origin")
		w.Header().Set("Cache-Control", "no-store")
		origin := r.Header.Get("Origin")
		sameOrigin := strings.EqualFold(origin, strings.TrimSuffix(s.cfg.BaseURL, "/"))
		if origin != "" && slices.Contains(s.cfg.AllowedOrigins, origin) {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Access-Control-Allow-Methods", method)
			w.Header().Set("Access-Control-Allow-Headers", "X-Auth-Token, Content-Type")
		} else if origin != "" && !sameOrigin {
			writeErr(w, 403, "origin not allowed")
			return
		}
		if r.Method == http.MethodOptions {
			if r.Header.Get("Access-Control-Request-Method") != method {
				writeErr(w, 403, "method not allowed")
				return
			}
			w.WriteHeader(204)
			return
		}
		adminUpload := route == "/api/upload" && method == http.MethodPost && (origin == "" || sameOrigin) && matches(r, s.cfg.Token)
		if !matches(r, s.cfg.UploadToken) && !adminUpload {
			writeErr(w, 401, "upload token required")
			return
		}
		next(w, r)
	}
	router.Options(route, handle)
	router.MethodFunc(method, route, handle)
}

func (s *server) handleInfo(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{"references": s.cfg.TrackReferences, "baseURL": s.cfg.BaseURL, "allowedTypes": s.cfg.AllowedTypes, "maxSizeMB": s.cfg.MaxSizeMB, "maxDimension": s.cfg.MaxDimension, "convertWebp": s.cfg.ConvertWebp})
}
