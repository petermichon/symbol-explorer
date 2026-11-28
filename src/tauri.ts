// Native shell bridge. The web build never calls these; every entry point is
// guarded by isTauri() and lazily imports the Tauri packages.

export interface NativeFile {
  path: string;
  content: string;
}

export interface NativeProject {
  kind: "go" | "typescript" | "unknown";
  files: NativeFile[];
  configs: NativeFile[];
  graph?: string | null;
}

export function isTauri(): boolean {
  return (
    typeof window !== "undefined" &&
    ("__TAURI_INTERNALS__" in window || "__TAURI__" in window)
  );
}

export async function pickNativeDirectory(): Promise<string | null> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<string | null>("pick_directory");
}

export async function loadNativeProject(root: string): Promise<NativeProject> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<NativeProject>("load_project", { root });
}
