use crate::errors::AppError;
use crate::media::formats::{FormatInfo, MediaInfo, TrackItem};
use regex::Regex;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SpotifyType {
    Track,
    Album,
    Playlist,
    Episode,
}

pub fn is_spotify_url(url: &str) -> bool {
    let trimmed = url.trim();
    let re_http = Regex::new(r"^(https?://)?(open\.)?spotify\.com/(track|album|playlist|episode)/[a-zA-Z0-9]+").unwrap();
    let re_uri = Regex::new(r"^spotify:(track|album|playlist|episode):[a-zA-Z0-9]+").unwrap();
    re_http.is_match(trimmed) || re_uri.is_match(trimmed)
}

pub fn parse_spotify_url(url: &str) -> Result<(SpotifyType, String), AppError> {
    let trimmed = url.trim();
    let re_http = Regex::new(r"(?:open\.)?spotify\.com/(track|album|playlist|episode)/([a-zA-Z0-9]+)").unwrap();
    let re_uri = Regex::new(r"spotify:(track|album|playlist|episode):([a-zA-Z0-9]+)").unwrap();

    let caps = re_http.captures(trimmed).or_else(|| re_uri.captures(trimmed));
    if let Some(caps) = caps {
        let kind_str = caps.get(1).map(|m| m.as_str()).unwrap_or("");
        let id = caps.get(2).map(|m| m.as_str()).unwrap_or("").to_string();

        let kind = match kind_str.to_lowercase().as_str() {
            "track" => SpotifyType::Track,
            "album" => SpotifyType::Album,
            "playlist" => SpotifyType::Playlist,
            "episode" => SpotifyType::Episode,
            _ => return Err(AppError::invalid_url("Unsupported Spotify URL type")),
        };

        Ok((kind, id))
    } else {
        Err(AppError::invalid_url(format!("Invalid Spotify URL: {url}")))
    }
}

pub async fn resolve_spotify_metadata(url: &str) -> Result<MediaInfo, AppError> {
    let (kind, id) = parse_spotify_url(url)?;
    let canonical_url = match kind {
        SpotifyType::Track => format!("https://open.spotify.com/track/{id}"),
        SpotifyType::Album => format!("https://open.spotify.com/album/{id}"),
        SpotifyType::Playlist => format!("https://open.spotify.com/playlist/{id}"),
        SpotifyType::Episode => format!("https://open.spotify.com/episode/{id}"),
    };

    let formats = vec![
        FormatInfo {
            format_id: "best-mp3".to_string(),
            ext: "mp3".to_string(),
            resolution: None,
            vcodec: None,
            acodec: Some("mp3".to_string()),
            filesize: None,
        },
        FormatInfo {
            format_id: "high-mp3".to_string(),
            ext: "mp3".to_string(),
            resolution: None,
            vcodec: None,
            acodec: Some("mp3".to_string()),
            filesize: None,
        },
        FormatInfo {
            format_id: "medium-mp3".to_string(),
            ext: "mp3".to_string(),
            resolution: None,
            vcodec: None,
            acodec: Some("mp3".to_string()),
            filesize: None,
        },
    ];

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(6))
        .build()
        .ok();

    if let Some(ref c) = client {
        let spotsaver_url = format!("https://spotsaver.net/api/spotify/?url={}", canonical_url);
        if let Ok(res) = c
            .get(&spotsaver_url)
            .header("Referer", "https://spotsaver.net/results/")
            .header("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36")
            .send()
            .await
        {
            if res.status().is_success() {
                if let Ok(data) = res.json::<serde_json::Value>().await {
                    if let Some(items) = data.get("items").and_then(|i| i.as_array()) {
                        if !items.is_empty() {
                            let is_coll = matches!(kind, SpotifyType::Album | SpotifyType::Playlist);
                            let first_item = &items[0];
                            let first_title = first_item.get("title").and_then(|v| v.as_str()).unwrap_or("Spotify Audio");
                            let raw_artist = first_item.get("artist").and_then(|v| v.as_str()).unwrap_or("");
                            let first_artist = if !raw_artist.is_empty() && !raw_artist.eq_ignore_ascii_case("spotify") {
                                Some(raw_artist.to_string())
                            } else {
                                None
                            };
                            let first_thumb = first_item.get("thumbnail").and_then(|v| v.as_str()).map(|s| s.to_string());
                            let first_duration = first_item.get("duration").and_then(|v| v.as_u64());

                            if is_coll {
                                let mut track_items = Vec::new();
                                for (idx, item) in items.iter().enumerate() {
                                    let t_id = item.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
                                    let t_title = item.get("title").and_then(|v| v.as_str()).unwrap_or("Track").to_string();
                                    let item_art = item.get("artist").and_then(|v| v.as_str()).unwrap_or("");
                                    let t_artist = if !item_art.is_empty() && !item_art.eq_ignore_ascii_case("spotify") {
                                        item_art.to_string()
                                    } else {
                                        first_artist.clone().unwrap_or_default()
                                    };
                                    let t_album = item.get("album").and_then(|v| v.as_str()).map(|s| s.to_string());
                                    let t_dur = item.get("duration").and_then(|v| v.as_u64()).map(|d| d * 1000);
                                    let t_thumb = item.get("thumbnail").and_then(|v| v.as_str()).map(|s| s.to_string()).or_else(|| first_thumb.clone());
                                    let t_prev = item.get("previewUrl").and_then(|v| v.as_str()).map(|s| s.to_string());

                                    track_items.push(TrackItem {
                                        id: if !t_id.is_empty() { t_id } else { format!("track-{}", idx + 1) },
                                        position: (idx + 1) as u32,
                                        title: t_title,
                                        artist: t_artist,
                                        album: t_album,
                                        duration_ms: t_dur,
                                        thumbnail: t_thumb,
                                        preview_url: t_prev,
                                    });
                                }

                                let coll_name = if kind == SpotifyType::Album { "album" } else { "playlist" };
                                let disp_title = if let Some(ref a) = first_artist {
                                    format!("{a} ({first_title})")
                                } else {
                                    first_title.to_string()
                                };
                                return Ok(MediaInfo {
                                    url: canonical_url,
                                    provider: "spotify".to_string(),
                                    title: disp_title,
                                    author: first_artist,
                                    thumbnail: first_thumb,
                                    duration: first_duration,
                                    formats,
                                    description: Some(format!("Spotify {} • {} tracks", coll_name, track_items.len())),
                                    is_collection: Some(true),
                                    collection_type: Some(coll_name.to_string()),
                                    tracks: Some(track_items),
                                });
                            } else {
                                let desc = if let Some(ref a) = first_artist {
                                    format!("Spotify Track • {a} - {first_title}")
                                } else {
                                    format!("Spotify Track • {first_title}")
                                };
                                return Ok(MediaInfo {
                                    url: canonical_url,
                                    provider: "spotify".to_string(),
                                    title: first_title.to_string(),
                                    author: first_artist,
                                    thumbnail: first_thumb,
                                    duration: first_duration,
                                    formats,
                                    description: Some(desc),
                                    is_collection: Some(false),
                                    collection_type: None,
                                    tracks: None,
                                });
                            }
                        }
                    }
                }
            }
        }
    }

    let kind_name = match kind {
        SpotifyType::Track => "Track",
        SpotifyType::Album => "Album",
        SpotifyType::Playlist => "Playlist",
        SpotifyType::Episode => "Episode",
    };

    Ok(MediaInfo {
        url: canonical_url,
        provider: "spotify".to_string(),
        title: format!("Spotify {kind_name} ({id})"),
        author: None,
        thumbnail: None,
        duration: None,
        formats,
        description: Some(format!("Spotify {kind_name} audio source")),
        is_collection: Some(matches!(kind, SpotifyType::Album | SpotifyType::Playlist)),
        collection_type: if matches!(kind, SpotifyType::Album | SpotifyType::Playlist) {
            Some(kind_name.to_lowercase())
        } else {
            None
        },
        tracks: None,
    })
}

pub fn verify_spotify_download_allowed() -> Result<(), AppError> {
    Ok(())
}

pub fn build_spotify_search_query(author: Option<&str>, title: Option<&str>, url: &str) -> String {
    let a = author.unwrap_or("").trim();
    let clean_a = if a.eq_ignore_ascii_case("spotify") { "" } else { a };
    let t = title.unwrap_or("").trim();

    if !clean_a.is_empty() && !t.is_empty() {
        format!("ytsearch1:{} - {} Official Audio", clean_a, t)
    } else if !t.is_empty() {
        format!("ytsearch1:{} Official Audio", t)
    } else {
        format!("ytsearch1:{}", url.trim())
    }
}

// yt-dlp splits postprocessor options with Python shlex. Escape backslashes
// before quotes so metadata cannot close its quoted value and add FFmpeg args.
fn quote_postprocessor_value(value: &str) -> String {
    format!("\"{}\"", value.replace('\\', "\\\\").replace('"', "\\\""))
}

pub fn build_spotify_download_args(
    search_query: &str,
    output_template: &str,
    quality: crate::media::formats::RequestedQuality,
    ffmpeg_location: &str,
    author: Option<&str>,
    title: Option<&str>,
    album: Option<&str>,
) -> Vec<String> {
    let mut args = vec![
        "--ignore-config".to_string(),
        "--no-plugin-dirs".to_string(),
        "--no-playlist".to_string(),
        "--no-warnings".to_string(),
        "--newline".to_string(),
        "-o".to_string(),
        output_template.to_string(),
        "-x".to_string(),
        "--audio-format".to_string(),
        "mp3".to_string(),
        "--add-metadata".to_string(),
        "--embed-thumbnail".to_string(),
    ];

    if !ffmpeg_location.trim().is_empty() {
        args.push("--ffmpeg-location".to_string());
        args.push(ffmpeg_location.to_string());
    }

    let quality_val = match quality {
        crate::media::formats::RequestedQuality::Best => "0",
        crate::media::formats::RequestedQuality::High => "2",
        crate::media::formats::RequestedQuality::Medium => "4",
        crate::media::formats::RequestedQuality::Low => "7",
    };
    args.push("--audio-quality".to_string());
    args.push(quality_val.to_string());

    if let Some(t) = title {
        if !t.trim().is_empty() {
            args.push("--postprocessor-args".to_string());
            args.push(format!("ffmpeg:-metadata title={}", quote_postprocessor_value(t)));
        }
    }

    if let Some(a) = author {
        if !a.trim().is_empty() {
            args.push("--postprocessor-args".to_string());
            args.push(format!("ffmpeg:-metadata artist={}", quote_postprocessor_value(a)));
        }
    }

    if let Some(alb) = album {
        if !alb.trim().is_empty() {
            args.push("--postprocessor-args".to_string());
            args.push(format!("ffmpeg:-metadata album={}", quote_postprocessor_value(alb)));
        }
    }

    args.push("--".to_string());
    args.push(search_query.to_string());
    args
}

#[cfg(test)]
mod security_tests {
    use super::*;
    use crate::media::formats::RequestedQuality;

    #[test]
    fn postprocessor_metadata_cannot_close_its_quoted_argument() {
        let malicious = r#"\" -y /tmp/unexpected-output"#;
        let expected = r#""\\\" -y /tmp/unexpected-output""#;
        assert_eq!(quote_postprocessor_value(malicious), expected);
        assert_eq!(quote_postprocessor_value("quote\" -y \\"), r#""quote\" -y \\""#);

        let args = build_spotify_download_args(
            "ytsearch1:track", "/tmp/output.%(ext)s", RequestedQuality::Best,
            "ffmpeg", Some(malicious), Some(malicious), Some(malicious),
        );
        for field in ["title", "artist", "album"] {
            assert!(args.contains(&format!("ffmpeg:-metadata {field}={expected}")));
        }
        assert_eq!(&args[args.len() - 2..], ["--", "ytsearch1:track"]);
    }
}
