<div align="center">

<img src="src/assets/icon.png" width="88" alt="Soonotes icon" />

# Soonotes
### Handwritten-Style Study Notes on Crisp A4 Landscape Pages
**A local-first Windows desktop studio built with Go, Wails v3, Svelte 5, and JavaScript with JSDoc**

[![Go Version](https://img.shields.io/badge/Go-1.26%2B-00ADD8?style=flat&logo=go)](https://go.dev/)
[![Wails v3](https://img.shields.io/badge/Framework-Wails%20v3-DF1A29?style=flat)](https://v3.wails.io/)
[![Svelte 5](https://img.shields.io/badge/UI-Svelte%205-FF3E00?style=flat&logo=svelte&logoColor=white)](https://svelte.dev/)
[![JavaScript](https://img.shields.io/badge/JavaScript-JSDoc-F7DF1E?style=flat&logo=javascript&logoColor=black)](https://jsdoc.app/)
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%20%7C%2011-0078D6?style=flat&logo=windows)](https://developer.microsoft.com/en-us/microsoft-edge/webview2/)
[![License: Apache 2.0](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](LICENSE)

</div>

---

## 📖 Overview

**Soonotes** is a lightweight, offline-capable Windows desktop app that turns pasted notes, lecture PDF text, structured JSON, or AI-generated outlines into clean, handwritten-style A4 landscape study sheets.

Instead of wrestling with page breaks, diagram alignment, or math formatting in a word processor, Soonotes automatically lays out text, lists, worked steps, callouts, repeating-header tables, node-edge diagrams, charts, and TeX equations onto crisp A4 pages—ready to preview live and export as selectable-text PDFs or 300-DPI-equivalent PNGs.

---

## Studying with Soonotes

- **Import → Paste notes** formats ordinary text or Markdown locally, preserving your words. Preview and edit blocks before adding a section or starting a new project.
- **Import → PDF** reads selectable text locally. Choose up to 50 pages, correct extracted text, and import it with filename/page references. Scans, image extraction and password-protected PDFs are unsupported. PDF files are limited to 25 MB.
- **Explain simply** and **Add an example** work on the selected block using your configured AI provider. Review and edit suggestions before adding them. Changed targets require a fresh suggestion.
- **Organize with AI** is optional in the import dialog. Imported content is sent only when you request AI processing. AI actions require the Windows app and are limited to 50,000 characters including study instructions.
- **My notes** attaches personal notes and open/resolved doubts to a block. The outline lists open doubts. Annotations are saved and recovered with the project, and move with their block.
- **Export → Include personal notes and doubts** prints annotations when checked; it is off by default. Source references remain visible and identify the supplied material.
- Imported source text is stored in the project; the original PDF is not required after import. Projects remain limited to 5 MB.

The project is unreleased: the current schema stays at version 1, with no migration support for earlier development files.

## ✨ Key Capabilities

- **Focus Studio Workspace**: Windows 11 Fluent-inspired UI with collapsible Outline/Style sidebars, a wide A4 study desk with Fit/zoom controls, and a contextual **Block Editor** that opens when a block is selected.
- **Live Editing & Smart Undo**: Edits update the A4 preview immediately with debounced Undo/Redo grouping (`Ctrl+Z` / `Ctrl+Y`).
- **4 Bundled Handwriting Fonts**: Switch between **Kalam**, **Patrick Hand**, **Architects Daughter**, and **Indie Flower**—embedded locally for both preview and export. The choice is saved with the project and included in Undo/Redo.
- **Tolerant Block Editing**: Incomplete fields stay as drafts while you switch blocks. Inline validation identifies what needs fixing; saving and exporting resume after you correct or discard drafts. Unfinished drafts are session-only; recovery keeps the last valid content.
- **Rich Academic Blocks**:
  - Paragraphs, headings, bulleted/numbered lists, worked steps, and callouts (`tip`, `mnemonic`, `warning`, `key`)
  - Auto-paginated tables with repeating headers across pages
  - Node-edge diagrams laid out automatically via `elkjs`
  - Bar, line, scatter, and pie charts
  - Display TeX equations typeset via `mathjax-full`
- **Multi-Format Local Export**:
  - **PDF document**: Selectable body text with vector visuals
  - **PNG pages**: High-resolution `3508 × 2480` page images
  - **Image PDF**: Faithful rasterized PDF fallback
- **Bring Your Own AI or JSON**:
  - **Import JSON**: Paste or load `.soonotes.json` documents, view the shared schema, or copy the AI prompt + schema in one click.
  - **OpenAI-Compatible Generation**: Connect any OpenAI-compatible Chat Completions endpoint (`baseURL`, `model`, optional JSON mode). Requests are cancellable with zero automatic paid retries.

---

## 🔄 Document & Export Pipeline

```mermaid
flowchart LR
    A["💡 Topic / AI Prompt<br/>or .soonotes.json"] --> B["✅ Schema Validation<br/>(Go + Ajv)"]
    B --> C["📐 Layout & Pagination<br/>(ELK + MathJax + Columns)"]
    C --> D["📄 Live A4 SVG Preview<br/>(Focus Studio)"]
    D --> E["📤 Local Export<br/>(Vector PDF / 300 DPI PNG)"]

    style A fill:#0284c7,color:#fff
    style B fill:#059669,color:#fff
    style C fill:#7c3aed,color:#fff
    style D fill:#0067c0,color:#fff
    style E fill:#16a34a,color:#fff
```

---

## ⌨️ Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+S` | Save project (`.soonotes.json`) |
| `Ctrl+Shift+S` | Save a copy |
| `Ctrl+Z` / `Ctrl+Y` | Undo / Redo (outside text inputs) |
| `Ctrl+=` / `Ctrl+-` / `Ctrl+0` | Zoom canvas in / out / reset to Fit (`100%`) |
| `Esc` | Close active dropdown or modal |

---

## 🛠️ Building from Source

`npm run check` validates JavaScript syntax and compiles Svelte components without running tests. Production builds include this check. JSDoc documents the project contract, component props, and renderer/export APIs; `jsconfig.json` enables editor diagnostics. No TypeScript compiler or Svelte checker dependency is required.

### Prerequisites
- **OS**: Windows 10 or 11 (x64) with [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/) (preinstalled on most Windows 11 systems)
- **Go**: `1.26.5+` ([go.dev](https://go.dev/))
- **Node.js**: `24+` with `npm`

### Build & Run Desktop App

```powershell
npm.cmd ci
go mod download
npm.cmd run desktop:build
.\build\bin\Soonotes.exe
```

To package a portable Windows `.zip` release (`Soonotes.exe`, `README.md`, example notebook, and third-party notices) at `build\Soonotes-windows-x64.zip`:

```powershell
npm.cmd run package:windows
```

### Browser Development Preview

```powershell
npm.cmd run dev
```

> [!NOTE]
> The browser preview (`127.0.0.1`) supports rendering, live editing, JSON import/export, and file downloads. Native file dialogs, Windows Credential Manager, and direct AI requests require the desktop executable (`Soonotes.exe`).

---

## 📁 Project Structure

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
│   ├── bridge.js               # Wails runtime IPC & browser fallbacks
│   ├── model.js                # JSDoc types, Ajv validation, block defaults
│   ├── render.js               # Measurement, ELK/MathJax/chart layout, A4 pagination
│   └── export.js               # Embedded-font PNG rasterization & PDF generation
└── tests/                      # Vitest unit tests & Playwright E2E suite
```

---

## 🔒 Data, Privacy & Security

- **Local-First**: All layout, SVG rendering, PNG rasterization, and PDF generation run locally on your device—no accounts, telemetry, or cloud sync.
- **Credential Storage**: AI provider API keys are stored in **Windows Credential Manager** under the `Soonotes` service and are never written into `.soonotes.json` files.
- **App Data**: Provider settings (without keys), unsaved-edits recovery (`recovery.soonotes.json`), and the WebView2 profile live in `%APPDATA%\Soonotes`.
- **Safe Rendering**: Document text is escaped before SVG generation; imported JSON cannot inject scripts, external assets, or arbitrary HTML/SVG. Project and AI payloads are capped at 5 MB.

---

## 🧪 Testing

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

## ⚖️ License

- **License**: Released under the [Apache License 2.0](LICENSE).
- **Bundled Fonts**: `Kalam`, `Patrick Hand`, `Architects Daughter`, and `Indie Flower` are distributed under the SIL Open Font License ([OFL.txt](src/assets/fonts/OFL.txt)).
