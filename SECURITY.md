# Security

Please report vulnerabilities privately through the repository's GitHub security advisory channel when enabled. Include the affected version, reproduction steps and impact; never include live credentials in a public issue. If private reporting is unavailable, contact the maintainer privately before disclosing details.

## Trust boundaries

- Provider metadata, download URLs, filenames and release information are untrusted inputs.
- The app renders provider text through React escaping and uses a content security policy with no remote scripts or embedded frames.
- Tauri's frontend has no direct shell or filesystem plugin permissions. Explicit native commands still perform local downloads and file operations.
- The local development API requires same-origin loopback requests and caps request bodies at 64 KiB.
- Update downloads require trusted HTTPS hosts. Credentials are sent only to GitHub's API; optional user tokens remain in memory and old plaintext token storage is removed.
- Android update installation is limited to the private updates cache and checks package identity and the currently installed signing certificate. Android's installer performs signature validation before installation.
- APKs and media engines are trusted executable code. Only use release artifacts and binaries from sources you trust.

## Private files

Environment files, signing properties, local build paths and key files are ignored by Git. Do not force-add them. If a credential leaks, revoke or rotate it before cleaning history. Removing a file from the latest commit does not remove old Git objects.

Current safeguards reduce exposure but do not establish that every dependency or execution path is vulnerability-free. Consult the dated readiness report before releasing.
