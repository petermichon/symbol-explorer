// Per-project UI state (hidden paths/symbols, expanded tree nodes).
// Stored under scoped localStorage keys so switching projects cannot leak
// hide/expand state into an unrelated graph.

export interface ProjectUiState {
  hiddenPaths: Set<string>;
  hiddenSymbols: Set<string>;
  expandedModules: Set<string>;
}

export type UiStateName = keyof ProjectUiState;

const LEGACY_KEYS: Record<UiStateName, string> = {
  hiddenPaths: "hiddenPaths",
  hiddenSymbols: "hiddenSymbols",
  expandedModules: "expandedModules",
};

export function uiStateKeyForDirectory(id: string): string {
  return `dir:${id}`;
}

export function uiStateKeyForGraphJson(root: string): string {
  return `json:${root || "untitled"}`;
}

function scopedKey(name: UiStateName, key: string): string {
  return `ui:${name}:${key}`;
}

function readSet(name: UiStateName, key: string): Set<string> {
  // Fall back to the old unscoped keys for existing sessions.
  let raw = localStorage.getItem(scopedKey(name, key));
  if (raw === null && key === "default") {
    raw = localStorage.getItem(LEGACY_KEYS[name]);
  }
  if (!raw) return new Set();

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((value): value is string => typeof value === "string"));
  } catch {
    return new Set();
  }
}

export function loadProjectUiState(key: string): ProjectUiState {
  return {
    hiddenPaths: readSet("hiddenPaths", key),
    hiddenSymbols: readSet("hiddenSymbols", key),
    expandedModules: readSet("expandedModules", key),
  };
}

export function saveProjectUiState(
  name: UiStateName,
  key: string,
  values: Set<string>,
): void {
  localStorage.setItem(scopedKey(name, key), JSON.stringify([...values]));
}
