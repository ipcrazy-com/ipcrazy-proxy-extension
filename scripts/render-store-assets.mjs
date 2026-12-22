// Prerequisite for standalone headless rendering: `playwright` (or set PLAYWRIGHT_MODULE / PLAYWRIGHT_CHANNEL).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const outDir = path.join(root, 'store-assets');
fs.mkdirSync(outDir, { recursive: true });

const iconB64 = fs.readFileSync(path.join(root, 'extension/icons/icon128.png')).toString('base64');
const iconDataUrl = `data:image/png;base64,${iconB64}`;

const baseCss = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    color: #0f172a;
    -webkit-font-smoothing: antialiased;
    overflow: hidden;
  }
  .canvas {
    width: 1280px;
    height: 800px;
    background: radial-gradient(circle at 12% 18%, #e0edff 0%, #f4f8ff 42%, #ffffff 100%);
    position: relative;
    overflow: hidden;
  }
  .canvas::after {
    content: "";
    position: absolute;
    width: 680px;
    height: 680px;
    right: -140px;
    bottom: -220px;
    background: radial-gradient(circle, rgba(37, 99, 235, 0.08) 0%, rgba(37, 99, 235, 0) 70%);
    pointer-events: none;
  }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
  .brand-pill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 7px 14px;
    border-radius: 999px;
    background: rgba(37, 99, 235, 0.1);
    color: #1d4ed8;
    font-size: 15px;
    font-weight: 700;
    margin-bottom: 22px;
  }
  .brand-pill img { width: 20px; height: 20px; border-radius: 5px; }
  h1 {
    font-size: 56px;
    line-height: 1.08;
    font-weight: 800;
    letter-spacing: -0.03em;
    color: #0f172a;
  }
  h1 .accent { color: #2563eb; }
  .lead {
    margin-top: 20px;
    font-size: 20px;
    line-height: 1.55;
    color: #475569;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin-top: 28px;
  }
  .chip {
    background: #ffffff;
    border: 1px solid #dbe4f0;
    padding: 9px 16px;
    border-radius: 10px;
    font-size: 14px;
    font-weight: 600;
    color: #334155;
    box-shadow: 0 2px 8px rgba(15, 23, 42, 0.04);
  }
  .card-shadow {
    background: #ffffff;
    border: 1px solid #e2e8f0;
    border-radius: 20px;
    box-shadow: 0 24px 64px rgba(15, 23, 42, 0.10), 0 4px 16px rgba(37, 99, 235, 0.06);
  }
`;

const slide1Html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
${baseCss}
.slide1 {
  display: grid;
  grid-template-columns: 1.08fr 0.92fr;
  align-items: center;
  padding: 0 76px;
  gap: 56px;
}
.popup-mock {
  width: 452px;
  padding: 20px;
}
.pm-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 14px;
  border-bottom: 1px solid #e2e8f0;
}
.pm-brand { display: flex; align-items: center; gap: 10px; font-weight: 800; font-size: 17px; }
.pm-brand img { width: 26px; height: 26px; border-radius: 7px; }
.pm-email {
  background: #ecfdf5;
  color: #047857;
  border: 1px solid #a7f3d0;
  padding: 4px 11px;
  border-radius: 999px;
  font-size: 12.5px;
  font-weight: 600;
}
.pm-status {
  margin-top: 14px;
  padding: 13px 14px;
  border-radius: 13px;
  background: #ecfdf5;
  border: 1px solid #a7f3d0;
}
.pm-status-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.pm-status-left { display: flex; align-items: center; gap: 9px; font-weight: 700; font-size: 14.5px; }
.dot { width: 9px; height: 9px; border-radius: 50%; background: #059669; box-shadow: 0 0 0 4px rgba(5,150,105,0.18); }
.pm-disc { color: #dc2626; font-weight: 700; font-size: 13px; background: #fff; border: 1px solid #fecaca; padding: 4px 10px; border-radius: 8px; }
.pm-exit {
  margin-top: 10px;
  padding-top: 9px;
  border-top: 1px dashed rgba(5,150,105,0.25);
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12.5px;
  color: #065f46;
}
.pm-tabs {
  display: flex;
  gap: 18px;
  margin-top: 16px;
  border-bottom: 1px solid #e2e8f0;
  padding-bottom: 9px;
  font-size: 13.5px;
  font-weight: 700;
}
.pm-tab-active { color: #2563eb; position: relative; }
.pm-tab-active::after { content: ""; position: absolute; left: 0; right: 0; bottom: -10px; height: 2.5px; background: #2563eb; border-radius: 2px; }
.pm-tab-muted { color: #64748b; }
.pm-list { margin-top: 12px; display: flex; flex-direction: column; gap: 9px; }
.pm-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 11px 13px;
  border-radius: 12px;
  border: 1px solid #e2e8f0;
  background: #fff;
}
.pm-item.active { background: #eff6ff; border-color: #bfdbfe; }
.pm-title { font-weight: 700; font-size: 13.5px; color: #0f172a; }
.pm-sub { font-size: 12px; color: #64748b; margin-top: 2px; }
.pm-btn {
  padding: 6px 13px;
  border-radius: 8px;
  font-size: 12.5px;
  font-weight: 700;
  border: 1px solid #cbd5e1;
  background: #fff;
  color: #0f172a;
}
.pm-btn.on { background: #ecfdf5; border-color: #a7f3d0; color: #059669; }
.pm-foot {
  margin-top: 14px;
  text-align: center;
  font-size: 13px;
  font-weight: 700;
  color: #2563eb;
}
</style></head><body>
<div class="canvas slide1">
  <div>
    <div class="brand-pill"><img src="${iconDataUrl}" /> IPCrazy Proxy for Chrome</div>
    <h1>Switch Global Proxies in <span class="accent">One Click</span></h1>
    <p class="lead">Connect to your IPCrazy residential, static ISP, and custom local proxies directly from the Chrome toolbar — zero browser auth prompts, plus live exit IP check.</p>
    <div class="chips">
      <div class="chip">HTTP / HTTPS / SOCKS5</div>
      <div class="chip">Auto Proxy Authentication</div>
      <div class="chip">Live Exit IP Check</div>
      <div class="chip">8 Languages Supported</div>
    </div>
  </div>
  <div class="card-shadow popup-mock">
    <div class="pm-head">
      <div class="pm-brand"><img src="${iconDataUrl}" /> IPCrazy Proxy</div>
      <div class="pm-email">alex@ipcrazy.com</div>
    </div>
    <div class="pm-status">
      <div class="pm-status-top">
        <div class="pm-status-left"><span class="dot"></span> US Residential · Rotating</div>
        <div class="pm-disc">Disconnect</div>
      </div>
      <div class="pm-exit">
        <span class="mono"><strong>104.28.42.19</strong> · Los Angeles, US</span>
        <span style="background:#fff;padding:2px 8px;border-radius:999px;font-weight:700;">42 ms</span>
      </div>
    </div>
    <div class="pm-tabs">
      <span class="pm-tab-active">Recent</span>
      <span class="pm-tab-muted">IPCrazy (12)</span>
      <span class="pm-tab-muted">Local (4)</span>
    </div>
    <div class="pm-list">
      <div class="pm-item active">
        <div>
          <div class="pm-title">US Residential · Rotating</div>
          <div class="pm-sub">Dynamic Residential · gate.ipcrazy.com:2000</div>
        </div>
        <div class="pm-btn on">✓ Active</div>
      </div>
      <div class="pm-item">
        <div>
          <div class="pm-title">static.ipcrazy.com:6616</div>
          <div class="pm-sub">Standard ISP · Sydney, AU</div>
        </div>
        <div class="pm-btn">Connect</div>
      </div>
      <div class="pm-item">
        <div>
          <div class="pm-title">static.ipcrazy.com:6616</div>
          <div class="pm-sub">Native ISP · Tokyo, JP</div>
        </div>
        <div class="pm-btn">Connect</div>
      </div>
      <div class="pm-item">
        <div>
          <div class="pm-title">static.ipcrazy.com:6616</div>
          <div class="pm-sub">Carrier Native · New York, US</div>
        </div>
        <div class="pm-btn">Connect</div>
      </div>
    </div>
    <div class="pm-foot">+ Add Proxy &nbsp;·&nbsp; Open Workspace</div>
  </div>
</div>
</body></html>`;

const slide2Html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
${baseCss}
.slide2 {
  padding: 52px 72px 0;
  display: flex;
  flex-direction: column;
}
.s2-head h1 { font-size: 44px; }
.s2-head .lead { margin-top: 10px; font-size: 18px; }
.ws-mock {
  margin-top: 30px;
  height: 556px;
  display: grid;
  grid-template-columns: 230px 1fr;
  overflow: hidden;
}
.ws-side {
  background: #f8fafc;
  border-right: 1px solid #e2e8f0;
  padding: 24px 16px;
}
.ws-brand { display: flex; align-items: center; gap: 10px; font-weight: 800; font-size: 16px; margin-bottom: 24px; padding-left: 8px; }
.ws-brand img { width: 26px; height: 26px; border-radius: 7px; }
.ws-nav { display: flex; flex-direction: column; gap: 6px; }
.ws-nav-item {
  display: flex;
  justify-content: space-between;
  padding: 10px 13px;
  border-radius: 10px;
  font-size: 14px;
  font-weight: 600;
  color: #475569;
}
.ws-nav-item.active { background: #eff6ff; color: #2563eb; }
.ws-main { padding: 26px 32px; background: #fff; }
.ws-top { display: flex; align-items: center; justify-content: space-between; margin-bottom: 18px; }
.ws-title { font-size: 22px; font-weight: 800; }
.ws-segs { display: flex; gap: 8px; }
.ws-seg { padding: 7px 14px; border-radius: 9px; font-size: 13px; font-weight: 700; color: #475569; background: #f1f5f9; }
.ws-seg.active { background: #2563eb; color: #fff; }
.ws-rule-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 13px 16px;
  border-radius: 12px;
  border: 1px solid #dbe4f0;
  background: #f8fafc;
  margin-bottom: 20px;
  font-size: 13.5px;
}
.ws-rule-pill { background: #eff6ff; color: #2563eb; padding: 6px 13px; border-radius: 8px; font-weight: 700; font-size: 12.5px; }
table { width: 100%; border-collapse: collapse; }
th { text-align: left; font-size: 12px; color: #64748b; padding: 10px 12px; border-bottom: 1px solid #e2e8f0; }
td { padding: 15px 12px; font-size: 14px; border-bottom: 1px solid #f1f5f9; }
.st-ok { color: #059669; font-weight: 700; }
.btn-c { background: #2563eb; color: #fff; padding: 7px 16px; border-radius: 8px; font-size: 13px; font-weight: 700; display: inline-block; }
.btn-d { background: #fef2f2; color: #dc2626; border: 1px solid #fecaca; padding: 6px 14px; border-radius: 8px; font-size: 13px; font-weight: 700; display: inline-block; }
</style></head><body>
<div class="canvas slide2">
  <div class="s2-head">
    <h1>Unified Workspace for <span class="accent">Platform & Local Proxies</span></h1>
    <p class="lead">Manage dynamic residential exit rules, static ISP & native IPs, and browser-local profiles in one clean dashboard.</p>
  </div>
  <div class="card-shadow ws-mock">
    <div class="ws-side">
      <div class="ws-brand"><img src="${iconDataUrl}" /> IPCrazy Proxy</div>
      <div class="ws-nav">
        <div class="ws-nav-item active"><span>IPCrazy Proxies</span><span>12</span></div>
        <div class="ws-nav-item"><span>Local Proxies</span><span>4</span></div>
        <div class="ws-nav-item"><span>Add Proxy</span></div>
        <div class="ws-nav-item"><span>Bulk Import</span></div>
        <div class="ws-nav-item"><span>Bypass & Settings</span></div>
      </div>
    </div>
    <div class="ws-main">
      <div class="ws-top">
        <div class="ws-title">IPCrazy Proxies</div>
        <div class="ws-segs">
          <div class="ws-seg active">Dynamic Residential</div>
          <div class="ws-seg">Static ISP (3 Tiers)</div>
        </div>
      </div>
      <div class="ws-rule-bar">
        <span>Exit location & session: <strong>United States · California · Sticky 15 min</strong></span>
        <span class="ws-rule-pill">Saved Exit Rules (4)</span>
      </div>
      <table>
        <thead>
          <tr><th>Sub-Account</th><th>Used</th><th>Remaining</th><th>Status</th><th style="text-align:right">Action</th></tr>
        </thead>
        <tbody>
          <tr><td class="mono"><strong>us_ecommerce_01</strong></td><td>12.40 GB</td><td>87.60 GB</td><td class="st-ok">● Active</td><td style="text-align:right"><span class="btn-d">Disconnect</span></td></tr>
          <tr><td class="mono"><strong>eu_research_02</strong></td><td>4.80 GB</td><td>45.20 GB</td><td class="st-ok">● Active</td><td style="text-align:right"><span class="btn-c">Connect</span></td></tr>
          <tr><td class="mono"><strong>jp_monitor_03</strong></td><td>1.90 GB</td><td>48.10 GB</td><td class="st-ok">● Active</td><td style="text-align:right"><span class="btn-c">Connect</span></td></tr>
          <tr><td class="mono"><strong>global_qa_04</strong></td><td>8.10 GB</td><td>191.90 GB</td><td class="st-ok">● Active</td><td style="text-align:right"><span class="btn-c">Connect</span></td></tr>
        </tbody>
      </table>
    </div>
  </div>
</div>
</body></html>`;

const slide3Html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
${baseCss}
.slide3 {
  display: grid;
  grid-template-columns: 0.96fr 1.04fr;
  align-items: center;
  padding: 0 76px;
  gap: 56px;
}
.bullets { margin-top: 28px; display: flex; flex-direction: column; gap: 14px; }
.bullet { display: flex; align-items: center; gap: 12px; font-size: 17px; font-weight: 600; color: #334155; }
.b-icon { width: 26px; height: 26px; border-radius: 8px; background: #eff6ff; color: #2563eb; display: inline-flex; align-items: center; justify-content: center; font-weight: 800; font-size: 14px; }
.form-mock { padding: 28px 30px; }
.fm-title { font-size: 20px; font-weight: 800; margin-bottom: 16px; }
.fm-label { font-size: 12.5px; font-weight: 600; color: #64748b; margin-bottom: 6px; }
.fm-smart { display: flex; gap: 10px; }
.fm-box {
  flex: 1;
  border: 1px solid #cbd5e1;
  border-radius: 10px;
  padding: 10px 12px;
  font-size: 13.5px;
  background: #f8fafc;
  color: #0f172a;
}
.fm-parse {
  background: #eff6ff;
  border: 1px solid #bfdbfe;
  color: #2563eb;
  font-weight: 700;
  font-size: 13.5px;
  padding: 0 18px;
  border-radius: 10px;
  display: flex;
  align-items: center;
}
.fm-ok { margin-top: 8px; font-size: 13px; font-weight: 700; color: #059669; margin-bottom: 16px; }
.fm-field { margin-bottom: 13px; }
.fm-input { border: 1px solid #cbd5e1; border-radius: 10px; padding: 10px 13px; font-size: 14px; background: #fff; }
.fm-two { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.fm-foot { display: flex; justify-content: flex-end; gap: 10px; margin-top: 18px; }
.fm-cancel { border: 1px solid #cbd5e1; background: #fff; padding: 9px 18px; border-radius: 10px; font-weight: 700; font-size: 13.5px; color: #334155; }
.fm-save { background: #2563eb; color: #fff; padding: 9px 20px; border-radius: 10px; font-weight: 700; font-size: 13.5px; }
</style></head><body>
<div class="canvas slide3">
  <div>
    <h1>Paste Once. <span class="accent">Auto-Parsed.</span></h1>
    <p class="lead">Add any custom proxy without signing in. Paste standard URLs, host:port:user:pass strings, key-value blocks, or cURL snippets to fill every field instantly.</p>
    <div class="bullets">
      <div class="bullet"><span class="b-icon">✓</span> Instant smart paste & TXT/CSV bulk import</div>
      <div class="bullet"><span class="b-icon">✓</span> Supports HTTP, HTTPS & SOCKS5 profiles</div>
      <div class="bullet"><span class="b-icon">✓</span> Credentials stored locally in your browser only</div>
    </div>
  </div>
  <div class="card-shadow form-mock">
    <div class="fm-title">Add Proxy</div>
    <div class="fm-label">Smart parse</div>
    <div class="fm-smart">
      <div class="fm-box mono">http://alice:••••••••@static.ipcrazy.com:6616#US-Shop</div>
      <div class="fm-parse">✦ Parse</div>
    </div>
    <div class="fm-ok">✓ Parsed and filled automatically</div>
    <div class="fm-field">
      <div class="fm-label">Remark</div>
      <div class="fm-input">US-Shop</div>
    </div>
    <div class="fm-two">
      <div class="fm-field">
        <div class="fm-label">Protocol</div>
        <div class="fm-input">HTTP</div>
      </div>
      <div class="fm-field">
        <div class="fm-label">Port</div>
        <div class="fm-input mono">6616</div>
      </div>
    </div>
    <div class="fm-field">
      <div class="fm-label">Host / IP</div>
      <div class="fm-input mono">static.ipcrazy.com</div>
    </div>
    <div class="fm-two">
      <div class="fm-field">
        <div class="fm-label">Username</div>
        <div class="fm-input mono">alice</div>
      </div>
      <div class="fm-field">
        <div class="fm-label">Password</div>
        <div class="fm-input mono">••••••••••••</div>
      </div>
    </div>
    <div class="fm-foot">
      <div class="fm-cancel">Cancel</div>
      <div class="fm-save">✓ Save Proxy</div>
    </div>
  </div>
</div>
</body></html>`;

const promoSmallHtml = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  width: 440px;
  height: 280px;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  background: radial-gradient(circle at 15% 15%, #dbeafe 0%, #eff6ff 48%, #ffffff 100%);
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  text-align: center;
  padding: 24px;
  color: #0f172a;
}
.logo-wrap {
  width: 72px;
  height: 72px;
  border-radius: 18px;
  background: #ffffff;
  box-shadow: 0 12px 30px rgba(37, 99, 235, 0.16);
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 16px;
}
.logo-wrap img { width: 54px; height: 54px; border-radius: 12px; }
h1 { font-size: 28px; font-weight: 800; letter-spacing: -0.02em; }
p { margin-top: 8px; font-size: 14px; color: #475569; font-weight: 500; }
.badges { margin-top: 16px; display: flex; gap: 8px; }
.badge { background: #2563eb; color: #fff; font-size: 11px; font-weight: 700; padding: 4px 10px; border-radius: 999px; }
.badge.soft { background: #fff; color: #1d4ed8; border: 1px solid #bfdbfe; }
</style></head><body>
  <div class="logo-wrap"><img src="${iconDataUrl}" /></div>
  <h1>IPCrazy Proxy</h1>
  <p>One-Click Residential & Static ISP Switcher</p>
  <div class="badges">
    <span class="badge">Auto-Auth</span>
    <span class="badge soft">Live IP Check</span>
    <span class="badge soft">8 Languages</span>
  </div>
</body></html>`;

const promoMarqueeHtml = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  width: 1400px;
  height: 560px;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  background: radial-gradient(circle at 12% 20%, #dbeafe 0%, #eff6ff 42%, #ffffff 100%);
  color: #0f172a;
  display: grid;
  grid-template-columns: 1.15fr 0.85fr;
  align-items: center;
  padding: 0 72px;
  gap: 48px;
  position: relative;
  overflow: hidden;
  -webkit-font-smoothing: antialiased;
}
body::after {
  content: "";
  position: absolute;
  width: 620px;
  height: 620px;
  right: -120px;
  bottom: -220px;
  background: radial-gradient(circle, rgba(37, 99, 235, 0.10) 0%, rgba(37, 99, 235, 0) 70%);
  pointer-events: none;
}
.pill {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 8px 16px;
  border-radius: 999px;
  background: rgba(37, 99, 235, 0.1);
  color: #1d4ed8;
  font-size: 15px;
  font-weight: 700;
  margin-bottom: 18px;
}
.pill img { width: 22px; height: 22px; border-radius: 6px; }
h1 { font-size: 52px; line-height: 1.08; font-weight: 800; letter-spacing: -0.03em; }
h1 span { color: #2563eb; }
.lead { margin-top: 16px; font-size: 19px; line-height: 1.5; color: #475569; max-width: 660px; }
.chips { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 24px; }
.chip {
  background: #ffffff;
  border: 1px solid #dbe4f0;
  padding: 8px 14px;
  border-radius: 10px;
  font-size: 14px;
  font-weight: 700;
  color: #1e293b;
  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.04);
}
.card {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 20px;
  padding: 22px;
  box-shadow: 0 24px 60px rgba(15, 23, 42, 0.10), 0 4px 16px rgba(37, 99, 235, 0.06);
  position: relative;
  z-index: 1;
}
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 12px;
  border-bottom: 1px solid #e2e8f0;
}
.brand { display: flex; align-items: center; gap: 10px; font-weight: 800; font-size: 16px; }
.brand img { width: 26px; height: 26px; border-radius: 7px; }
.badge {
  background: #ecfdf5;
  color: #047857;
  border: 1px solid #a7f3d0;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 700;
}
.status {
  margin-top: 14px;
  padding: 12px 14px;
  border-radius: 12px;
  background: #ecfdf5;
  border: 1px solid #a7f3d0;
}
.st-top { display: flex; align-items: center; justify-content: space-between; font-weight: 700; font-size: 14px; }
.dot {
  display: inline-block;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #059669;
  margin-right: 8px;
  box-shadow: 0 0 0 4px rgba(5, 150, 105, 0.18);
}
.st-sub {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px dashed rgba(5, 150, 105, 0.25);
  display: flex;
  justify-content: space-between;
  font-size: 12.5px;
  color: #065f46;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
.rows { margin-top: 12px; display: flex; flex-direction: column; gap: 8px; }
.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid #e2e8f0;
  font-size: 13px;
}
.row.on { background: #eff6ff; border-color: #bfdbfe; }
.r-t { font-weight: 700; color: #0f172a; }
.r-s { font-size: 11.5px; color: #64748b; margin-top: 2px; }
.btn {
  padding: 5px 12px;
  border-radius: 7px;
  font-size: 12px;
  font-weight: 700;
  border: 1px solid #cbd5e1;
  background: #ffffff;
  color: #0f172a;
}
.btn.ok { background: #ecfdf5; border-color: #a7f3d0; color: #059669; }
</style></head><body>
  <div>
    <div class="pill"><img src="${iconDataUrl}" /> Manifest V3 · Open Source (MIT)</div>
    <h1>IPCrazy Proxy <span>Switcher</span></h1>
    <p class="lead">One-click HTTP, HTTPS &amp; SOCKS5 proxy manager for Chrome. Auto 407 authentication, smart paste, live exit IP verification — works with or without an account.</p>
    <div class="chips">
      <div class="chip">No Account Needed</div>
      <div class="chip">Auto 407 Auth</div>
      <div class="chip">Smart Paste &amp; CSV</div>
      <div class="chip">Zero Tracking</div>
      <div class="chip">8 Languages</div>
    </div>
  </div>
  <div class="card">
    <div class="head">
      <div class="brand"><img src="${iconDataUrl}" /> IPCrazy Proxy</div>
      <div class="badge">MV3 · Local Privacy</div>
    </div>
    <div class="status">
      <div class="st-top">
        <span><span class="dot"></span>US Residential · Sticky 15m</span>
        <span style="color:#059669;font-size:12px;">407 Auto-Auth ✓</span>
      </div>
      <div class="st-sub">
        <span>203.0.113.19 · Los Angeles, US</span>
        <strong>42 ms</strong>
      </div>
    </div>
    <div class="rows">
      <div class="row on">
        <div>
          <div class="r-t">US Residential · Sticky 15m</div>
          <div class="r-s">HTTP · gate.ipcrazy.com:2000</div>
        </div>
        <span class="btn ok">✓ Active</span>
      </div>
      <div class="row">
        <div>
          <div class="r-t">Tokyo QA Profile (Local)</div>
          <div class="r-s">SOCKS5 · 198.51.100.24:1080</div>
        </div>
        <span class="btn">Connect</span>
      </div>
      <div class="row">
        <div>
          <div class="r-t">Frankfurt Static ISP</div>
          <div class="r-s">HTTPS · static.ipcrazy.com:6616</div>
        </div>
        <span class="btn">Connect</span>
      </div>
    </div>
  </div>
</body></html>`;

const jobs = [
  { name: 'slide-1-one-click.png', html: slide1Html, width: 1280, height: 800 },
  { name: 'slide-2-workspace.png', html: slide2Html, width: 1280, height: 800 },
  { name: 'slide-3-smart-paste.png', html: slide3Html, width: 1280, height: 800 },
  { name: 'promo-small-440x280.png', html: promoSmallHtml, width: 440, height: 280 },
  { name: 'promo-marquee-1400x560.png', html: promoMarqueeHtml, width: 1400, height: 560 },
];

const onlyToken = process.argv.find(
  (a) => a === '--only' || a.startsWith('--only=')
);
let selectedJobs = jobs;
if (onlyToken !== undefined) {
  const onlyArg = onlyToken.startsWith('--only=')
    ? onlyToken.slice(7).trim()
    : '';
  if (!onlyArg) {
    throw new Error('Expected non-empty value for --only=<substring>');
  }
  selectedJobs = jobs.filter((j) => j.name.includes(onlyArg));
  if (selectedJobs.length === 0) {
    throw new Error(`No matching asset for --only=${onlyArg}`);
  }
}

if (typeof globalThis.taskSpace === 'function') {
  const task = await globalThis.taskSpace('Render IPCrazy Proxy Chrome Web Store Assets');
  try {
    const p = task.page('p1');
    for (const job of selectedJobs) {
      await p.cdp('Emulation.setDeviceMetricsOverride', {
        width: job.width,
        height: job.height,
        deviceScaleFactor: 1,
        mobile: false,
      });
      const tmpHtml = path.join(outDir, `_tmp_${job.name}.html`);
      fs.writeFileSync(tmpHtml, job.html, 'utf8');
      try {
        await p.goto(pathToFileURL(tmpHtml).href, { waitUntil: 'load' });
        await p.waitForTimeout(300);
        const outPath = path.join(outDir, job.name);
        await p.screenshot({ path: outPath });
        console.log('RENDERED', job.name, fs.statSync(outPath).size, 'bytes');
      } finally {
        if (fs.existsSync(tmpHtml)) fs.unlinkSync(tmpHtml);
      }
    }
  } finally {
    await task.finish({ keep: [] });
  }
} else {
  const rawPwPath = process.env.PLAYWRIGHT_MODULE || 'playwright';
  const pwModulePath = path.isAbsolute(rawPwPath)
    ? pathToFileURL(rawPwPath).href
    : rawPwPath;
  const pwMod = await import(pwModulePath);
  const chromium = pwMod.chromium || pwMod.default?.chromium;
  if (!chromium) throw new Error(`Could not resolve chromium from ${pwModulePath}`);
  const launchOpts = { headless: true };
  if (process.env.PLAYWRIGHT_CHANNEL) {
    launchOpts.channel = process.env.PLAYWRIGHT_CHANNEL;
  }
  if (process.env.PLAYWRIGHT_EXECUTABLE_PATH) {
    launchOpts.executablePath = process.env.PLAYWRIGHT_EXECUTABLE_PATH;
  }
  const browser = await chromium.launch(launchOpts);
  try {
    for (const job of selectedJobs) {
      const page = await browser.newPage({
        viewport: { width: job.width, height: job.height },
        deviceScaleFactor: 1,
      });
      await page.setContent(job.html, { waitUntil: 'load' });
      const outPath = path.join(outDir, job.name);
      await page.screenshot({ path: outPath });
      await page.close();
      console.log('RENDERED', job.name, fs.statSync(outPath).size, 'bytes');
    }
  } finally {
    await browser.close();
  }
}
