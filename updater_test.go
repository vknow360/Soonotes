package main

import (
	"archive/zip"
	"os"
	"path/filepath"
	"testing"
)

func TestCompareVersions(t *testing.T) {
	cases := []struct {
		cur, lat string
		want     bool
	}{
		{"0.1.0", "0.1.1", true},
		{"v0.1.0", "v0.2.0", true},
		{"0.1.0", "1.0.0", true},
		{"0.1.0", "0.1.0", false},
		{"0.2.0", "0.1.9", false},
	}
	for _, tc := range cases {
		if got := CompareVersions(tc.cur, tc.lat); got != tc.want {
			t.Errorf("CompareVersions(%q, %q) = %v, want %v", tc.cur, tc.lat, got, tc.want)
		}
	}
}

func TestFindAsset(t *testing.T) {
	rel := &GitHubRelease{
		TagName: "v0.2.0",
		Assets: []GitHubAsset{
			{Name: "notes.txt", DownloadURL: "https://example.com/notes.txt"},
			{Name: "Soonotes-windows.zip", DownloadURL: "https://example.com/zip"},
			{Name: "Soonotes.exe", DownloadURL: "https://example.com/exe"},
		},
	}
	asset, err := FindAsset(rel)
	if err != nil {
		t.Fatal(err)
	}
	if asset.Name != "Soonotes.exe" {
		t.Fatalf("expected Soonotes.exe, got %s", asset.Name)
	}

	relZip := &GitHubRelease{
		TagName: "v0.2.0",
		Assets: []GitHubAsset{
			{Name: "Soonotes-v0.2.0.zip", DownloadURL: "https://example.com/zip"},
		},
	}
	asset, err = FindAsset(relZip)
	if err != nil || asset.Name != "Soonotes-v0.2.0.zip" {
		t.Fatalf("expected zip fallback, got %v, %v", asset, err)
	}
}

func TestExtractExecutableFromZip(t *testing.T) {
	zipPath := filepath.Join(t.TempDir(), "Soonotes.zip")
	f, err := os.Create(zipPath)
	if err != nil {
		t.Fatal(err)
	}
	zw := zip.NewWriter(f)
	w, err := zw.Create("nested/Soonotes.exe")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := w.Write([]byte("MZ-stub")); err != nil {
		t.Fatal(err)
	}
	zw.Close()
	f.Close()

	extracted, err := extractExecutableFromZip(zipPath)
	if err != nil {
		t.Fatal(err)
	}
	defer os.Remove(extracted)
	got, err := os.ReadFile(extracted)
	if err != nil || string(got) != "MZ-stub" {
		t.Fatalf("unexpected extracted content: %q, %v", string(got), err)
	}
}
