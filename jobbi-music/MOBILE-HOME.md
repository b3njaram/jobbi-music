# Jobbi Home mobile previews

Every change to native Android/iOS source on main triggers the **Publish Jobbi Home mobile previews** workflow. It creates a public GitHub prerelease only when both native builds finish. Versions are read from their real build metadata. Each release uses a new run-number/attempt tag and includes SHA-256 checksums, so the Jobbi Home dashboard can discover the newest successful preview instead of using an expired Actions artifact.

The Home builds have separate package/bundle identifiers and use the reserved `https://music.example.invalid` default, not a personal NAS. Enter your own private HTTPS Jobbi Music URL. No credentials are packaged.

Android is a debug-signed preview, not an official production release. Its cached signing key is best-effort: if the key expires or is regenerated, Android can require reinstalling and local downloads may be lost. iOS is an unsigned device IPA, requiring appropriate signing and provisioning; no direct install or App Store distribution is implied. Keep the browser client as the supported option until native builds are qualified. Production signing and distribution should use a controlled, durable signing identity.

The standard personal native and WebView builds remain separate.
