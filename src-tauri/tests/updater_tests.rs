use localflux_lib::commands::updater::{
    is_newer_semver, parse_latest_release, should_strip_auth_header,
};

#[test]
fn test_is_newer_semver_comparisons() {
    // Newer versions
    assert!(is_newer_semver("0.1.1", "0.1.0"));
    assert!(is_newer_semver("0.2.0", "0.1.0"));
    assert!(is_newer_semver("1.0.0", "0.9.9"));
    assert!(is_newer_semver("v0.2.0", "0.1.0"));
    assert!(is_newer_semver("v1.2.3", "v1.2.2"));

    // Equal versions
    assert!(!is_newer_semver("0.1.0", "0.1.0"));
    assert!(!is_newer_semver("v0.1.0", "0.1.0"));

    // Older versions
    assert!(!is_newer_semver("0.0.9", "0.1.0"));
    assert!(!is_newer_semver("0.1.0", "0.2.0"));
    assert!(!is_newer_semver("0.9.9", "1.0.0"));
}

#[test]
fn test_should_strip_s3_auth_header() {
    // Presigned Amazon S3 URLs must strip auth header
    let s3_url = "https://github-production-release-asset-2e65be.s3.amazonaws.com/12345/localflux.apk?AWSAccessKeyId=XXX";
    assert!(should_strip_auth_header(s3_url));

    let s3_named_url = "https://mybucket.amazonaws.com/releases/LocalFlux-v0.2.0.apk";
    assert!(should_strip_auth_header(s3_named_url));

    let gh_asset_url = "https://github-production-release-asset.com/releases/download/v0.2.0/LocalFlux.apk";
    assert!(should_strip_auth_header(gh_asset_url));

    // GitHub API asset URL should keep auth header
    let api_url = "https://api.github.com/repos/PatzMain/LocalFlux/releases/assets/987654";
    assert!(!should_strip_auth_header(api_url));
}

#[test]
fn test_parse_latest_release_identifies_update() {
    let mock_data = serde_json::json!([
      {
        "tag_name": "v0.2.0",
        "name": "LocalFlux v0.2.0",
        "body": "## Changes: Added APK auto-updater",
        "published_at": "2026-09-20T12:00:00Z",
        "draft": false,
        "prerelease": false,
        "assets": [
          {
            "name": "LocalFlux-v0.2.0.apk",
            "size": 18456000,
            "browser_download_url": "https://github.com/PatzMain/LocalFlux/releases/download/v0.2.0/LocalFlux-v0.2.0.apk",
            "url": "https://api.github.com/repos/PatzMain/LocalFlux/releases/assets/98765"
          }
        ]
      }
    ]);
    let mock_json = mock_data.to_string();

    // With current version 0.1.0, 0.2.0 should be detected as an update
    let update = parse_latest_release(&mock_json, "0.1.0", None)
        .expect("Failed to parse release json")
        .expect("Expected an update");

    assert_eq!(update.version, "0.2.0");
    assert_eq!(update.tag_name, "v0.2.0");
    assert_eq!(update.asset_name, "LocalFlux-v0.2.0.apk");
    assert_eq!(update.asset_size, 18456000);
    assert_eq!(
        update.download_url,
        "https://github.com/PatzMain/LocalFlux/releases/download/v0.2.0/LocalFlux-v0.2.0.apk"
    );

    // When token is provided for private repository, asset API url is used
    let update_private = parse_latest_release(&mock_json, "0.1.0", Some("ghp_secret_token"))
        .expect("Failed to parse release json")
        .expect("Expected an update");

    assert_eq!(
        update_private.download_url,
        "https://api.github.com/repos/PatzMain/LocalFlux/releases/assets/98765"
    );

    // If current version is already 0.2.0 or newer, returns None
    let no_update = parse_latest_release(&mock_json, "0.2.0", None)
        .expect("Failed to parse release json");
    assert!(no_update.is_none());

    let no_update_newer = parse_latest_release(&mock_json, "0.3.0", None)
        .expect("Failed to parse release json");
    assert!(no_update_newer.is_none());
}

#[test]
fn test_parse_latest_release_ignores_drafts_and_prereleases() {
    let mock_data = serde_json::json!([
      {
        "tag_name": "v0.3.0-draft",
        "name": "LocalFlux v0.3.0 Draft",
        "draft": true,
        "prerelease": false,
        "assets": [
          {
            "name": "LocalFlux-v0.3.0.apk",
            "size": 18456000,
            "browser_download_url": "https://github.com/PatzMain/LocalFlux/releases/download/v0.3.0/LocalFlux-v0.3.0.apk",
            "url": "https://api.github.com/repos/PatzMain/LocalFlux/releases/assets/1"
          }
        ]
      },
      {
        "tag_name": "v0.2.5-beta",
        "name": "LocalFlux v0.2.5 Beta",
        "draft": false,
        "prerelease": true,
        "assets": [
          {
            "name": "LocalFlux-v0.2.5.apk",
            "size": 18456000,
            "browser_download_url": "https://github.com/PatzMain/LocalFlux/releases/download/v0.2.5/LocalFlux-v0.2.5.apk",
            "url": "https://api.github.com/repos/PatzMain/LocalFlux/releases/assets/2"
          }
        ]
      }
    ]);
    let mock_json = mock_data.to_string();

    let update = parse_latest_release(&mock_json, "0.1.0", None).unwrap();
    assert!(update.is_none());
}

#[test]
fn test_parse_latest_release_prefers_version_tagged_apk() {
    let mock_data = serde_json::json!([
      {
        "tag_name": "v0.4.0",
        "name": "LocalFlux v0.4.0",
        "draft": false,
        "prerelease": false,
        "assets": [
          {
            "name": "LocalFlux-release.apk",
            "size": 18000000,
            "browser_download_url": "https://github.com/PatzMain/LocalFlux/releases/download/v0.4.0/LocalFlux-release.apk",
            "url": "https://api.github.com/repos/PatzMain/LocalFlux/releases/assets/generic"
          },
          {
            "name": "LocalFlux-v0.4.0.apk",
            "size": 18000000,
            "browser_download_url": "https://github.com/PatzMain/LocalFlux/releases/download/v0.4.0/LocalFlux-v0.4.0.apk",
            "url": "https://api.github.com/repos/PatzMain/LocalFlux/releases/assets/tagged"
          }
        ]
      }
    ]);
    let mock_json = mock_data.to_string();

    let update = parse_latest_release(&mock_json, "0.1.0", None)
        .expect("Failed to parse")
        .expect("Expected update");

    // Even though LocalFlux-release.apk appears first, LocalFlux-v0.4.0.apk should be selected
    assert_eq!(update.asset_name, "LocalFlux-v0.4.0.apk");
}
