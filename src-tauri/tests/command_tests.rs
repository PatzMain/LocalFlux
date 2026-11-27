use localflux_lib::media::formats::{RequestedFormat, RequestedQuality};
use localflux_lib::providers::detect_provider;
use localflux_lib::providers::spotify::{parse_spotify_url, verify_spotify_download_allowed, SpotifyType};
use localflux_lib::providers::tiktok::{
    extract_video_id as extract_tiktok_id, is_tiktok_url, is_tiktok_video_url,
    normalize_tiktok_url_sync,
};
use localflux_lib::providers::twitter::{
    extract_status_id as extract_twitter_id, is_twitter_url, normalize_twitter_url_sync,
};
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

    let embed_html = r#"<!doctype html><html><body><script id="__NEXT_DATA__" type="application/json">{
        "props":{"pageProps":{"state":{"data":{"entity":{
            "name":"Never Gonna Give You Up",
            "artists":[{"name":"Rick Astley"}],
            "duration":214000,
            "visualIdentity":{"image":[
                {"url":"https://image-cdn-ak.spotifycdn.com/image/small","maxWidth":64},
                {"url":"https://image-cdn-ak.spotifycdn.com/image/large640","maxWidth":640},
                {"url":"https://image-cdn-ak.spotifycdn.com/image/mid300","maxWidth":300}
            ]}
        }}}}}
    }</script></body></html>"#;
    let parsed_embed = localflux_lib::providers::spotify::parse_spotify_embed_html(
        embed_html,
        track_url,
        &SpotifyType::Track,
        &[],
    )
    .expect("Should parse embed HTML with 640px artwork");
    assert_eq!(parsed_embed.title, "Never Gonna Give You Up");
    assert_eq!(parsed_embed.author.as_deref(), Some("Rick Astley"));
    assert_eq!(
        parsed_embed.thumbnail.as_deref(),
        Some("https://image-cdn-ak.spotifycdn.com/image/large640")
    );
    assert_eq!(parsed_embed.duration, Some(214));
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

#[test]
fn test_twitter_url_detection_and_normalization() {
    let x_url = "https://x.com/LocalFluxApp/status/1789123456789012345";
    let twitter_url = "https://twitter.com/LocalFluxApp/status/1789123456789012345?s=20";
    let tco_url = "https://t.co/abC123xyz";
    let direct_status = "https://x.com/i/web/status/1789123456789012345";

    assert!(is_twitter_url(x_url));
    assert!(is_twitter_url(twitter_url));
    assert!(is_twitter_url(tco_url));
    assert!(is_twitter_url(direct_status));
    assert!(!is_twitter_url("https://x.com/LocalFluxApp"));
    assert!(!is_twitter_url("https://other-domain.com/status/12345"));

    let norm1 = normalize_twitter_url_sync(x_url).expect("Should normalize x.com");
    assert_eq!(norm1, "https://twitter.com/i/web/status/1789123456789012345");

    let norm2 = normalize_twitter_url_sync(twitter_url).expect("Should normalize twitter.com with query");
    assert_eq!(norm2, "https://twitter.com/i/web/status/1789123456789012345");

    let norm3 = normalize_twitter_url_sync(tco_url).expect("Should accept t.co");
    assert_eq!(norm3, "https://t.co/abC123xyz");

    assert_eq!(extract_twitter_id(x_url), Some("1789123456789012345".to_string()));
    assert_eq!(detect_provider(x_url), "twitter_x");
    assert_eq!(detect_provider(tco_url), "twitter_x");
}

#[test]
fn test_tiktok_url_detection_and_normalization() {
    let desktop_url = "https://www.tiktok.com/@user/video/7301234567890123456?is_from_webapp=1";
    let short_vm = "https://vm.tiktok.com/ZMabcdefg/";
    let short_vt = "https://vt.tiktok.com/ZMhijklmn/";
    let app_share_t = "https://www.tiktok.com/t/ZT8abc123/";
    let mobile_v = "https://m.tiktok.com/v/7301234567890123456.html";
    let profile_url = "https://www.tiktok.com/@user";

    assert!(is_tiktok_url(desktop_url));
    assert!(is_tiktok_url(short_vm));
    assert!(is_tiktok_url(short_vt));
    assert!(is_tiktok_url(app_share_t));
    assert!(is_tiktok_url(mobile_v));
    assert!(is_tiktok_url(profile_url));

    assert!(is_tiktok_video_url(desktop_url));
    assert!(is_tiktok_video_url(short_vm));
    assert!(is_tiktok_video_url(app_share_t));
    assert!(is_tiktok_video_url(mobile_v));
    assert!(!is_tiktok_video_url(profile_url), "Profile URL should not be marked as a video URL");

    let norm_desktop = normalize_tiktok_url_sync(desktop_url).expect("Should normalize desktop video");
    assert_eq!(norm_desktop, "https://www.tiktok.com/video/7301234567890123456");

    let norm_short = normalize_tiktok_url_sync(short_vm).expect("Should accept short link");
    assert_eq!(norm_short, "https://vm.tiktok.com/ZMabcdefg/");

    let norm_app_share = normalize_tiktok_url_sync(app_share_t).expect("Should accept app share link");
    assert_eq!(norm_app_share, "https://www.tiktok.com/t/ZT8abc123/");

    // Profile URL should fail normalization
    assert!(normalize_tiktok_url_sync(profile_url).is_err());

    assert_eq!(extract_tiktok_id(desktop_url), Some("7301234567890123456".to_string()));
    assert_eq!(extract_tiktok_id(mobile_v), Some("7301234567890123456".to_string()));
    assert_eq!(detect_provider(desktop_url), "tiktok");
    assert_eq!(detect_provider(short_vm), "tiktok");
    assert_eq!(detect_provider(app_share_t), "tiktok");
}

#[test]
fn test_twitch_url_detection_and_normalization() {
    use localflux_lib::providers::twitch::{
        extract_twitch_media, is_twitch_url, normalize_twitch_url_sync, TwitchMedia,
    };

    let vod_url = "https://www.twitch.tv/videos/2882888067";
    let clip_domain_url = "https://clips.twitch.tv/TangentialBillowingJalapenoYee";
    let channel_clip_url = "https://www.twitch.tv/shroud/clip/TangentialBillowingJalapenoYee";
    let non_media_url = "https://www.twitch.tv/shroud";

    assert!(is_twitch_url(vod_url));
    assert!(is_twitch_url(clip_domain_url));
    assert!(is_twitch_url(channel_clip_url));
    assert!(is_twitch_url(non_media_url));

    assert_eq!(
        extract_twitch_media(vod_url),
        Some(TwitchMedia::Vod {
            id: "2882888067".to_string()
        })
    );
    assert_eq!(
        extract_twitch_media(clip_domain_url),
        Some(TwitchMedia::Clip {
            slug: "TangentialBillowingJalapenoYee".to_string()
        })
    );
    assert_eq!(
        extract_twitch_media(channel_clip_url),
        Some(TwitchMedia::Clip {
            slug: "TangentialBillowingJalapenoYee".to_string()
        })
    );
    assert_eq!(extract_twitch_media(non_media_url), None);

    let norm_vod = normalize_twitch_url_sync(vod_url).expect("Should normalize VOD");
    assert_eq!(norm_vod, "https://www.twitch.tv/videos/2882888067");

    let norm_clip = normalize_twitch_url_sync(channel_clip_url).expect("Should normalize Clip");
    assert_eq!(norm_clip, "https://clips.twitch.tv/TangentialBillowingJalapenoYee");

    assert!(normalize_twitch_url_sync(non_media_url).is_err());
    assert_eq!(detect_provider(vod_url), "twitch");
    assert_eq!(detect_provider(clip_domain_url), "twitch");
}

