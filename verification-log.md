# fain — проверка npm-скриптов (лог терминала)
Дата (UTC): 2026-12-16 18:57:10 UTC
Node: v26.12.1   npm: 12.2.2
Рабочий каталог: /workspace

## 1. npm ci

up to date, audited 1 package in 199ms

found 0 vulnerabilities
[exit code: 0]

## 2. npm run typecheck
npm notice run harness-fain@1.0.0 typecheck
npm notice run node --check js/data.js && node --check js/feed.js && node --check js/main.js && node --check js/settings.js && node --check js/ui.js && node --check scripts/update_news.mjs && node --check scripts/publish_telegram.mjs
[exit code: 0]

## 3. npm test
npm notice run harness-fain@1.0.0 test
npm notice run node --test test/
▶ fetchNvidia
  ✔ отправляет OpenAI-compatible request с default моделью и одним Bearer-ключом (2.680203ms)
  ✔ поддерживает override через env NVIDIA_MODEL (0.330771ms)
  ✔ HTTP-ошибки, включая недоступную модель, возвращают null без throw (0.499741ms)
  ✔ сетевая ошибка и битый JSON — fail-soft, ключ не попадает в лог (0.528794ms)
  ✔ прерывает зависший запрос по timeout и не бросает ошибку (9.878195ms)
✔ fetchNvidia (15.748028ms)
▶ enhanceWithNvidia
  ✔ без NVIDIA_API_KEY не вызывает API и сохраняет RSS summary (0.506361ms)
  ✔ заполняет analysis нового item и не перезаписывает существующий (0.378261ms)
  ✔ вызывает ИИ только для 10 самых свежих item (0.986864ms)
  ✔ ошибка API оставляет item без analysis и не валит прогон (0.372452ms)
✔ enhanceWithNvidia (2.596099ms)
▶ formatPost
  ✔ собирает заголовок, summary, ИИ-анализ, источник и полную ссылку (1.159819ms)
  ✔ без analysis оставляет остальные секции и не добавляет 🤖 (0.197112ms)
  ✔ без url — ссылка не добавляется, источник остаётся (0.146537ms)
  ✔ без summary — заголовок, источник и ссылка (0.239605ms)
  ✔ обрезает длинный summary до лимита с многоточием (0.234678ms)
  ✔ сжимает переводы строк в summary и analysis (0.855338ms)
  ✔ plain text сохраняет HTML-подобный RSS/LLM-текст без parse_mode (0.152556ms)
  ✔ при лимите 4096 сначала урезает summary/analysis и не обрезает URL (0.325804ms)
  ✔ truncate обрезает с многоточием, короткие не трогает (0.212685ms)
✔ formatPost (4.9914ms)
▶ normalizeState / loadState / applySent
  ✔ нормализует битое состояние к безопасному виду (1.005321ms)
  ✔ loadState переживает битый JSON (0.215249ms)
  ✔ applySent дописывает id и обновляет last_sent_* (0.209301ms)
  ✔ applySent ограничивает хвост sent_ids (cap 1000) (0.719687ms)
✔ normalizeState / loadState / applySent (2.486998ms)
▶ selectNewItems
  ✔ отбирает только item, которых нет в sent_ids, в хронологическом порядке (0.456877ms)
  ✔ убирает дубли id внутри самой ленты (0.146016ms)
  ✔ пустая лента или невалидный вход — пустой результат (0.079277ms)
✔ selectNewItems (0.811604ms)
▶ sendMessage
  ✔ успешный ответ ok:true (0.47934ms)
  ✔ 429 с retry_after: один повтор, затем успех (0.254738ms)
  ✔ ok:false — возвращает ошибку без throw (0.183973ms)
  ✔ сетевая ошибка — fail-soft, сообщение без токена (0.19521ms)
✔ sendMessage (1.300418ms)
▶ runPublish
  ✔ нет секретов — пропуск, ни одного запроса, exit-совместимый результат (1.022245ms)
  ✔ секреты не попадают в лог при обычной отправке (1.593533ms)
  ✔ bootstrap при первом запуске: ничего не постит, все item помечены отправленными (0.967064ms)
  ✔ публикует только новые, пишет state; повторный запуск — ноль отправок (без дублей) (1.222373ms)
  ✔ частичный успех: state пишется только за отправленные item (1.360367ms)
  ✔ 429 и сеть: процесс не падает, состояние консистентно (1.542046ms)
  ✔ недоступный news.json — пропуск без падения (0.208789ms)
  ✔ TELEGRAM_BOOTSTRAP=send при первом запуске реально отправляет (1.094282ms)
  ✔ bootstrap=send после тихого bootstrap: 5 последних от старых к новым и без повторов (3.415033ms)
  ✔ bootstrap=send на чистом state не оставляет старый архив для обычного запуска (1.208942ms)
  ✔ maxPosts ограничивает число постов за запуск, остаток уходит на следующий (352.07724ms)
✔ runPublish (366.344904ms)
▶ settings.html — подключение стилей и ассетов
  ✔ подключён существующий локальный css, а не внешний (1.195252ms)
  ✔ подключён существующий локальный module-скрипт (0.336138ms)
  ✔ каждый класс из js/settings.js имеет селектор в css/styles.css (1.419204ms)
  ✔ раскрытая панель аккордеона перестаёт обрезать содержимое (регрессия #191) (1.973075ms)
  ✔ css содержит блоки всех тем, предлагаемых настройками (0.197042ms)
  ✔ ключи localStorage совпадают между data.js и inline-скриптами страниц (0.751724ms)
  ✔ в settings.html есть точки монтирования для JS (0.166507ms)
✔ settings.html — подключение стилей и ассетов (9.083276ms)
▶ рендер страницы настроек
  ✔ три секции аккордеона, по умолчанию открыта только «интерфейс» (9.920778ms)
  ✔ комбобоксы темы/ascii/языка и поле кастом-CSS отрендерены (2.902884ms)
✔ рендер страницы настроек (13.301331ms)
▶ комбобокс темы
  ✔ клавиатура: Enter открывает, ArrowDown двигает ровно на одну опцию (23.116001ms)
  ✔ мышь: выбор опции применяет тему и не оставляет слушателей на document (2.457753ms)
  ✔ после выбора мышью пробел в textarea кастом-CSS не открывает список (2.661006ms)
  ✔ Escape закрывает список и снимает слушателей document (2.119713ms)
✔ комбобокс темы (30.634478ms)
▶ переключатель языка
  ✔ выбор en сохраняет язык, перерисовывает страницу и переводы (1.923401ms)
✔ переключатель языка (1.993826ms)
▶ аккордеон секций
  ✔ клик открывает и закрывает секцию, состояние сохраняется (2.994409ms)
  ✔ Enter на заголовке секции переключает её ровно один раз (1.657798ms)
  ✔ после анимации раскрытия панель разрешает overflow, при закрытии возвращает обрезку (1.855912ms)
  ✔ transitionend от дочерних элементов не отключает обрезку панели (1.697287ms)
✔ аккордеон секций (8.453022ms)
▶ кастом-CSS
  ✔ «применить» сохраняет CSS и добавляет <style>, «сбросить» убирает (2.373699ms)
✔ кастом-CSS (2.493147ms)
▶ ascii-переключатель
  ✔ «выкл» скрывает волны через класс ascii-hidden (2.250647ms)
✔ ascii-переключатель (2.346149ms)
▶ заголовок и фокус после выбора
  ✔ aria-activedescendant снимается после закрытия списка (2.212791ms)
✔ заголовок и фокус после выбора (2.31327ms)
▶ normalizePreferences — язык/тема/ASCII/CSS
  ✔ валидные значения проходят, невалидные — фолбэки (4.634441ms)
✔ normalizePreferences — язык/тема/ASCII/CSS (5.488787ms)
▶ normalizeAccordionState — секции аккордеона
  ✔ не-массив — дефолт [interface], дубли и чужые id убираются (0.320485ms)
✔ normalizeAccordionState — секции аккордеона (0.517337ms)
▶ updateAccordionState — открытие/закрытие секций
  ✔ добавляет, убирает, не ломает текущее состояние и игнорирует чужой id (0.211433ms)
✔ updateAccordionState — открытие/закрытие секций (0.342598ms)
▶ capTranslationSource
  ✔ ограничивает суммарную длину текста, отправляемого модели (0.719326ms)
  ✔ использует дефолтный кап (0.142251ms)
✔ capTranslationSource (1.772188ms)
▶ buildTranslationPrompt
  ✔ просит строгий JSON и передаёт ограниченный исходник (0.212576ms)
  ✔ помечает отсутствие описания (0.15554ms)
✔ buildTranslationPrompt (0.587721ms)
▶ parseTranslationResponse
  ✔ парсит чистый JSON и JSON в окружении текста (1.2613ms)
  ✔ возвращает null для мусора, не-строк и полностью пустых полей (0.177143ms)
  ✔ нестроковые поля игнорируются, строковые остаются (0.162521ms)
✔ parseTranslationResponse (1.815792ms)
▶ applyTranslation
  ✔ записывает кириллический перевод в title_ru/summary_ru (0.542855ms)
  ✔ не принимает перевод без кириллицы (0.179827ms)
  ✔ не выдумывает summary_ru для item без описания (0.209421ms)
  ✔ ограничивает длину сохранённого перевода (0.124495ms)
✔ applyTranslation (1.297564ms)
▶ needsTranslation
  ✔ пропускает русскоязычный источник и уже переведённый item (0.205204ms)
  ✔ определяет русский язык по тексту, если lang не указан (0.179305ms)
✔ needsTranslation (0.473492ms)
▶ translateNewsItems
  ✔ без NVIDIA_API_KEY не вызывает API и не меняет item (0.215088ms)
  ✔ переводит заголовок и описание, сохраняя id/url/publishedAt и оригинал (0.500352ms)
  ✔ русскоязычный источник не переводится повторно (0.111345ms)
  ✔ ошибка NVIDIA и мусорный ответ — fail-soft: item остаётся с оригиналом (0.452811ms)
  ✔ лимит вызовов на прогон: не больше maxCalls, первыми — самые свежие (0.457388ms)
  ✔ уже переведённые и русские item не тратят бюджет вызовов (0.217062ms)
✔ translateNewsItems (2.142346ms)
▶ formatPost — русская версия по умолчанию
  ✔ показывает title_ru/summary_ru, если они есть (0.392292ms)
  ✔ без _ru полей используется оригинал (fallback) (0.175159ms)
✔ formatPost — русская версия по умолчанию (0.676403ms)
▶ parseFeedXml — RSS 2.0
  ✔ парсит item с title/link/pubDate/description (2.268132ms)
  ✔ парсит Atom entry с link rel=alternate (0.442046ms)
  ✔ CDATA и HTML-теги в description очищаются (0.223181ms)
  ✔ игнорирует старше 30 дней и будущие даты (0.989437ms)
✔ parseFeedXml — RSS 2.0 (5.004129ms)
▶ normalizeUrl / generateId
  ✔ канонизирует URL (схема, слэши, регистр) (0.276089ms)
  ✔ генерирует стабильный идентификатор по URL (0.287305ms)
✔ normalizeUrl / generateId (0.808519ms)
▶ mergeNewsItems
  ✔ дедуплицирует по канонической ссылке, хранит старые item, TTL 30 дней, сортировка desc (0.506501ms)
  ✔ оставляет только 50 самых свежих item после слияния (1.534314ms)
  ✔ сохраняет дедупликацию и TTL 30 дней при применении лимита (0.402958ms)
  ✔ не теряет старые item без совпадений во входящих (0.22261ms)
✔ mergeNewsItems (3.032165ms)
▶ filterRecentItems / isValidNewsItem
  ✔ фильтрует невалидные и старые item (0.169451ms)
  ✔ isValidNewsItem проверяет обязательные поля (0.120769ms)
✔ filterRecentItems / isValidNewsItem (0.38433ms)
▶ extractTag / extractLink / cleanText
  ✔ извлекает теги и ссылки, чистит HTML и сущности (0.193948ms)
✔ extractTag / extractLink / cleanText (0.277352ms)
ℹ tests 98
ℹ suites 30
ℹ pass 98
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1043.786119
[exit code: 0]

## 4. npm run build
npm notice run harness-fain@1.0.0 build
npm notice run node scripts/build.mjs
build: скопировано 7 из 7 в dist/
[exit code: 0]
