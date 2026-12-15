package main

import (
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/santhosh-tekuri/jsonschema/v6"
	"sync"
)

//go:embed contract/project.schema.json
var projectSchema []byte
var schemaOnce sync.Once
var compiledSchema *jsonschema.Schema
var schemaError error

func validateProject(raw []byte) error {
	if len(raw) > maxProject {
		return errors.New("Project exceeds the 5 MB limit")
	}
	schemaOnce.Do(func() {
		var schema any
		if schemaError = json.Unmarshal(projectSchema, &schema); schemaError != nil {
			return
		}
		c := jsonschema.NewCompiler()
		if schemaError = c.AddResource("https://soonotes.local/project.schema.json", schema); schemaError != nil {
			return
		}
		compiledSchema, schemaError = c.Compile("https://soonotes.local/project.schema.json")
	})
	if schemaError != nil {
		return schemaError
	}
	var data any
	if err := json.Unmarshal(raw, &data); err != nil {
		return errors.New("Invalid JSON: provide one project object without Markdown fences")
	}
	if err := compiledSchema.Validate(data); err != nil {
		return fmt.Errorf("Project does not match schema version 1: %w", err)
	}
	root := data.(map[string]any)
	ids := map[string]bool{}
	unique := func(id string) error {
		if ids[id] {
			return fmt.Errorf("Duplicate section/block ID: %s", id)
		}
		ids[id] = true
		return nil
	}
	sources := map[string]map[float64]bool{}
	if values, ok := root["sources"].([]any); ok {
		for _, value := range values {
			source := value.(map[string]any)
			id := source["id"].(string)
			if err := unique(id); err != nil {
				return err
			}
			pages := map[float64]bool{}
			for _, value := range source["pages"].([]any) {
				page := value.(map[string]any)["number"].(float64)
				if pages[page] {
					return errors.New("Duplicate source page")
				}
				pages[page] = true
			}
			sources[id] = pages
		}
	}
	for _, item := range root["sections"].([]any) {
		s := item.(map[string]any)
		if err := unique(s["id"].(string)); err != nil {
			return err
		}
		for _, value := range s["blocks"].([]any) {
			b := value.(map[string]any)
			id := b["id"].(string)
			if err := unique(id); err != nil {
				return err
			}
			if notes, ok := b["annotations"].([]any); ok {
				for _, value := range notes {
					if err := unique(value.(map[string]any)["id"].(string)); err != nil {
						return err
					}
				}
			}
			if refs, ok := b["sourceRefs"].([]any); ok {
				for _, value := range refs {
					ref := value.(map[string]any)
					for _, page := range ref["pages"].([]any) {
						if !sources[ref["sourceId"].(string)][page.(float64)] {
							return errors.New("Missing source page")
						}
					}
				}
			}
			switch b["type"] {
			case "table":
				for _, r := range b["rows"].([]any) {
					if len(r.([]any)) != len(b["headers"].([]any)) {
						return fmt.Errorf("%s: table rows must match header count", id)
					}
				}
			case "diagram":
				nodes := map[string]bool{}
				edges := map[string]bool{}
				for _, n := range b["nodes"].([]any) {
					nid := n.(map[string]any)["id"].(string)
					if nodes[nid] {
						return fmt.Errorf("%s: duplicate diagram node", id)
					}
					nodes[nid] = true
				}
				for _, e := range b["edges"].([]any) {
					edge := e.(map[string]any)
					eid := edge["id"].(string)
					if edges[eid] || !nodes[edge["source"].(string)] || !nodes[edge["target"].(string)] {
						return fmt.Errorf("%s: duplicate edge or missing connector node", id)
					}
					edges[eid] = true
				}
			case "chart":
				if b["kind"] == "pie" {
					sum := 0.0
					for _, p := range b["points"].([]any) {
						y := p.(map[string]any)["y"].(float64)
						if y < 0 {
							return fmt.Errorf("%s: negative pie value", id)
						}
						sum += y
					}
					if sum == 0 {
						return fmt.Errorf("%s: pie values must total more than zero", id)
					}
				}
			}
		}
	}
	return nil
}
