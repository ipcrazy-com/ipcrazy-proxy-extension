# IPCrazy Proxy — 官方 Chrome 扩展（Manifest V3）

**Language:** [English](README.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · [Русский](README.ru.md)

在 Chrome 工具栏中一键管理并切换 **[IPCrazy](https://ipcrazy.com)** 动态住宅代理、静态 ISP 代理，以及任意本地自定义 HTTP / HTTPS / SOCKS5 代理配置。

> **Chrome 应用商店**：`v1.0.0` 已正式上架 Chrome 应用商店！
>
> - **Chrome 应用商店（推荐 — 一键安装与自动更新）**：[将 IPCrazy Proxy 添加到 Chrome](https://chromewebstore.google.com/detail/ipcrazy-proxy/gconplafmabijincjjiocmlkbgilenoh)
> - **离线 ZIP 安装包（高速镜像）**：[ipcrazy.com/downloads/ipcrazy-proxy-v1.0.0.zip](https://ipcrazy.com/downloads/ipcrazy-proxy-v1.0.0.zip)
> - **GitHub Release**：[Releases → v1.0.0](https://github.com/ipcrazy-com/ipcrazy-proxy-extension/releases/latest)（`SHA-256: a5c9db3b224307b3ae19f4bf7030bb8141e2a22bebf49dc07ad2d762799b2fd2`）
> - **产品介绍页**：[中文介绍页](https://ipcrazy.com/zh/chrome-extension) / [English Page](https://ipcrazy.com/chrome-extension)

## 快速安装

### 方式一：Chrome 应用商店一键安装（推荐）

1. 打开 **[IPCrazy Proxy Chrome 应用商店页面](https://chromewebstore.google.com/detail/ipcrazy-proxy/gconplafmabijincjjiocmlkbgilenoh)**，点击 **添加至 Chrome**。
2. 点击工具栏右上角的扩展图标，将 **IPCrazy Proxy** 固定（Pin）到工具栏，方便随时一键切换。

### 方式二：离线 ZIP 包安装（备用）

适用于无法直接访问 Chrome 应用商店或内网离线环境：

1. 下载 [ipcrazy-proxy-v1.0.0.zip](https://ipcrazy.com/downloads/ipcrazy-proxy-v1.0.0.zip)（或在 [GitHub Releases](https://github.com/ipcrazy-com/ipcrazy-proxy-extension/releases/latest) 下载并核对 SHA-256 校验值）。
2. 将压缩包解压到本地固定目录（请勿删除解压后的文件夹）。
3. 在 Chrome 地址栏打开 `chrome://extensions/`，开启右上角的 **开发者模式**。
4. 点击 **加载已解压的扩展程序**，选择解压后的文件夹即可完成安装。

![IPCrazy Proxy — 一键切换代理](store-assets/slide-1-one-click.png)

## 核心功能与使用指南

### 1. IPCrazy 账号自动同步

- 在浏览器中登录 **[https://ipcrazy.com](https://ipcrazy.com)** 后，打开扩展即可自动复用当前登录会话，无需手动复制代理主机或密码。
- 自动拉取您的 **动态住宅代理子账号** 与生效中的 **静态 ISP 代理**（标准 / 原生 / 运营商原生）节点列表。
- 支持为动态住宅流量创建并保存 **自定义出口规则**：按国家 / 州省 / 城市定向，并自由配置轮换会话或粘性会话（1–120 分钟）。

### 2. 自定义代理、智能粘贴与 TXT/CSV 批量导入

- **无需账号即可独立使用**：支持作为轻量、隐私优先的本地代理管理器，接入任意第三方 HTTP、HTTPS 或 SOCKS5 代理。
- **智能粘贴自动填充**：直接粘贴标准代理 URL（`http://user:pass@host:port#备注`）、`host:port:user:pass`、`user:pass@host:port`、键值对文本块或 `cURL` 命令片段，扩展会自动识别协议、主机、端口、认证信息与名称并完成填充。
- **TXT/CSV 批量导入**：在工作台支持上传 TXT 或 CSV 文件，提供导入前预览与自动去重，适合团队批量管理多组代理配置。
- **自定义直连绕过列表（Bypass List）**：可将 `localhost`、内网网段或指定业务域名加入直连白名单，保持本地与内网请求直连。

### 3. 自动处理 407 代理认证

- 基于 Manifest V3 `webRequestAuthProvider` 在后台自动响应 HTTP/HTTPS `407 Proxy Authentication Required` 质询，免去浏览器频繁弹出账号密码输入框。
- 内置认证重试保护机制，当凭证失效时及时中止循环重试，避免浏览器卡顿。

### 4. 一键实时出口 IP 校验

- 直接在弹窗中点击校验按钮，通过 `https://ipcrazy.com/api/tools/my-ip` 实时检测当前代理出口的 **IP 地址、国家、城市、ISP 运营商与往返延迟（RTT）**，确保代理已按预期生效。

### 5. 多语言界面

- 内置 8 种界面语言：English、简体中文、Español、Deutsch、Français、日本語、Português、한국어。

![IPCrazy Proxy — 统一工作台管理](store-assets/slide-2-workspace.png)

![IPCrazy Proxy — 智能粘贴自动识别填充](store-assets/slide-3-smart-paste.png)

## 隐私与安全

- **零云端同步**：所有自定义本地代理配置与凭证仅保存在您本机浏览器的 `chrome.storage.local` 中，绝不上传至任何服务器。
- **平台凭证仅驻留内存**：从已登录的 `ipcrazy.com` 账号同步获取的代理凭证仅缓存在 `chrome.storage.session`（内存级会话存储）中，关闭 Chrome 后自动清除。
- **无远程代码、无埋点追踪**：100% 本地自包含、未混淆的 ES 模块代码，无任何统计分析或第三方 SDK。

## 本地开发与构建

```bash
# 运行单元测试与 Manifest 校验（需要 Node 18+）
npm test

# 构建用于 Chrome 应用商店上传的 ZIP 包 -> dist/ipcrazy-proxy-v1.0.0.zip
npm run build
```

### 在 Chrome 中加载开发版本

1. 打开 `chrome://extensions/` 并开启 **开发者模式**。
2. 点击 **加载已解压的扩展程序**，选择仓库内的 `extension/` 目录。
3. 点击工具栏中的 **IPCrazy Proxy** 图标即可切换代理或打开完整工作台。

## 自动化发布同步（GitHub → Chrome Web Store）

推送与 `extension/manifest.json` 版本号一致的语义化标签（例如 `git tag v1.0.1 && git push origin v1.0.1`）将触发 [`.github/workflows/release.yml`](.github/workflows/release.yml)：

1. 运行全部单元测试、Manifest 校验与 JS 语法检查。
2. 生成确定性 ZIP 包与 `SHA256SUMS.txt` 并发布至 **GitHub Releases**。
3. 当仓库已配置 `CWS_CLIENT_ID`、`CWS_CLIENT_SECRET` 和 `CWS_REFRESH_TOKEN` 时，通过 [`scripts/publish-cws.mjs`](scripts/publish-cws.mjs) 将同一份 ZIP 自动上传至 Chrome 应用商店（`gconplafmabijincjjiocmlkbgilenoh`）并提交审核。

## Chrome 应用商店发布素材

商店文案、权限说明以及 1280×800 / 440×280 宣传图均位于 [`store-assets/`](store-assets/)，详细说明见 [`store-assets/STORE_LISTING.md`](store-assets/STORE_LISTING.md)。

## 相关 IPCrazy 官方链接

- 官方网站：[https://ipcrazy.com](https://ipcrazy.com)
- 开发文档：[https://docs.ipcrazy.com](https://docs.ipcrazy.com)
- X（Twitter）：[https://x.com/IPCrazy_com](https://x.com/IPCrazy_com)
- 免费 IP 检测与诊断工具：[https://ipcrazy.com/tools](https://ipcrazy.com/tools)
- 代理诊断命令行工具（CLI）：[https://github.com/ipcrazy-com/proxy-doctor](https://github.com/ipcrazy-com/proxy-doctor)
- 代码示例（Python / Node.js / Playwright / cURL）：[https://github.com/ipcrazy-com/ipcrazy-proxy-examples](https://github.com/ipcrazy-com/ipcrazy-proxy-examples)

## 开源协议

MIT © [IPCrazy](https://ipcrazy.com)
