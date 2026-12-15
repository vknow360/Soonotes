package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestStudySuggestions(t *testing.T) {
	for _, operation := range []string{"organize", "explain", "example"} {
		t.Run(operation, func(t *testing.T) {
			requests := 0
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				requests++
				var body map[string]any
				json.NewDecoder(r.Body).Decode(&body)
				messages := body["messages"].([]any)
				if !strings.Contains(messages[0].(map[string]any)["content"].(string), "reference data") {
					t.Error("missing source instruction boundary")
				}
				json.NewEncoder(w).Encode(map[string]any{"choices": []any{map[string]any{"finish_reason": "stop", "message": map[string]string{"content": `{"blocks":[{"id":"answer","width":"column","type":"paragraph","text":"A clear answer","sourceRefs":[{"sourceId":"fake","pages":[1]}]}]}`}}}})
			}))
			defer server.Close()
			s := testService(t)
			s.provider = Provider{BaseURL: server.URL, Model: "test"}
			result, err := s.Suggest(operation, "some content", "simple language")
			if err != nil {
				t.Fatal(err)
			}
			if !strings.Contains(result, `"aiGenerated":true`) || strings.Contains(result, "fake") || requests != 1 {
				t.Fatalf("unexpected result %s, requests %d", result, requests)
			}
		})
	}
	t.Run("normalizes callout kind", func(t *testing.T) {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			json.NewEncoder(w).Encode(map[string]any{"choices": []any{map[string]any{"finish_reason": "stop", "message": map[string]string{"content": `{"blocks":[{"id":"c1","width":"column","type":"callout","kind":"important","title":"Key idea","text":"Remember this"}]}`}}}})
		}))
		defer server.Close()
		s := testService(t)
		s.provider = Provider{BaseURL: server.URL, Model: "test"}
		result, err := s.Suggest("explain", "some content", "")
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(result, `"kind":"key"`) {
			t.Fatalf("callout kind not normalized: %s", result)
		}
	})
	t.Run("fills omitted block id", func(t *testing.T) {
		compact := compactGenerationSchema(false)
		if strings.Contains(compact, "annotations") || strings.Contains(compact, "sourceRefs") {
			t.Fatalf("compact block schema still contains unused fields")
		}
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			json.NewEncoder(w).Encode(map[string]any{"choices": []any{map[string]any{"finish_reason": "stop", "message": map[string]string{"content": `{"blocks":[{"width":"column","type":"paragraph","text":"No ID provided"}]}`}}}})
		}))
		defer server.Close()
		s := testService(t)
		s.provider = Provider{BaseURL: server.URL, Model: "test"}
		result, err := s.Suggest("explain", "some content", "")
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(result, `"id":"blk_1"`) {
			t.Fatalf("expected auto-generated id, got %s", result)
		}
	})
}

func TestStudyFailuresAndLimits(t *testing.T) {
	for _, content := range []string{`not JSON`, `{"blocks":[]}`, `{"blocks":[null]}`, `{"blocks":[{"id":"x","type":"table","width":"full","headers":["a"],"rows":[["a","b"]]}]}`} {
		count := 0
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			count++
			json.NewEncoder(w).Encode(map[string]any{"choices": []any{map[string]any{"message": map[string]string{"content": content}}}})
		}))
		s := testService(t)
		s.provider = Provider{BaseURL: server.URL, Model: "test"}
		if _, err := s.Suggest("explain", "hello", ""); err == nil {
			t.Error("accepted invalid suggestions")
		}
		if count != 1 {
			t.Error("unexpected retry")
		}
		server.Close()
	}
	s := testService(t)
	for _, op := range []string{"unknown", "explain"} {
		if _, err := s.Suggest(op, strings.Repeat("a", 50001), ""); err == nil {
			t.Error("accepted invalid operation or size")
		}
	}
	if _, err := s.Suggest("explain", "hello", ""); err == nil {
		t.Error("accepted missing settings")
	}
}

func TestStudyCancellationAndSingleRequest(t *testing.T) {
	started := make(chan struct{})
	release := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		close(started)
		select {
		case <-r.Context().Done():
		case <-release:
		}
	}))
	defer server.Close()
	defer close(release)
	s := testService(t)
	s.provider = Provider{BaseURL: server.URL, Model: "test"}
	done := make(chan error, 1)
	go func() { _, err := s.Suggest("example", "hello", ""); done <- err }()
	select {
	case <-started:
	case <-time.After(time.Second * 2):
		t.Fatal("request did not start")
	}
	if _, err := s.Suggest("explain", "second", ""); err == nil {
		t.Error("parallel request accepted")
	}
	s.CancelGeneration()
	select {
	case err := <-done:
		if err == nil || !strings.Contains(err.Error(), "cancelled") {
			t.Fatalf("unexpected cancellation %v", err)
		}
	case <-time.After(time.Second * 2):
		t.Fatal("cancellation timed out")
	}
}

func TestStudyReferenceValidation(t *testing.T) {
	var p map[string]any
	json.Unmarshal(fixture(t), &p)
	p["sources"] = []any{map[string]any{"id": "source", "filename": "lecture.pdf", "pages": []any{map[string]any{"number": 1, "text": "Original"}}}}
	block := p["sections"].([]any)[0].(map[string]any)["blocks"].([]any)[0].(map[string]any)
	block["sourceRefs"] = []any{map[string]any{"sourceId": "source", "pages": []int{1}}}
	block["annotations"] = []any{map[string]any{"id": "question", "kind": "doubt", "status": "open", "text": "Why?"}}
	raw, _ := json.Marshal(p)
	if err := validateProject(raw); err != nil {
		t.Fatal(err)
	}
	block["sourceRefs"] = []any{map[string]any{"sourceId": "source", "pages": []int{2}}}
	raw, _ = json.Marshal(p)
	if err := validateProject(raw); err == nil {
		t.Fatal("dangling page accepted")
	}
}

func TestStudyTimeoutDoesNotRetry(t *testing.T) {
	requests := 0
	release := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { requests++; <-release }))
	defer server.Close()
	defer close(release)
	s := testService(t)
	s.provider = Provider{BaseURL: server.URL, Model: "test"}
	s.client.Timeout = 100 * time.Millisecond
	if _, err := s.Suggest("explain", "hello", ""); err == nil || !strings.Contains(err.Error(), "timed out") {
		t.Fatalf("expected timeout, got %v", err)
	}
	if requests != 1 {
		t.Fatalf("expected one request, got %d", requests)
	}
	if s.cancel != nil {
		t.Fatal("request slot was not released")
	}
}
