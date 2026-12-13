# IPCrazy Proxy — Official Chrome Extension (Manifest V3)

Manage and switch between your **[IPCrazy](https://ipcrazy.com)** Dynamic Residential & Static ISP proxies and custom browser-local HTTP/HTTPS/SOCKS5 profiles in one click — directly from the Chrome toolbar.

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

## Chrome Web Store Submission Assets

All store listing copy, permission justifications, and 1280×800 / 440×280 promotional graphics are ready in [`store-assets/`](store-assets/) and documented in [`store-assets/STORE_LISTING.md`](store-assets/STORE_LISTING.md).

## Related Official IPCrazy Repositories

- Website: [https://ipcrazy.com](https://ipcrazy.com)
- Documentation: [https://docs.ipcrazy.com](https://docs.ipcrazy.com)
- Free IP Diagnostics Tools: [https://ipcrazy.com/tools](https://ipcrazy.com/tools)
- Proxy Diagnostics CLI: [https://github.com/ipcrazy-com/proxy-doctor](https://github.com/ipcrazy-com/proxy-doctor)
- Code Examples (Python / Node.js / Playwright / cURL): [https://github.com/ipcrazy-com/ipcrazy-proxy-examples](https://github.com/ipcrazy-com/ipcrazy-proxy-examples)

## License

MIT © [IPCrazy](https://ipcrazy.com)
