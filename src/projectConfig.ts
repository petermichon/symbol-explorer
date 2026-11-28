import * as ts from "typescript";
import type { PathAliasConfig } from "./browserParser";

// Collapse "." / ".." segments into a root-relative POSIX path.
function normalize(p: string): string {
  const out: string[] = [];
  for (const part of p.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      out.pop();
    } else {
      out.push(part);
    }
  }
  return out.join("/");
}

function configDir(configPath: string): string {
  return configPath.split("/").slice(0, -1).join("/");
}

interface ParsedConfig {
  options: Record<string, any>;
  extends?: unknown;
}

function readConfig(
  configPath: string,
  configs: Map<string, string>,
): ParsedConfig | undefined {
  const text = configs.get(configPath);
  if (text === undefined) return undefined;

  // parseConfigFileTextToJson tolerates comments and trailing commas (JSONC).
  const parsed = ts.parseConfigFileTextToJson(configPath, text);
  if (!parsed.config || typeof parsed.config !== "object") return undefined;

  return {
    options: (parsed.config.compilerOptions ?? {}) as Record<string, any>,
    extends: parsed.config.extends,
  };
}

function sanitizePaths(paths: unknown): Record<string, string[]> | undefined {
  if (!paths || typeof paths !== "object") return undefined;

  const result: Record<string, string[]> = {};
  for (const [key, value] of Object.entries(paths)) {
    if (!Array.isArray(value)) continue;
    result[key] = value.filter((entry): entry is string => typeof entry === "string");
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

// Resolve `extends` to another config file we already loaded. Package-based
// extends (e.g. "@tsconfig/node20") are not supported because those files are
// outside the selected project.
function resolveExtends(
  configPath: string,
  specifier: unknown,
  configs: Map<string, string>,
): string | undefined {
  if (typeof specifier !== "string" || !specifier.startsWith(".")) {
    return undefined;
  }

  const dir = configDir(configPath);
  const base = normalize(dir ? `${dir}/${specifier}` : specifier);
  const candidates = base.endsWith(".json")
    ? [base]
    : [`${base}.json`, `${base}/tsconfig.json`];

  return candidates.find((candidate) => configs.has(candidate));
}

function resolveConfig(
  configPath: string,
  configs: Map<string, string>,
  seen: Set<string>,
): PathAliasConfig | undefined {
  if (!configPath || seen.has(configPath)) return undefined;
  seen.add(configPath);

  const config = readConfig(configPath, configs);
  if (!config) return undefined;

  const inheritedPath = resolveExtends(configPath, config.extends, configs);
  const inherited = inheritedPath
    ? resolveConfig(inheritedPath, configs, seen)
    : undefined;

  const paths = sanitizePaths(config.options.paths) ?? inherited?.paths;
  const hasOwnBaseUrl = typeof config.options.baseUrl === "string";
  if (!paths && !hasOwnBaseUrl) return inherited;

  const dir = configDir(configPath);
  const baseUrl = hasOwnBaseUrl
    ? normalize(dir ? `${dir}/${config.options.baseUrl}` : config.options.baseUrl)
    : inherited?.baseUrl ?? dir;

  return { baseUrl, paths: paths ?? {} };
}

// Find the first root-level tsconfig that defines `paths` or `baseUrl`.
// `configs` maps project-relative paths ("tsconfig.json") to file contents.
export function findPathAliases(
  configs: Map<string, string>,
): PathAliasConfig | undefined {
  const preferred = [
    "tsconfig.json",
    "tsconfig.app.json",
    "tsconfig.base.json",
    "tsconfig.paths.json",
  ];

  const ordered = [
    ...preferred.filter((path) => configs.has(path)),
    ...[...configs.keys()]
      .filter((path) => !preferred.includes(path))
      .sort(),
  ];

  for (const configPath of ordered) {
    const aliases = resolveConfig(configPath, configs, new Set());
    if (aliases) return aliases;
  }
  return undefined;
}
