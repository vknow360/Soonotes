package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func fixture(t *testing.T) []byte {
	t.Helper()
	b, err := os.ReadFile("examples/network.soonotes.json")
	if err != nil {
		t.Fatal(err)
	}
	return b
}
func testService(t *testing.T) *Service {
	return &Service{dir: t.TempDir(), exports: make(map[string]exportSession), client: &http.Client{Timeout: time.Second * 3}, getKey: func(string, string) (string, error) { return "", errors.New("missing") }, setKey: func(string, string, string) error { return nil }}
}
func TestContractAndAtomicRoundTrip(t *testing.T) {
	b := fixture(t)
	if err := validateProject(b); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(t.TempDir(), "notes.soonotes.json")
	if err := atomicWrite(path, b); err != nil {
		t.Fatal(err)
	}
	if err := atomicWrite(path, b); err != nil {
		t.Fatal(err)
	}
	got, err := readProject(path)
	if err != nil || string(got) != string(b) {
		t.Fatalf("roundtrip: %v", err)
	}
	var p map[string]any
	_ = json.Unmarshal(b, &p)
	p["apiKey"] = "secret"
	invalid, _ := json.Marshal(p)
	if validateProject(invalid) == nil {
		t.Fatal("credential property accepted")
	}
	p["schemaVersion"] = 2
	delete(p, "apiKey")
	invalid, _ = json.Marshal(p)
	if validateProject(invalid) == nil {
		t.Fatal("unsupported version accepted")
	}
}
func TestGenerationValidationErrorsAndCancellation(t *testing.T) {
	b := fixture(t)
	t.Run("valid", func(t *testing.T) {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path != "/v1/chat/completions" || r.Header.Get("Authorization") != "Bearer test-key" {
				t.Error("incorrect provider request")
			}
			var req map[string]any
			_ = json.NewDecoder(r.Body).Decode(&req)
			if req["response_format"] == nil {
				t.Error("missing JSON mode")
			}
			json.NewEncoder(w).Encode(map[string]any{"choices": []any{map[string]any{"finish_reason": "stop", "message": map[string]string{"content": string(b)}}}})
		}))
		defer server.Close()
		s := testService(t)
		got, err := s.generate(context.Background(), Provider{BaseURL: server.URL + "/v1", Model: "test", Structured: true}, "test-key", "network", "Hinglish please")
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(got, "Hinglish please") {
			t.Fatal("instructions not preserved")
		}
	})
	for _, tc := range []struct {
		name                  string
		status                int
		finish, content, want string
	}{{"unauthorized", 401, "", "", "HTTP 401"}, {"invalid", 200, "stop", "{}", "validation"}, {"truncated", 200, "length", string(b), "did not complete"}} {
		t.Run(tc.name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(tc.status)
				json.NewEncoder(w).Encode(map[string]any{"choices": []any{map[string]any{"finish_reason": tc.finish, "message": map[string]string{"content": tc.content}}}})
			}))
			defer server.Close()
			_, err := testService(t).generate(context.Background(), Provider{BaseURL: server.URL, Model: "test"}, "", "topic", "")
			if err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("expected %s; got %v", tc.want, err)
			}
		})
	}
	t.Run("cancel", func(t *testing.T) {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			_, _ = io.Copy(io.Discard, r.Body)
			select {
			case <-r.Context().Done():
			case <-time.After(time.Second):
			}
		}))
		defer server.Close()
		ctx, cancel := context.WithCancel(context.Background())
		time.AfterFunc(50*time.Millisecond, cancel)
		_, err := testService(t).generate(ctx, Provider{BaseURL: server.URL, Model: "test"}, "", "topic", "")
		if err == nil || !strings.Contains(err.Error(), "cancelled") {
			t.Fatalf("got %v", err)
		}
	})
}
func TestCredentialsStayOutsideProjectAndSettings(t *testing.T) {
	s := testService(t)
	stored := ""
	s.setKey = func(_, account, key string) error { stored = key; return nil }
	if err := s.SaveProvider(Provider{BaseURL: "https://example.com/v1", Model: "model"}, "super-secret"); err != nil {
		t.Fatal(err)
	}
	b, err := os.ReadFile(filepath.Join(s.dir, "provider.json"))
	if err != nil {
		t.Fatal(err)
	}
	if stored != "super-secret" || strings.Contains(string(b), "super-secret") {
		t.Fatal("key storage boundary failed")
	}
	if err := s.SaveRecovery(string(fixture(t))); err != nil {
		t.Fatal(err)
	}
	if _, err := s.ReadRecovery(); err != nil {
		t.Fatal(err)
	}
}
func TestExportPathBoundary(t *testing.T) {
	s := testService(t)
	s.exports["token"] = exportSession{s.dir, "png"}
	if s.WriteExport("token", "../escape.png", "") == nil {
		t.Fatal("path traversal accepted")
	}
	if s.WriteExport("missing", "page-001.png", "") == nil {
		t.Fatal("missing token accepted")
	}
}
