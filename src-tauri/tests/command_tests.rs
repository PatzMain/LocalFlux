use localflux_lib::media::formats::{RequestedFormat, RequestedQuality};
use localflux_lib::providers::spotify::{parse_spotify_url, verify_spotify_download_allowed, SpotifyType};
use localflux_lib::providers::youtube::{
    build_ytdlp_download_args, is_youtube_url, normalize_youtube_url,
};

#[test]
fn test_youtube_url_normalization() {
    let watch_url = "https://www.youtube.com/watch?v=dQw4w9WgXcQ&feature=share";
    let normalized = normalize_youtube_url(watch_url).expect("Should normalize watch URL");
    assert_eq!(normalized, "https://www.youtube.com/watch?v=dQw4w9WgXcQ");

    let short_url = "https://youtu.be/dQw4w9WgXcQ?si=abcdef";
    let normalized_short = normalize_youtube_url(short_url).expect("Should normalize short URL");
    assert_eq!(normalized_short, "https://www.youtube.com/watch?v=dQw4w9WgXcQ");

    let shorts_url = "https://www.youtube.com/shorts/dQw4w9WgXcQ";
    let normalized_shorts = normalize_youtube_url(shorts_url).expect("Should normalize shorts URL");
    assert_eq!(normalized_shorts, "https://www.youtube.com/watch?v=dQw4w9WgXcQ");

    let invalid = "https://invalid-site.com/video/123";
    assert!(!is_youtube_url(invalid));
    assert!(normalize_youtube_url(invalid).is_err());
}

#[test]
fn test_spotify_support() {
    let track_url = "https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT";
    let (kind, id) = parse_spotify_url(track_url).expect("Should parse Spotify track");
    assert_eq!(kind, SpotifyType::Track);
    assert_eq!(id, "4cOdK2wGLETKBW3PvgPWqT");

    let uri = "spotify:track:4cOdK2wGLETKBW3PvgPWqT";
    let (uri_kind, uri_id) = parse_spotify_url(uri).expect("Should parse Spotify URI");
    assert_eq!(uri_kind, SpotifyType::Track);
    assert_eq!(uri_id, "4cOdK2wGLETKBW3PvgPWqT");

    assert!(verify_spotify_download_allowed().is_ok());

    let query = localflux_lib::providers::spotify::build_spotify_search_query(
        Some("Cyndi Lauper"),
        Some("Girls Just Want to Have Fun"),
        track_url,
    );
    assert_eq!(query, "ytsearch1:Cyndi Lauper - Girls Just Want to Have Fun Official Audio");

    let args = localflux_lib::providers::spotify::build_spotify_download_args(
        &query,
        "/tmp/output.%(ext)s",
        RequestedQuality::Best,
        "ffmpeg",
        Some("Cyndi Lauper"),
        Some("Girls Just Want to Have Fun"),
        Some("She's So Unusual"),
    );
    assert!(args.contains(&"--audio-format".to_string()));
    assert!(args.contains(&"mp3".to_string()));
    assert!(args.contains(&"--embed-thumbnail".to_string()));
}

#[test]
fn test_youtube_download_args_generation() {
    let url = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
    let template = "/tmp/%(title)s.%(ext)s";
    let ffmpeg = "ffmpeg";

    // MP3 audio extraction
    let mp3_args = build_ytdlp_download_args(
        url,
        template,
        RequestedFormat::Mp3,
        RequestedQuality::Best,
        ffmpeg,
    );
    assert!(mp3_args.contains(&"-x"));
    assert!(mp3_args.contains(&"--audio-format"));
    assert!(mp3_args.contains(&"mp3"));

    // MP4 video download with stream merging
    let mp4_args = build_ytdlp_download_args(
        url,
        template,
        RequestedFormat::Mp4,
        RequestedQuality::High,
        ffmpeg,
    );
    assert!(mp4_args.contains(&"--merge-output-format"));
    assert!(mp4_args.contains(&"mp4"));
    assert!(mp4_args.contains(&"--postprocessor-args"));
    assert!(mp4_args.contains(&"ffmpeg:-movflags +faststart"));
}
