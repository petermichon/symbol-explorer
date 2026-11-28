// Which edge categories are drawn/simulated. Kept pure so it can be tested
// without the UI.

export const EDGE_CATEGORIES = [
  "imports",
  "type",
  "re-export",
  "dynamic",
  "intra-file",
  "intra-package",
] as const;

export type EdgeCategory = (typeof EDGE_CATEGORIES)[number];
export type EdgeFilters = Record<EdgeCategory, boolean>;

export const EDGE_CATEGORY_LABELS: Record<EdgeCategory, string> = {
  imports: "Imports",
  type: "Type-only",
  "re-export": "Re-exports",
  dynamic: "Dynamic",
  "intra-file": "Same-file",
  "intra-package": "Same-package",
};

export const DEFAULT_EDGE_FILTERS: EdgeFilters = Object.fromEntries(
  EDGE_CATEGORIES.map((category) => [category, true]),
) as EdgeFilters;

const TYPE_TO_CATEGORY: Record<string, EdgeCategory> = {
  import: "imports",
  wildcard: "imports",
  type: "type",
  "re-export": "re-export",
  dynamic: "dynamic",
  "intra-file": "intra-file",
  "intra-package": "intra-package",
};

export function edgeCategory(type: string): EdgeCategory | undefined {
  return TYPE_TO_CATEGORY[type];
}

// Unknown types are kept: a newer extractor should not have its edges silently
// hidden by an older viewer.
export function filterEdgesByCategory<T extends { type: string }>(
  edges: T[],
  filters: EdgeFilters,
): T[] {
  return edges.filter((edge) => {
    const category = edgeCategory(edge.type);
    return !category || filters[category];
  });
}

export function parseEdgeFilters(raw: string | null): EdgeFilters {
  if (!raw) return { ...DEFAULT_EDGE_FILTERS };

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return { ...DEFAULT_EDGE_FILTERS };

    const filters = { ...DEFAULT_EDGE_FILTERS };
    for (const category of EDGE_CATEGORIES) {
      const value = (parsed as Record<string, unknown>)[category];
      if (typeof value === "boolean") filters[category] = value;
    }
    return filters;
  } catch {
    return { ...DEFAULT_EDGE_FILTERS };
  }
}
