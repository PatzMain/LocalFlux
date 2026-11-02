package com.localflux.app

import android.content.ClipboardManager
import android.content.Context

internal object ClipboardAccess {
    /** Call on the UI thread in response to the focused user's Paste action. */
    fun read(context: Context): String {
        val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
            ?: return ""
        val clip = clipboard.primaryClip ?: return ""
        if (clip.itemCount == 0) return ""
        // Never dereference clipboard content URIs or log private clipboard contents.
        val item = clip.getItemAt(0)
        val text = item.text?.toString()
            ?: item.intent?.dataString
            ?: item.uri?.toString()
            ?: item.coerceToText(context).toString()
        require(text.length <= 16_384) { "Copy just the media link and try again" }
        return text
    }
}
