package com.localflux.app

import kotlinx.coroutines.cancel
import org.junit.After
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import java.io.ByteArrayInputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [28], manifest = Config.NONE)
class DownloadResourcesTest {
    private val context = RuntimeEnvironment.getApplication()
    private val runtime = DownloadRuntime(context, "resources-test.db")

    private class Response(content: String = "{}") : HttpURLConnection(URL("https://example.test/metadata")) {
        var disconnected = false
        var streamClosed = false
        private val input = object : ByteArrayInputStream(content.toByteArray()) {
            override fun close() { streamClosed = true; super.close() }
        }
        override fun connect() = Unit
        override fun disconnect() { disconnected = true }
        override fun usingProxy(): Boolean = false
        override fun getInputStream() = input
    }

    @After fun cleanup() {
        runtime.scope.cancel()
        runtime.database.close()
        context.deleteDatabase("resources-test.db")
    }

    @Test fun closesStreamAndDisconnectsAfterSuccess() {
        val connection = Response("{\"ok\":true}")
        val result = runtime.engine.withHttpConnection(connection) { runtime.engine.readMetadata(it) }
        assertEquals("{\"ok\":true}", result)
        assertTrue(connection.streamClosed)
        assertTrue(connection.disconnected)
    }

    @Test fun oversizedMetadataClosesStreamAndDisconnectsAfterFailure() {
        val connection = Response("x".repeat(16_384))
        assertThrows(IOException::class.java) {
            runtime.engine.withHttpConnection(connection) { runtime.engine.readMetadata(it, 1024) }
        }
        assertTrue(connection.streamClosed)
        assertTrue(connection.disconnected)
    }

    @Test fun interruptionDisconnectsActiveRequestImmediately() {
        val connection = Response()
        runtime.engine.withHttpConnection(connection) {
            runtime.engine.interrupt("job-0")
            assertTrue(connection.disconnected)
        }
    }
}
