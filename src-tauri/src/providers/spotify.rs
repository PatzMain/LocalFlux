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

use std::sync::OnceLock;

pub fn is_spotify_url(url: &str) -> bool {
    static RE_HTTP: OnceLock<Regex> = OnceLock::new();
    static RE_URI: OnceLock<Regex> = OnceLock::new();
    let trimmed = url.trim();
    let re_http = RE_HTTP.get_or_init(|| {
        Regex::new(r"^(https?://)?(open\.)?spotify\.com/(?:intl-[a-zA-Z-]+/)?(track|album|playlist|episode)/[a-zA-Z0-9]+").unwrap()
    });
    let re_uri = RE_URI.get_or_init(|| {
        Regex::new(r"^spotify:(track|album|playlist|episode):[a-zA-Z0-9]+").unwrap()
    });
    re_http.is_match(trimmed) || re_uri.is_match(trimmed)
}

pub fn parse_spotify_url(url: &str) -> Result<(SpotifyType, String), AppError> {
    static RE_HTTP: OnceLock<Regex> = OnceLock::new();
    static RE_URI: OnceLock<Regex> = OnceLock::new();
    let trimmed = url.trim();
    let re_http = RE_HTTP.get_or_init(|| {
        Regex::new(r"(?:open\.)?spotify\.com/(?:intl-[a-zA-Z-]+/)?(track|album|playlist|episode)/([a-zA-Z0-9]+)").unwrap()
    });
    let re_uri = RE_URI.get_or_init(|| {
        Regex::new(r"spotify:(track|album|playlist|episode):([a-zA-Z0-9]+)").unwrap()
    });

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

fn normalize_spotify_thumb(raw: Option<&str>) -> Option<String> {
    let trimmed = raw?.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Some(rest) = trimmed.strip_prefix("http://") {
        if rest.contains("scdn.co") || rest.contains("spotifycdn.com") {
            return Some(format!("https://{rest}"));
        }
    }
    Some(trimmed.to_string())
}

fn extract_best_embed_image(entity: &serde_json::Value) -> Option<String> {
    let arrays = [
        entity.pointer("/visualIdentity/image").and_then(|v| v.as_array()),
        entity.pointer("/coverArt/sources").and_then(|v| v.as_array()),
        entity.pointer("/albumOfTrack/coverArt/sources").and_then(|v| v.as_array()),
        entity.get("images").and_then(|v| v.as_array()),
    ];

    for maybe_arr in arrays {
        if let Some(arr) = maybe_arr {
            let best = arr
                .iter()
                .filter_map(|img| {
                    let url = normalize_spotify_thumb(img.get("url").and_then(|v| v.as_str()))?;
                    let w = img
                        .get("maxWidth")
                        .or_else(|| img.get("width"))
                        .and_then(|v| v.as_u64())
                        .unwrap_or(0);
                    Some((w, url))
                })
                .max_by_key(|(w, _)| *w);
            if let Some((_, url)) = best {
                return Some(url);
            }
        }
    }

    normalize_spotify_thumb(
        entity
            .get("thumbnail")
            .or_else(|| entity.get("thumbnail_url"))
            .and_then(|v| v.as_str()),
    )
}

pub fn parse_spotify_embed_html(
    html: &str,
    canonical_url: &str,
    kind: &SpotifyType,
    formats: &[FormatInfo],
) -> Option<MediaInfo> {
    static RE_NEXT_DATA: OnceLock<Regex> = OnceLock::new();
    let re_next = RE_NEXT_DATA.get_or_init(|| {
        Regex::new(r#"(?is)<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)</script>"#).unwrap()
    });

    let json_str = re_next.captures(html)?.get(1)?.as_str();
    let root: serde_json::Value = serde_json::from_str(json_str).ok()?;
    let entity = root.pointer("/props/pageProps/state/data/entity")?;

    let title = entity
        .get("title")
        .or_else(|| entity.get("name"))
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())?;

    let artists_joined: String = entity
        .get("artists")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|a| a.get("name").and_then(|n| n.as_str()).map(|s| s.trim()))
                .filter(|n| !n.is_empty() && !n.eq_ignore_ascii_case("spotify"))
                .collect::<Vec<_>>()
                .join(", ")
        })
        .unwrap_or_default();

    let subtitle_clean = entity
        .get("subtitle")
        .and_then(|v| v.as_str())
        .map(|s| s.trim())
        .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("spotify"))
        .map(|s| s.to_string());

    let author = subtitle_clean.or_else(|| {
        if artists_joined.is_empty() {
            None
        } else {
            Some(artists_joined)
        }
    });

    let thumbnail = extract_best_embed_image(entity);
    let is_coll = matches!(kind, SpotifyType::Album | SpotifyType::Playlist);

    if is_coll {
        let track_list = entity.get("trackList").and_then(|v| v.as_array())?;
        if track_list.is_empty() {
            return None;
        }
        let album_name = if *kind == SpotifyType::Album {
            Some(title.clone())
        } else {
            None
        };
        let mut tracks = Vec::with_capacity(track_list.len());
        let mut total_ms: u64 = 0;

        for (idx, tr) in track_list.iter().enumerate() {
            let t_id = tr
                .get("uri")
                .and_then(|v| v.as_str())
                .map(|u| u.trim_start_matches("spotify:track:").to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| format!("track-{}", idx + 1));
            let t_title = tr
                .get("title")
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| format!("Track {}", idx + 1));
            let t_artist = tr
                .get("subtitle")
                .and_then(|v| v.as_str())
                .map(|s| s.trim())
                .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("spotify"))
                .map(|s| s.to_string())
                .or_else(|| author.clone())
                .unwrap_or_default();
            let t_dur = tr.get("duration").and_then(|v| v.as_u64());
            if let Some(ms) = t_dur {
                total_ms = total_ms.saturating_add(ms);
            }
            let t_thumb = extract_best_embed_image(tr).or_else(|| thumbnail.clone());
            let t_prev = tr
                .pointer("/audioPreview/url")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());

            tracks.push(TrackItem {
                id: t_id,
                position: (idx + 1) as u32,
                title: t_title,
                artist: t_artist,
                album: album_name.clone(),
                duration_ms: t_dur,
                thumbnail: t_thumb,
                preview_url: t_prev,
            });
        }

        let coll_name = if *kind == SpotifyType::Album {
            "album"
        } else {
            "playlist"
        };
        return Some(MediaInfo {
            url: canonical_url.to_string(),
            provider: "spotify".to_string(),
            title,
            author,
            thumbnail,
            duration: if total_ms > 0 { Some(total_ms / 1000) } else { None },
            formats: formats.to_vec(),
            description: Some(format!("Spotify {coll_name} • {} tracks", tracks.len())),
            is_collection: Some(true),
            collection_type: Some(coll_name.to_string()),
            tracks: Some(tracks),
        });
    }

    let duration_sec = entity
        .get("duration")
        .and_then(|v| v.as_u64())
        .map(|ms| (ms + 500) / 1000);
    let desc = if let Some(ref a) = author {
        format!("Spotify Track • {a} - {title}")
    } else {
        format!("Spotify Track • {title}")
    };

    Some(MediaInfo {
        url: canonical_url.to_string(),
        provider: "spotify".to_string(),
        title,
        author,
        thumbnail,
        duration: duration_sec,
        formats: formats.to_vec(),
        description: Some(desc),
        is_collection: Some(false),
        collection_type: None,
        tracks: None,
    })
}

pub async fn fetch_spotify_oembed(canonical_url: &str) -> Option<(Option<String>, Option<String>)> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(6))
        .build()
        .ok()?;
    let encoded: String = url::form_urlencoded::byte_serialize(canonical_url.as_bytes()).collect();
    let oembed_url = format!("https://open.spotify.com/oembed?url={encoded}");
    let res = client
        .get(&oembed_url)
        .header(
            "User-Agent",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        )
        .send()
        .await
        .ok()?;
    if !res.status().is_success() {
        return None;
    }
    let json = res.json::<serde_json::Value>().await.ok()?;
    let title = json
        .get("title")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let thumb = normalize_spotify_thumb(json.get("thumbnail_url").and_then(|v| v.as_str()));
    if title.is_none() && thumb.is_none() {
        None
    } else {
        Some((title, thumb))
    }
}

pub async fn resolve_spotify_metadata(url: &str) -> Result<MediaInfo, AppError> {
    let (kind, id) = parse_spotify_url(url)?;
    let kind_path = match kind {
        SpotifyType::Track => "track",
        SpotifyType::Album => "album",
        SpotifyType::Playlist => "playlist",
        SpotifyType::Episode => "episode",
    };
    let canonical_url = format!("https://open.spotify.com/{kind_path}/{id}");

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
        .timeout(std::time::Duration::from_secs(7))
        .build()
        .ok();

    let mut resolved: Option<MediaInfo> = None;

    if let Some(ref c) = client {
        // Stage 1: Official Spotify Embed HTML (high-res 640x640 artwork, real 22-char track IDs, real artists)
        let embed_url = format!("https://open.spotify.com/embed/{kind_path}/{id}");
        if let Ok(res) = c
            .get(&embed_url)
            .header(
                "User-Agent",
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
            )
            .send()
            .await
        {
            if res.status().is_success() {
                if let Ok(html) = res.text().await {
                    if let Some(info) = parse_spotify_embed_html(&html, &canonical_url, &kind, &formats) {
                        resolved = Some(info);
                    }
                }
            }
        }

        // Stage 2: SpotSaver API fallback (handles large playlists or if embed schema shifts)
        if resolved.is_none() {
            let encoded: String = url::form_urlencoded::byte_serialize(canonical_url.as_bytes()).collect();
            let spotsaver_url = format!("https://spotsaver.net/api/spotify/?url={encoded}");
            if let Ok(res) = c
                .get(&spotsaver_url)
                .header("Referer", "https://spotsaver.net/results/")
                .header(
                    "User-Agent",
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
                )
                .send()
                .await
            {
                if res.status().is_success() {
                    if let Ok(data) = res.json::<serde_json::Value>().await {
                        if let Some(items) = data.get("items").and_then(|i| i.as_array()) {
                            if !items.is_empty() {
                                let is_coll = matches!(kind, SpotifyType::Album | SpotifyType::Playlist);
                                let meta = data.get("meta");
                                let first_item = &items[0];
                                let first_title = first_item
                                    .get("title")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("Spotify Audio");
                                let raw_artist = meta
                                    .and_then(|m| m.get("artist").or_else(|| m.get("owner")))
                                    .or_else(|| first_item.get("artist"))
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("");
                                let first_artist = if !raw_artist.trim().is_empty()
                                    && !raw_artist.trim().eq_ignore_ascii_case("spotify")
                                {
                                    Some(raw_artist.trim().to_string())
                                } else {
                                    None
                                };
                                let first_thumb = normalize_spotify_thumb(
                                    meta.and_then(|m| m.get("thumbnail")).and_then(|v| v.as_str()),
                                )
                                .or_else(|| {
                                    normalize_spotify_thumb(
                                        first_item.get("thumbnail").and_then(|v| v.as_str()),
                                    )
                                });
                                let first_duration = first_item.get("duration").and_then(|v| v.as_u64());

                                if is_coll {
                                    let coll_title = meta
                                        .and_then(|m| m.get("title"))
                                        .and_then(|v| v.as_str())
                                        .map(|s| s.trim().to_string())
                                        .filter(|s| !s.is_empty())
                                        .or_else(|| {
                                            first_item
                                                .get("album")
                                                .and_then(|v| v.as_str())
                                                .map(|s| s.trim().to_string())
                                                .filter(|s| !s.is_empty())
                                        })
                                        .unwrap_or_else(|| {
                                            if kind == SpotifyType::Album {
                                                "Spotify Album".to_string()
                                            } else {
                                                "Spotify Playlist".to_string()
                                            }
                                        });
                                    let mut track_items = Vec::new();
                                    let mut total_secs: u64 = 0;
                                    for (idx, item) in items.iter().enumerate() {
                                        let t_id = item
                                            .get("id")
                                            .and_then(|v| v.as_str())
                                            .unwrap_or("")
                                            .to_string();
                                        let t_title = item
                                            .get("title")
                                            .and_then(|v| v.as_str())
                                            .unwrap_or("Track")
                                            .to_string();
                                        let item_art = item
                                            .get("artist")
                                            .and_then(|v| v.as_str())
                                            .unwrap_or("");
                                        let t_artist = if !item_art.trim().is_empty()
                                            && !item_art.trim().eq_ignore_ascii_case("spotify")
                                        {
                                            item_art.trim().to_string()
                                        } else {
                                            first_artist.clone().unwrap_or_default()
                                        };
                                        let t_album = item
                                            .get("album")
                                            .and_then(|v| v.as_str())
                                            .map(|s| s.trim().to_string())
                                            .filter(|s| !s.is_empty())
                                            .or_else(|| {
                                                if kind == SpotifyType::Album {
                                                    Some(coll_title.clone())
                                                } else {
                                                    None
                                                }
                                            });
                                        let t_dur_s = item.get("duration").and_then(|v| v.as_u64());
                                        if let Some(ds) = t_dur_s {
                                            total_secs = total_secs.saturating_add(ds);
                                        }
                                        let t_thumb = normalize_spotify_thumb(
                                            item.get("thumbnail").and_then(|v| v.as_str()),
                                        )
                                        .or_else(|| first_thumb.clone());
                                        let t_prev = item
                                            .get("previewUrl")
                                            .and_then(|v| v.as_str())
                                            .map(|s| s.to_string());

                                        track_items.push(TrackItem {
                                            id: if !t_id.is_empty() {
                                                t_id
                                            } else {
                                                format!("track-{}", idx + 1)
                                            },
                                            position: (idx + 1) as u32,
                                            title: t_title,
                                            artist: t_artist,
                                            album: t_album,
                                            duration_ms: t_dur_s.map(|d| d * 1000),
                                            thumbnail: t_thumb,
                                            preview_url: t_prev,
                                        });
                                    }

                                    let coll_name = if kind == SpotifyType::Album {
                                        "album"
                                    } else {
                                        "playlist"
                                    };
                                    resolved = Some(MediaInfo {
                                        url: canonical_url.clone(),
                                        provider: "spotify".to_string(),
                                        title: coll_title,
                                        author: first_artist,
                                        thumbnail: first_thumb,
                                        duration: if total_secs > 0 { Some(total_secs) } else { first_duration },
                                        formats: formats.clone(),
                                        description: Some(format!(
                                            "Spotify {} • {} tracks",
                                            coll_name,
                                            track_items.len()
                                        )),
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
                                    resolved = Some(MediaInfo {
                                        url: canonical_url.clone(),
                                        provider: "spotify".to_string(),
                                        title: first_title.to_string(),
                                        author: first_artist,
                                        thumbnail: first_thumb,
                                        duration: first_duration,
                                        formats: formats.clone(),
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
    }

    // Stage 3: Guarantee song cover artwork via official Spotify oEmbed if missing or if stages 1 & 2 failed
    if let Some(mut info) = resolved {
        if info.thumbnail.is_none() {
            if let Some((_, Some(oembed_thumb))) = fetch_spotify_oembed(&canonical_url).await {
                if let Some(ref mut tracks) = info.tracks {
                    for tr in tracks.iter_mut() {
                        if tr.thumbnail.is_none() {
                            tr.thumbnail = Some(oembed_thumb.clone());
                        }
                    }
                }
                info.thumbnail = Some(oembed_thumb);
            }
        }
        return Ok(info);
    }

    if let Some((oembed_title, oembed_thumb)) = fetch_spotify_oembed(&canonical_url).await {
        let is_coll = matches!(kind, SpotifyType::Album | SpotifyType::Playlist);
        if !is_coll {
            let final_title = oembed_title.unwrap_or_else(|| format!("Spotify Track ({id})"));
            return Ok(MediaInfo {
                url: canonical_url,
                provider: "spotify".to_string(),
                title: final_title.clone(),
                author: None,
                thumbnail: oembed_thumb,
                duration: None,
                formats,
                description: Some(format!("Spotify Track • {final_title}")),
                is_collection: Some(false),
                collection_type: None,
                tracks: None,
            });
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
            args.push(format!("ffmpeg:-metadata title=\"{}\"", t.replace('"', "\\\"")));
        }
    }

    if let Some(a) = author {
        if !a.trim().is_empty() {
            args.push("--postprocessor-args".to_string());
            args.push(format!("ffmpeg:-metadata artist=\"{}\"", a.replace('"', "\\\"")));
        }
    }

    if let Some(alb) = album {
        if !alb.trim().is_empty() {
            args.push("--postprocessor-args".to_string());
            args.push(format!("ffmpeg:-metadata album=\"{}\"", alb.replace('"', "\\\"")));
        }
    }

    args.push(search_query.to_string());
    args
}
