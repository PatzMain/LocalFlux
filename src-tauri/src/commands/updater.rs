use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct UpdateInfo {
    pub version: String,
    pub tag_name: String,
    pub release_notes: String,
    pub download_url: String,
    pub asset_name: String,
    pub asset_size: u64,
    pub published_at: String,
}

#[derive(Debug, Deserialize)]
pub struct GitHubAsset {
    pub name: String,
    pub size: u64,
    pub browser_download_url: String,
    pub url: String,
}

#[derive(Debug, Deserialize)]
pub struct GitHubRelease {
    pub tag_name: String,
    pub name: Option<String>,
    pub body: Option<String>,
    pub published_at: Option<String>,
    #[serde(default)]
    pub prerelease: bool,
    #[serde(default)]
    pub draft: bool,
    #[serde(default)]
    pub assets: Vec<GitHubAsset>,
}

/// Robust semver comparison: returns true if `remote` > `current`
pub fn is_newer_semver(remote: &str, current: &str) -> bool {
    let parse_parts = |v: &str| -> (u32, u32, u32) {
        let clean = v.trim().trim_start_matches('v').trim_start_matches('V');
        let semver_core = clean.split('-').next().unwrap_or(clean);
        let parts: Vec<u32> = semver_core
            .split('.')
            .map(|p| p.parse::<u32>().unwrap_or(0))
            .collect();

        let major = parts.get(0).copied().unwrap_or(0);
        let minor = parts.get(1).copied().unwrap_or(0);
        let patch = parts.get(2).copied().unwrap_or(0);
        (major, minor, patch)
    };

    let (r_maj, r_min, r_pat) = parse_parts(remote);
    let (c_maj, c_min, c_pat) = parse_parts(current);

    if r_maj != c_maj {
        return r_maj > c_maj;
    }
    if r_min != c_min {
        return r_min > c_min;
    }
    r_pat > c_pat
}

/// Critical S3 Strip Rule:
/// Amazon S3 presigned asset URLs (amazonaws.com or github-production-release-asset)
/// reject requests containing Authorization headers with HTTP 400.
pub fn should_strip_auth_header(url: &str) -> bool {
    let lower = url.to_lowercase();
    lower.contains("amazonaws.com") || lower.contains("github-production-release-asset")
}

/// Parses GitHub releases JSON payload and extracts newer release info if available
pub fn parse_latest_release(
    releases_json: &str,
    current_version: &str,
    token: Option<&str>,
) -> Result<Option<UpdateInfo>, String> {
    let releases: Vec<GitHubRelease> = serde_json::from_str(releases_json)
        .map_err(|e| format!("Failed to parse GitHub releases JSON: {e}"))?;

    for rel in releases {
        if rel.draft || rel.prerelease {
            continue;
        }

        let remote_tag = &rel.tag_name;
        if is_newer_semver(remote_tag, current_version) {
            // Find APK asset (preferring version-tagged APK over generic release APK)
            let clean_ver = remote_tag.trim_start_matches('v').trim_start_matches('V');
            let apk_asset = rel
                .assets
                .iter()
                .find(|a| a.name.ends_with(".apk") && (a.name.contains(remote_tag) || a.name.contains(clean_ver)))
                .or_else(|| rel.assets.iter().find(|a| a.name.ends_with(".apk")));

            if let Some(asset) = apk_asset {
                let download_url = if let Some(t) = token {
                    if !t.trim().is_empty() {
                        // For private repositories, authenticate download via asset API endpoint
                        asset.url.clone()
                    } else {
                        asset.browser_download_url.clone()
                    }
                } else {
                    asset.browser_download_url.clone()
                };

                return Ok(Some(UpdateInfo {
                    version: remote_tag.trim_start_matches('v').trim_start_matches('V').to_string(),
                    tag_name: rel.tag_name.clone(),
                    release_notes: rel.body.unwrap_or_default(),
                    download_url,
                    asset_name: asset.name.clone(),
                    asset_size: asset.size,
                    published_at: rel.published_at.unwrap_or_default(),
                }));
            }
        }
    }

    Ok(None)
}

#[tauri::command]
pub fn get_app_version(app: tauri::AppHandle) -> String {
    app.package_info().version.to_string()
}

#[tauri::command]
pub fn parse_update_info(
    releases_json: String,
    current_version: String,
    token: Option<String>,
) -> Result<Option<UpdateInfo>, String> {
    parse_latest_release(&releases_json, &current_version, token.as_deref())
}

#[tauri::command]
pub fn check_strip_s3_auth(url: String) -> bool {
    should_strip_auth_header(&url)
}

#[tauri::command]
pub fn install_update(file_path: String) -> Result<bool, String> {
    let path = Path::new(&file_path);
    if !path.exists() {
        return Err(format!("Update APK file not found at: {file_path}"));
    }

    #[cfg(target_os = "android")]
    {
        // On Android, installation is handled by SafBridge in the native activity
        Ok(true)
    }

    #[cfg(target_os = "windows")]
    {
        let _ = std::process::Command::new("explorer")
            .arg(format!("/select,\"{}\"", path.display()))
            .spawn();
        Ok(true)
    }

    #[cfg(all(not(target_os = "android"), not(target_os = "windows")))]
    {
        // On desktop, reveal or open file with default handler
        log::info!("Update APK ready at: {}", path.display());
        Ok(true)
    }
}

pub fn get_updates_directory() -> PathBuf {
    std::env::temp_dir().join("localflux_updates")
}
