# harness-fain

fain — free AI news. Статический сайт на GitHub Pages (база `/harness-fain/`).

## Как устроена лента

Фронтенд (`index.html`, `js/main.js`, `js/data.js`, `js/feed.js`) читает ленту из `data/news.json` — обычного JSON-файла в репозитории. GitHub Pages отдаёт и сайт, и JSON; внешнего рантайма нет.

Cloudflare Worker (`worker.js`, `wrangler.toml`) оставлен только как референс старого конвейера. Фронтенд к нему не обращается: в клиентском коде (`js/`, `index.html`, `settings.html`) нет `workers.dev` и `fain-worker`.

## news.json — структура ленты

```json
{
  "updated_at": "2026-12-07T12:00:00.000Z",
  "sources": ["OpenAI", "Google AI", "..."],
  "items": [
    {
      "id": "fain_<hash>",
      "title": "Заголовок новости",
      "url": "https://источник.ру/новость/",
      "source": "OpenAI",
      "publishedAt": "2026-12-07T10:00:00.000Z",
      "summary": "Текст из RSS (или ИИ-сажмари, если заданы GEMINI_KEYS)",
      "analysis": "ИИ-анализ (пусто, если ключей нет)",
      "lang": "ru"
    }
  ]
}
```

Обязательная пустая лента (сид): `{"updated_at": null, "sources": [], "items": []}`. Реальные новости наполняет часовой GitHub Actions workflow — выдумывать их в репозитории не надо.

## Скрипт обновления: `scripts/update_news.mjs`

Node 22+, без npm-зависимостей. Запуск локально:

```
node scripts/update_news.mjs
```

Что делает:

- скачивает RSS/Atom-источники (список перенесён из `worker.js`),
- парсит XML регулярками и собственным мини-парсером (без npm-пакетов),
- дедуплицирует по канонической ссылке,
- мержит со старым `data/news.json`: старые item не теряются, TTL 30 дней,
- сортирует по `publishedAt` по убыванию, пишет `updated_at` и `sources`,
- `GEMINI_KEYS` берётся только из переменных окружения; без ключей работает в режиме «без ИИ-анализа» (`summary` — текст из RSS),
- падение одного источника не валит обновление (`Promise.allSettled`).

## npm-скрипты

- `npm ci` — установка зависимостей по `package-lock.json`;
- `npm run typecheck` — `node --check` по всем JS-файлам (`js/`, `scripts/`);
- `npm test` — `node --test` (unit-тесты парсера/слияния ленты и логики настроек);
- `npm run build` — копирует `index.html`, `settings.html`, `css/`, `js/`, `data/`, логотипы в `dist/`.

## Настройки (`settings.html`)

Хранятся в `localStorage` ключами из `js/data.js` (совпадают с inline-скриптами страниц):

- язык — `fain_lang_v1`, тема — `fain_theme_v1`, ASCII-волны — `fain_ascii_v1`,
- кастом-CSS — `fain_custom_css_v1`, состояние аккордеона — `fain_settings_sections_v1`.

Проверено по коду: все пути сохранения языка/темы/ASCII/кастом-CSS и аккордеона работают, ключи согласованы между страницами и `data.js`. Логика настроек покрыта unit-тестами (`test/settings.test.js`).

Отдельно исправлено поведение пустой ленты: при недоступном или пустом `data/news.json` показывается честный empty-state (`showEmptyFeedStatus()` — «нет свежих новостей») с возможностью восстановиться из последнего localStorage-кэша, без бесконечного спиннера и без «все новости прочитано» на пустом JSON.

## Что делает оператор

Добавляет в репозиторий GitHub Actions workflow с часовым cron (`0 * * * *`), который запускает `node scripts/update_news.mjs` и коммитит обновлённый `data/news.json`. Workflow-файл создаётся оператором после первого merge (в этой задаче его создавать нельзя).

## Локальная разработка

```
npm ci
npm run typecheck
npm test
npm run build   # dist/
```

Сайт: https://free-autonomy-harness.github.io/harness-fain/

## Статус проверок

Последний прогон: 2026-12-09, Node v26.12.1, npm 12.2.2 — все команды завершились с кодом 0.

| Команда | Результат | Что проверяет |
| --- | --- | --- |
| `npm ci` | exit 0 | установка по `package-lock.json` (npm-зависимостей нет) |
| `npm run typecheck` | exit 0 | `node --check` по `js/data.js`, `js/feed.js`, `js/main.js`, `js/settings.js`, `js/ui.js`, `scripts/update_news.mjs` |
| `npm test` | exit 0 | `node --test test/` — 14 тестов, 8 сьютов, 0 падений |
| `npm run build` | exit 0 | `node scripts/build.mjs` — скопировано 7 из 7 ассетов в `dist/` |

Проверенное содержимое `dist/` после сборки: `index.html`, `settings.html`, `css/`, `js/`, `data/news.json` (валидный JSON, `items` — список), `logo.svg`, `logo.jpg`.

Совпадение сборки с исходниками проверено побайтово: `cmp` для `index.html`, `settings.html`, `data/news.json` и `diff -qr` для `css/` и `js/` — расхождений нет.

`dist/`, `node_modules/` и `coverage/` в репозиторий не коммитятся — это генерируемые артефакты, guard их отклоняет.
