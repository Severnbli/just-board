package main

import (
	"crypto/hmac"
	"encoding/json"
	"io"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"
)

type point struct {
	ID   int `json:"id,omitempty"`
	X, Y float64
}
type shape struct {
	Height                                                    float64
	Type, Variant, Title, Description, Color                  string
	ID                                                        int
	X, Y, Size, Roundness, TitleFontSize, DescriptionFontSize float64
	From, To, StartControl, EndControl, TitleOffset           *point
	RelativeControls, Manual                                  bool
}

func bounded(values ...float64) bool {
	for _, v := range values {
		if math.Abs(v) > 1e7 {
			return false
		}
	}
	return true
}

func validColor(color string) bool {
	if color == "" {
		return true
	}
	if len(color) != 7 || color[0] != '#' {
		return false
	}
	_, err := strconv.ParseUint(color[1:], 16, 24)
	return err == nil
}

func validSnapshot(shapes []shape) bool {
	if shapes == nil || len(shapes) > 5000 {
		return false
	}
	ids := map[int]bool{}
	for _, s := range shapes {
		if !validColor(s.Color) || len(s.Title) > 4096 || !bounded(s.TitleFontSize) || s.TitleFontSize < 0 {
			return false
		}
		if s.Type == "link" {
			if s.TitleOffset != nil && !bounded(s.TitleOffset.X, s.TitleOffset.Y) {
				return false
			}
			continue
		}
		if s.Type != "circle" && s.Type != "square" && s.Type != "text" {
			return false
		}
		if s.Height != 0 && (s.Type != "text" || s.Height < 0 || !bounded(s.Height)) {
			return false
		}
		if s.Variant != "" && (s.Type != "square" || s.Variant != "note") {
			return false
		}
		if !bounded(s.X, s.Y, s.Size, s.DescriptionFontSize) || s.Size <= 0 || s.Roundness < 0 || s.Roundness > 100 || s.DescriptionFontSize < 0 || len(s.Description) > 65536 {
			return false
		}
		if s.ID < 0 || s.ID > 1e9 || ids[s.ID] {
			return false
		}
		if s.ID != 0 {
			ids[s.ID] = true
		}
	}
	for _, s := range shapes {
		if s.Type != "link" {
			continue
		}
		if s.Variant != "simple" && s.Variant != "curved" || !s.RelativeControls {
			return false
		}
		points := []*point{s.From, s.To}
		if s.Variant == "curved" {
			points = append(points, s.StartControl, s.EndControl)
		}
		for _, p := range points {
			if p == nil || !bounded(p.X, p.Y) {
				return false
			}
		}
		if s.From.ID != 0 && !ids[s.From.ID] || s.To.ID != 0 && !ids[s.To.ID] {
			return false
		}
	}
	return true
}

func (a *app) snapshot(w http.ResponseWriter, r *http.Request, u user) {
	publicID := strings.TrimPrefix(r.URL.Path, "/api/boards/")
	if len(publicID) != 64 {
		w.WriteHeader(404)
		return
	}
	var input struct {
		Revision *int
		Snapshot json.RawMessage
	}
	if r.Method != "GET" {
		if !hmac.Equal([]byte(u.csrf), []byte(r.Header.Get("X-CSRF-Token"))) {
			w.WriteHeader(403)
			return
		}
		decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 2<<20))
		decoder.DisallowUnknownFields()
		if decoder.Decode(&input) != nil || decoder.Decode(new(any)) != io.EOF {
			w.WriteHeader(400)
			return
		}
	}
	var shapes []shape
	if r.Method != "GET" {
		decoder := json.NewDecoder(strings.NewReader(string(input.Snapshot)))
		decoder.DisallowUnknownFields()
		if decoder.Decode(&shapes) != nil || !validSnapshot(shapes) {
			w.WriteHeader(400)
			return
		}
	}
	tx, err := a.db.Begin()
	if err != nil {
		w.WriteHeader(500)
		return
	}
	defer tx.Rollback()
	var d drawing
	if tx.QueryRow(accessQuery+" WHERE d.public_id=? GROUP BY d.id", u.id, u.id, u.id, publicID).Scan(&d.ID, &d.PublicID, &d.Name, &d.Role) != nil || d.Role == 0 {
		w.WriteHeader(404)
		return
	}
	var revision, owner int
	var snapshot string
	if tx.QueryRow("SELECT revision,snapshot,owner FROM drawings WHERE id=?", d.ID).Scan(&revision, &snapshot, &owner) != nil {
		w.WriteHeader(500)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	if r.Method == "GET" {
		json.NewEncoder(w).Encode(map[string]any{"account": u.id, "role": d.Role, "revision": revision, "snapshot": json.RawMessage(snapshot), "csrf": u.csrf, "name": d.Name})
		return
	}
	var active int
	if tx.QueryRow("SELECT count(*) FROM sessions WHERE token=? AND expires>?", hash(readCookie(r, "session")), time.Now().Unix()).Scan(&active) != nil || active != 1 {
		w.WriteHeader(401)
		return
	}
	if d.Role < 2 {
		w.WriteHeader(403)
		return
	}
	copying := r.Method == "POST"
	growth := len(input.Snapshot)
	if copying {
		owner = u.id
	} else {
		if input.Revision == nil || revision != *input.Revision {
			w.WriteHeader(409)
			return
		}
		growth -= len(snapshot)
	}
	if !a.allowGrowth(w, tx, owner, growth) {
		return
	}
	if copying {
		copyID := newDrawingID()
		_, err = tx.Exec("INSERT INTO drawings(owner,name,snapshot,public_id) VALUES(?,?,?,?)", u.id, "Copy of "+d.Name, string(input.Snapshot), copyID)
		if err != nil || tx.Commit() != nil {
			w.WriteHeader(500)
			return
		}
		json.NewEncoder(w).Encode(map[string]string{"id": copyID})
		return
	}
	if _, err = tx.Exec("UPDATE drawings SET snapshot=?,revision=revision+1 WHERE id=?", string(input.Snapshot), d.ID); err != nil || tx.Commit() != nil {
		w.WriteHeader(500)
		return
	}
	json.NewEncoder(w).Encode(map[string]int{"revision": revision + 1})
}
