# TODO

Deferred work for Symbol Explorer, from the initial triage. Ratings are
`value / effort`, both out of 5. Completed items are not listed here.

## Contract and extractors

- [ ] **Go extractor** — value 4 / effort 3
  Emit the same `schemaVersion: 1` document from `golang.org/x/tools/go/packages`
  (packages = scope, package symbols = nodes, imports = edges). Can be a sidecar
  binary; do not reimplement Go's type system in Rust. Start after the TS
  extractor has been exercised on a few real repos.

- [ ] **Tauri shell** — value 2 / effort 5
  Native directory access, file watching, caching, offline distribution. Keep
  the React/D3 UI. Only worth it once the JSON contract has real users.

- [ ] **File watching** — value 4 / effort 3
  Auto-refresh on change. Belongs in the Tauri/backend layer; the browser
  cannot watch a picked directory.

- [ ] **Graph cache** — value 3 / effort 2
  Persist parsed graphs (IndexedDB in the browser, disk in Tauri) so reopening
  a project does not re-parse everything.

## Parsing and ingestion

- [ ] **`rootDirs` support** — value 2 / effort 2
  Resolve generated virtual trees, e.g. React Router's `./+types/root` in
  `unrom/web` (13 currently unresolved imports). Requires mapping a specifier
  to a directory outside the normal source tree.

- [ ] **JavaScript support (`.js`/`.jsx`/`.mjs`/`.cjs`)** — value 2 / effort 2
  Extend `isSourceFile` and module resolution (extension probing). Low value
  for the current projects; `devhost` is a single file with only `node:*`
  imports, so it would still produce one node and no edges.

- [ ] **`.gitignore` support** — value 2 / effort 1
  Today only built-in ignores apply. Reading the project's `.gitignore` would
  handle custom output dirs.

- [ ] **Nested/monorepo tsconfig discovery** — value 2 / effort 2
  Only the root `tsconfig*.json` is read. A selected workspace root with
  packages in subdirectories would need per-file config resolution.

## Viewer

- [ ] **Large-graph rendering** — value 3 / effort 4
  Edge budget, level-of-detail, culling. `unrom/server` is already ~700 nodes
  and ~10k edges; the current canvas draws everything.

- [ ] **Scope hidden/expanded state per project** — value 2 / effort 1
  `hiddenPaths`, `hiddenSymbols` and `expandedModules` live in global
  localStorage keys, so switching projects can hide same-named paths. Key them
  by project id. (Found while smoke-testing the layout refactor.)
## Explicitly not doing

- **Rust parser (`oxc`/`swc`) as a replacement for the TS parser.** The TS
  compiler already does the hard parts (module resolution, re-exports,
  type-only imports). Revisit only if packaging or performance demands it, and
  differential-test against the current output first.
- **Full Rust/`egui` UI rewrite.** Would lose the D3 layouts for no functional
  gain. Tauri around the existing UI is the intended native path.
- **Reimplementing Go's type system in Rust.** Use `go list` / `gopls` / the Go
  extractor.
- **Go extractor before the TS JSON contract.** Reordered: prove the schema
  with the TS extractor first.
