import type { GraphDocument } from "./graphDocument";

export type IssueSeverity = "error" | "warning";

export interface GraphIssue {
  severity: IssueSeverity;
  code: string;
  message: string;
}

const KNOWN_EDGE_TYPES = new Set([
  "import",
  "wildcard",
  "type",
  "re-export",
  "intra-file",
  "intra-package",
  "dynamic",
]);

// Structural checks for an extracted graph. These catch the failure modes that
// silently break the viewer: duplicate node ids, edges pointing at missing
// nodes/modules, duplicate edges and unknown edge types.
export function auditGraph(document: GraphDocument): GraphIssue[] {
  const issues: GraphIssue[] = [];
  const nodeIds = new Set<string>();
  const modulePaths = new Set<string>();

  if (document.parsed) {
    for (const module of [
      ...document.parsed.modules,
      ...document.parsed.scripts,
    ]) {
      if (modulePaths.has(module.path)) {
        issues.push({
          severity: "error",
          code: "duplicate-module",
          message: `Duplicate module path: ${module.path}`,
        });
      }
      modulePaths.add(module.path);
    }
  }

  for (const node of document.nodes) {
    if (nodeIds.has(node.id)) {
      issues.push({
        severity: "error",
        code: "duplicate-node",
        message: `Duplicate node id: ${node.id}`,
      });
    }
    nodeIds.add(node.id);

    if (!node.data?.label) {
      issues.push({
        severity: "error",
        code: "missing-label",
        message: `Node has no label: ${node.id}`,
      });
    }
    if (!node.data?.file) {
      issues.push({
        severity: "error",
        code: "missing-file",
        message: `Node has no file: ${node.id}`,
      });
    }
  }

  const seenEdges = new Set<string>();
  for (const edge of document.edges) {
    if (edge.moduleSource) {
      // Module-level sources are file paths, not symbol nodes. Only check
      // against the source model when we have one.
      if (
        document.parsed &&
        !modulePaths.has(edge.source) &&
        !nodeIds.has(edge.source)
      ) {
        issues.push({
          severity: "error",
          code: "missing-edge-source",
          message: `Edge source is not a module or node: ${edge.source} (${edge.id ?? "no id"})`,
        });
      }
    } else if (!nodeIds.has(edge.source)) {
      issues.push({
        severity: "error",
        code: "missing-edge-source",
        message: `Edge source is not a node: ${edge.source} (${edge.id ?? "no id"})`,
      });
    }

    if (!nodeIds.has(edge.target)) {
      issues.push({
        severity: "error",
        code: "missing-edge-target",
        message: `Edge target is not a node: ${edge.target} (${edge.id ?? "no id"})`,
      });
    }

    if (!KNOWN_EDGE_TYPES.has(edge.type)) {
      issues.push({
        severity: "warning",
        code: "unknown-edge-type",
        message: `Unknown edge type: ${edge.type} (${edge.id ?? "no id"})`,
      });
    }

    if (edge.source === edge.target) {
      issues.push({
        severity: "warning",
        code: "self-loop",
        message: `Self-loop edge: ${edge.source} (${edge.id ?? "no id"})`,
      });
    }

    const key = `${edge.source}\0${edge.target}\0${edge.type}`;
    if (seenEdges.has(key)) {
      issues.push({
        severity: "warning",
        code: "duplicate-edge",
        message: `Duplicate edge: ${edge.source} -> ${edge.target} (${edge.type})`,
      });
    }
    seenEdges.add(key);
  }

  return issues;
}
