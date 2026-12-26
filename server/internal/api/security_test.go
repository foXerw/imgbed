package api

import (
	"bytes"
	"imgserver/internal/config"
	"imgserver/internal/storage"
	"log"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestLimitsAndPrivacy(t *testing.T) {
	cfg := config.Default()
	cfg.StorageDir = t.TempDir()
	cfg.Token = "synthetic-owner"
	cfg.UploadToken = "synthetic-writer"
	cfg.AuthFailuresPerMinute = 2
	cfg.WritesPerMinute = 1
	var logs bytes.Buffer
	original := log.Writer()
	log.SetOutput(&logs)
	defer log.SetOutput(original)
	h := New(cfg, storage.New(cfg.StorageDir, cfg.BaseURL))
	request := func(method, path, token, ip, forwarded string, code int) {
		t.Helper()
		r := httptest.NewRequest(method, path+"?private-query", nil)
		r.Header.Set("X-Auth-Token", token)
		r.Header.Set("X-Real-IP", forwarded)
		r.RemoteAddr = ip + ":2345"
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != code || code == 429 && w.Header().Get("Retry-After") == "" {
			t.Fatalf("%s got %d want %d", path, w.Code, code)
		}
	}
	for _, ip := range []string{"192.0.2.2", "192.0.2.3"} {
		request("GET", "/api/admin/library", "wrong-secret", "192.0.2.1", ip, 401)
	}
	request("GET", "/api/admin/library", cfg.Token, "192.0.2.1", "", 429)
	request("GET", "/healthz", "", "192.0.2.1", "", 200)
	request("DELETE", "/api/images/private-file.png", cfg.Token, "192.0.2.2", "", 404)
	request("POST", "/api/references", cfg.UploadToken, "192.0.2.3", "", 429)
	request("GET", "/api/admin/library", cfg.Token, "192.0.2.2", "", 200)
	cfg.TrustProxy = true
	request("GET", "/api/admin/library", cfg.Token, "192.0.2.1", "192.0.2.4", 200)
	if !strings.Contains(logs.String(), "status=429") {
		t.Fatal("missing audit")
	}
	for _, v := range []string{"private-file", "private-query", "wrong-secret", cfg.Token, cfg.UploadToken} {
		if strings.Contains(logs.String(), v) {
			t.Fatal("audit contains private data")
		}
	}
	s := server{cfg: cfg}
	s.limits.until = time.Now().Add(-time.Minute)
	s.limits.writes = 100
	if !s.admit(httptest.NewRecorder(), httptest.NewRequest("POST", "/", nil), true) {
		t.Fatal("expired limit")
	}
}
func TestQuotaAndDeduplication(t *testing.T) {
	s := storage.New(t.TempDir(), "https://img.example")
	first, err := s.SaveLimited([]byte("1234"), "png", 4)
	if err != nil {
		t.Fatal(err)
	}
	if id, err := s.SaveLimited([]byte("1234"), "png", 4); err != nil || id != first {
		t.Fatal("duplicate counts against quota")
	}
	if _, err = s.SaveLimited([]byte("5"), "jpg", 4); err != storage.ErrQuota {
		t.Fatal("expected quota error")
	}
	if err = s.Delete(first); err != nil {
		t.Fatal(err)
	}
	if _, err = s.SaveLimited([]byte("5"), "jpg", 4); err != nil {
		t.Fatal(err)
	}
}
