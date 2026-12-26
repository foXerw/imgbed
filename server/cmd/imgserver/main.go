package main

import (
	"flag"
	"log"
	"net/http"
	"os"
	"time"

	"imgserver/internal/api"
	"imgserver/internal/config"
	"imgserver/internal/storage"
)

func main() {
	cfgPath := flag.String("config", "config.yaml", "path to config file")
	health := flag.Bool("healthcheck", false, "check the container service")
	flag.Parse()
	if *health {
		client := http.Client{Timeout: 3 * time.Second}
		res, err := client.Get("http://127.0.0.1:8080/healthz")
		if err != nil || res.StatusCode != 200 {
			os.Exit(1)
		}
		res.Body.Close()
		return
	}

	var cfg *config.Config
	if _, err := os.Stat(*cfgPath); err == nil {
		var err error
		cfg, err = config.Load(*cfgPath)
		if err != nil {
			log.Fatalf("load config: %v", err)
		}
	} else {
		cfg = config.Default()
		log.Printf("config %s not found, using defaults", *cfgPath)
	}

	if err := cfg.Validate(); err != nil {
		log.Fatalf("invalid config: %v", err)
	}

	if err := os.MkdirAll(cfg.StorageDir, 0o755); err != nil {
		log.Fatalf("mkdir storage: %v", err)
	}

	st := storage.New(cfg.StorageDir, cfg.BaseURL)
	log.Printf("imgserver listening on %s, storage=%s baseURL=%s", cfg.Listen, cfg.StorageDir, cfg.BaseURL)
	srv := &http.Server{Addr: cfg.Listen, Handler: api.New(cfg, st), ReadHeaderTimeout: 10 * time.Second, ReadTimeout: 2 * time.Minute, IdleTimeout: time.Minute, WriteTimeout: 3 * time.Minute, MaxHeaderBytes: 32 << 10}
	if err := srv.ListenAndServe(); err != nil {
		log.Fatal(err)
	}
}
