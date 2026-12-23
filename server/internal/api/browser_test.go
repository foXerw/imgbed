package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"imgserver/internal/config"
	"imgserver/internal/storage"
)

func TestBrowserUploadScope(t *testing.T) {
	const origin = "https://editor.example.com"
	cfg := config.Default()
	cfg.StorageDir = t.TempDir()
	cfg.Token = "admin-private"
	cfg.UploadToken = "writer-private"
	cfg.AllowedOrigins = []string{origin}
	st := storage.New(cfg.StorageDir, cfg.BaseURL)
	handler := New(cfg, st)
	for _, test := range []struct {
		method, path, origin, token string
		code                        int
		cors                        bool
	}{
		{"GET", "/api/upload/info", origin, cfg.UploadToken, 200, true},
		{"GET", "/api/upload/info", origin, cfg.Token, 401, true},
		{"GET", "/api/upload/info", origin, "", 401, true},
		{"POST", "/api/upload", origin, cfg.UploadToken, 400, true},
		{"POST", "/api/upload", origin, cfg.Token, 401, true},
		{"OPTIONS", "/api/upload", origin, "", 204, true},
		{"OPTIONS", "/api/references", origin, "", 204, true},
		{"POST", "/api/references", origin, cfg.UploadToken, 400, true},
		{"POST", "/api/references", origin + ".invalid", cfg.UploadToken, 403, false},
		{"POST", "/api/references", origin, cfg.Token, 401, true},
		{"GET", "/api/admin/library", origin, cfg.Token, 200, false},
		{"OPTIONS", "/api/upload", "null", "", 403, false},
		{"POST", "/api/upload", origin + ".invalid", cfg.UploadToken, 403, false},
		{"GET", "/api/images", origin, cfg.UploadToken, 401, false},
		{"GET", "/api/admin/library", origin, cfg.UploadToken, 401, false},
		{"DELETE", "/api/images/file.png", origin, cfg.UploadToken, 401, false},
		{"GET", "/api/images?page=9223372036854775807&pageSize=1000", "", cfg.Token, 200, false},
	} {
		req := httptest.NewRequest(test.method, test.path, nil)
		req.Header.Set("Origin", test.origin)
		req.Header.Set("X-Auth-Token", test.token)
		req.Header.Set("Access-Control-Request-Method", "POST")
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, req)
		if w.Code != test.code || (w.Header().Get("Access-Control-Allow-Origin") == origin) != test.cors || strings.Contains(w.Body.String(), "-private") {
			t.Errorf("%s %s (%s) = %d %s", test.method, test.path, test.origin, w.Code, w.Body.String())
		}
	}
	ts := httptest.NewServer(handler)
	defer ts.Close()
	var id string
	for _, name := range []string{"a.png", "b.png"} {
		res := multipartUpload(t, ts.URL+"/api/upload", cfg.UploadToken, name, validPNG(t))
		var data uploadResponse
		err := json.NewDecoder(res.Body).Decode(&data)
		res.Body.Close()
		if err != nil || res.StatusCode != http.StatusOK || data.ID == "" || (id != "" && id != data.ID) {
			t.Fatalf("upload %v %v", data, err)
		}
		id = data.ID
	}
}
