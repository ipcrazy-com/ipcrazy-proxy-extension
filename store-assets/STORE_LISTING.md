# Chrome Web Store Listing & Submission Kit — IPCrazy Proxy

Ready-to-paste copy and permission justifications for uploading `dist/ipcrazy-proxy-v1.0.0.zip` to the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole).

---

## 1. Store Listing Fields

- **Name**: `IPCrazy Proxy`
- **Short Summary (max 132 chars)**:
  > One-click switcher for IPCrazy residential & static ISP proxies plus local HTTP/HTTPS/SOCKS5 profiles, with auto-auth & IP check.
- **Category**: `Tools` (or `Workflow & Planning`)
- **Official URL**: `https://ipcrazy.com`
- **Homepage URL**: `https://ipcrazy.com`
- **Support URL**: `https://docs.ipcrazy.com`
- **Contact Email**: `hi@ipcrazy.com`
- **Privacy Policy URL**: `https://ipcrazy.com/privacy-policy`

---

## 2. Full Description (English)

Manage and switch between your IPCrazy proxies and custom browser-local proxies in one click — directly from the Chrome toolbar.

### Key Features

• **One-Click Proxy Switching**: Quickly connect or disconnect from your recent, synced IPCrazy, or local proxies via a clean, lightweight popup.
• **Automatic IPCrazy Account Sync**: Detects your signed-in session on ipcrazy.com to access Dynamic Residential (Pay-by-GB) sub-accounts and Static ISP (Standard, Native & Carrier Native) endpoints without copying credentials manually.
• **Saved Dynamic Exit Rules**: Configure country, state/province, city, and rotating or sticky session duration (1–120 minutes) for dynamic residential traffic and save reusable exit presets.
• **Live 1-Click Exit IP Check**: Verify your active exit IP, country, city, ISP, and latency right from the toolbar popup using IPCrazy's first-party check endpoint.
• **Works Without an Account**: Add custom HTTP, HTTPS, or SOCKS5 proxies locally with zero sign-up required.
• **Smart Paste & Bulk Import**: Paste standard URLs (`http://user:pass@host:port#Label`), `host:port:user:pass`, `user:pass@host:port`, key-value blocks, or `cURL` commands for instant auto-fill — or bulk import TXT/CSV lists with live preview and deduplication.
• **Automatic Proxy Authentication**: Handles HTTP/HTTPS `407` proxy authentication challenges in the background with built-in retry loop protection, so Chrome never interrupts your workflow with repeated login prompts.
• **Custom Bypass Rules**: Exclude `localhost`, local subnets, or custom domains from proxying.
• **Privacy First**: Local proxy profiles and credentials stay exclusively inside `chrome.storage.local` and are never synced to the cloud or shared with third parties. Platform proxy credentials live in `chrome.storage.session` (in-memory only) and clear automatically when Chrome closes.
• **8-Language UI**: Full interface support for English, 简体中文, Español, Deutsch, Français, 日本語, Português, and 한국어.

---

## 3. Privacy & Permission Justifications (for Chrome Web Store Review Form)

- **Single Purpose Description**:
  > Configure and switch Chrome's proxy settings between a user's IPCrazy proxy endpoints and custom browser-local HTTP/HTTPS/SOCKS5 proxy profiles, with automatic proxy authentication and one-click exit IP verification.

- **`proxy` permission justification**:
  > Required to apply and clear `chrome.proxy.settings` (`fixed_servers` and `direct` modes plus user-configured bypass rules) when the user clicks Connect or Disconnect.

- **`storage` permission justification**:
  > Required to store user-created local proxy profiles, saved dynamic exit rules, recent connection history, bypass list, and UI language preference strictly in `chrome.storage.local`, and temporary session credentials in `chrome.storage.session`.

- **`webRequest` & `webRequestAuthProvider` justification**:
  > Required to listen to `chrome.webRequest.onAuthRequired` (`asyncBlocking`) solely for `details.isProxy === true` challenges so authenticated HTTP/HTTPS proxies work without repeated browser credential dialogs.

- **Host permissions (`https://ipcrazy.com/*` and `<all_urls>`) justification**:
  > `https://ipcrazy.com/*` is used to check the user's signed-in IPCrazy session, list their dynamic/static proxy resources, and verify their active exit IP via `https://ipcrazy.com/api/tools/my-ip`. `<all_urls>` is required exclusively by Manifest V3 `chrome.webRequest.onAuthRequired` to answer `407 Proxy Authentication Required` challenges when browsing any website through an authenticated HTTP/HTTPS proxy; the extension never reads, modifies, or injects scripts into third-party web pages.

- **Remote code**: `No, I am not using remote code.` (100% self-contained ES modules packaged inside the extension ZIP.)

- **Data Usage Disclosure**:
  - Check **Authentication information** (proxy username/password used strictly to authenticate the user's chosen proxy server; stored locally in the browser and never transmitted to third parties).
  - Certify all 3 Limited Use statements (not sold, not used outside core functionality, not used for creditworthiness/lending).

---

## 4. Graphic Assets Included in `store-assets/`

| Asset | File | Dimensions |
| --- | --- | --- |
| Store Icon | `extension/icons/icon128.png` | 128 × 128 PNG |
| Screenshot 1 | `store-assets/slide-1-one-click.png` | 1280 × 800 PNG |
| Screenshot 2 | `store-assets/slide-2-workspace.png` | 1280 × 800 PNG |
| Screenshot 3 | `store-assets/slide-3-smart-paste.png` | 1280 × 800 PNG |
| Small Promo Tile | `store-assets/promo-small-440x280.png` | 440 × 280 PNG |
