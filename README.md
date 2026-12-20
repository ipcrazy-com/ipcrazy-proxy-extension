# IPCrazy Proxy — Official Chrome Extension (Manifest V3)

**Language:** [English](README.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · [Русский](README.ru.md)

Manage and switch between your **[IPCrazy](https://ipcrazy.com)** Dynamic Residential & Static ISP proxies and custom browser-local HTTP/HTTPS/SOCKS5 profiles in one click — directly from the Chrome toolbar.

> **Chrome Web Store**: `v1.0.0` is **LIVE** on the Chrome Web Store!
>
> - **Chrome Web Store (Recommended — 1-Click Install & Auto-Updates)**: [Add IPCrazy Proxy to Chrome](https://chromewebstore.google.com/detail/ipcrazy-proxy/gconplafmabijincjjiocmlkbgilenoh)
> - **Offline ZIP (Fast Mirror)**: [ipcrazy.com/downloads/ipcrazy-proxy-v1.0.0.zip](https://ipcrazy.com/downloads/ipcrazy-proxy-v1.0.0.zip)
> - **GitHub Release**: [Releases → v1.0.0](https://github.com/ipcrazy-com/ipcrazy-proxy-extension/releases/latest) (`SHA-256: a5c9db3b224307b3ae19f4bf7030bb8141e2a22bebf49dc07ad2d762799b2fd2`)
> - **Product Page**: [ipcrazy.com/chrome-extension](https://ipcrazy.com/chrome-extension) / [中文介绍页](https://ipcrazy.com/zh/chrome-extension)

### Quick Install

1. Open the **[IPCrazy Proxy Chrome Web Store page](https://chromewebstore.google.com/detail/ipcrazy-proxy/gconplafmabijincjjiocmlkbgilenoh)** and click **Add to Chrome**.
2. Pin **IPCrazy Proxy** to your toolbar for one-click switching.

*(Need offline / air-gapped installation? Download `ipcrazy-proxy-v1.0.0.zip`, unzip it, open `chrome://extensions/`, enable **Developer mode**, and click **Load unpacked**.)*

![IPCrazy Proxy — One-Click Switching](store-assets/slide-1-one-click.png)

## Features

- **One-Click Proxy Switching**: Toggle between recent, synced IPCrazy, or browser-local proxies from a lightweight toolbar popup.
- **Automatic IPCrazy Account Sync**: Reuses your signed-in session on `https://ipcrazy.com` to list Dynamic Residential sub-accounts and active Static ISP (Standard, Native & Carrier Native) endpoints without manually copying passwords.
- **Saved Dynamic Exit Rules**: Build and save country / state / city + rotating or sticky (1–120 min) presets for dynamic residential traffic.
- **Live 1-Click Exit IP Verification**: Confirm your active exit IP, country, city, ISP, and round-trip latency directly from the popup via `https://ipcrazy.com/api/tools/my-ip`.
- **Works Without an Account**: Use it standalone as a clean, privacy-first proxy switcher for any HTTP, HTTPS, or SOCKS5 proxy.
- **Smart Paste & TXT/CSV Bulk Import**: Paste standard URLs (`http://user:pass@host:port#Label`), `host:port:user:pass`, `user:pass@host:port`, key-value blocks, or `cURL` snippets for instant auto-fill — or import TXT/CSV files with preview and deduplication.
- **Automatic Proxy Authentication**: Handles HTTP/HTTPS `407` proxy authentication challenges in the background via Manifest V3 `webRequestAuthProvider` with built-in retry-loop protection.
- **Custom Bypass List**: Keep `localhost`, internal subnets, or custom domains direct.
- **8-Language UI**: English, 简体中文, Español, Deutsch, Français, 日本語, Português, and 한국어.

![Unified Workspace](store-assets/slide-2-workspace.png)

![Smart Paste Auto-Fill](store-assets/slide-3-smart-paste.png)

## Privacy & Security

- **Zero Cloud Sync**: Local proxy profiles and credentials stay exclusively in `chrome.storage.local` on your device.
- **Ephemeral Platform Credentials**: Credentials fetched from your signed-in `ipcrazy.com` account are cached only in `chrome.storage.session` (in-memory) and cleared automatically when Chrome closes.
- **No Remote Code, No Tracking**: 100% self-contained unobfuscated ES modules with zero analytics or third-party SDKs.

## Local Development & Testing

```bash
# Run unit & manifest validation tests (Node 18+)
npm test

# Build Chrome Web Store upload ZIP -> dist/ipcrazy-proxy-v1.0.0.zip
npm run build
```

### Load Unpacked in Chrome

1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select the `extension/` directory.
3. Click the **IPCrazy Proxy** icon in the toolbar to switch proxies or open the Workspace.

## Automated Release Sync (GitHub → Chrome Web Store)

Pushing a semver tag matching `extension/manifest.json` (e.g. `git tag v1.0.1 && git push origin v1.0.1`) runs [`.github/workflows/release.yml`](.github/workflows/release.yml):

1. Runs all unit/manifest tests and JS syntax checks.
2. Builds the deterministic ZIP and `SHA256SUMS.txt` and publishes them to **GitHub Releases**.
3. Uploads the exact same ZIP to Chrome Web Store (`gconplafmabijincjjiocmlkbgilenoh`) and submits it for review via [`scripts/publish-cws.mjs`](scripts/publish-cws.mjs) when repository secrets `CWS_CLIENT_ID`, `CWS_CLIENT_SECRET`, and `CWS_REFRESH_TOKEN` are configured.

## Chrome Web Store Submission Assets

All store listing copy, permission justifications, and 1280×800 / 440×280 promotional graphics are ready in [`store-assets/`](store-assets/) and documented in [`store-assets/STORE_LISTING.md`](store-assets/STORE_LISTING.md).

## Related Official IPCrazy Links

- Website: [https://ipcrazy.com](https://ipcrazy.com)
- Documentation: [https://docs.ipcrazy.com](https://docs.ipcrazy.com)
- X (Twitter): [https://x.com/IPCrazy_com](https://x.com/IPCrazy_com)
- Free IP Diagnostics Tools: [https://ipcrazy.com/tools](https://ipcrazy.com/tools)
- Proxy Diagnostics CLI: [https://github.com/ipcrazy-com/proxy-doctor](https://github.com/ipcrazy-com/proxy-doctor)
- Code Examples (Python / Node.js / Playwright / cURL): [https://github.com/ipcrazy-com/ipcrazy-proxy-examples](https://github.com/ipcrazy-com/ipcrazy-proxy-examples)

## License

MIT © [IPCrazy](https://ipcrazy.com)
