pub fn is_local_navigation(url: &url::Url, development: bool) -> bool {
    if !url.username().is_empty() || url.password().is_some() { return false; }
    match (url.scheme(), url.host_str()) {
        ("tauri", Some("localhost")) => true,
        ("http" | "https", Some("tauri.localhost")) => url.port().is_none(),
        ("http", Some("localhost" | "127.0.0.1" | "[::1]")) => development && url.port() == Some(1420),
        _ => false,
    }
}

/// Reject CLI options, local-file schemes, credentials and characters that URL
/// parsers would silently discard before passing a request to a media engine.
pub fn validate_http_url(input: &str) -> Result<url::Url, crate::errors::AppError> {
    let trimmed = input.trim();
    if trimmed.chars().any(char::is_control) {
        return Err(crate::errors::AppError::invalid_url("URL contains control characters"));
    }
    let parsed = url::Url::parse(trimmed)
        .map_err(|_| crate::errors::AppError::invalid_url("Invalid media URL"))?;
    if !matches!(parsed.scheme(), "http" | "https")
        || parsed.host_str().is_none()
        || !parsed.username().is_empty()
        || parsed.password().is_some()
    {
        return Err(crate::errors::AppError::invalid_url("Media URL must use HTTP or HTTPS without credentials"));
    }
    Ok(parsed)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn navigation_is_limited_to_the_local_app_origin() {
        for input in ["tauri://localhost/index.html", "http://tauri.localhost/index.html", "https://tauri.localhost/index.html"] {
            assert!(is_local_navigation(&url::Url::parse(input).unwrap(), false));
        }
        for input in ["https://example.com", "https://tauri.localhost.evil.example", "file:///etc/passwd", "http://tauri.localhost:9999", "https://user:pass@tauri.localhost/"] {
            assert!(!is_local_navigation(&url::Url::parse(input).unwrap(), false));
        }
        let dev = url::Url::parse("http://localhost:1420").unwrap();
        assert!(!is_local_navigation(&dev, false));
        assert!(is_local_navigation(&dev, true));
    }

    #[test]
    fn media_urls_cannot_be_options_or_local_files() {
        assert!(validate_http_url("https://example.com/media.mp4?token=value").is_ok());
        for input in ["--exec=touch marker", "file:///etc/passwd", "ftp://example.com/media.mp4", "https://user:pass@example.com/media.mp4", "https://example.com/me\ndia.mp4"] {
            assert!(validate_http_url(input).is_err(), "accepted {input:?}");
        }
    }
}
