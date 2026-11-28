// Validate a graph JSON document produced by any extractor.
//
//   npm run audit -- graph.json
//
// Exits non-zero when structural errors are found.

import fs from "node:fs";
import { parseGraphDocument } from "../src/graphDocument";
import { auditGraph } from "../src/graphAudit";

const file = process.argv[2];
if (!file) {
  console.error("Usage: npm run audit -- <graph.json>");
  process.exit(1);
}

try {
  const document = parseGraphDocument(fs.readFileSync(file, "utf8"));
  const issues = auditGraph(document);
  const errors = issues.filter((issue) => issue.severity === "error");
  const warnings = issues.length - errors.length;

  console.log(
    `${file}: schema v${document.schemaVersion}, ${document.nodes.length} nodes, ${document.edges.length} edges`,
  );
  if (issues.length === 0) {
    console.log("integrity: ok");
  } else {
    console.log(`integrity: ${errors.length} errors, ${warnings} warnings`);
    for (const issue of issues.slice(0, 40)) {
      console.log(`  ${issue.severity}: ${issue.message}`);
    }
    if (issues.length > 40) {
      console.log(`  ... ${issues.length - 40} more`);
    }
  }

  if (errors.length > 0) process.exitCode = 1;
} catch (error) {
  console.error(`Invalid graph document: ${(error as Error).message}`);
  process.exit(1);
}
