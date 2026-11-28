use serde::Serialize;
use std::path::{Path, PathBuf};
use tauri::AppHandle;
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

const IGNORED_DIRS: &[&str] = &[
    "node_modules",
    "dist",
    "build",
    "out",
    "coverage",
    "vendor",
    "tmp",
];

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
        .filter_entry(|entry| {
            if entry.depth() == 0 {
                return true;
            }
            let name = entry.file_name().to_string_lossy();
            !IGNORED_DIRS.contains(&name.as_ref())
        });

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

async fn extract_go(app: &AppHandle, root: &str) -> Result<String, String> {
    let output = app
        .shell()
        .sidecar("go-extractor")
        .map_err(|error| format!("Could not create the Go extractor sidecar: {error}"))?
        .args([root, "-o", "-"])
        .output()
        .await
        .map_err(|error| format!("Could not run the Go extractor: {error}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!(
            "Go extractor failed: {}",
            stderr.trim().to_string()
        ));
    }

    Ok(String::from_utf8_lossy(&output.stdout).to_string())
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
        let graph = extract_go(&app, &root).await?;
        return Ok(Project {
            kind: "go".into(),
            files: Vec::new(),
            configs: Vec::new(),
            graph: Some(graph),
        });
    }

    let (files, configs) = read_typescript_project(&root_path)?;
    Ok(Project {
        kind: "typescript".into(),
        files,
        configs,
        graph: None,
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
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
        .invoke_handler(tauri::generate_handler![pick_directory, load_project])
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn reads_typescript_sources_and_root_configs() {
        let root = std::env::temp_dir().join(format!(
            "symbol-explorer-native-test-{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&root);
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
}
