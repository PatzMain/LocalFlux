package com.localflux.app

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [29, 34])
class ClipboardAccessTest {

    @Test
    fun readPlainText_readsTrimmedAndBoundedClipboard() {
        val context = RuntimeEnvironment.getApplication()
        val manager = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager

        manager.setPrimaryClip(ClipData.newPlainText("url", "  https://youtu.be/dQw4w9WgXcQ  "))
        assertEquals("https://youtu.be/dQw4w9WgXcQ", ClipboardAccess.readPlainText(context))

        val huge = "a".repeat(ClipboardAccess.MAX_CLIP_LENGTH + 500)
        manager.setPrimaryClip(ClipData.newPlainText("big", huge))
        assertEquals(ClipboardAccess.MAX_CLIP_LENGTH, ClipboardAccess.readPlainText(context)?.length)

        manager.setPrimaryClip(ClipData.newPlainText("empty", "   "))
        assertNull(ClipboardAccess.readPlainText(context))
    }
}
