package com.localflux.app

import java.io.File
import java.net.URL

internal object DownloadSecurity {
    private val jobIdPattern = Regex("[A-Za-z0-9][A-Za-z0-9_-]{0,79}")
    private val spotifyUriPattern = Regex("spotify:(track|album|playlist|episode):[A-Za-z0-9]+")

    fun isSafeJobId(id: String): Boolean = jobIdPattern.matches(id)

    fun mediaHost(input: String): String {
        val trimmed = input.trim()
        require(trimmed.none { it.code < 32 || it.code == 127 }) { "URL contains control characters" }
        if (spotifyUriPattern.matches(trimmed)) return "open.spotify.com"
        val url = URL(trimmed)
        url.toURI() // Reject malformed URLs rather than letting the engine reinterpret them.
        require(url.protocol in setOf("http", "https") && url.host.isNotBlank() && url.userInfo == null) {
            "Media URL must use HTTP or HTTPS without credentials"
        }
        return url.host.lowercase()
    }

    fun belongsTo(host: String, domain: String): Boolean = host == domain || host.endsWith(".$domain")

    fun scratchDirectory(cacheDir: File, jobId: String): File {
        require(isSafeJobId(jobId)) { "Invalid download job ID" }
        val root = cacheDir.canonicalFile
        val directory = File(root, "localflux_scratch_$jobId").canonicalFile
        require(directory.parentFile == root) { "Invalid scratch directory" }
        return directory
    }

    fun isScratchMediaFile(file: File, cacheDir: File): Boolean {
        val source = file.canonicalFile
        val parent = source.parentFile ?: return false
        val prefix = "localflux_scratch_"
        return source.isFile && parent.parentFile == cacheDir.canonicalFile &&
            parent.name.startsWith(prefix) && isSafeJobId(parent.name.removePrefix(prefix)) &&
            source.extension.lowercase() in setOf("mp3", "mp4", "m4a", "webm", "ogg", "wav", "flac", "aac", "ts", "part")
    }
}
