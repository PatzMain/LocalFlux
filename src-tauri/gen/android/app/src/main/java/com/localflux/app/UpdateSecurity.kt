package com.localflux.app

import java.net.URL

internal object UpdateSecurity {
    fun isTrustedUrl(url: URL): Boolean {
        if (url.protocol != "https" || url.userInfo != null || (url.port != -1 && url.port != 443)) return false
        val host = url.host.lowercase()
        return host in setOf("github.com", "api.github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com", "github-releases.githubusercontent.com") ||
            (host.startsWith("github-production-release-asset-") && host.endsWith(".amazonaws.com"))
    }

    fun mayAuthenticate(url: URL): Boolean = isTrustedUrl(url) && url.host.equals("api.github.com", true)

    fun isSafeFileName(name: String): Boolean = name.isNotBlank() && name != "." && name != ".." &&
        !name.contains('/') && !name.contains('\\') && !name.contains(':') && name.none { it.code < 32 }
}
