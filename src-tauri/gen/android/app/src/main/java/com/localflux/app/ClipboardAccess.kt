package com.localflux.app

import android.content.ClipboardManager
import android.content.Context

internal object ClipboardAccess {
    const val MAX_CLIP_LENGTH = 16_384

    fun readPlainText(context: Context): String? {
        val manager = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
            ?: return null
        val clip = manager.primaryClip ?: return null
        if (clip.itemCount == 0) return null

        val item = clip.getItemAt(0)
        val rawText = item.text?.toString()
            ?: item.coerceToText(context)?.toString()
            ?: return null

        val trimmed = rawText.trim()
        if (trimmed.isEmpty()) return null
        return if (trimmed.length > MAX_CLIP_LENGTH) {
            trimmed.substring(0, MAX_CLIP_LENGTH)
        } else {
            trimmed
        }
    }
}
