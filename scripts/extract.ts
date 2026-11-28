// Extract a Symbol Explorer graph document from a TypeScript project on disk.
//
//   npm run extract -- ../hardvoxel/web -o hardvoxel-web.json
//
// The output is the schema-versioned JSON consumed by the viewer; it can be
// loaded with "Load Graph JSON" or served as a static file (e.g. through
// devhost) for native/Tauri shells later.

import fs from "node:fs";
import path from "node:path";
import {
  parseFilesMinimal,
  buildGraphFromMinimal,
  findUnresolvedImports,
} from "../src/browserParser";
import { findPathAliases } from "../src/projectConfig";
import {
  shouldSkipDirectory,
  isTypeScriptSource,
  isRootTsConfig,
} from "../src/projectFiles";
import { createGraphDocument } from "../src/graphDocument";
import { auditGraph } from "../src/graphAudit";

interface SourceFile {
  path: string;
  content: string;
}

function usage(): void {
  console.error(
    "Usage: npm run extract -- <project-dir> [-o output.json]\n" +
      "\n" +
      "  <project-dir>   Directory to scan (its tsconfig.json is used for aliases)\n" +
      "  -o, --out       Output file (default: graph.json)",
  );
}

const args = process.argv.slice(2);
const positional: string[] = [];
let out = "graph.json";

for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === "-h" || arg === "--help") {
    usage();
    process.exit(0);
  } else if (arg === "-o" || arg === "--out") {
    const value = args[++i];
    if (!value) {
      usage();
      process.exit(1);
    }
    out = value;
  } else {
    positional.push(arg);
  }
}

const dirArg = positional[0];
if (!dirArg) {
  usage();
  process.exit(1);
}

const root = path.resolve(dirArg);
let stat: fs.Stats;
try {
  stat = fs.statSync(root);
} catch {
  console.error(`Not found: ${root}`);
  process.exit(1);
}
if (!stat.isDirectory()) {
  console.error(`Not a directory: ${root}`);
  process.exit(1);
}

const files: SourceFile[] = [];
const configs = new Map<string, string>();
let unreadable = 0;

function walk(dir: string, isRoot: boolean): void {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    unreadable++;
    console.warn(`Skipping unreadable directory ${dir}: ${(error as Error).message}`);
    return;
  }

  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(root, full);
    if (entry.isDirectory()) {
      if (shouldSkipDirectory(entry.name, isRoot)) continue;
      walk(full, false);
      continue;
    }

    try {
      if (isRootTsConfig(rel)) {
        configs.set(rel, fs.readFileSync(full, "utf8"));
      } else if (isTypeScriptSource(entry.name)) {
        files.push({ path: rel, content: fs.readFileSync(full, "utf8") });
      }
    } catch (error) {
      unreadable++;
      console.warn(`Skipping unreadable file ${rel}: ${(error as Error).message}`);
    }
  }
}

const startedAt = performance.now();
walk(root, true);

const aliases = findPathAliases(configs);
const parsed = parseFilesMinimal(files, { aliases });
const graph = buildGraphFromMinimal(parsed, { aliases });
const unresolved = findUnresolvedImports(parsed);
const document = createGraphDocument({
  root: path.basename(root),
  parsed,
  nodes: graph.nodes,
  edges: graph.edges,
  unresolved,
});

const outPath = path.resolve(process.cwd(), out);
fs.writeFileSync(outPath, JSON.stringify(document, null, 2) + "\n");

const elapsed = Math.round(performance.now() - startedAt);
console.log(
  `Extracted ${files.length} files in ${elapsed} ms` +
    (unreadable > 0 ? ` (${unreadable} unreadable)` : ""),
);
console.log(`  ${document.nodes.length} nodes, ${document.edges.length} edges`);
if (unresolved.length > 0) {
  console.log(`  ${unresolved.length} unresolved imports`);
}
console.log(
  `  aliases: ${aliases ? JSON.stringify(aliases) : "none"}`,
);

const issues = auditGraph(document);
const errors = issues.filter((issue) => issue.severity === "error");
const warnings = issues.length - errors.length;
if (issues.length === 0) {
  console.log("  integrity: ok");
} else {
  console.log(`  integrity: ${errors.length} errors, ${warnings} warnings`);
  for (const issue of issues.slice(0, 20)) {
    console.log(`    ${issue.severity}: ${issue.message}`);
  }
  if (issues.length > 20) {
    console.log(`    ... ${issues.length - 20} more`);
  }
}

console.log(`Wrote ${outPath} (schema v${document.schemaVersion})`);
if (errors.length > 0) {
  process.exitCode = 1;
}
