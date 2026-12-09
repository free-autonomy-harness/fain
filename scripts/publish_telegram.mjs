// Публикация новых новостей fain в Telegram-канал через Bot API (sendMessage).
// Node 22+, без npm-зависимостей. Секреты (TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID)
// только из окружения: их нельзя хардкодить и нельзя выводить в лог.
// Запуск: node scripts/publish_telegram.mjs
//
// Состояние отправок — data/tg_state.json (git-файл): без дублей при повторном
// запуске. Первый запуск — bootstrap: все текущие item помечаются как
// отправленными без реальной публикации (чтобы не заспамить канал всей лентой).
// Чтобы всё же отправить накопившееся при первом запуске — TELEGRAM_BOOTSTRAP=send.
//
// Fail-soft: отсутствие секретов, ошибки API (429/сеть/ok:false) и недоступный
// news.json не роняют процесс — warning в лог, exit 0. Состояние пишется только
// за реально отправленные item (частичный успех не теряет очередь).

import { readFileSync, writeFileSync } from "node:fs";

const SCRIPT_DIR = new URL(".", import.meta.url);
const REPO_ROOT = new URL("../", SCRIPT_DIR);
const NEWS_FILE = new URL("data/news.json", REPO_ROOT);
const STATE_FILE = new URL("data/tg_state.json", REPO_ROOT);

const API_BASE = "https://api.telegram.org";
const STATE_VERSION = 1;
const SENT_IDS_CAP = 1000;
const SUMMARY_MAX_CHARS = 500;
const TITLE_MAX_CHARS = 200;
const MESSAGE_HARD_LIMIT = 4096;
const DEFAULT_MAX_POSTS = 20;
const INTER_MESSAGE_DELAY_MS = 1100; // лимит Bot API ~1 сообщение/сек на чат
const REQUEST_TIMEOUT_MS = 15000;
const RETRY_AFTER_CAP_MS = 30000;

const EMPTY_STATE = {
  version: STATE_VERSION,
  initialized: false,
  last_sent_id: null,
  last_sent_at: null,
  sent_ids: []
};

// ---------- Состояние ----------

export function normalizeState(raw) {
  const state = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  return {
    version: STATE_VERSION,
    initialized: state.initialized === true,
    last_sent_id: typeof state.last_sent_id === "string" && state.last_sent_id ? state.last_sent_id : null,
    last_sent_at: typeof state.last_sent_at === "string" && state.last_sent_at ? state.last_sent_at : null,
    sent_ids: Array.isArray(state.sent_ids)
      ? state.sent_ids.filter(id => typeof id === "string" && id.length > 0)
      : []
  };
}

export function loadState(raw) {
  try {
    return normalizeState(JSON.parse(raw));
  } catch {
    return structuredClone(EMPTY_STATE);
  }
}

// Обновление состояния за успешно отправленные id (в порядке отправки):
// хвост sent_ids ограничен SENT_IDS_CAP, чтобы файл не рос бесконечно.
export function applySent(state, sentIds, nowIso) {
  const next = normalizeState(state);
  const ids = [...next.sent_ids, ...sentIds].slice(-SENT_IDS_CAP);
  const lastId = sentIds.length > 0 ? sentIds[sentIds.length - 1] : next.last_sent_id;
  return {
    version: STATE_VERSION,
    initialized: true,
    last_sent_id: lastId,
    last_sent_at: sentIds.length > 0 ? nowIso : next.last_sent_at,
    sent_ids: ids
  };
}

// ---------- Выбор новых item ----------

function isPostableItem(item) {
  return Boolean(
    item &&
    typeof item.id === "string" &&
    item.id.length > 0 &&
    typeof item.title === "string" &&
    item.title.trim().length > 0
  );
}

// Новые = валидные item, чей id ещё не в sent_ids (и без дублей внутри батча).
export function selectNewItems(items, state) {
  const sent = new Set(normalizeState(state).sent_ids);
  const seen = new Set();
  const fresh = [];
  for (const item of Array.isArray(items) ? items : []) {
    if (!isPostableItem(item) || sent.has(item.id) || seen.has(item.id)) continue;
    seen.add(item.id);
    fresh.push(item);
  }
  // В канал отправляем в хронологическом порядке (старые раньше новых).
  return fresh.sort(
    (a, b) => new Date(a.publishedAt || 0).getTime() - new Date(b.publishedAt || 0).getTime()
  );
}

// ---------- Формат поста ----------

export function truncate(text, maxChars) {
  const str = String(text ?? "");
  if (str.length <= maxChars) return str;
  return `${str.slice(0, Math.max(0, maxChars - 1)).trimEnd()}…`;
}

// Заголовок + короткое описание + ссылка (если есть). Обычный текст без
// parse_mode — без экранирования разметки. Жёсткий лимит Telegram — 4096.
export function formatPost(item, options = {}) {
  const titleMax = options.titleMaxChars ?? TITLE_MAX_CHARS;
  const summaryMax = options.summaryMaxChars ?? SUMMARY_MAX_CHARS;
  const hardLimit = options.hardLimit ?? MESSAGE_HARD_LIMIT;

  const title = truncate(String(item.title || "").trim(), titleMax);
  const summary = truncate(String(item.summary || "").replace(/\s+/g, " ").trim(), summaryMax);
  const url = typeof item.url === "string" ? item.url.trim() : "";

  let summaryRoom = summaryMax;
  if (url) {
    summaryRoom = Math.min(summaryMax, hardLimit - title.length - url.length - 4);
  }
  const summaryFit = truncate(summary, Math.max(0, summaryRoom));

  const parts = [title];
  if (summaryFit) parts.push("", summaryFit);
  if (url) parts.push("", url);
  return parts.join("\n");
}

// ---------- Отправка через Bot API ----------

// Никогда не выводим токен в лог: если сообщение об ошибке вдруг содержит
// секрет, заменяем его на обезличенное описание.
function safeErrorText(err, secret) {
  const raw = String(err?.message || err || "unknown error");
  if (secret && raw.includes(secret)) return "ошибка сети (детали скрыты: содержит секрет)";
  return raw;
}

export async function sendMessage({ token, chatId, text, fetchImpl, timeoutMs, sleep, maxAttempts }) {
  const doFetch = fetchImpl || fetch;
  const doSleep = sleep || (ms => new Promise(resolve => setTimeout(resolve, ms)));
  const attempts = maxAttempts ?? 2;
  let lastError = null;

  for (let attempt = 1; attempt <= attempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs ?? REQUEST_TIMEOUT_MS);
    try {
      const response = await doFetch(`${API_BASE}/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: false }),
        signal: controller.signal
      });
      let payload = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }
      if (response.ok && payload && payload.ok === true) {
        return { ok: true };
      }
      const retryAfterMs =
        payload?.parameters?.retry_after != null
          ? Math.min(Number(payload.parameters.retry_after) * 1000 || 0, RETRY_AFTER_CAP_MS)
          : null;
      lastError = {
        status: response.status,
        description: payload?.description || `HTTP ${response.status}`,
        retryAfterMs
      };
      // 429 (rate limit) — единственный случай, где есть смысл в повторе.
      if (response.status === 429 && attempt < attempts && retryAfterMs != null) {
        await doSleep(retryAfterMs);
        continue;
      }
      return { ok: false, ...lastError };
    } catch (err) {
      return { ok: false, status: 0, description: safeErrorText(err, token) };
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: false, ...lastError };
}

// ---------- Чтение файлов ----------

function readJsonFile(path, fallback) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return fallback;
  }
}

function writeStateFile(path, state) {
  writeFileSync(path, JSON.stringify(state, null, 2) + "\n", "utf8");
}

// ---------- Основной сценарий ----------

// Все параметры инъектятся (пути, fetchImpl, sleep, logger) — это позволяет
// тестам гонять сценарий целиком без сети и без файлов репозитория.
export async function runPublish(options = {}) {
  const {
    newsPath = NEWS_FILE.pathname,
    statePath = STATE_FILE.pathname,
    token = process.env.TELEGRAM_BOT_TOKEN,
    chatId = process.env.TELEGRAM_CHAT_ID,
    bootstrap = process.env.TELEGRAM_BOOTSTRAP,
    maxPosts = DEFAULT_MAX_POSTS,
    fetchImpl,
    sleep,
    logger = console,
    now = () => new Date(),
    saveState = true
  } = options;

  const log = logger || console;
  const doSleep = sleep || (ms => new Promise(resolve => setTimeout(resolve, ms)));

  // 1. Fail-soft: без секретов — пропуск с сообщением, не падение.
  if (!token || !chatId) {
    log.warn?.("publish-telegram: TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID не заданы — публикация пропущена");
    return { status: "skipped", reason: "missing_secrets", posted: 0, failed: 0, failures: [] };
  }

  // 2. Лента: недоступный/битый news.json — тоже не падение.
  const news = readJsonFile(newsPath, null);
  const items = news && Array.isArray(news.items) ? news.items : [];
  if (!news) {
    log.warn?.("publish-telegram: data/news.json недоступен — публикация пропущена");
    return { status: "skipped", reason: "news_unavailable", posted: 0, failed: 0, failures: [] };
  }

  const state = loadState(JSON.stringify(readJsonFile(statePath, EMPTY_STATE)));

  // 3. Первый запуск: помечаем всю текущую ленту отправленной, ничего не постим.
  const fresh = selectNewItems(items, state);
  if (!state.initialized && bootstrap !== "send") {
    const allIds = fresh.map(item => item.id);
    const nextState = applySent(state, allIds, now().toISOString());
    if (saveState) writeStateFile(statePath, nextState);
    log.info?.(
      `publish-telegram: первый запуск — ${allIds.length} существующих item помечены как отправленные (без публикации). ` +
      "Чтобы отправить их в канал, запустите с TELEGRAM_BOOTSTRAP=send"
    );
    return { status: "bootstrapped", posted: 0, failed: 0, failures: [], marked: allIds.length };
  }

  // 4. Ограничение на размер одной отправки (чтобы не упереться в rate limit).
  const batch = fresh.slice(0, Math.max(1, maxPosts));

  // 5. Последовательная отправка; состояние — только за успешные item.
  const sentIds = [];
  const failures = [];
  for (const [index, item] of batch.entries()) {
    if (index > 0) await doSleep(INTER_MESSAGE_DELAY_MS);
    const text = formatPost(item);
    const result = await sendMessage({ token, chatId, text, fetchImpl, sleep });
    if (result.ok) {
      sentIds.push(item.id);
    } else {
      failures.push({ id: item.id, status: result.status, description: result.description });
      log.warn?.(
        `publish-telegram: не удалось отправить ${item.id}: статус ${result.status}, ${result.description}`
      );
    }
  }

  if (sentIds.length > 0 && saveState) {
    writeStateFile(statePath, applySent(state, sentIds, now().toISOString()));
  }

  const status = failures.length === 0 ? "ok" : sentIds.length > 0 ? "partial" : "failed";
  log.info?.(
    `publish-telegram: отправлено ${sentIds.length}, ошибок ${failures.length}, новых осталось ${Math.max(0, fresh.length - batch.length)}`
  );
  return { status, posted: sentIds.length, failed: failures.length, failures };
}

function envInt(name, fallback) {
  const raw = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(raw) && raw > 0 ? raw : fallback;
}

async function main() {
  const result = await runPublish({
    maxPosts: envInt("TELEGRAM_MAX_POSTS", DEFAULT_MAX_POSTS)
  });
  // Fail-soft: любые обработанные ошибки (секреты/сеть/429/ok:false) — exit 0,
  // чтобы не ронять cron-задачу; подробности — в логе выше.
  process.exit(0);
}

if (import.meta.main) {
  main().catch(err => {
    console.error("Непредвиденная ошибка публикации в Telegram:", err?.message || err);
    process.exit(0);
  });
}
