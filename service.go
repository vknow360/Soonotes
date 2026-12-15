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
var (
	compactSchemaOnce    sync.Once
	compactProjectSchema string
	compactBlocksSchema  string
)

func initCompactSchemas() {
	compactSchemaOnce.Do(func() {
		var schema map[string]any
		if err := json.Unmarshal(projectSchema, &schema); err != nil {
			compactProjectSchema = string(projectSchema)
			return
		}
		props, _ := schema["properties"].(map[string]any)
		sections, _ := props["sections"].(map[string]any)
		secItems, _ := sections["items"].(map[string]any)
		secProps, _ := secItems["properties"].(map[string]any)
		blocks, _ := secProps["blocks"].(map[string]any)
		blockItems, _ := blocks["items"].(map[string]any)
		if oneOf, ok := blockItems["oneOf"].([]any); ok {
			for _, v := range oneOf {
				bm, ok := v.(map[string]any)
				if !ok {
					continue
				}
				if bp, ok := bm["properties"].(map[string]any); ok {
					delete(bp, "annotations")
					delete(bp, "sourceRefs")
					delete(bp, "aiGenerated")
					delete(bp, "id")
					if bm["type"] == "object" {
						if edges, ok := bp["edges"].(map[string]any); ok {
							if ei, ok := edges["items"].(map[string]any); ok {
								if ep, ok := ei["properties"].(map[string]any); ok {
									delete(ep, "id")
								}
								ei["required"] = filterStrings(ei["required"], "id")
							}
						}
					}
				}
				bm["required"] = filterStrings(bm["required"], "id")
			}
		}
		if b, err := json.Marshal(map[string]any{
			"type":                 "object",
			"additionalProperties": false,
			"required":             []string{"blocks"},
			"properties":           map[string]any{"blocks": blocks},
		}); err == nil {
			compactBlocksSchema = string(b)
		}
		delete(secProps, "id")
		secItems["required"] = filterStrings(secItems["required"], "id")
		delete(props, "schemaVersion")
		delete(props, "instructions")
		delete(props, "sources")
		schema["required"] = []string{"title", "sections"}
		if b, err := json.Marshal(schema); err == nil {
			compactProjectSchema = string(b)
		} else {
			compactProjectSchema = string(projectSchema)
		}
	})
}

func filterStrings(raw any, drop string) []string {
	arr, ok := raw.([]any)
	if !ok {
		return nil
	}
	out := make([]string, 0, len(arr))
	for _, item := range arr {
		if s, ok := item.(string); ok && s != drop {
			out = append(out, s)
		}
	}
	return out
}

func compactGenerationSchema(includeRoot bool) string {
	initCompactSchemas()
	if includeRoot {
		return compactProjectSchema
	}
	return compactBlocksSchema
}

func normalizeCalloutKind(kind string) string {
	k := strings.ToLower(strings.TrimSpace(kind))
	switch k {
	case "tip", "mnemonic", "warning", "key":
		return k
	case "caution", "alert", "danger", "pitfall", "mistake", "trap", "avoid":
		return "warning"
	case "memory", "acronym", "trick":
		return "mnemonic"
	case "important", "takeaway", "core", "concept", "definition", "summary", "rule", "fact", "highlight":
		return "key"
	default:
		return "tip"
	}
}
func stripMarkdownFences(raw string) string {
	s := strings.TrimSpace(raw)
	if !strings.HasPrefix(s, "```") {
		return s
	}
	if nl := strings.IndexByte(s, '\n'); nl != -1 {
		s = s[nl+1:]
	} else {
		return s
	}
	s = strings.TrimSpace(s)
	if strings.HasSuffix(s, "```") {
		s = strings.TrimSpace(strings.TrimSuffix(s, "```"))
	}
	return s
}

var (
	mdBoldStarRe  = regexp.MustCompile(`\*\*([^*\n]+)\*\*`)
	mdBoldUnderRe = regexp.MustCompile(`__([^_\n]+)__`)
	mdCodeRe      = regexp.MustCompile("`([^`\\n]+)`")
	eqEscapedUSRe = regexp.MustCompile(`([A-Za-z0-9])\\_([A-Za-z0-9]+)`)
)

func stripInlineMarkdown(s string) string {
	if !strings.ContainsAny(s, "*_`") {
		return s
	}
	s = mdBoldStarRe.ReplaceAllString(s, "$1")
	s = mdBoldUnderRe.ReplaceAllString(s, "$1")
	s = mdCodeRe.ReplaceAllString(s, "$1")
	return s
}

func cleanEquationTeX(s string) string {
	if !strings.Contains(s, "\\_") {
		return s
	}
	s = eqEscapedUSRe.ReplaceAllString(s, `${1}_{\text{${2}}}`)
	return strings.ReplaceAll(s, `\_`, " ")
}

func extractBraceArg(s string, start int) (string, int, bool) {
	for start < len(s) && (s[start] == ' ' || s[start] == '\t' || s[start] == '\n' || s[start] == '\r') {
		start++
	}
	if start >= len(s) || s[start] != '{' {
		return "", start, false
	}
	depth := 0
	for i := start; i < len(s); i++ {
		switch s[i] {
		case '{':
			depth++
		case '}':
			depth--
			if depth == 0 {
				return s[start+1 : i], i + 1, true
			}
		}
	}
	return "", start, false
}

func stripNonEquationTeX(s string) string {
	if !strings.Contains(s, "\\") {
		return s
	}
	for {
		idx := strings.Index(s, "\\text{")
		if idx == -1 {
			break
		}
		inner, end, ok := extractBraceArg(s, idx+5)
		if !ok {
			break
		}
		s = s[:idx] + inner + s[end:]
	}
	for {
		idx := strings.Index(s, "\\hat{")
		if idx == -1 {
			break
		}
		inner, end, ok := extractBraceArg(s, idx+4)
		if !ok {
			break
		}
		s = s[:idx] + strings.TrimSpace(inner) + "_hat" + s[end:]
	}
	for {
		idx := strings.Index(s, "\\frac")
		if idx == -1 {
			break
		}
		num, pos, ok1 := extractBraceArg(s, idx+5)
		if !ok1 {
			break
		}
		den, end, ok2 := extractBraceArg(s, pos)
		if !ok2 {
			break
		}
		num = strings.TrimSpace(stripNonEquationTeX(num))
		den = strings.TrimSpace(stripNonEquationTeX(den))
		if strings.ContainsAny(num, "+-") {
			num = "(" + num + ")"
		}
		if strings.ContainsAny(den, "+-*/") {
			den = "(" + den + ")"
		}
		s = s[:idx] + num + " / " + den + s[end:]
	}
	replacer := strings.NewReplacer(
		"\\sum_{", "sum_{",
		"\\sum", "sum",
		"\\cdot", "*",
		"\\times", "x",
		"\\leq", "<=",
		"\\geq", ">=",
		"\\neq", "!=",
		"\\approx", "~=",
		"\\_", "_",
	)
	return stripInlineMarkdown(replacer.Replace(s))
}

func cleanNonEquationText(s string) string {
	return stripInlineMarkdown(stripNonEquationTeX(s))
}

func cleanStringSlice(raw any) {
	arr, ok := raw.([]any)
	if !ok {
		return
	}
	for i, item := range arr {
		if str, ok := item.(string); ok {
			arr[i] = cleanNonEquationText(str)
		}
	}
}

func normalizeAIBlock(block map[string]any) {
	if block == nil {
		return
	}
	t, _ := block["type"].(string)
	if w, _ := block["width"].(string); w != "column" && w != "full" {
		block["width"] = "column"
	}
	if t == "callout" {
		kind, _ := block["kind"].(string)
		block["kind"] = normalizeCalloutKind(kind)
	}
	if t == "equation" {
		if str, ok := block["text"].(string); ok {
			block["text"] = cleanEquationTeX(str)
		}
		return
	}
	for _, key := range []string{"text", "title"} {
		if str, ok := block[key].(string); ok {
			block[key] = cleanNonEquationText(str)
		}
	}
	switch t {
	case "list", "steps":
		cleanStringSlice(block["items"])
	case "table":
		cleanStringSlice(block["headers"])
		if headers, ok := block["headers"].([]any); ok && len(headers) >= 3 {
			block["width"] = "full"
		}
		if rows, ok := block["rows"].([]any); ok {
			for _, row := range rows {
				cleanStringSlice(row)
			}
		}
	case "diagram":
		block["width"] = "full"
		dir := strings.ToUpper(strings.TrimSpace(fmt.Sprint(block["direction"])))
		if dir != "RIGHT" && dir != "DOWN" {
			dir = "RIGHT"
		}
		block["direction"] = dir
		if nodes, ok := block["nodes"].([]any); ok {
			for _, item := range nodes {
				if n, ok := item.(map[string]any); ok {
					shape := strings.ToLower(strings.TrimSpace(fmt.Sprint(n["shape"])))
					if shape != "box" && shape != "ellipse" && shape != "diamond" {
						shape = "box"
					}
					n["shape"] = shape
				}
			}
		}
	case "chart":
		ck := strings.ToLower(strings.TrimSpace(fmt.Sprint(block["kind"])))
		if ck != "bar" && ck != "line" && ck != "scatter" && ck != "pie" {
			ck = "bar"
		}
		block["kind"] = ck
	}
}
func isValidID(s string) bool {
	if len(s) == 0 || len(s) > 80 {
		return false
	}
	for _, r := range s {
		if !((r >= 'A' && r <= 'Z') || (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') || r == '_' || r == '-') {
			return false
		}
	}
	return true
}
func sanitizeID(s, fallback string) string {
	var b strings.Builder
	for _, r := range s {
		if (r >= 'A' && r <= 'Z') || (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') || r == '_' || r == '-' {
			b.WriteRune(r)
			if b.Len() >= 80 {
				break
			}
		}
	}
	if b.Len() == 0 {
		return fallback
	}
	return b.String()
}
func normalizeAISectionBlocks(blocks []any) {
	for _, b := range blocks {
		if block, ok := b.(map[string]any); ok {
			normalizeAIBlock(block)
		}
	}
}
func normalizeAISections(sections []any) []any {
	out := make([]any, 0, len(sections))
	for i := 0; i < len(sections); {
		if sec, ok := sections[i].(map[string]any); ok {
			if blocks, ok := sec["blocks"].([]any); ok {
				normalizeAISectionBlocks(blocks)
			}
			out = append(out, sec)
			i++
			continue
		}
		if s1, ok := sections[i].(string); ok {
			if i+2 < len(sections) {
				if s2, ok2 := sections[i+1].(string); ok2 {
					if blocks, ok3 := sections[i+2].([]any); ok3 {
						fallbackID := fmt.Sprintf("section_%d", len(out)+1)
						id := fallbackID
						if isValidID(s1) {
							id = s1
						} else {
							id = sanitizeID(s1, fallbackID)
						}
						title := strings.TrimSpace(s2)
						if title == "" {
							title = strings.TrimSpace(s1)
						}
						if title == "" {
							title = fmt.Sprintf("Section %d", len(out)+1)
						}
						normalizeAISectionBlocks(blocks)
						out = append(out, map[string]any{"id": id, "title": title, "blocks": blocks})
						i += 3
						continue
					}
				}
			}
			if i+1 < len(sections) {
				if blocks, ok2 := sections[i+1].([]any); ok2 {
					fallbackID := fmt.Sprintf("section_%d", len(out)+1)
					title := strings.TrimSpace(s1)
					if title == "" {
						title = fmt.Sprintf("Section %d", len(out)+1)
					}
					normalizeAISectionBlocks(blocks)
					out = append(out, map[string]any{"id": sanitizeID(s1, fallbackID), "title": title, "blocks": blocks})
					i += 2
					continue
				}
			}
		}
		if blocks, ok := sections[i].([]any); ok && len(blocks) > 0 {
			normalizeAISectionBlocks(blocks)
			out = append(out, map[string]any{
				"id":     fmt.Sprintf("section_%d", len(out)+1),
				"title":  fmt.Sprintf("Section %d", len(out)+1),
				"blocks": blocks,
			})
			i++
			continue
		}
		out = append(out, sections[i])
		i++
	}
	return out
}
func nextUniqueID(used map[string]bool, prefix string, counter *int) string {
	for {
		*counter++
		candidate := fmt.Sprintf("%s_%d", prefix, *counter)
		if !used[candidate] {
			used[candidate] = true
			return candidate
		}
	}
}
func ensureDiagramIDs(block map[string]any) {
	if block["type"] != "diagram" {
		return
	}
	if nodes, ok := block["nodes"].([]any); ok {
		nodeUsed := map[string]bool{}
		nodeSeq := 0
		for _, item := range nodes {
			n, ok := item.(map[string]any)
			if !ok {
				continue
			}
			id, _ := n["id"].(string)
			if !isValidID(id) || nodeUsed[id] {
				n["id"] = nextUniqueID(nodeUsed, "n", &nodeSeq)
			} else {
				nodeUsed[id] = true
			}
		}
	}
	if edges, ok := block["edges"].([]any); ok {
		edgeUsed := map[string]bool{}
		edgeSeq := 0
		for _, item := range edges {
			e, ok := item.(map[string]any)
			if !ok {
				continue
			}
			id, _ := e["id"].(string)
			if !isValidID(id) || edgeUsed[id] {
				e["id"] = nextUniqueID(edgeUsed, "e", &edgeSeq)
			} else {
				edgeUsed[id] = true
			}
		}
	}
}
func ensureBlockID(block map[string]any, used map[string]bool, counter *int) {
	id, _ := block["id"].(string)
	if !isValidID(id) || used[id] {
		block["id"] = nextUniqueID(used, "blk", counter)
	} else {
		used[id] = true
	}
	ensureDiagramIDs(block)
}
func normalizeAIProject(raw []byte) []byte {
	cleaned := stripMarkdownFences(string(raw))
	var doc map[string]any
	if err := json.Unmarshal([]byte(cleaned), &doc); err != nil || doc == nil {
		return raw
	}
	sections, ok := doc["sections"].([]any)
	if !ok {
		return raw
	}
	if doc["schemaVersion"] == nil {
		doc["schemaVersion"] = 1
	}
	if doc["instructions"] == nil {
		doc["instructions"] = ""
	}
	if doc["sources"] == nil {
		doc["sources"] = []any{}
	}
	style, _ := doc["style"].(map[string]any)
	if style == nil {
		style = map[string]any{}
		doc["style"] = style
	}
	if style["fontSize"] == nil {
		style["fontSize"] = 17
	}
	if style["ink"] == nil {
		style["ink"] = "#183d80"
	}
	if style["highlight"] == nil {
		style["highlight"] = "#ffe69a"
	}
	if style["accent"] == nil {
		style["accent"] = "#bb447e"
	}
	normSections := normalizeAISections(sections)
	used := map[string]bool{}
	secSeq := 0
	blkSeq := 0
	for _, item := range normSections {
		sec, ok := item.(map[string]any)
		if !ok {
			continue
		}
		sid, _ := sec["id"].(string)
		if !isValidID(sid) || used[sid] {
			sec["id"] = nextUniqueID(used, "sec", &secSeq)
		} else {
			used[sid] = true
		}
		if blocks, ok := sec["blocks"].([]any); ok {
			for _, b := range blocks {
				if block, ok := b.(map[string]any); ok {
					ensureBlockID(block, used, &blkSeq)
				}
			}
		}
	}
	doc["sections"] = normSections
	out, err := json.Marshal(doc)
	if err != nil {
		return raw
	}
	return out
}
func (s *Service) generate(ctx context.Context, p Provider, key, topic, instructions string) (string, error) {
	contract := "Return only a JSON study-notes project matching this JSON Schema (you may omit id, style unless customized). No Markdown fences, and NO Markdown formatting (**, *, `) inside any text, title, or list item—use plain text only. Use LaTeX/TeX ONLY inside equation blocks (wrap multi-word labels in \\text{...} and use subscripts like R_{\\text{emp}} instead of \\_); NEVER put TeX commands like \\frac, \\sum, or \\hat{y} inside paragraph, list, steps, callout, or table text—write plain readable text there (e.g., y_hat, y_i, R_emp) or move the formula into its own equation block. Write deep, self-contained study notes for a student learning the material for the first time—NOT a brief revision sheet or outline. When the topic is a syllabus unit or lists multiple subtopics, give EVERY subtopic thorough, dedicated coverage across one or more full sections instead of summarizing the whole unit in a few bullets. For each major section, teach from first principles (what it is, why it matters, how it works step by step in full paragraphs) AND include at least one concrete worked example (with illustrative numbers or step-by-step scenario), named methods/algorithms, key formulas/equations (defining every variable), comparison tables, and common pitfalls. Use a rich variety of block types (paragraph, list, steps, callout, table, diagram, equation, chart where appropriate). Use plain ASCII punctuation (-, ->, <=, >=), short diagram node labels (1-4 words), and supported block types only. Only use diagrams for true sequential flows, pipelines, or branching hierarchies—never connect parallel categories with arrows. Each item in sections must be an object {\"title\": ..., \"blocks\": [...]}. For callout blocks, kind must be one of: tip, mnemonic, warning, key. Never emit HTML, SVG, code, or coordinates. Use \"column\" width for paragraphs, lists, steps, callouts, equations, charts, and compact 2-column tables; reserve \"full\" width only for wide tables (3+ columns) and diagrams. Do not add a redundant heading block when the section title already describes it. Keep each diagram to at most 7 nodes with short labels (use RIGHT for 3-5 step flows, DOWN for longer branching flows). Do not invent numerical facts; label illustrative data.\n" + compactGenerationSchema(true)
	result, err := s.completion(ctx, p, key, instructions+"\n\nRequired output contract (always applies):\n"+contract, topic)
	if err != nil {
		return "", err
	}
	normalized := normalizeAIProject([]byte(result))
	if err := validateProject(normalized); err != nil {
		return "", fmt.Errorf("Generated JSON failed validation; existing notes were preserved: %w", err)
	}
	var doc map[string]any
	_ = json.Unmarshal(normalized, &doc)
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
func (s *Service) GetVersion() string {
	return appVersion
}
func (s *Service) CheckForUpdate() (*UpdateInfo, error) {
	return CheckForUpdate(appVersion, nil)
}
func (s *Service) InstallUpdate(downloadURL, assetName string) error {
	u, err := url.Parse(strings.TrimSpace(downloadURL))
	if err != nil || u.Scheme != "https" || (!strings.HasSuffix(u.Hostname(), "github.com") && !strings.HasSuffix(u.Hostname(), "githubusercontent.com")) {
		return errors.New("Invalid update download URL")
	}
	return DownloadAndInstall(downloadURL, assetName, nil)
}
func (s *Service) RestartApp() error {
	return RestartApp()
}
func (s *Service) FinishExport(token string) string {
	s.mu.Lock()
	defer s.mu.Unlock()
	exp := s.exports[token]
	delete(s.exports, token)
	return exp.path
}

// completion is shared by full documents and block suggestions; it never retries.
func (s *Service) completion(ctx context.Context, p Provider, key, system, input string) (string, error) {
	url, err := endpoint(p.BaseURL)
	if err != nil {
		return "", err
	}
	if p.Model == "" {
		return "", errors.New("Configure your model in AI settings first")
	}
	payload := map[string]any{"model": p.Model, "stream": false, "messages": []map[string]string{
		{"role": "system", "content": system},
		{"role": "user", "content": input},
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
	return strings.TrimSpace(choice.Message.Content), nil
}
