import java.io.File
import org.apache.tools.ant.taskdefs.condition.Os
import org.gradle.api.DefaultTask
import org.gradle.api.GradleException
import org.gradle.api.logging.LogLevel
import org.gradle.api.tasks.Input
import org.gradle.api.tasks.TaskAction

open class BuildTask : DefaultTask() {
    @Input
    var rootDirRel: String? = null
    @Input
    var target: String? = null
    @Input
    var release: Boolean? = null

    @TaskAction
    fun assemble() {
        val targetName = target ?: "aarch64"
        val arch = when (targetName) {
            "aarch64" -> "arm64-v8a"
            "armv7" -> "armeabi-v7a"
            "i686" -> "x86"
            else -> "x86_64"
        }
        val rustTarget = when (targetName) {
            "aarch64" -> "aarch64-linux-android"
            "armv7" -> "armv7-linux-androideabi"
            "i686" -> "i686-linux-android"
            else -> "x86_64-linux-android"
        }
        val profile = if (release == true) "release" else "debug"

        val rootDir = File(project.projectDir, rootDirRel ?: "../../../")
        val soFile = File(rootDir, "target/$rustTarget/$profile/liblocalflux_lib.so")
        val candidate = if (soFile.exists()) soFile else if (release != true) File(rootDir, "target/$rustTarget/debug/liblocalflux_lib.so") else null
        val jniDir = File(project.projectDir, "src/main/jniLibs/$arch")
        jniDir.mkdirs()
        val destFile = File(jniDir, "liblocalflux_lib.so")

        if (candidate != null && candidate.exists()) {
            println("LocalFlux Android Build: Copying precompiled ${candidate.absolutePath} to ${destFile.absolutePath}")
            candidate.copyTo(destFile, overwrite = true)
            return
        }

        val executable = """npm"""
        try {
            runTauriCli(executable)
        } catch (e: Exception) {
            if (Os.isFamily(Os.FAMILY_WINDOWS)) {
                val fallbacks = listOf(
                    "$executable.cmd",
                    "$executable.bat",
                    "$executable.exe",
                )
                var lastException: Exception = e
                for (fallback in fallbacks) {
                    try {
                        runTauriCli(fallback)
                        return
                    } catch (fallbackException: Exception) {
                        lastException = fallbackException
                    }
                }
                throw lastException
            } else {
                throw e
            }
        }

        if (soFile.exists() && !destFile.exists()) {
            soFile.copyTo(destFile, overwrite = true)
        }
    }

    fun runTauriCli(executable: String) {
        val rootDirRel = rootDirRel ?: throw GradleException("rootDirRel cannot be null")
        val target = target ?: throw GradleException("target cannot be null")
        val release = release ?: throw GradleException("release cannot be null")
        val args = listOf("run", "--", "tauri", "android", "android-studio-script")

        project.exec {
            workingDir(File(project.projectDir, rootDirRel))
            executable(executable)
            args(args)
            if (project.logger.isEnabled(LogLevel.DEBUG)) {
                args("-vv")
            } else if (project.logger.isEnabled(LogLevel.INFO)) {
                args("-v")
            }
            if (release) {
                args("--release")
            }
            args(listOf("--target", target))
        }.assertNormalExitValue()
    }
}