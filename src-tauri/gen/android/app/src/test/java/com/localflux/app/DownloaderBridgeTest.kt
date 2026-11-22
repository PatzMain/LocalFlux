package com.localflux.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DownloaderBridgeTest {

    @Test
    fun buildCoverArtFfmpegArgs_includesApicFrontCoverAndResize() {
        val args = DownloaderBridge.buildCoverArtFfmpegArgs(
            inputMp3 = "/tmp/raw.mp3",
            outputMp3 = "/tmp/out.mp3",
            title = "Neon Dreams",
            artist = "Synth Artist",
            album = "Cyber LP",
            coverPath = "/tmp/cover.img"
        )

        assertTrue(args.contains("-map"))
        assertTrue(args.contains("0:a:0"))
        assertTrue(args.contains("1:v:0"))
        assertTrue(args.contains("mjpeg"))
        assertTrue(args.contains("yuvj420p"))
        assertTrue(args.contains("attached_pic"))
        assertTrue(args.contains("title=Album cover"))
        assertTrue(args.contains("comment=Cover (front)"))
        assertTrue(args.contains("title=Neon Dreams"))
        assertTrue(args.contains("artist=Synth Artist"))
        assertTrue(args.contains("album=Cyber LP"))
        assertTrue(args.contains("-id3v2_version"))
        assertTrue(args.contains("3"))
    }

    @Test
    fun buildCoverArtFfmpegArgs_stripsSpotifyAsArtistAndFallsBackWithoutCover() {
        val args = DownloaderBridge.buildCoverArtFfmpegArgs(
            inputMp3 = "/tmp/raw.mp3",
            outputMp3 = "/tmp/out.mp3",
            title = "Track One",
            artist = "Spotify",
            album = null,
            coverPath = null
        )

        assertFalse(args.contains("attached_pic"))
        assertFalse(args.any { it.startsWith("artist=") })
        assertTrue(args.contains("title=Track One"))
    }

    @Test
    fun extractYouTubeVideoId_handlesAllStandardAndLiveUrls() {
        assertEquals("dQw4w9WgXcQ", DownloaderBridge.extractYouTubeVideoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ"))
        assertEquals("dQw4w9WgXcQ", DownloaderBridge.extractYouTubeVideoId("https://youtu.be/dQw4w9WgXcQ?t=10"))
        assertEquals("dQw4w9WgXcQ", DownloaderBridge.extractYouTubeVideoId("https://www.youtube.com/shorts/dQw4w9WgXcQ"))
        assertEquals("dQw4w9WgXcQ", DownloaderBridge.extractYouTubeVideoId("https://www.youtube.com/live/dQw4w9WgXcQ?feature=share"))
        assertEquals("dQw4w9WgXcQ", DownloaderBridge.extractYouTubeVideoId("https://music.youtube.com/watch?v=dQw4w9WgXcQ"))
        assertNull(DownloaderBridge.extractYouTubeVideoId("https://example.com/not-youtube"))
    }

    @Test
    fun isDirectMediaUrl_detectsAudioAndVideoWithQueryParams() {
        assertTrue(DownloaderBridge.isDirectMediaUrl("https://cdn.example.com/tracks/song.mp3?token=abc"))
        assertTrue(DownloaderBridge.isDirectMediaUrl("https://cdn.example.com/video/clip.mp4"))
        assertTrue(DownloaderBridge.isDirectMediaUrl("https://cdn.example.com/audio/lossless.flac"))
        assertFalse(DownloaderBridge.isDirectMediaUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ"))
        assertFalse(DownloaderBridge.isDirectMediaUrl("https://open.spotify.com/track/123456"))
    }

    @Test
    fun sanitizeFilename_preservesUnicodeAndStripsIllegalChars() {
        assertEquals("Artist_Song.mp3", DownloaderBridge.sanitizeFilename("Artist/Song?.mp3"))
        assertEquals("夜に駆ける - YOASOBI.mp3", DownloaderBridge.sanitizeFilename("夜に駆ける - YOASOBI.mp3"))
        assertEquals("media.mp3", DownloaderBridge.sanitizeFilename("...mp3"))
    }
}
