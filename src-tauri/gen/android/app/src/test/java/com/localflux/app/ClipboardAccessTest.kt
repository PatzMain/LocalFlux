package com.localflux.app

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [28], manifest = Config.NONE)
class ClipboardAccessTest {
    private val context = RuntimeEnvironment.getApplication() as Context
    private val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager

    @Test fun readsCopiedLinksUsingNativeClipboard() {
        clipboard.setPrimaryClip(ClipData.newPlainText("link", "https://open.spotify.com/track/abc"))
        assertEquals("https://open.spotify.com/track/abc", ClipboardAccess.read(context))
    }
    @Test fun emptyClipboardReturnsEmptyText() {
        clipboard.clearPrimaryClip()
        assertEquals("", ClipboardAccess.read(context))
    }
    @Test fun rejectsUnboundedClipboardText() {
        clipboard.setPrimaryClip(ClipData.newPlainText("text", "x".repeat(20_000)))
        assertThrows(IllegalArgumentException::class.java) { ClipboardAccess.read(context) }
    }
}
