# TODO

Deferred work for Symbol Explorer, from the initial triage. Ratings are
`value / effort`, both out of 5. Completed items are not listed here.

## Contract and extractors

- [ ] **Go extractor: module edge cases** — value 2 / effort 2
  `replace` directives, `go.work` multi-module roots, and cross-platform build
  tag matrices are not followed. Add when a real project needs them.

- [ ] **Renderer: extend the WebGL edge layer beyond Poly Blocks** — value 2 / effort 2
  Poly Blocks paints its edge layer with PixiJS/WebGL (~2 ms per update in the
  Tauri webview) and keeps full edge detail at ~60 fps during wheel, pan and
  drag at DPR 2. The Edges view and the other grouping modes still use
  Canvas2D with the gesture-time LOD fallback. Extending the Pixi layer to
  those modes would remove the LOD there; moving nodes and labels to the GPU
  as well would make the whole scene WebGL. Also consider code-splitting
  PixiJS (~167 kB gzip) if initial parse time becomes noticeable.

- [ ] **Tauri: release automation** — value 2 / effort 2
  Build installers per platform in CI, sign/notarize where needed, and add an
  update flow. Local `.deb` packaging works.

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

- [ ] **Decide the fate of force views** — value 2 / effort 1
  Poly Blocks is the default and settles quickly. Force views ("Blocks",
  "Circles", ...) keep the main thread 75–95% busy for ~12–14 s at 694 nodes.
  They are candidates for removal rather than optimization. No decision yet:
  do not spend time optimizing them.

- [ ] **Large-graph rendering (Poly Blocks)** — value 3 / effort 4
  Only revisit if Poly Blocks itself degrades at larger node counts (>1k
  nodes). Measured fine at 694 nodes / 9,940 edges; re-measure before changing
  anything.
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

## GitHub rename

- [ ] Update the Go module path in `go-extractor/go.mod:1`, `src-tauri/Cargo.toml:7` and `README.md:33`; update the `origin` remote.
