package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/zalando/go-keyring"
)

const maxProject = 5_000_000

type Provider struct {
	BaseURL    string `json:"baseURL"`
	Model      string `json:"model"`
	Structured bool   `json:"structured"`
	HasKey     bool   `json:"hasKey"`
}
type OpenedProject struct {
	Content string `json:"content"`
	Name    string `json:"name"`
}
type exportSession struct {
	path string
	kind string
}
type Service struct {
	app         *application.App
	dir         string
	mu          sync.Mutex
	fileMu      sync.Mutex
	projectPath string
	provider    Provider
	cancel      context.CancelFunc
	exports     map[string]exportSession
	client      *http.Client
	getKey      func(string, string) (string, error)
	setKey      func(string, string, string) error
}

func newService() (*Service, error) {
	dir, err := os.UserConfigDir()
	if err != nil {
		return nil, err
	}
	dir = filepath.Join(dir, "Soonotes")
	if override := os.Getenv("SOONOTES_DATA_DIR"); override != "" {
		dir = override
	}
	if err = os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	s := &Service{dir: dir, exports: make(map[string]exportSession), getKey: keyring.Get, setKey: keyring.Set,
		client:   &http.Client{Timeout: 3 * time.Minute, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }},
		provider: Provider{BaseURL: "https://api.openai.com/v1"}}
	if b, err := os.ReadFile(filepath.Join(dir, "provider.json")); err == nil {
		_ = json.Unmarshal(b, &s.provider)
	}
	return s, nil
}
func account(base string) string {
	h := sha256.Sum256([]byte(strings.TrimRight(base, "/")))
	return hex.EncodeToString(h[:])
}
func (s *Service) GetProvider() Provider {
	s.mu.Lock()
	defer s.mu.Unlock()
	p := s.provider
	key, err := s.getKey("Soonotes", account(p.BaseURL))
	p.HasKey = err == nil && key != ""
	return p
}
func endpoint(base string) (string, error) {
	u, err := url.Parse(strings.TrimSpace(base))
	if err != nil || u.Host == "" || (u.Scheme != "https" && u.Scheme != "http") || u.User != nil || u.RawQuery != "" || u.Fragment != "" {
		return "", errors.New("Enter an HTTP(S) API base URL without credentials, query parameters, or fragments")
	}
	if u.Scheme == "http" && u.Hostname() != "localhost" && u.Hostname() != "127.0.0.1" && u.Hostname() != "::1" {
		return "", errors.New("Use HTTPS for remote providers; HTTP is supported for local providers only")
	}
	u.Path = strings.TrimRight(u.Path, "/")
	if !strings.HasSuffix(u.Path, "/chat/completions") {
		u.Path += "/chat/completions"
	}
	return u.String(), nil
}
func (s *Service) SaveProvider(p Provider, key string) error {
	if _, err := endpoint(p.BaseURL); err != nil {
		return err
	}
	if strings.TrimSpace(p.Model) == "" {
		return errors.New("Enter a model name")
	}
	p.BaseURL = strings.TrimRight(strings.TrimSpace(p.BaseURL), "/")
	p.Model = strings.TrimSpace(p.Model)
	p.HasKey = false
	s.mu.Lock()
	defer s.mu.Unlock()
	if key != "" {
		if err := s.setKey("Soonotes", account(p.BaseURL), key); err != nil {
			return fmt.Errorf("Windows could not securely store the API key: %w", err)
		}
	}
	b, _ := json.Marshal(p)
	if err := atomicWrite(filepath.Join(s.dir, "provider.json"), b); err != nil {
		return err
	}
	s.provider = p
	return nil
}
func (s *Service) Generate(topic, instructions string) (string, error) {
	if strings.TrimSpace(topic) == "" {
		return "", errors.New("Enter a topic")
	}
	if len(topic) > 20000 || len(instructions) > 50000 {
		return "", errors.New("Topic or instructions are too long")
	}
	s.mu.Lock()
	if s.cancel != nil {
		s.mu.Unlock()
		return "", errors.New("A generation is already running")
	}
	p := s.provider
	ctx, cancel := context.WithCancel(context.Background())
	s.cancel = cancel
	s.mu.Unlock()
	defer func() { cancel(); s.mu.Lock(); s.cancel = nil; s.mu.Unlock() }()
	key, _ := s.getKey("Soonotes", account(p.BaseURL))
	return s.generate(ctx, p, key, topic, instructions)
}
func (s *Service) CancelGeneration() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.cancel != nil {
		s.cancel()
	}
}
func (s *Service) generate(ctx context.Context, p Provider, key, topic, instructions string) (string, error) {
	url, err := endpoint(p.BaseURL)
	if err != nil {
		return "", err
	}
	if p.Model == "" {
		return "", errors.New("Configure your model in AI settings first")
	}
	contract := "Return only a JSON study-notes project matching this JSON Schema. No Markdown fences. Use plain text, unique IDs, concise diagram labels, and supported block types only. Never emit HTML, SVG, code, or coordinates. Use fontSize 17, ink #183d80, highlight #ffe69a, accent #bb447e unless requested otherwise. Keep each diagram to at most 8 nodes. Use full width for wide tables and diagrams. Do not invent numerical facts; label illustrative data.\n" + string(projectSchema)
	payload := map[string]any{"model": p.Model, "stream": false, "messages": []map[string]string{
		{"role": "system", "content": instructions + "\n\nRequired output contract (always applies):\n" + contract},
		{"role": "user", "content": topic},
	}}
	if p.Structured {
		payload["response_format"] = map[string]any{"type": "json_object"}
	}
	data, _ := json.Marshal(payload)
	req, err := http.NewRequestWithContext(ctx, "POST", url, strings.NewReader(string(data)))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	if key != "" {
		req.Header.Set("Authorization", "Bearer "+key)
	}
	resp, err := s.client.Do(req)
	if err != nil {
		if ctx.Err() != nil {
			return "", errors.New("Generation cancelled")
		}
		return "", errors.New("Provider request failed or timed out. Check the URL and connection; no automatic retry was made")
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", fmt.Errorf("Provider returned HTTP %d. Check the API key, model, quota, and JSON-mode support. No automatic retry was made", resp.StatusCode)
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, maxProject+1))
	if err != nil {
		if ctx.Err() != nil {
			return "", errors.New("Generation cancelled")
		}
		return "", errors.New("Provider response was interrupted")
	}
	if len(raw) > maxProject {
		return "", errors.New("Provider response exceeded the 5 MB limit")
	}
	var response struct {
		Choices []struct {
			FinishReason string `json:"finish_reason"`
			Message      struct {
				Content string `json:"content"`
				Refusal string `json:"refusal"`
			} `json:"message"`
		} `json:"choices"`
	}
	if err := json.Unmarshal(raw, &response); err != nil || len(response.Choices) == 0 {
		return "", errors.New("Provider returned no usable completion")
	}
	choice := response.Choices[0]
	if choice.FinishReason != "stop" && choice.FinishReason != "" {
		return "", fmt.Errorf("Provider did not complete the document (finish reason: %s). Try a smaller topic", choice.FinishReason)
	}
	if choice.Message.Refusal != "" {
		return "", errors.New("The provider declined this generation")
	}
	result := strings.TrimSpace(choice.Message.Content)
	if err := validateProject([]byte(result)); err != nil {
		return "", fmt.Errorf("Generated JSON failed validation; existing notes were preserved: %w", err)
	}
	var doc map[string]any
	_ = json.Unmarshal([]byte(result), &doc)
	doc["instructions"] = instructions
	clean, _ := json.MarshalIndent(doc, "", "  ")
	return string(clean), nil
}
func (s *Service) OpenProject() (OpenedProject, error) {
	path, err := s.app.Dialog.OpenFile().SetTitle("Open Soonotes project").AddFilter("Soonotes project", "*.soonotes.json;*.json").PromptForSingleSelection()
	if err != nil || path == "" {
		return OpenedProject{}, err
	}
	b, err := readProject(path)
	if err != nil {
		return OpenedProject{}, err
	}
	s.mu.Lock()
	s.projectPath = path
	s.mu.Unlock()
	return OpenedProject{string(b), filepath.Base(path)}, nil
}
func readProject(path string) ([]byte, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	b, err := io.ReadAll(io.LimitReader(f, maxProject+1))
	if err != nil {
		return nil, err
	}
	if err = validateProject(b); err != nil {
		return nil, err
	}
	return b, nil
}
func (s *Service) DetachProject() { s.mu.Lock(); s.projectPath = ""; s.mu.Unlock() }
func (s *Service) SaveProject(content string, saveAs bool) (string, error) {
	if err := validateProject([]byte(content)); err != nil {
		return "", err
	}
	s.mu.Lock()
	path := s.projectPath
	s.mu.Unlock()
	if path == "" || saveAs {
		var err error
		path, err = s.app.Dialog.SaveFile().SetMessage("Save editable notes").SetFilename("Notes.soonotes.json").AddFilter("Soonotes project", "*.soonotes.json").PromptForSingleSelection()
		if err != nil || path == "" {
			return "", err
		}
		if !strings.HasSuffix(strings.ToLower(path), ".soonotes.json") {
			path += ".soonotes.json"
		}
	}
	s.fileMu.Lock()
	err := atomicWrite(path, []byte(content))
	s.fileMu.Unlock()
	if err != nil {
		return "", err
	}
	s.mu.Lock()
	s.projectPath = path
	s.mu.Unlock()
	_ = s.ClearRecovery()
	return filepath.Base(path), nil
}
func (s *Service) SaveRecovery(content string) error {
	if err := validateProject([]byte(content)); err != nil {
		return err
	}
	s.fileMu.Lock()
	defer s.fileMu.Unlock()
	return atomicWrite(filepath.Join(s.dir, "recovery.soonotes.json"), []byte(content))
}
func (s *Service) ReadRecovery() (string, error) {
	b, err := readProject(filepath.Join(s.dir, "recovery.soonotes.json"))
	if os.IsNotExist(err) {
		return "", nil
	}
	return string(b), err
}
func (s *Service) ClearRecovery() error {
	s.fileMu.Lock()
	defer s.fileMu.Unlock()
	err := os.Remove(filepath.Join(s.dir, "recovery.soonotes.json"))
	if os.IsNotExist(err) {
		return nil
	}
	return err
}

var safeName = regexp.MustCompile(`[^a-zA-Z0-9 _-]+`)
var pngName = regexp.MustCompile(`^page-[0-9]{3,6}\.png$`)

func (s *Service) BeginExport(kind, title string) (string, error) {
	var path string
	var err error
	name := safeName.ReplaceAllString(title, "")
	if len(name) > 65 {
		name = name[:65]
	}
	if name == "" {
		name = "Notes"
	}
	switch kind {
	case "pdf":
		path, err = s.app.Dialog.SaveFile().SetMessage("Export PDF").SetFilename(name+".pdf").AddFilter("PDF", "*.pdf").PromptForSingleSelection()
		if path != "" && !strings.HasSuffix(strings.ToLower(path), ".pdf") {
			path += ".pdf"
		}
	case "png":
		path, err = s.app.Dialog.OpenFile().SetTitle("Choose a folder for exported pages").CanChooseFiles(false).CanChooseDirectories(true).PromptForSingleSelection()
		if path != "" && err == nil {
			path, err = os.MkdirTemp(path, name+"-pages-")
		}
	default:
		return "", errors.New("Unsupported export format")
	}
	if err != nil || path == "" {
		return "", err
	}
	tokenBytes := make([]byte, 16)
	if _, err := rand.Read(tokenBytes); err != nil {
		return "", err
	}
	token := hex.EncodeToString(tokenBytes)
	s.mu.Lock()
	s.exports[token] = exportSession{path, kind}
	s.mu.Unlock()
	return token, nil
}
func (s *Service) WriteExport(token, name, encoded string) error {
	s.mu.Lock()
	exp, ok := s.exports[token]
	s.mu.Unlock()
	if !ok {
		return errors.New("Export session expired")
	}
	if len(encoded) > 100_000_000 {
		return errors.New("Export file is too large")
	}
	b, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		return errors.New("Invalid export data")
	}
	path := exp.path
	if exp.kind == "png" {
		if !pngName.MatchString(name) {
			return errors.New("Invalid page filename")
		}
		path = filepath.Join(path, name)
		if len(b) < 8 || string(b[:8]) != "\x89PNG\r\n\x1a\n" {
			return errors.New("Invalid PNG")
		}
	} else if !strings.HasPrefix(string(b), "%PDF-") {
		return errors.New("Invalid PDF")
	}
	return atomicWrite(path, b)
}
func (s *Service) FinishExport(token string) string {
	s.mu.Lock()
	defer s.mu.Unlock()
	exp := s.exports[token]
	delete(s.exports, token)
	return exp.path
}
