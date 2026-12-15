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
	t.Run("normalizes callout kind", func(t *testing.T) {
		var doc map[string]any
		_ = json.Unmarshal(b, &doc)
		sections := doc["sections"].([]any)
		sec := sections[0].(map[string]any)
		sec["blocks"] = append(sec["blocks"].([]any), map[string]any{
			"id": "callout_note_test", "width": "column", "type": "callout", "kind": "note", "title": "Note", "text": "Normalized to tip",
		}, map[string]any{
			"id": "callout_caution_test", "width": "column", "type": "callout", "kind": "caution", "title": "Caution", "text": "Normalized to warning",
		})
		payload, _ := json.Marshal(doc)
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			json.NewEncoder(w).Encode(map[string]any{"choices": []any{map[string]any{"finish_reason": "stop", "message": map[string]string{"content": string(payload)}}}})
		}))
		defer server.Close()
		got, err := testService(t).generate(context.Background(), Provider{BaseURL: server.URL + "/v1", Model: "test"}, "", "network", "")
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(got, `"kind": "tip"`) || !strings.Contains(got, `"kind": "warning"`) {
			t.Fatalf("callout kind not normalized: %s", got)
		}
	})
	t.Run("normalizes flattened section", func(t *testing.T) {
		var doc map[string]any
		_ = json.Unmarshal(b, &doc)
		sections := doc["sections"].([]any)
		doc["sections"] = append(sections, "sec_flattened", "Flattened Section", []any{
			map[string]any{"id": "flat_p1", "width": "column", "type": "paragraph", "text": "Recovered paragraph"},
		})
		payload, _ := json.Marshal(doc)
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			json.NewEncoder(w).Encode(map[string]any{"choices": []any{map[string]any{"finish_reason": "stop", "message": map[string]string{"content": string(payload)}}}})
		}))
		defer server.Close()
		got, err := testService(t).generate(context.Background(), Provider{BaseURL: server.URL + "/v1", Model: "test"}, "", "network", "")
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(got, `"title": "Flattened Section"`) || !strings.Contains(got, `"Recovered paragraph"`) {
			t.Fatalf("flattened section not normalized: %s", got)
		}
	})
	t.Run("fills omitted defaults and ids", func(t *testing.T) {
		compact := compactGenerationSchema(true)
		if len(compact) >= len(projectSchema)/3 || strings.Contains(compact, "annotations") || strings.Contains(compact, "sourceRefs") {
			t.Fatalf("compact schema not reduced as expected: len=%d (full=%d)", len(compact), len(projectSchema))
		}
		minimal := `{"title":"Minimal","sections":[{"title":"Sec 1","blocks":[{"width":"column","type":"paragraph","text":"Hello"},{"width":"full","type":"diagram","direction":"RIGHT","nodes":[{"id":"a","label":"Start","shape":"box"},{"id":"b","label":"End","shape":"box"}],"edges":[{"source":"a","target":"b","label":"go"}]}]}]}`
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			json.NewEncoder(w).Encode(map[string]any{"choices": []any{map[string]any{"finish_reason": "stop", "message": map[string]string{"content": minimal}}}})
		}))
		defer server.Close()
		got, err := testService(t).generate(context.Background(), Provider{BaseURL: server.URL + "/v1", Model: "test"}, "", "minimal", "")
		if err != nil {
			t.Fatal(err)
		}
		if err := validateProject([]byte(got)); err != nil {
			t.Fatalf("normalized project failed validation: %v", err)
		}
	})
	t.Run("sanitizes non-equation TeX and wide table width", func(t *testing.T) {
		raw := `{"title":"ML","sections":[{"title":"Metrics","blocks":[{"width":"column","type":"table","headers":["Problem","Metric","Formula"],"rows":[["Classification","Precision","Precision = \\frac{TP}{TP+FP}"],["Accuracy","Accuracy","\\frac{\\text{correct predictions}}{N}"]]},{"width":"column","type":"equation","text":"\\frac{1}{N}"}]}]}`
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			json.NewEncoder(w).Encode(map[string]any{"choices": []any{map[string]any{"finish_reason": "stop", "message": map[string]string{"content": raw}}}})
		}))
		defer server.Close()
		got, err := testService(t).generate(context.Background(), Provider{BaseURL: server.URL + "/v1", Model: "test"}, "", "ml", "")
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(got, "TP / (TP+FP)") || !strings.Contains(got, "correct predictions / N") {
			t.Fatalf("table TeX not sanitized: %s", got)
		}
		if !strings.Contains(got, `"width": "full"`) {
			t.Fatalf("3-column table width not normalized to full: %s", got)
		}
		if !strings.Contains(got, `\\frac{1}{N}`) {
			t.Fatalf("equation block TeX should be preserved: %s", got)
		}
	})
	t.Run("strips fences, inline markdown, and normalizes equation underscores and diagram/chart", func(t *testing.T) {
		raw := "```json\n" + `{"title":"Test","sections":[{"title":"S1","blocks":[{"type":"paragraph","text":"Use **training** and ` + "`validation`" + ` sets."},{"type":"equation","text":"CV\\_score = R\\_emp(f)"},{"type":"diagram","direction":"right","nodes":[{"id":"a","label":"Start","shape":"RECT"},{"id":"b","label":"End","shape":"box"}],"edges":[{"source":"a","target":"b","label":"next"}]},{"type":"chart","kind":"histogram","title":"Dist","xLabel":"X","yLabel":"Y","points":[{"label":"A","x":1,"y":2}]}]}]}` + "\n```"
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			json.NewEncoder(w).Encode(map[string]any{"choices": []any{map[string]any{"finish_reason": "stop", "message": map[string]string{"content": raw}}}})
		}))
		defer server.Close()
		got, err := testService(t).generate(context.Background(), Provider{BaseURL: server.URL + "/v1", Model: "test"}, "", "test", "")
		if err != nil {
			t.Fatal(err)
		}
		if strings.Contains(got, "**") || strings.Contains(got, "`") {
			t.Fatalf("inline markdown not stripped: %s", got)
		}
		if !strings.Contains(got, `CV_{\\text{score}} = R_{\\text{emp}}(f)`) {
			t.Fatalf("equation escaped underscores not cleaned: %s", got)
		}
		if !strings.Contains(got, `"direction": "RIGHT"`) || !strings.Contains(got, `"shape": "box"`) || !strings.Contains(got, `"kind": "bar"`) {
			t.Fatalf("diagram/chart enums not normalized: %s", got)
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
