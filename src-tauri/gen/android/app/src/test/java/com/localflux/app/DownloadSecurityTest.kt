package com.localflux.app

import java.io.File
import org.junit.Assert.*
import org.junit.Test

class DownloadSecurityTest {
    @Test fun jobIdsCannotEscapeScratchDirectory() {
        for (id in listOf("job-abc123", "b055e1d8-9734-4120-ab64-7757a7fe02ce")) assertTrue(DownloadSecurity.isSafeJobId(id))
        for (id in listOf("", ".", "..", "../../files", "a/../../files", "a\\..\\files", "bad\u0000id", "a".repeat(81))) {
            assertFalse(id, DownloadSecurity.isSafeJobId(id))
        }
    }

    @Test fun mediaUrlsCannotBeOptionsLocalFilesOrCredentials() {
        assertEquals("example.com", DownloadSecurity.mediaHost("https://example.com/media.mp4"))
        assertEquals("open.spotify.com", DownloadSecurity.mediaHost("spotify:track:abc123"))
        for (url in listOf("--exec=touch marker", "file:///etc/passwd", "ftp://example.com/media.mp4", "https://user:pass@example.com/media.mp4", "https://example.com/me\ndia.mp4")) {
            assertTrue(url, runCatching { DownloadSecurity.mediaHost(url) }.isFailure)
        }
        assertFalse(DownloadSecurity.belongsTo("tiktok.com.evil.example", "tiktok.com"))
        assertTrue(DownloadSecurity.belongsTo("vm.tiktok.com", "tiktok.com"))
    }

    @Test fun exportsCannotReadPrivateFilesOrSiblingDirectories() {
        val root = File(System.getProperty("java.io.tmpdir"), "localflux-test-${java.util.UUID.randomUUID()}")
        try {
            val cache = File(root, "cache").apply { mkdirs() }
            val scratch = DownloadSecurity.scratchDirectory(cache, "job-abc123").apply { mkdirs() }
            val media = File(scratch, "song.mp3").apply { writeText("media") }
            assertTrue(DownloadSecurity.isScratchMediaFile(media, cache))
            val privateFile = File(root, "files/settings.mp3").apply { parentFile.mkdirs(); writeText("private") }
            assertFalse(DownloadSecurity.isScratchMediaFile(privateFile, cache))
            val adjacentFile = File(root, "cache-other/localflux_scratch_job-abc123/song.mp3").apply { parentFile.mkdirs(); writeText("private") }
            assertFalse(DownloadSecurity.isScratchMediaFile(adjacentFile, cache))
            assertFalse(DownloadSecurity.isScratchMediaFile(File(scratch, "../../files/settings.mp3"), cache))
            val stateFile = File(scratch, "state.json").apply { writeText("private") }
            assertFalse(DownloadSecurity.isScratchMediaFile(stateFile, cache))
        } finally {
            root.deleteRecursively()
        }
    }
}
