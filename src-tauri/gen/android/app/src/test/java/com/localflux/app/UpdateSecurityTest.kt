package com.localflux.app

import java.net.URL
import org.junit.Assert.*
import org.junit.Test

class UpdateSecurityTest {
    @Test fun updateUrlsRequireTrustedHttpsHosts() {
        assertTrue(UpdateSecurity.isTrustedUrl(URL("https://api.github.com/repos/PatzMain/LocalFlux/releases/assets/1")))
        assertTrue(UpdateSecurity.isTrustedUrl(URL("https://release-assets.githubusercontent.com/asset")))
        for (url in listOf("http://api.github.com/file", "https://api.github.com.evil.example/file", "https://evil.example/github-production-release-asset", "https://user:pass@api.github.com/file", "https://api.github.com:8443/file")) {
            assertFalse(url, UpdateSecurity.isTrustedUrl(URL(url)))
        }
    }
    @Test fun credentialsOnlyGoToGithubApi() {
        assertTrue(UpdateSecurity.mayAuthenticate(URL("https://api.github.com/file")))
        assertFalse(UpdateSecurity.mayAuthenticate(URL("https://github.com/file")))
        assertFalse(UpdateSecurity.mayAuthenticate(URL("https://release-assets.githubusercontent.com/file")))
    }
    @Test fun filenamesCannotEscapeDestinationDirectory() {
        assertTrue(UpdateSecurity.isSafeFileName("My song.mp3"))
        for (name in listOf("", ".", "..", "../file.mp3", "C:\\file.mp3", "sub/file.mp3", "bad\u0000name")) {
            assertFalse(name, UpdateSecurity.isSafeFileName(name))
        }
    }
}
