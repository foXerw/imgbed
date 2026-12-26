package api

import (
	"log"
	"net"
	"net/http"
	"strconv"
	"sync"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
)

// Fixed windows are process-local. Bound the map even for many distinct clients.
type limits struct {
	mu       sync.Mutex
	until    time.Time
	failures map[string]int
	writes   int
}

func (s *server) client(r *http.Request) string {
	if s.cfg.TrustProxy {
		if ip := net.ParseIP(r.Header.Get("X-Real-IP")); ip != nil {
			return ip.String()
		}
	}
	host, _, _ := net.SplitHostPort(r.RemoteAddr)
	return host
}
func (s *server) admit(w http.ResponseWriter, r *http.Request, valid bool) bool {
	ip := s.client(r)
	l := &s.limits
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	if !now.Before(l.until) {
		l.until = now.Add(time.Minute)
		l.failures = make(map[string]int)
		l.writes = 0
	}
	if _, ok := l.failures[ip]; !ok && len(l.failures) >= 8192 {
		ip = "overflow"
	}
	write := r.Method != "GET"
	if l.failures[ip] >= s.cfg.AuthFailuresPerMinute || valid && write && l.writes >= s.cfg.WritesPerMinute {
		w.Header().Set("Retry-After", strconv.Itoa(int(l.until.Sub(now).Seconds())+1))
		writeErr(w, 429, "rate limit exceeded")
		return false
	}
	if !valid {
		l.failures[ip]++
		writeErr(w, 401, "unauthorized")
		return false
	}
	if write {
		l.writes++
	}
	return true
}

// Only log route templates. Never log headers, request bodies, filenames or query strings.
func (s *server) audit(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == "OPTIONS" || len(r.URL.Path) < 5 || r.URL.Path[:5] != "/api/" {
			next.ServeHTTP(w, r)
			return
		}
		out := middleware.NewWrapResponseWriter(w, r.ProtoMajor)
		next.ServeHTTP(out, r)
		pattern := chi.RouteContext(r.Context()).RoutePattern()
		if pattern != "" && pattern != "/*" {
			log.Printf("audit ip=%q method=%q route=%q status=%d", s.client(r), r.Method, pattern, out.Status())
		}
	})
}
