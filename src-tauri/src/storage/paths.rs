use crate::errors::{AppError, AppErrorCode};
use std::path::{Component, Path, PathBuf};

pub fn sanitize_filename(name: &str) -> String {
    let trimmed_input = name.trim().trim_start_matches('.');
    let mut sanitized = String::new();
    for c in trimmed_input.chars() {
        match c {
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' | '\0' => {
                sanitized.push('_');
            }
            c if c.is_control() => {
                sanitized.push('_');
            }
            _ => sanitized.push(c),
        }
    }

    // Replace consecutive dots to eliminate any relative traversal remnants
    let sanitized = regex::Regex::new(r"\.{2,}")
        .unwrap()
        .replace_all(&sanitized, "_")
        .to_string();

    let trimmed = sanitized.trim().trim_matches(|c| c == '.' || c == '_');
    if trimmed.is_empty() || trimmed.chars().all(|c| c == '_') {
        return "download".to_string();
    }

    // Limit length to 150 chars preserving unicode boundaries
    if trimmed.len() > 150 {
        let mut char_count = 0;
        let mut end_idx = 0;
        for (idx, _) in trimmed.char_indices() {
            if char_count >= 150 {
                break;
            }
            char_count += 1;
            end_idx = idx;
        }
        trimmed[..end_idx].to_string()
    } else {
        trimmed.to_string()
    }
}

pub fn validate_safe_path(base_dir: &Path, user_path: &Path) -> Result<PathBuf, AppError> {
    for comp in user_path.components() {
        match comp {
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(AppError::new(
                    AppErrorCode::PermissionDenied,
                    "Only relative paths without directory traversal are permitted",
                ));
            }
            _ => {}
        }
    }

    let combined = base_dir.join(user_path);
    Ok(combined)
}

pub fn resolve_unique_path(target_path: &Path) -> PathBuf {
    if !target_path.exists() {
        return target_path.to_path_buf();
    }

    let parent = target_path.parent().unwrap_or_else(|| Path::new("."));
    let stem = target_path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("file");
    let ext = target_path
        .extension()
        .and_then(|s| s.to_str())
        .map(|e| format!(".{e}"))
        .unwrap_or_default();

    let mut counter = 1;
    loop {
        let candidate = parent.join(format!("{stem} ({counter}){ext}"));
        if !candidate.exists() {
            return candidate;
        }
        counter += 1;
        if counter > 10000 {
            let unique_id = uuid::Uuid::new_v4().to_string();
            return parent.join(format!("{stem}_{unique_id}{ext}"));
        }
    }
}
