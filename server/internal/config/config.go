package config

import (
	"errors"
	"fmt"
	"net/url"
	"os"
	"strings"

	"gopkg.in/yaml.v3"
)

type Config struct {
	TrustProxy            bool     `yaml:"trustProxy"`
	AuthFailuresPerMinute int      `yaml:"authFailuresPerMinute"`
	WritesPerMinute       int      `yaml:"writesPerMinute"`
	QuotaMB               int64    `yaml:"quotaMB"`
	TrackReferences       bool     `yaml:"trackReferences"`
	Listen                string   `yaml:"listen"`
	StorageDir            string   `yaml:"storageDir"`
	BaseURL               string   `yaml:"baseURL"`
	Token                 string   `yaml:"token"`
	UploadToken           string   `yaml:"uploadToken"`
	AllowedOrigins        []string `yaml:"allowedOrigins"`
	MaxDimension          int      `yaml:"maxDimension"`
	MaxSizeMB             int64    `yaml:"maxSizeMB"`
	ConvertWebp           bool     `yaml:"convertWebp"`
	AllowedTypes          []string `yaml:"allowedTypes"`
}

func Default() *Config {
	return &Config{
		AuthFailuresPerMinute: 10,
		WritesPerMinute:       60,
		TrackReferences:       true,
		Listen:                ":8080",
		StorageDir:            "./storage",
		BaseURL:               "http://localhost:8080",
		Token:                 "change-me",
		MaxDimension:          2560,
		MaxSizeMB:             5,
		ConvertWebp:           false,
		AllowedTypes:          []string{"jpeg", "png", "gif", "webp"},
	}
}

// Load 读取 YAML 配置并叠加在默认值之上。
func Load(path string) (*Config, error) {
	cfg := Default()
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("read config: %w", err)
	}
	if err := yaml.Unmarshal(data, cfg); err != nil {
		return nil, fmt.Errorf("parse config: %w", err)
	}
	return cfg, nil
}

// Validate 校验配置，返回错误表示无法安全启动。空 token 会使写接口鉴权失效，
// 必须拒绝启动。
func (c *Config) Validate() error {
	if c.AuthFailuresPerMinute < 1 || c.WritesPerMinute < 1 || c.QuotaMB < 0 || c.QuotaMB > 1<<40 {
		return errors.New("invalid rate or quota limits")
	}
	if c.Token == "" || c.Token == "change-me" || c.Token != strings.TrimSpace(c.Token) {
		return errors.New("set a real admin token")
	}
	if c.UploadToken != "" && (c.UploadToken == c.Token || c.UploadToken == "change-me" || c.UploadToken != strings.TrimSpace(c.UploadToken)) {
		return errors.New("uploadToken must be a separate secret")
	}
	if c.MaxSizeMB < 1 || c.MaxSizeMB > 1024 || c.MaxDimension < 0 {
		return errors.New("invalid image limits")
	}
	base, err := url.Parse(c.BaseURL)
	if err != nil || base.Hostname() == "" || (base.Scheme != "https" && base.Scheme != "http") || base.User != nil || strings.ContainsAny(c.BaseURL, "?#") {
		return errors.New("invalid baseURL")
	}
	if len(c.AllowedOrigins) > 0 && c.UploadToken == "" {
		return errors.New("allowedOrigins requires uploadToken")
	}
	for _, origin := range c.AllowedOrigins {
		u, err := url.Parse(origin)
		if err != nil || u.Hostname() == "" || u.User != nil || origin != u.Scheme+"://"+u.Host || strings.Contains(origin, "*") ||
			!(u.Scheme == "https" || (u.Scheme == "http" && (u.Hostname() == "localhost" || u.Hostname() == "127.0.0.1" || u.Hostname() == "::1"))) {
			return errors.New("expected an exact HTTPS origin without path, e.g. https://editor.example.com")
		}
	}
	return nil
}
