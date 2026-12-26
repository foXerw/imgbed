package storage

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

type Image struct {
	ID         string    `json:"id"`
	URL        string    `json:"url"`
	Size       int64     `json:"size"`
	UploadedAt time.Time `json:"uploadedAt"`
}

type Store struct {
	root    string
	baseURL string
}

func New(root, baseURL string) *Store {
	return &Store{root: root, baseURL: strings.TrimRight(baseURL, "/")}
}

// Save 使用最终文件内容去重。临时文件写完后原子创建链接，避免并发覆盖和半张图片。
func (s *Store) Save(data []byte, ext string) (string, error) {
	return s.SaveLimited(data, ext, 0)
}

var ErrQuota = errors.New("image quota exceeded")

// The API serializes saves and deletes across this check and the final link.
func (s *Store) SaveLimited(data []byte, ext string, limit int64) (string, error) {
	if ext == "" || strings.ContainsAny(ext, "./\\:") {
		return "", fs.ErrInvalid
	}
	hash := sha256.Sum256(data)
	name := hex.EncodeToString(hash[:])
	rel := "objects/" + name[:2] + "/" + name + "." + ext
	dest := filepath.Join(s.root, filepath.FromSlash(rel))
	if limit > 0 {
		files, err := s.List()
		if err != nil {
			return "", err
		}
		for _, f := range files {
			if f.ID == rel {
				old, e := os.ReadFile(dest)
				if e != nil || !bytes.Equal(old, data) {
					return "", errors.New("existing image mismatch")
				}
				return rel, nil
			}
			limit -= f.Size
		}
		if limit < int64(len(data)) {
			return "", ErrQuota
		}
	}
	dir := filepath.Dir(dest)
	if err := os.MkdirAll(dir, 0755); err != nil {
		return "", err
	}
	tmp, err := os.CreateTemp(dir, ".upload-*")
	if err != nil {
		return "", err
	}
	defer os.Remove(tmp.Name())
	_, err = tmp.Write(data)
	if err == nil {
		err = tmp.Chmod(0644)
	}
	if closeErr := tmp.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return "", err
	}
	if err = os.Link(tmp.Name(), dest); errors.Is(err, fs.ErrExist) {
		old, readErr := os.ReadFile(dest)
		if readErr != nil {
			return "", readErr
		}
		if !bytes.Equal(old, data) {
			return "", errors.New("existing image content mismatch")
		}
	} else if err != nil {
		return "", err
	}
	return rel, nil
}

func (s *Store) URL(rel string) string {
	return s.baseURL + "/" + rel
}

func (s *Store) Delete(rel string) error {
	if !fs.ValidPath(rel) || !filepath.IsLocal(rel) || strings.Contains(rel, "\\") {
		return fs.ErrInvalid
	}
	root, err := os.OpenRoot(s.root)
	if err != nil {
		return err
	}
	defer root.Close()
	return root.Remove(rel)
}

func IsImage(name string) bool {
	switch strings.ToLower(filepath.Ext(name)) {
	case ".jpg", ".jpeg", ".png", ".gif", ".webp", ".svg":
		return true
	}
	return false
}
func (s *Store) List() ([]Image, error) {
	var imgs []Image
	err := filepath.WalkDir(s.root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() && path != s.root && strings.HasPrefix(d.Name(), ".") {
			return filepath.SkipDir
		}
		if d.IsDir() || strings.HasPrefix(d.Name(), ".") || !d.Type().IsRegular() || !IsImage(d.Name()) {
			return nil
		}
		info, err := d.Info()
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(s.root, path)
		if err != nil {
			return err
		}
		rel = filepath.ToSlash(rel)
		imgs = append(imgs, Image{
			ID:         rel,
			URL:        s.URL(rel),
			Size:       info.Size(),
			UploadedAt: info.ModTime(),
		})
		return nil
	})
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	sort.Slice(imgs, func(i, j int) bool { return imgs[i].UploadedAt.After(imgs[j].UploadedAt) })
	return imgs, nil
}
