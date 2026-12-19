# harness-fain

fain — free AI news. Статический сайт на GitHub Pages (база `/harness-fain/`).

## Как устроена лента

Фронтенд (`index.html`, `js/main.js`, `js/data.js`, `js/feed.js`) читает ленту из `data/news.json` — обычного JSON-файла в репозитории. GitHub Pages отдаёт и сайт, и JSON; внешнего рантайма нет.

Новости приходят из англоязычных RSS, поэтому NVIDIA переводит заголовок и краткое описание в поля `title_ru`/`summary_ru` ещё до записи в `data/news.json`. Сайт и Telegram-посты показывают русскую версию по умолчанию и возвращаются к оригиналу, только если перевода нет (ошибка NVIDIA, русскоязычный источник).

Cloudflare Worker (`worker.js`, `wrangler.toml`) оставлен только как референс старого конвейера. Фронтенд к нему не обращается: в клиентском коде (`js/`, `index.html`, `settings.html`) нет `workers.dev` и `fain-worker`.

## news.json — структура ленты

```json
{
  "updated_at": "2026-12-07T12:00:00.000Z",
  "sources": ["OpenAI", "Google AI", "..."],
  "items": [
    {
      "id": "fain_<hash>",
      "title": "Original RSS headline",
      "title_ru": "Перевод заголовка (заполняет NVIDIA)",
      "url": "https://источник.com/news/",
      "source": "OpenAI",
      "publishedAt": "2026-12-07T10:00:00.000Z",
      "summary": "Текст из RSS (оригинал)",
      "summary_ru": "Перевод описания (заполняет NVIDIA)",
      "analysis": "ИИ-анализ на русском (пусто без NVIDIA_API_KEY или при ошибке NVIDIA)",
      "lang": "en"
    }
  ]
}
```

`title`/`summary` — оригинал из RSS (fallback и «источник»), `title_ru`/`summary_ru` — русский перевод. `id`, `url`, `publishedAt` и `lang` не меняются при переводе, поэтому дедуп по ссылке и состояние Telegram (`tg_state.json`) работают как раньше. Для русскоязычных источников (`lang: "ru"`) поля `_ru` не создаются — оригинал уже русский.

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
- мержит со старым `data/news.json`, применяет TTL 30 дней,
- сортирует по `publishedAt` по убыванию, оставляет 50 самых свежих item и пишет `updated_at` и `sources`,
- один `NVIDIA_API_KEY` берётся только из переменных окружения; модель задаётся через `NVIDIA_MODEL` (по умолчанию `nvidia/nemotron-3.5-super-vl-120b-a12b`),
- без ключа лента работает в режиме «без ИИ-анализа и перевода» (`summary` — текст из RSS, `_ru`-полей нет); сетевые/HTTP-ошибки и таймаут NVIDIA 20 секунд также не валят обновление,
- ИИ-анализ пишется сразу на русском и вызывается не более чем для 10 самых свежих новых item за прогон; уже заполненный `analysis` не перезаписывается,
- перевод в `title_ru`/`summary_ru` идёт после слияния со старой лентой: не более 10 вызовов за прогон (`MAX_TRANSLATION_CALLS`) для самых свежих item без перевода — так старый англоязычный backlog догоняется за несколько часовых прогонов; текст запроса ограничен 1200 символами (`TRANSLATION_SOURCE_MAX_CHARS`), сохранённый перевод — тоже,
- русскоязычные источники (`lang: "ru"`) и уже переведённые item не тратят бюджет вызовов; перевод принимается, только если модель ответила кириллицей, иначе item остаётся с оригиналом (fail-soft),
- падение одного источника не валит обновление (`Promise.allSettled`).

## Этап B: LLM-отбор и дедуп событий

После приёмки этапа A (валидация, дедуп по URL и похожим заголовкам, `summary≉title`) новые кандидаты проходят LLM-отбор (`selectAiNewsItems` в `scripts/update_news.mjs`, экспортируется для тестов):

- Кандидаты сортируются по `publishedAt` desc (тай-брейк — `normalizedUrl` asc) и обрезаются до 45; в LLM уходят только `{id, title, snippet (summary до 450 символов), source, publishedAt, radar}` — полный текст по URL не запрашивается.
- `radar` ставится механически: `source` ∈ {«Anthropic & Claude Radar», «Gemini & Frontier Radar»} или матчит `/Radar\s*$/i`; остальные — прямые источники. Список `RSS_SOURCES` не меняется.
- В промпт добавляется контекст «уже опубликовано»: события ленты с `|publishedAt − publishedAt кандидата| ≤ 7 дней` (не более 50, только `title/source/publishedAt`).
- Рубрика IN/OUT: выбираются только значимые события строго про ИИ с субъектом и действием. Выходят не-ИИ гаджеты, любая реклама/скидки/партнёрские тексты (в т.ч. фикстура «Nothing Headphone за $109»), инвестиционные советы без события, мнения/how-to без нового события, дайджесты, рутинные упоминания ИИ.
- Один вызов LLM на прогон через существующий шов `fetchNvidia` (опции `apiKey/model/fetchImpl/timeoutMs` инъектируются, как в `enhanceWithNvidia`). Ответ — строго `{"selectedIds": [...]}`, уникальные id из отправленных, не более 10.
- Fail-closed: нет `NVIDIA_API_KEY` (0 вызовов), ошибка/таймаут сети, пустой или битый ответ, пустой `selectedIds` — новые не публикуются, старая лента записывается как есть, `exit 0`. Эвристического отката (PR #20) нет.
- Единственный детерминированный пост-фильтр: если в выбранных вместе с прямым кандидатом есть radar с `isSimilarTitle ≥ 0.5` — radar выбывает (счётчик `droppedRadarDup`). Обратная подмена (radar вместо невыбранного прямого) кодом не делается — выбор только за LLM по рубрике; radar без похожего прямого в выбранных остаётся.
- Если после пост-фильтра выбранных не осталось — это не fail-closed: ответ LLM валиден, статус `ok` c `selected=0` и новые item не добавляются.
- Отбор стоит после приёмки этапа A и **до** `enhanceWithNvidia`/`translateNewsItems`/слияния; невыбранные кандидаты в enhance/translate/Telegram не попадают.
- Лог расширен строкой `Отбор ИИ-кандидатов: selectionStatus=..., selectionReason=..., sentToLlm=..., selected=..., droppedRadarDup=...`.

## Публикацию в Telegram: `scripts/publish_telegram.mjs`

Node 22+, без npm-зависимостей. Читает `data/news.json` и постит **новые** новости (id которых ещё нет в `data/tg_state.json`) в Telegram-канал через Bot API (`sendMessage`).

```
node scripts/publish_telegram.mjs        # или npm run publish:telegram
```

Формат поста — обычный текст без `parse_mode`: `📰` и заголовок (≤200 символов), короткое описание (≤500 символов), секция `🤖` с ИИ-анализом при наличии, затем `Источник: <source>` и полная ссылка. Заголовок и описание берутся из `title_ru`/`summary_ru` (русская версия по умолчанию), при их отсутствии — оригинал из RSS. При нехватке места сначала сокращаются summary/analysis с «…»; ссылка не обрезается. Итоговое сообщение ≤4096 символов.

### Переменные окружения

| Переменная | Обязательна | Назначение |
| --- | --- | --- |
| `TELEGRAM_BOT_TOKEN` | да | токен бота из BotFather; только env/GitHub Secrets, не хардкодить |
| `TELEGRAM_CHAT_ID` | да | `@channelname` или числовой id канала |
| `TELEGRAM_BOOTSTRAP` | нет | `send` — отправить не более 5 последних item, включая ленту после тихого bootstrap |
| `TELEGRAM_MAX_POSTS` | нет | максимум постов в обычном режиме (по умолчанию 20); bootstrap всегда ограничен 5 |

### Состояние и дедуп: `data/tg_state.json`

Git-файл с полями `version`, `initialized`, `last_sent_id`, `last_sent_at`, `sent_ids` (последние 1000 id) и опциональным `published_ids` (последние 1000 фактически опубликованных id). `sent_ids` также содержит архив, помеченный при bootstrap без публикации, чтобы часовой запуск не вылил его в канал. `published_ids` записывается только после успешного ответа Bot API и не даёт повторному `bootstrap=send` создать дубли. В обычном режиме частичный успех не теряет очередь: ошибочные item остаются новыми. Файл публикуется на GitHub Pages вместе с `data/`, но содержит только id и даты — никаких секретов там нет и быть не может.

Первый запуск без специального режима — **bootstrap**: скрипт помечает всю текущую ленту как отправленную и ничего не постит. После такого запуска (в том числе после старого state с 50 помеченными id) можно один раз выложить последние новости:

```
TELEGRAM_BOOTSTRAP=send node scripts/publish_telegram.mjs
```

Этот режим выбирает не более 5 самых свежих item и отправляет их от старых к новым. Остальной архив остаётся только помеченным. Повторный запуск без `bootstrap` не отправляет старые item; повторный `bootstrap=send` также пропускает id из `published_ids`.

### Fail-soft

- нет секретов → warning в лог, пропуск, exit 0;
- недоступный/битый `data/news.json` → пропуск, exit 0;
- ошибка API (429 с `retry_after`, сеть, `ok:false`) → warning, отправка продолжается со следующего item, exit 0 — cron-задачу это не роняет;
- между постами пауза ~1.1 с (rate limit Bot API); при 429 — один повтор с учётом `retry_after`;
- токен никогда не выводится в лог (в том числе в текстах сетевых ошибок).

Тесты: `test/publish_telegram.test.js` (форматирование с анализом и без, лимит 4096, дедуп, bootstrap-лимит и порядок, частичный успех, 429/сеть, отсутствие секретов в логе), `test/nvidia.test.js` (request, модель, timeout, ошибки, отсутствие ключа и кап 10 вызовов) и `test/translation.test.js` (перевод title/summary в `_ru`-поля, русский источник без повторного перевода, fail-soft при ошибках NVIDIA, лимит вызовов на прогон, кап длины текста, русская версия по умолчанию в посте Telegram).

## npm-скрипты

- `npm ci` — установка зависимостей по `package-lock.json`;
- `npm run typecheck` — `node --check` по всем JS-файлам (`js/`, `scripts/`);
- `npm test` — `node --test` (unit-тесты парсера/слияния ленты, настроек и публикации в Telegram);
- `npm run build` — копирует `index.html`, `settings.html`, `css/`, `js/`, `data/`, логотипы в `dist/`;
- `npm run publish:telegram` — публикация новых новостей в Telegram-канал.

## Настройки (`settings.html`)

Хранятся в `localStorage` ключами из `js/data.js` (совпадают с inline-скриптами страниц):

- язык — `fain_lang_v1`, тема — `fain_theme_v1`, ASCII-волны — `fain_ascii_v1`,
- кастом-CSS — `fain_custom_css_v1`, состояние аккордеона — `fain_settings_sections_v1`.

Проверено по коду: все пути сохранения языка/темы/ASCII/кастом-CSS и аккордеона работают, ключи согласованы между страницами и `data.js`. Логика настроек покрыта unit-тестами (`test/settings.test.js`).

Отдельно исправлено поведение пустой ленты: при недоступном или пустом `data/news.json` показывается честный empty-state (`showEmptyFeedStatus()` — «нет свежих новостей») с возможностью восстановиться из последнего localStorage-кэша, без бесконечного спиннера и без «все новости прочитано» на пустом JSON.

## Что делает оператор

Часовой GitHub Actions workflow находится в `.github/workflows/news-update.yml` и запускается по cron `17 * * * *` или вручную. Он выполняет `node scripts/update_news.mjs`, затем `node scripts/publish_telegram.mjs` и коммитит только `data/news.json` + `data/tg_state.json` с сообщением `news: hourly update`; при пустом diff завершается без коммита. Для ИИ-анализа владельцу нужно один раз добавить секрет `NVIDIA_API_KEY` в Settings → Secrets and variables → Actions. Секрет опционален: до его добавления и при недоступности модели workflow успешно публикует ленту и Telegram-посты без секции 🤖.

### Чек-лист владельца: включить публикацию в Telegram

1. Создать бота у [@BotFather](https://t.me/BotFather) → `/newbot` → получить `TELEGRAM_BOT_TOKEN`.
2. Добавить бота администратором в канал (для постинга нужны права «Публиковать сообщения»).
3. Определить `TELEGRAM_CHAT_ID`: для публичного канала — `@имя_канала`, для приватного — числовой id (например через `getUpdates` или `@userinfobot`; для приватных каналов id имеет вид `-100…`).
4. В репозитории: Settings → Secrets and variables → Actions → добавить secrets `TELEGRAM_BOT_TOKEN` и `TELEGRAM_CHAT_ID`.
5. В workflow (создаётся владельцем) после шага обновления ленты добавить шаг публикации:

```yaml
- name: Publish to Telegram
  env:
    TELEGRAM_BOT_TOKEN: ${{ secrets.TELEGRAM_BOT_TOKEN }}
    TELEGRAM_CHAT_ID: ${{ secrets.TELEGRAM_CHAT_ID }}
    TELEGRAM_BOOTSTRAP: ${{ inputs.bootstrap }}
  run: node scripts/publish_telegram.mjs
```

6. Для первого управляемого запуска открыть Actions → Update news → Run workflow и выбрать `bootstrap=send`: в канал уйдут не более 5 последних новостей от старых к новым. По умолчанию input выключен (`off`); часовой cron и следующие ручные запуски без `send` не публикуют старый архив повторно.

## Локальная разработка

```
npm ci
npm run typecheck
npm test
npm run build   # dist/
```

Сайт: https://free-autonomy-harness.github.io/harness-fain/
