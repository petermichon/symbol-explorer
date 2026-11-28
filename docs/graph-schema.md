# Graph JSON schema (v1)

The viewer, the CLI extractor and future shells all share one document format.
This file is the contract: an extractor only needs to emit this, and a consumer
only needs to read it.

## Envelope

| field | type | required | description |
|---|---|---|---|
| `schemaVersion` | `1` | yes | Bumped only on breaking changes. Consumers reject unknown versions. |
| `root` | string | yes | Display name of the scanned project (usually the root folder name). |
| `generatedAt` | ISO string | yes | Informational. |
| `language` | string | yes | `"typescript"` today; `"go"`, `"rust"`, … later. |
| `nodes` | `GraphNode[]` | yes | One node per top-level symbol. |
| `edges` | `GraphEdge[]` | yes | Directed access/import relations. |
| `parsed` | object | no | Language-specific source model for the sidebar. See below. |
| `diagnostics` | object | no | Non-fatal findings. |

Paths are POSIX-style and relative to the project root.

## Nodes

```json
{
  "id": "src/app.ts.run",
  "position": { "x": 0, "y": 0 },
  "type": "endpoint",
  "data": {
    "label": "run",
    "file": "app.ts",
    "folder": "src",
    "symbolType": "function",
    "isExport": true,
    "isDefaultExport": false,
    "hasUnknownDynamicImport": false
  }
}
```

| field | required | description |
|---|---|---|
| `id` | yes | Unique. Recommended convention: `<file>.<symbolName>`. |
| `position` | no | Initial layout hint; the viewer lays nodes out at runtime. |
| `type` | no | `"endpoint"` today. |
| `data.label` | yes | Symbol name shown in the graph and search. |
| `data.file` | yes | File name (last path segment). |
| `data.folder` | yes | Folder path, `""` for the project root. |
| `data.symbolType` | no | `function`, `class`, `variable`, `interface`, `type`, `enum`. Defaults to `variable`. |
| `data.isExport` | no | Whether the symbol is exported. Defaults to `false`. |
| `data.isDefaultExport` | no | Whether it is the default export. |
| `data.hasUnknownDynamicImport` | no | Symbol contains a non-literal dynamic import. |

Node ids must be unique. The CLI audit rejects duplicates.

## Edges

```json
{
  "id": "e-src/app.ts.run-src/lib/helper.ts.helper",
  "source": "src/app.ts.run",
  "target": "src/lib/helper.ts.helper",
  "type": "import",
  "label": "import"
}
```

| field | required | description |
|---|---|---|
| `id` | no | Stable id, for deduplication and hover state. |
| `source` | yes | A node id, or a file path when `moduleSource` is true. |
| `target` | yes | A node id. |
| `type` | yes | `import`, `wildcard`, `type`, `re-export`, `intra-file`, `intra-package`, `dynamic`. |
| `label` | no | Human label used by the UI (`"default import"`, `"type-only import"`, …). |
| `moduleSource` | no | `true` when `source` is a symbol-less file (barrel/empty module) rather than a symbol node. |
| `defaultImport` | no | Edge came from a default import. |
| `via` | string[] | Ordered intermediate barrel modules the edge routes through. |
| `sourceSymbolType` | no | `"function"` for function-scoped dynamic imports. |

Semantics:

- `intra-file` edges are bidirectional between top-level symbols in the same file.
- `intra-package` edges connect top-level symbols across files in the same language package (Go); the viewer treats them like file-level edges.
- `type` edges are erased at runtime and rendered dashed.
- `dynamic` edges are attributed to the containing function when known.
- Every non-`moduleSource` source and every target must exist in `nodes`.

## Language notes

### Go

- One node per package-level `func`, `type`, `var` and `const`; methods are not
  package-level identifiers and are omitted.
- IDs are `<dir>/<file>.go.<Name>`.
- Imports are file-scoped, exactly like TypeScript: every symbol declared in a
  file can reach the exported symbols of that file's imports.
- Package scope spans files: symbols in the same package get `intra-file` edges
  within a file and `intra-package` edges across files.
- `_test.go` symbols are part of the package graph but are never import targets;
  `main` packages are never import targets.
- `_ "pkg"` side-effect imports produce no edges, and `"C"` cgo imports are
  ignored.
- `parsed` is omitted; the viewer synthesizes the sidebar from nodes.
- Build constraints are honored for the host platform. `replace` directives and
  `go.work` multi-module roots are not followed.

## `parsed` (optional)

TypeScript extractors include the full source model so the sidebar can show
export flags, scripts vs modules and empty files:

```json
{
  "modules": [{ "id": "src/app.ts", "name": "app.ts", "path": "src/app.ts", "symbols": [] }],
  "scripts": [],
  "imports": []
}
```

Other extractors may omit it. The viewer then **synthesizes** a sidebar model
from the nodes, grouping by `data.folder`/`data.file`. Symbol-less files are
recovered from edges with `moduleSource: true`, whose `source` is the file path.

If `parsed` is present, it is authoritative for the sidebar.

## `diagnostics`

```json
{
  "diagnostics": {
    "unresolvedImports": [
      { "source": "src/app.ts", "specifier": "./missing", "target": "src/missing.ts" }
    ]
  }
}
```

Advisory only; shown in the sidebar's "Unresolved imports" panel.

## Validation

`npm run extract` runs a structural audit before writing and exits non-zero on
errors:

- duplicate node or module ids
- edge sources/targets that are not nodes (or modules for `moduleSource`)
- duplicate edges
- self-loops (warning)
- unknown edge types (warning)

## Versioning

- Additive optional fields do not bump `schemaVersion`.
- Removing/renaming a required field, changing an id convention or changing
  edge semantics does.
- Consumers must reject unknown `schemaVersion` values with a clear error.
