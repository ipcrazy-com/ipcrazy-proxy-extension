# IPCrazy Proxy — Официальное расширение для Chrome (Manifest V3)

**Language:** [English](README.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · [Русский](README.ru.md)

Управляйте динамическими резидентными и статическими ISP-прокси **[IPCrazy](https://ipcrazy.com)**, а также локальными пользовательскими HTTP / HTTPS / SOCKS5 профилями и переключайтесь между ними в один клик прямо с панели инструментов Chrome.

> **Chrome Web Store**: версия `v1.0.0` уже **опубликована** в Chrome Web Store!
>
> - **Chrome Web Store (рекомендуется — установка в 1 клик и автообновления)**: [Добавить IPCrazy Proxy в Chrome](https://chromewebstore.google.com/detail/ipcrazy-proxy/gconplafmabijincjjiocmlkbgilenoh)
> - **Офлайн-архив ZIP (быстрое зеркало)**: [ipcrazy.com/downloads/ipcrazy-proxy-v1.0.0.zip](https://ipcrazy.com/downloads/ipcrazy-proxy-v1.0.0.zip)
> - **GitHub Release**: [Releases → v1.0.0](https://github.com/ipcrazy-com/ipcrazy-proxy-extension/releases/latest) (`SHA-256: a5c9db3b224307b3ae19f4bf7030bb8141e2a22bebf49dc07ad2d762799b2fd2`)
> - **Страница продукта**: [ipcrazy.com/chrome-extension](https://ipcrazy.com/chrome-extension) / [Страница на китайском](https://ipcrazy.com/zh/chrome-extension)

## Быстрая установка

### Способ 1: Установка в 1 клик из Chrome Web Store (рекомендуется)

1. Откройте **[страницу IPCrazy Proxy в Chrome Web Store](https://chromewebstore.google.com/detail/ipcrazy-proxy/gconplafmabijincjjiocmlkbgilenoh)** и нажмите **Установить** (**Add to Chrome**).
2. Закрепите **IPCrazy Proxy** на панели инструментов для мгновенного переключения прокси.

### Способ 2: Офлайн-установка из ZIP-архива (резервный вариант)

Подходит для изолированных сред и случаев, когда Chrome Web Store недоступен:

1. Скачайте [ipcrazy-proxy-v1.0.0.zip](https://ipcrazy.com/downloads/ipcrazy-proxy-v1.0.0.zip) (или архив из [GitHub Releases](https://github.com/ipcrazy-com/ipcrazy-proxy-extension/releases/latest) и при необходимости сверьте `SHA-256`).
2. Распакуйте архив в постоянную локальную папку (не удаляйте её после установки).
3. Откройте `chrome://extensions/` в Chrome и включите **Режим разработчика** (**Developer mode**).
4. Нажмите **Загрузить распакованное расширение** (**Load unpacked**) и выберите распакованную папку.

![IPCrazy Proxy — Переключение прокси в один клик](store-assets/slide-1-one-click.png)

## Возможности и руководство по использованию

### 1. Автоматическая синхронизация с аккаунтом IPCrazy

- Расширение использует вашу активную сессию на **[https://ipcrazy.com](https://ipcrazy.com)** и автоматически загружает субаккаунты **динамических резидентных прокси** и активные узлы **статических ISP-прокси** (Standard, Native и Carrier Native) без ручного копирования паролей.
- **Сохранённые правила динамического выхода**: создавайте и сохраняйте пресеты с выбором страны / региона / города и типом сессии — ротируемой или закреплённой (sticky, 1–120 мин).

### 2. Пользовательские прокси, умная вставка и импорт TXT/CSV

- **Работает без аккаунта**: используйте расширение автономно как лёгкий и приватный менеджер для любых HTTP, HTTPS или SOCKS5 прокси.
- **Умная вставка (Smart Paste)**: вставьте стандартный URL (`http://user:pass@host:port#Label`), строку `host:port:user:pass`, `user:pass@host:port`, блок ключ-значение или команду `cURL` — поля протокола, хоста, порта, учётных данных и метки заполнятся автоматически.
- **Массовый импорт из TXT/CSV**: загружайте списки прокси в рабочей области (Workspace) с предварительным просмотром и автоматической дедупликацией.
- **Пользовательский список исключений (Bypass List)**: оставьте `localhost`, внутренние подсети и выбранные домены на прямом соединении.

### 3. Автоматическая аутентификация прокси (HTTP 407)

- Обрабатывает запросы HTTP/HTTPS `407 Proxy Authentication Required` в фоновом режиме через `webRequestAuthProvider` (Manifest V3), избавляя от всплывающих системных окон ввода логина и пароля.
- Встроенная защита от зацикливания повторных попыток предотвращает зависания при неверных или устаревших учётных данных.

### 4. Проверка выходного IP в реальном времени (в 1 клик)

- Проверяйте текущий **выходной IP-адрес, страну, город, ISP-провайдера и задержку (RTT)** прямо во всплывающем окне расширения через `https://ipcrazy.com/api/tools/my-ip`.

### 5. Интерфейс на 8 языках

- Поддерживаются English, 简体中文, Español, Deutsch, Français, 日本語, Português и 한국어.

![IPCrazy Proxy — Единое рабочее пространство](store-assets/slide-2-workspace.png)

![IPCrazy Proxy — Автозаполнение через умную вставку](store-assets/slide-3-smart-paste.png)

## Конфиденциальность и безопасность

- **Без облачной синхронизации**: локальные профили прокси и учётные данные хранятся исключительно в `chrome.storage.local` на вашем устройстве.
- **Эфемерное хранение учётных данных платформы**: данные, синхронизированные из аккаунта `ipcrazy.com`, кешируются только в `chrome.storage.session` (в оперативной памяти) и автоматически очищаются при закрытии Chrome.
- **Без удалённого кода и трекинга**: 100% автономные необфусцированные ES-модули без аналитики и сторонних SDK.

## Локальная разработка и сборка

```bash
# Запуск модульных тестов и проверки манифеста (Node 18+)
npm test

# Сборка ZIP-архива для Chrome Web Store -> dist/ipcrazy-proxy-v1.0.0.zip
npm run build
```

### Загрузка распакованного расширения в Chrome

1. Откройте `chrome://extensions/` и включите **Режим разработчика** (**Developer mode**).
2. Нажмите **Загрузить распакованное расширение** (**Load unpacked**) и выберите каталог `extension/`.
3. Нажмите на значок **IPCrazy Proxy** на панели инструментов, чтобы переключать прокси или открыть Workspace.

## Автоматическая публикация релизов (GitHub → Chrome Web Store)

Пуш semver-тега, совпадающего с версией в `extension/manifest.json` (например, `git tag v1.0.1 && git push origin v1.0.1`), запускает [`.github/workflows/release.yml`](.github/workflows/release.yml):

1. Выполняет все модульные тесты, валидацию манифеста и проверку синтаксиса JS.
2. Собирает детерминированный ZIP-архив и `SHA256SUMS.txt` и публикует их в **GitHub Releases**.
3. При наличии секретов репозитория `CWS_CLIENT_ID`, `CWS_CLIENT_SECRET` и `CWS_REFRESH_TOKEN` загружает тот же ZIP в Chrome Web Store (`gconplafmabijincjjiocmlkbgilenoh`) и отправляет на модерацию через [`scripts/publish-cws.mjs`](scripts/publish-cws.mjs).

## Материалы для Chrome Web Store

Тексты описания, обоснования разрешений и промо-изображения 1280×800 / 440×280 находятся в [`store-assets/`](store-assets/) и описаны в [`store-assets/STORE_LISTING.md`](store-assets/STORE_LISTING.md).

## Официальные ссылки IPCrazy

- Сайт: [https://ipcrazy.com](https://ipcrazy.com)
- Документация: [https://docs.ipcrazy.com](https://docs.ipcrazy.com)
- X (Twitter): [https://x.com/IPCrazy_com](https://x.com/IPCrazy_com)
- Бесплатные инструменты диагностики IP: [https://ipcrazy.com/tools](https://ipcrazy.com/tools)
- CLI для диагностики прокси: [https://github.com/ipcrazy-com/proxy-doctor](https://github.com/ipcrazy-com/proxy-doctor)
- Примеры кода (Python / Node.js / Playwright / cURL): [https://github.com/ipcrazy-com/ipcrazy-proxy-examples](https://github.com/ipcrazy-com/ipcrazy-proxy-examples)

## Лицензия

MIT © [IPCrazy](https://ipcrazy.com)
