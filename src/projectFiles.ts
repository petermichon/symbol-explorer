// Which files and directories from a selected project should be parsed.
// Kept separate from the UI so the rules are testable.

// `node_modules` can appear at any depth; build outputs only at the project
// root (src/build and friends are legitimate source folders). Dot directories
// (.git, .next, .svelte-kit, ...) are always skipped.
export const IGNORED_DIRECTORIES = new Set(["node_modules"]);
export const ROOT_IGNORED_DIRECTORIES = new Set([
  "dist",
  "build",
  "out",
  "coverage",
  "vendor",
  "tmp",
]);

// `isRoot` is true for entries directly inside the selected project directory.
export function shouldSkipDirectory(name: string, isRoot: boolean): boolean {
  return (
    name.startsWith(".") ||
    IGNORED_DIRECTORIES.has(name) ||
    (isRoot && ROOT_IGNORED_DIRECTORIES.has(name))
  );
}

// Project-relative path version of shouldSkipDirectory, used for the
// webkitdirectory fallback where the tree arrives as a flat file list.
export function isIgnoredPath(path: string): boolean {
  const segments = path.split("/");
  if (
    segments.some(
      (segment) => segment.startsWith(".") || IGNORED_DIRECTORIES.has(segment),
    )
  ) {
    return true;
  }
  return ROOT_IGNORED_DIRECTORIES.has(segments[0]);
}

// TypeScript sources, minus declaration files (those come from dependencies
// and carry no runtime symbols).
export function isTypeScriptSource(name: string): boolean {
  return (
    (name.endsWith(".ts") || name.endsWith(".tsx")) && !name.endsWith(".d.ts")
  );
}

// Only root-level tsconfig files describe the selected project.
export function isRootTsConfig(path: string): boolean {
  return !path.includes("/") && /^tsconfig.*\.json$/.test(path);
}
