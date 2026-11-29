use notify::{RecursiveMode, Watcher};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::mpsc::{self, RecvTimeoutError};
use std::time::{Duration, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_shell::ShellExt;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FileEntry {
    path: String,
    content: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Project {
    kind: String,
    files: Vec<FileEntry>,
    configs: Vec<FileEntry>,
    graph: Option<String>,
}

// Mirrors src/projectFiles.ts for TypeScript: dependency and dot directories
// are skipped everywhere, while root build outputs are skipped only at the
// project root. A nested `src/build/` is real source.
const ALWAYS_IGNORED_DIRS: &[&str] = &["node_modules"];
const ROOT_IGNORED_DIRS: &[&str] = &["dist", "build", "out", "coverage", "vendor", "tmp"];

// Go packages may legitimately be named `build`, but `testdata` is ignored by
// the Go toolchain itself.
const GO_IGNORED_DIRS: &[&str] = &[
    "node_modules",
    "dist",
    "build",
    "out",
    "coverage",
    "vendor",
    "tmp",
    "testdata",
];

const CACHE_VERSION: &str = "go-cache-v1";

#[derive(Clone, Copy)]
enum ProjectKind {
    TypeScript,
    Go,
}

impl ProjectKind {
    fn as_str(self) -> &'static str {
        match self {
            ProjectKind::TypeScript => "typescript",
            ProjectKind::Go => "go",
        }
    }
}

#[derive(Default)]
struct WatchState(Mutex<Option<notify::RecommendedWatcher>>);

fn keep_entry(entry: &ignore::DirEntry, kind: ProjectKind) -> bool {
    if entry.depth() == 0 {
        return true;
    }
    let name = entry.file_name().to_string_lossy();
    if name.starts_with('.') || ALWAYS_IGNORED_DIRS.contains(&name.as_ref()) {
        return false;
    }
    match kind {
        ProjectKind::TypeScript => {
            !(entry.depth() == 1 && ROOT_IGNORED_DIRS.contains(&name.as_ref()))
        }
        ProjectKind::Go => !GO_IGNORED_DIRS.contains(&name.as_ref()),
    }
}

fn is_relevant_file(name: &str, kind: ProjectKind) -> bool {
    match kind {
        ProjectKind::Go => name.ends_with(".go") || name == "go.mod" || name == "go.sum",
        ProjectKind::TypeScript => {
            ((name.ends_with(".ts") || name.ends_with(".tsx")) && !name.ends_with(".d.ts"))
                || (name.starts_with("tsconfig") && name.ends_with(".json"))
        }
    }
}

fn read_typescript_project(root: &Path) -> Result<(Vec<FileEntry>, Vec<FileEntry>), String> {
    let mut files = Vec::new();
    let mut configs = Vec::new();

    let mut builder = ignore::WalkBuilder::new(root);
    builder
        .hidden(true)
        .git_ignore(true)
        .git_global(false)
        .git_exclude(true)
        .follow_links(false)
        .filter_entry(|entry| keep_entry(entry, ProjectKind::TypeScript));

    for entry in builder.build().flatten() {
        if !entry.file_type().map(|t| t.is_file()).unwrap_or(false) {
            continue;
        }

        let path = entry.path();
        let name = entry.file_name().to_string_lossy();
        let rel = match path.strip_prefix(root) {
            Ok(rel) => rel.to_string_lossy().replace('\\', "/"),
            Err(_) => continue,
        };

        let is_config =
            !rel.contains('/') && name.starts_with("tsconfig") && name.ends_with(".json");
        let is_source =
            (name.ends_with(".ts") || name.ends_with(".tsx")) && !name.ends_with(".d.ts");
        if !is_config && !is_source {
            continue;
        }

        let content = match std::fs::read_to_string(path) {
            Ok(content) => content,
            Err(error) => {
                eprintln!("skipping {rel}: {error}");
                continue;
            }
        };
        let entry = FileEntry { path: rel, content };
        if is_config {
            configs.push(entry);
        } else {
            files.push(entry);
        }
    }

    files.sort_by(|a, b| a.path.cmp(&b.path));
    configs.sort_by(|a, b| a.path.cmp(&b.path));
    Ok((files, configs))
}

fn hex(bytes: impl AsRef<[u8]>) -> String {
    bytes
        .as_ref()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

fn go_fingerprint(root: &Path) -> Result<String, String> {
    let mut entries: Vec<(String, u64, u128)> = Vec::new();

    let mut builder = ignore::WalkBuilder::new(root);
    builder
        .hidden(true)
        .git_ignore(true)
        .git_global(false)
        .git_exclude(true)
        .filter_entry(|entry| keep_entry(entry, ProjectKind::Go));

    for entry in builder.build().flatten() {
        if !entry.file_type().map(|t| t.is_file()).unwrap_or(false) {
            continue;
        }
        let name = entry.file_name().to_string_lossy();
        if !(name.ends_with(".go") || name == "go.mod" || name == "go.sum") {
            continue;
        }
        let metadata = match entry.metadata() {
            Ok(metadata) => metadata,
            Err(_) => continue,
        };
        let rel = entry
            .path()
            .strip_prefix(root)
            .unwrap_or(entry.path())
            .to_string_lossy()
            .replace('\\', "/");
        let modified = metadata
            .modified()
            .ok()
            .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
            .map(|duration| duration.as_nanos())
            .unwrap_or(0);
        entries.push((rel, metadata.len(), modified));
    }

    entries.sort_by(|a, b| a.0.cmp(&b.0));

    let mut hasher = Sha256::new();
    hasher.update(CACHE_VERSION.as_bytes());
    hasher.update(b"\0");
    for (rel, size, modified) in entries {
        hasher.update(rel.as_bytes());
        hasher.update(b"\0");
        hasher.update(size.to_le_bytes());
        hasher.update(modified.to_le_bytes());
    }
    Ok(hex(hasher.finalize()))
}

fn cache_paths(app: &AppHandle, root: &Path) -> Option<(PathBuf, PathBuf)> {
    let dir = app.path().app_cache_dir().ok()?.join("graph-cache");
    std::fs::create_dir_all(&dir).ok()?;

    let mut hasher = Sha256::new();
    hasher.update(b"root\0");
    hasher.update(root.to_string_lossy().as_bytes());
    let key = hex(hasher.finalize());

    Some((
        dir.join(format!("{key}.json")),
        dir.join(format!("{key}.fingerprint")),
    ))
}

fn read_cached_graph(app: &AppHandle, root: &Path, fingerprint: &str) -> Option<String> {
    let (json_path, fingerprint_path) = cache_paths(app, root)?;
    let stored = std::fs::read_to_string(fingerprint_path).ok()?;
    if stored.trim() != fingerprint {
        return None;
    }
    std::fs::read_to_string(json_path).ok()
}

fn write_cached_graph(app: &AppHandle, root: &Path, fingerprint: &str, graph: &str) {
    let Some((json_path, fingerprint_path)) = cache_paths(app, root) else {
        return;
    };
    if let Err(error) = std::fs::write(&json_path, graph) {
        eprintln!("could not write graph cache: {error}");
        return;
    }
    if let Err(error) = std::fs::write(&fingerprint_path, fingerprint) {
        eprintln!("could not write fingerprint: {error}");
    }
}

async fn extract_go(app: &AppHandle, root: &Path) -> Result<String, String> {
    let output = app
        .shell()
        .sidecar("go-extractor")
        .map_err(|error| format!("Could not create the Go extractor sidecar: {error}"))?
        .args([root.to_string_lossy().as_ref(), "-o", "-"])
        .output()
        .await
        .map_err(|error| format!("Could not run the Go extractor: {error}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("Go extractor failed: {}", stderr.trim()));
    }

    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

async fn load_go_graph(app: &AppHandle, root: &Path) -> Result<String, String> {
    let fingerprint = go_fingerprint(root)?;
    if let Some(cached) = read_cached_graph(app, root, &fingerprint) {
        return Ok(cached);
    }

    let graph = extract_go(app, root).await?;
    write_cached_graph(app, root, &fingerprint, &graph);
    Ok(graph)
}

fn watch_directories(root: &Path, kind: ProjectKind) -> Vec<PathBuf> {
    let mut dirs = BTreeSet::new();
    dirs.insert(root.to_path_buf());

    let mut builder = ignore::WalkBuilder::new(root);
    builder
        .hidden(true)
        .git_ignore(true)
        .git_global(false)
        .git_exclude(true)
        .filter_entry(move |entry| keep_entry(entry, kind));

    for entry in builder.build().flatten() {
        if !entry.file_type().map(|t| t.is_file()).unwrap_or(false) {
            continue;
        }
        let name = entry.file_name().to_string_lossy();
        if !is_relevant_file(&name, kind) {
            continue;
        }
        if let Some(parent) = entry.path().parent() {
            dirs.insert(parent.to_path_buf());
        }
    }

    dirs.into_iter().collect()
}

fn start_watching(app: &AppHandle, root: &Path, kind: ProjectKind) -> Result<(), String> {
    let dirs = watch_directories(root, kind);
    let (tx, rx) = mpsc::channel();

    let mut watcher = notify::recommended_watcher(move |result| {
        let _ = tx.send(result);
    })
    .map_err(|error| format!("Could not create a file watcher: {error}"))?;

    for dir in &dirs {
        watcher
            .watch(dir, RecursiveMode::NonRecursive)
            .map_err(|error| format!("Could not watch {}: {error}", dir.display()))?;
    }

    let app_handle = app.clone();
    let root_string = root.to_string_lossy().to_string();
    std::thread::spawn(move || {
        let mut pending = false;
        loop {
            match rx.recv_timeout(Duration::from_millis(500)) {
                Ok(Ok(event)) => {
                    if event.paths.iter().any(|path| {
                        path.file_name()
                            .map(|name| is_relevant_file(&name.to_string_lossy(), kind))
                            .unwrap_or(false)
                    }) {
                        pending = true;
                    }
                }
                Ok(Err(_)) => {}
                Err(RecvTimeoutError::Timeout) => {
                    if pending {
                        pending = false;
                        let _ = app_handle.emit("project-changed", root_string.clone());
                    }
                }
                Err(RecvTimeoutError::Disconnected) => break,
            }
        }
    });

    let state = app.state::<WatchState>();
    if let Ok(mut guard) = state.0.lock() {
        *guard = Some(watcher);
    }
    Ok(())
}

#[tauri::command]
fn stop_watching(app: AppHandle) {
    let state = app.state::<WatchState>();
    if let Ok(mut guard) = state.0.lock() {
        *guard = None;
    }
}

#[tauri::command]
async fn pick_directory() -> Option<String> {
    rfd::AsyncFileDialog::new()
        .set_title("Open project")
        .pick_folder()
        .await
        .map(|handle| handle.path().to_string_lossy().into_owned())
}

#[tauri::command]
async fn load_project(app: AppHandle, root: String) -> Result<Project, String> {
    let root_path = PathBuf::from(&root);
    if !root_path.is_dir() {
        return Err(format!("Not a directory: {root}"));
    }

    if root_path.join("go.mod").is_file() {
        let graph = load_go_graph(&app, &root_path).await?;
        if let Err(error) = start_watching(&app, &root_path, ProjectKind::Go) {
            eprintln!("watch disabled: {error}");
        }
        return Ok(Project {
            kind: ProjectKind::Go.as_str().into(),
            files: Vec::new(),
            configs: Vec::new(),
            graph: Some(graph),
        });
    }

    let (files, configs) = read_typescript_project(&root_path)?;
    if let Err(error) = start_watching(&app, &root_path, ProjectKind::TypeScript) {
        eprintln!("watch disabled: {error}");
    }
    Ok(Project {
        kind: ProjectKind::TypeScript.as_str().into(),
        files,
        configs,
        graph: None,
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .manage(WatchState::default())
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            pick_directory,
            load_project,
            stop_watching
        ])
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn temp_root(name: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!(
            "symbol-explorer-native-test-{name}-{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&root).unwrap();
        root
    }

    #[test]
    fn reads_typescript_sources_and_root_configs() {
        let root = temp_root("ts");
        fs::create_dir_all(root.join("src")).unwrap();
        fs::create_dir_all(root.join("node_modules/pkg")).unwrap();

        fs::write(root.join("tsconfig.json"), "{}").unwrap();
        fs::write(root.join("src/a.ts"), "export const a = 1;").unwrap();
        fs::write(root.join("src/view.tsx"), "export const View = () => null;").unwrap();
        fs::write(root.join("src/b.d.ts"), "declare const b: number;").unwrap();
        fs::write(root.join("src/legacy.js"), "export const c = 1;").unwrap();
        fs::write(
            root.join("node_modules/pkg/index.ts"),
            "export const x = 1;",
        )
        .unwrap();

        let (files, configs) = read_typescript_project(&root).unwrap();

        assert!(configs.iter().any(|c| c.path == "tsconfig.json"));
        assert!(files.iter().any(|f| f.path == "src/a.ts"));
        assert!(files.iter().any(|f| f.path == "src/view.tsx"));
        assert!(!files.iter().any(|f| f.path.ends_with(".d.ts")));
        assert!(!files.iter().any(|f| f.path.ends_with(".js")));
        assert!(!files.iter().any(|f| f.path.contains("node_modules")));

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn keeps_nested_build_directories_for_typescript() {
        let root = temp_root("ts-nested-build");
        fs::create_dir_all(root.join("src/build")).unwrap();
        fs::create_dir_all(root.join("build")).unwrap();
        fs::create_dir_all(root.join("test/testdata")).unwrap();

        fs::write(root.join("src/build/database.ts"), "export const db = 1;").unwrap();
        fs::write(root.join("build/generated.ts"), "export const g = 1;").unwrap();
        fs::write(root.join("test/testdata/fixture.ts"), "export const f = 1;").unwrap();

        let (files, _) = read_typescript_project(&root).unwrap();

        // `src/build` is source, while the root `build` is an output directory.
        assert!(files.iter().any(|f| f.path == "src/build/database.ts"));
        assert!(!files.iter().any(|f| f.path == "build/generated.ts"));
        // `testdata` is only special to the Go toolchain.
        assert!(files.iter().any(|f| f.path == "test/testdata/fixture.ts"));

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn go_fingerprint_changes_with_inputs() {
        let root = temp_root("go");
        fs::write(root.join("go.mod"), "module example.com/x\n\ngo 1.26\n").unwrap();
        fs::write(root.join("main.go"), "package main\nfunc main() {}\n").unwrap();

        let first = go_fingerprint(&root).unwrap();
        assert_eq!(first, go_fingerprint(&root).unwrap());

        fs::write(
            root.join("main.go"),
            "package main\nfunc main() { println(1) }\n",
        )
        .unwrap();
        assert_ne!(first, go_fingerprint(&root).unwrap());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn relevant_files_are_kind_specific() {
        assert!(is_relevant_file("a.ts", ProjectKind::TypeScript));
        assert!(is_relevant_file("a.tsx", ProjectKind::TypeScript));
        assert!(!is_relevant_file("a.d.ts", ProjectKind::TypeScript));
        assert!(is_relevant_file("tsconfig.json", ProjectKind::TypeScript));
        assert!(!is_relevant_file("main.go", ProjectKind::TypeScript));

        assert!(is_relevant_file("main.go", ProjectKind::Go));
        assert!(is_relevant_file("go.mod", ProjectKind::Go));
        assert!(!is_relevant_file("a.ts", ProjectKind::Go));
    }
}
