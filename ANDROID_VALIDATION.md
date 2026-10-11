# Android batch recovery validation

## Automated coverage

- Frontend store submits 51, 100 and 500 songs in one admission, reuses stable IDs after a missing acknowledgement, replays the admission journal after reopening, retains metadata/destinations, and ignores stale updates. Android progress does not rewrite localStorage.
- Robolectric runs the real SQLiteOpenHelper database with 51/100/500 songs, database reopen, atomic batch rollback on simulated full storage, migration rollback/retry, destination repair, terminal-state preservation and idempotent submission.
- The real native worker uses controlled job responses to process 100 songs with peak concurrency one, continue after network failure, retain unfinished jobs on service timeout, skip cancelled jobs, pause on revoked folder access, and reconcile completed/incomplete exports before retrying in both new and existing processes.
- Native clipboard tests cover copied links, an empty clipboard and oversized content. Browser interaction checks cover native Paste when browser clipboard permission fails, denied and empty clipboard feedback, and 500-song playlist/queue/history pagination.
- Browser layout checks cover all four screens at 320×740, 360×800, 390×844, 600×800, 768×1024, 820×1180, 1024×768, 1440×900, 640×360 and 360×320, including the playlist enqueue button above mobile navigation.
- Frontend tests, TypeScript, Rust tests, Android unit tests and the full release build must pass before publishing.

## Physical-device acceptance still required

No Android device was attached during this implementation. Automated checks do not establish that a physical 100-song run is crash-free. Install the local signed APK and record `adb logcat` and periodic `adb shell dumpsys meminfo com.localflux.app` during the following checks:

1. Download a 100-song batch. Verify one active song, every admitted job retained, responsive scrolling and memory that settles instead of growing throughout the batch.
2. Kill the process during admission, download and export, then reopen. Verify completed files are retained, cancelled jobs remain cancelled, and remaining songs wait for Resume.
3. Switch apps, lock/unlock the screen and recreate the Activity while downloading. Verify the service continues where Android permits.
4. Simulate network loss, actual full storage, revoked SAF permissions and the Android dataSync timeout. Verify prompt stopping, retained jobs and successful resumption after resolving the issue.
5. Test native Paste and the keyboard in portrait/landscape, split screen, with display/font scaling and on a device with a cutout/gesture navigation.

The foreground timeout policy follows [Android's dataSync service guidance](https://developer.android.com/develop/background-work/services/fgs/timeout). Keyboard resizing follows [Android's insets guidance](https://developer.android.com/develop/ui/views/layout/sw-keyboard).
