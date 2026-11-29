# Symbol Explorer

Visualizes symbol-level access coverage of **TypeScript and Go codebases** as an interactive graph.

## Concept

This tool visualizes **symbol access coverage**.

It answers: "Given this symbol, what other symbols are in scope at its location?"

This is different from traditional dependency graphs that show file structure or actual usage.

### What it checks

- **Intra-file edges**: All top-level symbols in the same file can access each other (bidirectional edges)
- **Inter-file edges**: Symbols in importing files can only access exported symbols from imported files
- **Re-exports**: Routed through their defining modules (barrels) so edges point at real symbol locations
- **Type-only imports**: Rendered as dashed edges (erased at runtime)

### What it's useful for

- Understanding the dependency surface of a symbol
- Identifying which imported modules expose what to a given file
- Seeing the full context of what's available within a file's scope

## Usage

```bash
npm install
npm run dev
```

Or run it through [devhost](https://github.com/petermichon/devhost) on a stable origin:

```bash
npm run dev:host
# http://symbol-explorer.localhost:7357
```

`dev:host` binds `127.0.0.1:5230` with `--strictPort`; `~/git/devhost/proxy.json`
routes `symbol-explorer.localhost` there.

Then open the app and **select a project directory** (uses the browser File System Access API, so a Chromium-based browser is required). The graph is built from the TypeScript (`.ts`/`.tsx`) files in that directory.

Pick the package root — the directory containing the `tsconfig.json` you want to use. Its `paths`/`baseUrl` aliases are read once when the project loads.

## Graph JSON

The viewer is a pure consumer of a versioned graph document (`schemaVersion: 1`).
Extract one from the command line, without a browser:

```bash
npm run extract -- ../hardvoxel/web -o hardvoxel-web.json
```

The output contains the source model (for the sidebar), symbol nodes, and edges.
The same ignore rules and `tsconfig` aliases as the app apply. Extraction also
runs structural checks (duplicate node IDs, dangling edge endpoints, duplicate
edges) and exits non-zero if it finds errors. In the UI, **Load Graph JSON**
opens such a file and **Export Graph JSON** writes one.

This is the contract future extractors (Go, Rust) and shells (Tauri) will share;
see [`docs/graph-schema.md`](docs/graph-schema.md) for the field-by-field spec
and `TODO.md` for the planned work.

## Go extractor

`go-extractor/` emits the same schema for Go modules, using only the standard
library (no `go/packages` or network access):

```bash
cd go-extractor
go run . ~/git/hardvoxel -o ../hardvoxel-go.json
cd ..
npm run audit -- hardvoxel-go.json
```

Then load `hardvoxel-go.json` with **Load Graph JSON**.

Semantics: one node per package-level func/type/var/const; imports are
file-scoped like TypeScript; symbols in the same package get `intra-package`
edges across files; `_test.go` symbols stay in the graph but are never import
targets. Build constraints for the host platform are honored. `replace`
directives and `go.work` roots are not followed.

## Desktop (Tauri)

The same viewer runs natively with a real directory picker:

```bash
npm run tauri:dev
npm run tauri:build
```

**Open Project** works like the web picker but without the File System Access
API:

- a TypeScript project is read natively and still parsed by the bundled TS
  compiler in the webview
- a directory with a `go.mod` is sent to the bundled `go-extractor` sidecar,
  and the resulting graph JSON is loaded
- the project is watched natively (500 ms debounce); edits reload the graph
- Go graphs are cached on disk, keyed by a fingerprint of the Go inputs

`npm run build:sidecar` compiles the Go extractor into `src-tauri/binaries/`;
`tauri dev`/`tauri build` run it automatically. Prerequisites are Rust, Go, and
the Tauri Linux dependencies (WebKitGTK 4.1, GTK 3, libsoup 3). The Linux folder
picker is the native GTK chooser.

Build an installable package with:

```bash
npm run tauri:build:deb        # Debian/Ubuntu
npm run tauri:build:appimage   # portable, works on Fedora without rpm-build
npm run tauri:build:rpm        # Fedora/RHEL (requires rpm-build)
```

Artifacts land in `src-tauri/target/release/bundle/`. They embed the frontend
and include the `go-extractor` sidecar. On Fedora the AppImage is the easiest
option; the `.deb` is for Debian-based systems.

## Development

```bash
npm test          # parser, graph-document and layout tests
npm run build     # required before the UI tests
npm run test:e2e  # Playwright smoke tests against the production build
npm run tauri:dev # native shell (builds the Go sidecar first)
```

CI (`.github/workflows/ci.yml`) runs all three on every push and pull request.

## Features

- Loads a local project directory and parses it with the TypeScript compiler
- Native Tauri shell: native Open Project, Go extractor sidecar, no Chromium dependency
- Desktop file watching and a Go graph cache
- Skips `node_modules`, dot directories, root build output, and `.d.ts` files so real projects open quickly
- Parses in a Web Worker; the 3.4 MB TypeScript compiler loads only when a project is opened
- Resolves `tsconfig.json` `paths` / `baseUrl` aliases (`@/*`, `$lib/*`, …)
- Versioned graph JSON: extract from the CLI, export from the UI, reload without a directory
- Go extractor (`go-extractor/`) emits the same document, stdlib only
- Unresolved imports panel for specifiers that point at no source file
- Multiple graph views: force simulation, circles, boxes, polygon/poly-block layouts, oriented rectangles, and parametric curve modes
- WebGL (PixiJS) edge rendering for Poly Blocks, with a Canvas2D fallback
- Module and symbol tree sidebar with expand/collapse and hide/show
- Edge-category filters (imports, type-only, re-exports, dynamic, same-file, same-package)
- Symbol search that reveals hidden nodes and centers the graph on a match
- Re-export routing through barrel modules; empty modules shown as draggable blocks
- Drag nodes, zoom, and pan; color-coded by folder/module
- Type-only imports shown as dashed edges
- Persists directory handles (IndexedDB) and layout/UI state (localStorage)
