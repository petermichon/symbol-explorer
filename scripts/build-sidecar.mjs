// Build the Go extractor as a Tauri sidecar with the host target triple in its
// name, e.g. src-tauri/binaries/go-extractor-x86_64-unknown-linux-gnu.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const rustVersion = execFileSync("rustc", ["-vV"], { encoding: "utf8" });
const host = rustVersion.match(/^host: (.+)$/m)?.[1]?.trim();
if (!host) {
  throw new Error("Could not determine the Rust host target triple");
}

const targets = {
  "x86_64-unknown-linux-gnu": ["linux", "amd64"],
  "aarch64-unknown-linux-gnu": ["linux", "arm64"],
  "x86_64-apple-darwin": ["darwin", "amd64"],
  "aarch64-apple-darwin": ["darwin", "arm64"],
  "x86_64-pc-windows-msvc": ["windows", "amd64"],
  "aarch64-pc-windows-msvc": ["windows", "arm64"],
};

const target = targets[host];
if (!target) {
  throw new Error(`Unsupported host target for the Go sidecar: ${host}`);
}

const [goos, goarch] = target;
const suffix = goos === "windows" ? ".exe" : "";
const outDir = path.join(repo, "src-tauri", "binaries");
const outFile = path.join(outDir, `go-extractor-${host}${suffix}`);

fs.mkdirSync(outDir, { recursive: true });
execFileSync("go", ["build", "-trimpath", "-o", outFile, "."], {
  cwd: path.join(repo, "go-extractor"),
  stdio: "inherit",
  env: { ...process.env, GOOS: goos, GOARCH: goarch, CGO_ENABLED: "0" },
});

console.log(`Built sidecar ${path.relative(repo, outFile)}`);
