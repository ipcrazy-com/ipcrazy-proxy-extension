# IPCrazy Proxy — 公式 Chrome 拡張機能（Manifest V3）

**Language:** [English](README.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · [Русский](README.ru.md)

Chrome のツールバーからワンクリックで **[IPCrazy](https://ipcrazy.com)** のダイナミックレジデンシャルプロキシ・静的 ISP プロキシ、およびブラウザローカルのカスタム HTTP / HTTPS / SOCKS5 プロファイルを管理・切り替えできます。

> **Chrome ウェブストア**：`v1.0.0` が Chrome ウェブストアにて**公開中**です！
>
> - **Chrome ウェブストア（推奨 — ワンクリック導入・自動更新）**：[IPCrazy Proxy を Chrome に追加](https://chromewebstore.google.com/detail/ipcrazy-proxy/gconplafmabijincjjiocmlkbgilenoh)
> - **オフライン ZIP（高速ミラー）**：[ipcrazy.com/downloads/ipcrazy-proxy-v1.0.0.zip](https://ipcrazy.com/downloads/ipcrazy-proxy-v1.0.0.zip)
> - **GitHub Release**：[Releases → v1.0.0](https://github.com/ipcrazy-com/ipcrazy-proxy-extension/releases/latest)（`SHA-256: a5c9db3b224307b3ae19f4bf7030bb8141e2a22bebf49dc07ad2d762799b2fd2`）
> - **製品ページ**：[ipcrazy.com/chrome-extension](https://ipcrazy.com/chrome-extension) / [中文紹介ページ](https://ipcrazy.com/zh/chrome-extension)

## インストール方法

### 方法 1：Chrome ウェブストアからワンクリックで追加（推奨）

1. **[IPCrazy Proxy の Chrome ウェブストアページ](https://chromewebstore.google.com/detail/ipcrazy-proxy/gconplafmabijincjjiocmlkbgilenoh)** を開き、**Chrome に追加** をクリックします。
2. ツールバーに **IPCrazy Proxy** をピン留めしておくと、いつでもワンクリックで切り替えられます。

### 方法 2：オフライン ZIP からの手動インストール（代替手段）

オフライン環境や Chrome ウェブストアへアクセスできない場合にご利用ください。

1. [ipcrazy-proxy-v1.0.0.zip](https://ipcrazy.com/downloads/ipcrazy-proxy-v1.0.0.zip)（または [GitHub Releases](https://github.com/ipcrazy-com/ipcrazy-proxy-extension/releases/latest)）をダウンロードし、必要に応じて SHA-256 を検証します。
2. ZIP ファイルをローカルの任意のフォルダに展開します（展開先フォルダは削除しないでください）。
3. Chrome で `chrome://extensions/` を開き、右上の **デベロッパー モード** を有効にします。
4. **パッケージ化されていない拡張機能を読み込む** をクリックし、展開したフォルダを選択します。

![IPCrazy Proxy — ワンクリック切り替え](store-assets/slide-1-one-click.png)

## 主な機能と使い方

### 1. IPCrazy アカウント自動同期

- Chrome で **[https://ipcrazy.com](https://ipcrazy.com)** にログインしているセッションをそのまま再利用し、パスワードを手動コピーすることなくプロキシ一覧を自動同期します。
- **ダイナミックレジデンシャルプロキシのサブアカウント**および有効な **静的 ISP プロキシ**（Standard / Native / Carrier Native）のエンドポイントを自動取得します。
- ダイナミックレジデンシャル向けに、国・州・都市の指定とローテーション／スティッキー（1〜120 分）を組み合わせた**出口ルールプリセット**を作成・保存できます。

### 2. カスタムプロキシ・スマートペースト・TXT/CSV 一括インポート

- **アカウント不要でも単体利用可能**：プライバシー重視の軽量プロキシスイッチャーとして、任意の HTTP / HTTPS / SOCKS5 プロキシを管理できます。
- **スマートペーストによる自動入力**：標準 URL（`http://user:pass@host:port#Label`）、`host:port:user:pass`、`user:pass@host:port`、キー・バリュー形式、または `cURL` コマンドを貼り付けるだけで、ホスト・ポート・認証情報・ラベルを自動解析して入力します。
- **TXT / CSV 一括インポート**：ワークスペースから TXT または CSV ファイルを読み込み、インポート前のプレビューと重複排除を行ったうえで一括登録できます。
- **カスタムバイパスリスト**：`localhost`、社内サブネット、指定ドメインなどを直接接続（プロキシ除外）として設定できます。

### 3. HTTP 407 プロキシ認証の自動処理

- Manifest V3 の `webRequestAuthProvider` により、HTTP/HTTPS の `407 Proxy Authentication Required` 認証要求をバックグラウンドで自動応答します。
- 認証失敗時の無限リトライを防ぐ保護機構を備えています。

### 4. 出口 IP のリアルタイム 1 クリック確認

- ポップアップから直接 `https://ipcrazy.com/api/tools/my-ip` へ問い合わせ、現在適用中の **出口 IP、国、都市、ISP、応答遅延（RTT）** を即座に確認できます。

### 5. 8 言語対応 UI

- English、简体中文、Español、Deutsch、Français、日本語、Português、한국어 の 8 言語に対応しています。

![IPCrazy Proxy — 統合ワークスペース](store-assets/slide-2-workspace.png)

![IPCrazy Proxy — スマートペースト自動入力](store-assets/slide-3-smart-paste.png)

## プライバシーとセキュリティ

- **クラウド同期なし**：ローカルプロキシ設定と認証情報は端末内の `chrome.storage.local` のみに保存され、外部サーバーへ送信されません。
- **プラットフォーム認証情報はメモリのみ保持**：ログイン済みの `ipcrazy.com` から同期した認証情報は `chrome.storage.session`（メモリ内）のみにキャッシュされ、Chrome 終了時に自動消去されます。
- **リモートコード・トラッキングなし**：100% 自己完結した難読化なしの ES モジュールで構成されており、アナリティクスやサードパーティ SDK は一切含みません。

## ローカル開発・ビルド

```bash
# ユニットテストおよび Manifest 検証を実行（Node 18 以上）
npm test

# Chrome ウェブストア提出用 ZIP をビルド -> dist/ipcrazy-proxy-v1.0.0.zip
npm run build
```

### Chrome に開発版を読み込む

1. `chrome://extensions/` を開き、**デベロッパー モード** を有効にします。
2. **パッケージ化されていない拡張機能を読み込む** をクリックし、`extension/` ディレクトリを選択します。
3. ツールバーの **IPCrazy Proxy** アイコンをクリックして、プロキシの切り替えやワークスペースの操作を確認します。

## 自動リリース同期（GitHub → Chrome ウェブストア）

`extension/manifest.json` と一致する SemVer タグ（例：`git tag v1.0.1 && git push origin v1.0.1`）をプッシュすると、[`.github/workflows/release.yml`](.github/workflows/release.yml) が実行されます。

1. すべてのユニットテスト・Manifest 検証・JS 構文チェックを実行します。
2. 再現性のある ZIP パッケージと `SHA256SUMS.txt` をビルドし、**GitHub Releases** に公開します。
3. リポジトリシークレット `CWS_CLIENT_ID`、`CWS_CLIENT_SECRET`、`CWS_REFRESH_TOKEN` が設定されている場合、[`scripts/publish-cws.mjs`](scripts/publish-cws.mjs) 経由で同一 ZIP を Chrome ウェブストア（`gconplafmabijincjjiocmlkbgilenoh`）へアップロードし審査提出します。

## Chrome ウェブストア掲載アセット

ストア説明文、権限の根拠、1280×800 / 440×280 プロモーション画像は [`store-assets/`](store-assets/) に格納されており、詳細は [`store-assets/STORE_LISTING.md`](store-assets/STORE_LISTING.md) に記載されています。

## IPCrazy 公式リンク

- 公式サイト：[https://ipcrazy.com](https://ipcrazy.com)
- ドキュメント：[https://docs.ipcrazy.com](https://docs.ipcrazy.com)
- X（Twitter）：[https://x.com/IPCrazy_com](https://x.com/IPCrazy_com)
- 無料 IP 診断ツール：[https://ipcrazy.com/tools](https://ipcrazy.com/tools)
- プロキシ診断 CLI：[https://github.com/ipcrazy-com/proxy-doctor](https://github.com/ipcrazy-com/proxy-doctor)
- コードサンプル（Python / Node.js / Playwright / cURL）：[https://github.com/ipcrazy-com/ipcrazy-proxy-examples](https://github.com/ipcrazy-com/ipcrazy-proxy-examples)

## ライセンス

MIT © [IPCrazy](https://ipcrazy.com)
