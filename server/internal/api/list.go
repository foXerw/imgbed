package api

import (
	"encoding/json"
	"net/http"
	"strconv"

	"imgserver/internal/storage"
)

type listResponse struct {
	Images   []storage.Image `json:"images"`
	Total    int             `json:"total"`
	Page     int             `json:"page"`
	PageSize int             `json:"pageSize"`
}

func (s *server) handleList(w http.ResponseWriter, r *http.Request) {
	page, _ := strconv.Atoi(r.URL.Query().Get("page"))
	if page < 1 {
		page = 1
	}
	pageSize, _ := strconv.Atoi(r.URL.Query().Get("pageSize"))
	if pageSize < 1 {
		pageSize = 50
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	c, e := s.readCatalog()
	if e != nil {
		writeErr(w, 500, "catalog unavailable")
		return
	}
	imgs, err := s.st.List()
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "list failed")
		return
	}

	visible := imgs[:0]
	for _, img := range imgs {
		if c.Images[img.ID].TrashedAt == "" {
			visible = append(visible, img)
		}
	}
	imgs = visible
	total := len(imgs)
	pageSize = min(pageSize, 200)
	start := total
	if page-1 <= total/pageSize {
		start = (page - 1) * pageSize
	}
	end := min(total, start+pageSize)
	pageImgs := imgs[start:end]

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(listResponse{
		Images:   pageImgs,
		Total:    total,
		Page:     page,
		PageSize: pageSize,
	})
}
