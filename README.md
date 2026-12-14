# Soonotes

**Handwritten-style study notes on A4 landscape pages, rendered and exported locally on Windows.**

[![Go](https://img.shields.io/badge/Go-1.26-00ADD8?style=for-the-badge&logo=go&logoColor=white)](https://go.dev/)
[![Wails](https://img.shields.io/badge/Wails-v3-DF0000?style=for-the-badge&logo=go&logoColor=white)](https://v3.wails.io/)
[![Svelte](https://img.shields.io/badge/Svelte-5-FF3E00?style=for-the-badge&logo=svelte&logoColor=white)](https://svelte.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-7.0-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF?style=for-the-badge&logo=vite&logoColor=white)](https://vite.dev/)
[![Platform](https://img.shields.io/badge/Windows-x64-0078D4?style=for-the-badge&logo=windows11&logoColor=white)](https://developer.microsoft.com/en-us/microsoft-edge/webview2/)
[![License](https://img.shields.io/badge/License-Apache_2.0-blue?style=for-the-badge)](LICENSE)

Built with **Go**, **Wails v3**, **Svelte 5**, and **TypeScript**, Soonotes turns structured JSON or AI-generated outlines into clean, paginated A4 study sheets with diagrams, charts, tables, and TeX equations.

---

## Key Features

- **Focus Studio Workspace**: Windows 11 Fluent-inspired interface with collapsible Outline/Style sidebars, a wide A4 study desk with Fit/zoom controls, and a contextual live-editing **Block Editor**.
- **Live Editing & Undo Grouping**: Edits in the inspector or Page Style panel update the preview immediately with debounced Undo/Redo history (`Ctrl+Z` / `Ctrl+Y`).
- **4 Bundled Handwriting Fonts**: Switch between **Kalam**, **Patrick Hand**, **Architects Daughter**, and **Indie Flower**—embedded directly for offline preview and export.
- **Rich Academic Blocks**:
  - Text, headings, bulleted/numbered lists, worked steps, and callouts (`tip`, `mnemonic`, `warning`, `key`)
  - Automatically paginated tables with repeating headers
  - Node-edge diagrams (laid out via `elkjs`)
  - Bar, line, scatter, and pie charts
  - Display TeX equations (rendered via `mathjax-full`)
- **Multi-Format Local Export**:
  - **PDF document**: Selectable body text with vector visuals
  - **PNG pages**: High-resolution `3508 × 2480` (300 DPI equivalent) page images
  - **Image PDF**: Faithful rasterized PDF fallback
- **Bring Your Own AI or JSON**:
  - **Import JSON**: Paste or load `.soonotes.json` documents, inspect the shared schema, or copy the ready-to-use AI prompt + schema.
  - **OpenAI-Compatible Generation**: Configure any OpenAI-compatible Chat Completions endpoint (`baseURL`, `model`, optional JSON mode). Requests are cancellable and never trigger automatic paid retries.

---

## Quick Start

### Prerequisites

- **OS**: Windows 10/11 (x64) with [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/) (preinstalled on most Windows 11 systems)
- **Build tools**: Go `1.26.5+`, Node.js `24+`, npm

### Build & Run

```powershell
npm.cmd ci
go mod download
npm.cmd run desktop:build
.\build\bin\Soonotes.exe
```

To create a portable Windows `.zip` bundle (executable, `README.md`, example notebook, and third-party license notices) in `build\Soonotes-windows-x64.zip`:

```powershell
npm.cmd run package:windows
```

### Browser Development Preview

```powershell
npm.cmd run dev
```

> **Note:** The browser preview (`127.0.0.1`) supports rendering, live editing, JSON import/export, and file downloads. Native file dialogs, Windows Credential Manager, and direct AI requests require the desktop executable.

---

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+S` | Save project (`.soonotes.json`) |
| `Ctrl+Shift+S` | Save a copy |
| `Ctrl+Z` / `Ctrl+Y` | Undo / Redo (outside text inputs) |
| `Ctrl+=` / `Ctrl+-` / `Ctrl+0` | Zoom canvas in / out / reset to Fit (100%) |
| `Esc` | Close active dropdown or modal |

---

## Project Structure

```text
├── main.go                     # Wails v3 application & window configuration
├── service.go                  # Native dialogs, atomic saves, recovery, AI client, exports
├── storage.go                  # Atomic file writes & Windows Credential Manager integration
├── validation.go               # Go JSON Schema & semantic document validation
├── contract/
│   └── project.schema.json     # Shared JSON Schema contract (v1)
├── examples/
│   └── network.soonotes.json   # Sample study notebook
├── scripts/
│   ├── generate-schema.mjs     # Regenerates contract/project.schema.json
│   ├── licenses.mjs            # Collects Go/npm third-party license notices
│   ├── native-smoke.mjs        # Headless WebView2 + Go bridge smoke test
│   └── package.ps1             # Portable Windows release packager
├── src/
│   ├── App.svelte              # Root workspace state, undo/redo, recovery, shortcuts
│   ├── components/             # TopBar, Sidebar, Page, BlockEditor, Modals
│   ├── assets/fonts/           # Bundled OFL handwriting .ttf fonts
│   ├── bridge.ts               # Wails runtime IPC & browser fallbacks
│   ├── model.ts                # TypeScript types, Ajv validation, block defaults
│   ├── render.ts               # Measurement, ELK/MathJax/chart layout, A4 pagination
│   └── export.ts               # Embedded-font PNG rasterization & PDF generation
└── tests/                      # Vitest unit tests & Playwright E2E suite
```

---

## Data, Privacy & Security

- **Local-First**: All layout, SVG rendering, PNG rasterization, and PDF generation run locally on your device with zero telemetry, accounts, or cloud sync.
- **Credential Storage**: AI provider API keys are stored in **Windows Credential Manager** under the `Soonotes` service and never written into `.soonotes.json` project files.
- **App Data**: Provider settings (without keys), the unsaved-edits recovery file (`recovery.soonotes.json`), and the WebView2 profile are stored in `%APPDATA%\Soonotes`.
- **Safe Rendering**: Document text is escaped before SVG generation; imported JSON cannot inject scripts, external assets, or arbitrary HTML/SVG. Project and AI payloads are capped at 5 MB.

---

## Testing

```powershell
# Frontend unit tests (Vitest)
npm.cmd test

# Go backend & validation tests
go test -timeout 30s ./...

# End-to-end browser tests (Microsoft Edge via Playwright)
npm.cmd run test:e2e -- --reporter=line
```

For native WebView2 bridge smoke testing against a local mock provider:

```powershell
npm.cmd run build
go build -o build/bin/Soonotes-debug.exe .
node scripts/native-smoke.mjs
```

---

## License

Licensed under the **Apache License, Version 2.0** — see [LICENSE](LICENSE).

Bundled handwriting fonts (`Kalam`, `Patrick Hand`, `Architects Daughter`, and `Indie Flower`) are distributed under the SIL Open Font License — see [OFL.txt](src/assets/fonts/OFL.txt).
