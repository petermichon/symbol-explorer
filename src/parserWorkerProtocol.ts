import type {
  ParsedData,
  PathAliasConfig,
  UnresolvedImport,
} from "./browserParser";

// Messages between the UI and the parsing worker. Type-only imports keep the
// TypeScript compiler out of the main bundle.
export interface ParseWorkerRequest {
  files: { path: string; content: string }[];
  configs: [string, string][];
}

export interface ParseWorkerResult {
  data: ParsedData;
  graph: { nodes: any[]; edges: any[] };
  aliases?: PathAliasConfig;
  unresolved: UnresolvedImport[];
}

export type ParseWorkerResponse =
  | ({ ok: true } & ParseWorkerResult)
  | { ok: false; error: string };
