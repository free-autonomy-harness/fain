# Верификация: npm ci && npm run typecheck && npm test && npm run build

Задача: free-autonomy-harness/harness-core#25 / issue #67 — прогнать и зафиксировать полную цепочку команд в репозитории harness-fain.

- Дата прогона: 2026-12-12T00:15:09Z (UTC)
- node v26.12.1, npm 12.2.2 (engines: >=22 — удовлетворено)
- Рабочая директория: /workspace (корень harness-fain)

## Результат: все четыре команды завершились с кодом 0

| Команда | Код выхода | Итог |
|---|---|---|
| npm ci | 0 | up to date, audited 1 package, 0 vulnerabilities |
| npm run typecheck | 0 | node --check по всем 7 файлам (js/*.js, scripts/*.mjs) без ошибок |
| npm test | 0 | 56 тестов / 15 suites: pass 56, fail 0, skipped 0 |
| npm run build | 0 | build: скопировано 7 из 7 в dist/ |

Цепочка запускалась одной командой `npm ci && npm run typecheck && npm test && npm run build`;
ни одна команда не требовала исправлений, полный повторный прогон не понадобился.

После прогона генерируемые артефакты (`dist/`, а также `node_modules/`/`coverage/` при наличии)
удалены согласно правилам репозитория — в патче исходников их нет.

## Дополнительные статические проверки харнеса (все зелёные)

```
OK readme-exists            (test -s README.md)
OK index.html               (test -s index.html)
OK settings.html            (test -s settings.html)
OK css/                     (test -d css)
OK js/                      (test -d js)
OK news.json exists         (test -s data/news.json)
OK news-json-valid          (items — список, 50 элементов)
OK no-cloudflare-worker-dependency (grep "workers.dev|fain-worker" в js/ index.html settings.html — пусто)
OK no-generated-artifacts   (нет node_modules/, dist/, coverage/)
OK no-client-secrets        (grep паттерн секретов — пусто)
```

## Полный вывод цепочки

```text
```

## Примечание

Вывод выше получен реальным запуском команд в этой среде; сами команды в патче не меняют исходники.
Опубликовать комментарий в GitHub напрямую из этой среды нельзя (нет gh CLI и git-удалёнки) —
этот файл и summary в harness-state.json служат приложенным выводом для PR/issue.
== environment ==
2026-12-12T00:15:09Z
v26.12.1
12.2.2
== npm ci ==

up to date, audited 1 package in 366ms

found 0 vulnerabilities
exit: 0
== npm run typecheck ==
npm notice run harness-fain@1.0.0 typecheck
npm notice run node --check js/data.js && node --check js/feed.js && node --check js/main.js && node --check js/settings.js && node --check js/ui.js && node --check scripts/update_news.mjs && node --check scripts/publish_telegram.mjs
exit: 0
== npm test ==
npm notice run harness-fain@1.0.0 test
npm notice run node --test test/
▶ fetchNvidia
  ✔ отправляет OpenAI-compatible request с default моделью и одним Bearer-ключом (2.813771ms)
  ✔ поддерживает override через env NVIDIA_MODEL (0.379854ms)
  ✔ HTTP-ошибки, включая недоступную модель, возвращают null без throw (0.520346ms)
  ✔ сетевая ошибка и битый JSON — fail-soft, ключ не попадает в лог (0.610802ms)
  ✔ прерывает зависший запрос по timeout и не бросает ошибку (13.861818ms)
✔ fetchNvidia (20.360655ms)
▶ enhanceWithNvidia
  ✔ без NVIDIA_API_KEY не вызывает API и сохраняет RSS summary (1.123387ms)
  ✔ заполняет analysis нового item и не перезаписывает существующий (0.976745ms)
  ✔ вызывает ИИ только для 10 самых свежих item (1.812888ms)
  ✔ ошибка API оставляет item без analysis и не валит прогон (0.957106ms)
✔ enhanceWithNvidia (7.283311ms)
▶ formatPost
  ✔ собирает заголовок, summary, ИИ-анализ, источник и полную ссылку (1.340755ms)
  ✔ без analysis оставляет остальные секции и не добавляет 🤖 (0.22526ms)
  ✔ без url — ссылка не добавляется, источник остаётся (0.233052ms)
  ✔ без summary — заголовок, источник и ссылка (0.247905ms)
  ✔ обрезает длинный summary до лимита с многоточием (0.287935ms)
  ✔ сжимает переводы строк в summary и analysis (1.138225ms)
  ✔ plain text сохраняет HTML-подобный RSS/LLM-текст без parse_mode (0.183307ms)
  ✔ при лимите 4096 сначала урезает summary/analysis и не обрезает URL (0.35065ms)
  ✔ truncate обрезает с многоточием, короткие не трогает (0.259903ms)
✔ formatPost (6.016944ms)
▶ normalizeState / loadState / applySent
  ✔ нормализует битое состояние к безопасному виду (1.1523ms)
  ✔ loadState переживает битый JSON (0.290429ms)
  ✔ applySent дописывает id и обновляет last_sent_* (0.223167ms)
  ✔ applySent ограничивает хвост sent_ids (cap 1000) (0.872939ms)
✔ normalizeState / loadState / applySent (2.891217ms)
▶ selectNewItems
  ✔ отбирает только item, которых нет в sent_ids, в хронологическом порядке (0.585054ms)
  ✔ убирает дубли id внутри самой ленты (0.141434ms)
  ✔ пустая лента или невалидный вход — пустой результат (0.08605ms)
✔ selectNewItems (0.975003ms)
▶ sendMessage
  ✔ успешный ответ ok:true (0.558865ms)
  ✔ 429 с retry_after: один повтор, затем успех (0.301626ms)
  ✔ ok:false — возвращает ошибку без throw (0.168224ms)
  ✔ сетевая ошибка — fail-soft, сообщение без токена (0.213763ms)
✔ sendMessage (1.427647ms)
▶ runPublish
  ✔ нет секретов — пропуск, ни одного запроса, exit-совместимый результат (1.193173ms)
  ✔ секреты не попадают в лог при обычной отправке (1.520947ms)
  ✔ bootstrap при первом запуске: ничего не постит, все item помечены отправленными (1.09876ms)
  ✔ публикует только новые, пишет state; повторный запуск — ноль отправок (без дублей) (1.574177ms)
  ✔ частичный успех: state пишется только за отправленные item (1.13868ms)
  ✔ 429 и сеть: процесс не падает, состояние консистентно (1.30469ms)
  ✔ недоступный news.json — пропуск без падения (0.426525ms)
  ✔ TELEGRAM_BOOTSTRAP=send при первом запуске реально отправляет (0.977516ms)
  ✔ bootstrap=send после тихого bootstrap: 5 последних от старых к новым и без повторов (3.198932ms)
  ✔ bootstrap=send на чистом state не оставляет старый архив для обычного запуска (1.323649ms)
  ✔ maxPosts ограничивает число постов за запуск, остаток уходит на следующий (1.323369ms)
✔ runPublish (15.780317ms)
▶ normalizePreferences — язык/тема/ASCII/CSS
  ✔ валидные значения проходят, невалидные — фолбэки (3.637254ms)
✔ normalizePreferences — язык/тема/ASCII/CSS (5.191882ms)
▶ normalizeAccordionState — секции аккордеона
  ✔ не-массив — дефолт [interface], дубли и чужые id убираются (0.500456ms)
✔ normalizeAccordionState — секции аккордеона (0.733528ms)
▶ updateAccordionState — открытие/закрытие секций
  ✔ добавляет, убирает, не ломает текущее состояние и игнорирует чужой id (0.396148ms)
✔ updateAccordionState — открытие/закрытие секций (0.642851ms)
▶ parseFeedXml — RSS 2.0
  ✔ парсит item с title/link/pubDate/description (2.73436ms)
  ✔ парсит Atom entry с link rel=alternate (0.586165ms)
  ✔ CDATA и HTML-теги в description очищаются (0.268826ms)
  ✔ игнорирует старше 30 дней и будущие даты (1.17891ms)
✔ parseFeedXml — RSS 2.0 (6.015907ms)
▶ normalizeUrl / generateId
  ✔ канонизирует URL (схема, слэши, регистр) (0.354396ms)
  ✔ генерирует стабильный идентификатор по URL (0.358071ms)
✔ normalizeUrl / generateId (0.914381ms)
▶ mergeNewsItems
  ✔ дедуплицирует по канонической ссылке, хранит старые item, TTL 30 дней, сортировка desc (0.617463ms)
  ✔ оставляет только 50 самых свежих item после слияния (1.859769ms)
  ✔ сохраняет дедупликацию и TTL 30 дней при применении лимита (0.597072ms)
  ✔ не теряет старые item без совпадений во входящих (0.280684ms)
✔ mergeNewsItems (3.738227ms)
▶ filterRecentItems / isValidNewsItem
  ✔ фильтрует невалидные и старые item (0.211599ms)
  ✔ isValidNewsItem проверяет обязательные поля (0.169376ms)
✔ filterRecentItems / isValidNewsItem (0.501157ms)
▶ extractTag / extractLink / cleanText
  ✔ извлекает теги и ссылки, чистит HTML и сущности (0.221675ms)
✔ extractTag / extractLink / cleanText (0.310839ms)
ℹ tests 56
ℹ suites 15
ℹ pass 56
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 183.741609
exit: 0
== npm run build ==
npm notice run harness-fain@1.0.0 build
npm notice run node scripts/build.mjs
build: скопировано 7 из 7 в dist/
exit: 0
