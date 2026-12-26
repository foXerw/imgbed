package api

import (
	"bytes"
	"encoding/json"
	"errors"
	"image/gif"
	"io"
	"net/http"

	"imgserver/internal/imaging"
	"imgserver/internal/storage"
)

func extForFormat(format string) string {
	switch format {
	case "jpeg":
		return "jpg"
	default:
		return format
	}
}

type uploadResponse struct {
	ID       string `json:"id"`
	URL      string `json:"url"`
	Filename string `json:"filename"`
	Size     int64  `json:"size"`
	Width    int    `json:"width"`
	Height   int    `json:"height"`
	Ext      string `json:"ext"`
}

func (s *server) handleUpload(w http.ResponseWriter, r *http.Request) {
	select {
	case s.uploads <- struct{}{}:
		defer func() { <-s.uploads }()
	default:
		w.Header().Set("Retry-After", "2")
		writeErr(w, 429, "upload capacity reached")
		return
	}
	// 先用 MaxBytesReader 限制整个请求体，防止未限流的多部分上传写满临时磁盘。
	const overhead = 1 << 20 // 多部分边界与头部的余量
	r.Body = http.MaxBytesReader(w, r.Body, s.cfg.MaxSizeMB<<20+overhead)
	if err := r.ParseMultipartForm(overhead); err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			writeErr(w, http.StatusRequestEntityTooLarge, "file too large")
		} else {
			writeErr(w, http.StatusBadRequest, "invalid multipart form")
		}
		return
	}
	file, header, err := r.FormFile("file")
	if err != nil {
		writeErr(w, http.StatusBadRequest, "missing file field")
		return
	}
	defer file.Close()

	// 多读 1 字节以区分「恰好等于上限」与「超过上限」。
	data, err := io.ReadAll(io.LimitReader(file, s.cfg.MaxSizeMB<<20+1))
	if err != nil {
		writeErr(w, http.StatusBadRequest, "read file failed")
		return
	}
	if int64(len(data)) > s.cfg.MaxSizeMB<<20 {
		writeErr(w, http.StatusRequestEntityTooLarge, "file too large")
		return
	}

	format := imaging.Format(data)
	if format == "" {
		writeErr(w, http.StatusUnsupportedMediaType, "unsupported file type")
		return
	}
	if !allowed(format, s.cfg.AllowedTypes) {
		writeErr(w, http.StatusUnsupportedMediaType, "file type not allowed")
		return
	}

	width, height := 0, 0
	if format == "gif" {
		cfg, err := gif.DecodeConfig(bytes.NewReader(data))
		if err != nil || cfg.Width <= 0 || cfg.Height <= 0 || int64(cfg.Width)*int64(cfg.Height) > 50_000_000 {
			writeErr(w, 400, "invalid GIF dimensions")
			return
		}
		width, height = cfg.Width, cfg.Height
	}
	if format == "jpeg" || format == "png" || format == "webp" {
		var out []byte
		out, width, height, err = imaging.Process(data, format, s.cfg.MaxDimension, s.cfg.ConvertWebp)
		if err != nil {
			writeErr(w, http.StatusBadRequest, "image processing failed")
			return
		}
		data = out
		if s.cfg.ConvertWebp {
			format = "webp"
		}
	}

	ext := extForFormat(format)
	s.mu.Lock()
	defer s.mu.Unlock()
	c, err := s.readCatalog()
	if err != nil {
		writeErr(w, 500, "catalog unavailable")
		return
	}
	rel, err := s.st.SaveLimited(data, ext, s.cfg.QuotaMB<<20)
	if errors.Is(err, storage.ErrQuota) {
		writeErr(w, 507, "image quota exceeded")
		return
	}
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "save failed")
		return
	}

	meta := c.Images[rel]
	if meta.Name == "" && validText(header.Filename, 250) {
		meta.Name = header.Filename
	}
	meta.TrashedAt = ""
	c.Images[rel] = meta
	if err := s.writeCatalog(c); err != nil {
		writeErr(w, 500, "catalog write failed")
		return
	}
	resp := uploadResponse{
		ID:       rel,
		URL:      s.st.URL(rel),
		Filename: header.Filename,
		Size:     int64(len(data)),
		Width:    width,
		Height:   height,
		Ext:      ext,
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(resp)
}

func allowed(format string, types []string) bool {
	for _, t := range types {
		if t == format {
			return true
		}
	}
	return false
}
