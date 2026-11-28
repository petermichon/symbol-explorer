import type {
  ParsedData,
  Symbol,
  UnresolvedImport,
} from "./browserParser";

// Stable, versioned interchange format between extractors and the viewer.
// An extractor (TypeScript today, Go/Rust later) writes this; the viewer only
// reads it. Bump schemaVersion on breaking changes.
export const GRAPH_SCHEMA_VERSION = 1;

export interface GraphDiagnostics {
  // Imports that resolved to a project path but no source file exists.
  unresolvedImports: UnresolvedImport[];
}

export interface GraphDocument {
  schemaVersion: typeof GRAPH_SCHEMA_VERSION;
  // Display name of the scanned project (usually the root folder name).
  root: string;
  generatedAt: string;
  language: string;
  // Source model used by the sidebar. TypeScript-specific for now; extractors
  // for other languages can omit it and the viewer falls back to a graph-only
  // render.
  parsed?: ParsedData;
  nodes: GraphNode[];
  edges: GraphEdge[];
  diagnostics?: GraphDiagnostics;
}

export interface GraphNode {
  id: string;
  position?: { x: number; y: number };
  type?: string;
  data: {
    label: string;
    file: string;
    folder: string;
    symbolType?: string;
    isExport?: boolean;
    isDefaultExport?: boolean;
    hasUnknownDynamicImport?: boolean;
    [key: string]: unknown;
  };
}

export interface GraphEdge {
  id?: string;
  source: string;
  target: string;
  type: string;
  label?: string;
  [key: string]: unknown;
}

// D3 mutates nodes and edges in place (x/y/index, source/target as objects).
// Strip that runtime state so an export is stable and reloadable.
function sanitizeNode(node: any): GraphNode {
  return {
    id: node.id,
    position: node.position ?? { x: 0, y: 0 },
    type: node.type ?? "endpoint",
    data: node.data,
  };
}

function sanitizeEdge(edge: any): GraphEdge {
  const { index: _index, ...rest } = edge;
  return {
    ...rest,
    source: typeof edge.source === "object" ? edge.source.id : edge.source,
    target: typeof edge.target === "object" ? edge.target.id : edge.target,
  } as GraphEdge;
}

export function createGraphDocument(args: {
  root: string;
  parsed?: ParsedData;
  nodes: any[];
  edges: any[];
  language?: string;
  unresolved?: UnresolvedImport[];
}): GraphDocument {
  return {
    schemaVersion: GRAPH_SCHEMA_VERSION,
    root: args.root,
    generatedAt: new Date().toISOString(),
    language: args.language ?? "typescript",
    parsed: args.parsed,
    nodes: args.nodes.map(sanitizeNode),
    edges: args.edges.map(sanitizeEdge),
    ...(args.unresolved
      ? { diagnostics: { unresolvedImports: args.unresolved } }
      : {}),
  };
}

// Parse and validate a graph document. Throws a user-facing Error on bad input.
export function parseGraphDocument(text: string): GraphDocument {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("File is not valid JSON");
  }

  if (!raw || typeof raw !== "object") {
    throw new Error("Graph document must be a JSON object");
  }

  const doc = raw as Partial<GraphDocument>;

  if (doc.schemaVersion !== GRAPH_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported graph schema ${JSON.stringify(doc.schemaVersion)} (expected ${GRAPH_SCHEMA_VERSION})`,
    );
  }
  if (!Array.isArray(doc.nodes) || !Array.isArray(doc.edges)) {
    throw new Error("Graph document must contain nodes and edges arrays");
  }
  for (const node of doc.nodes) {
    if (!node || typeof node.id !== "string" || !node.data) {
      throw new Error("Graph node is missing id or data");
    }
  }
  for (const edge of doc.edges) {
    if (!edge || typeof edge.source !== "string" || typeof edge.target !== "string") {
      throw new Error("Graph edge is missing source or target");
    }
  }

  const diagnostics =
    doc.diagnostics && Array.isArray(doc.diagnostics.unresolvedImports)
      ? { unresolvedImports: doc.diagnostics.unresolvedImports }
      : undefined;

  return {
    schemaVersion: GRAPH_SCHEMA_VERSION,
    root: typeof doc.root === "string" ? doc.root : "",
    generatedAt: typeof doc.generatedAt === "string" ? doc.generatedAt : "",
    language: typeof doc.language === "string" ? doc.language : "typescript",
    parsed: doc.parsed,
    nodes: doc.nodes,
    edges: doc.edges,
    ...(diagnostics ? { diagnostics } : {}),
  };
}

// Build the sidebar's source model from nodes alone, for extractors that do
// not emit a language-specific `parsed` model. Files without symbols are
// recovered from module-level edge sources.
export function parsedDataFromNodes(
  nodes: GraphNode[],
  edges: GraphEdge[] = [],
): ParsedData {
  const files = new Map<string, Symbol[]>();

  const ensureFile = (path: string): Symbol[] => {
    let symbols = files.get(path);
    if (!symbols) {
      symbols = [];
      files.set(path, symbols);
    }
    return symbols;
  };

  for (const node of nodes) {
    const file = node.data?.file;
    if (!file) continue;

    const folder = node.data.folder || "";
    const path = folder ? `${folder}/${file}` : file;
    const symbolType = (node.data.symbolType ?? "variable") as Symbol["type"];

    ensureFile(path).push({
      id: node.id,
      name: node.data.label,
      type: symbolType,
      isExport: node.data.isExport === true,
      isDefaultExport: node.data.isDefaultExport === true,
      hasUnknownDynamicImport: node.data.hasUnknownDynamicImport === true,
    });
  }

  // Module-level edges use the file path as their source; that is the only
  // way to know about symbol-less files without a parsed model.
  for (const edge of edges) {
    if (edge.moduleSource === true && typeof edge.source === "string") {
      ensureFile(edge.source);
    }
  }

  const modules = [...files.entries()].map(([path, symbols]) => ({
    id: path,
    name: path.split("/").pop() ?? path,
    path,
    symbols,
  }));

  return { modules, scripts: [], imports: [] };
}
