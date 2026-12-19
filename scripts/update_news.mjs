// Скрипт обновления ленты fain: RSS/Atom -> data/news.json
// Node 22+, без npm-зависимостей. NVIDIA_API_KEY берётся только из окружения.
// Запуск: node scripts/update_news.mjs

import { readFileSync, writeFileSync } from "node:fs";

const SCRIPT_DIR = new URL(".", import.meta.url);
const REPO_ROOT = new URL("../", SCRIPT_DIR);
const NEWS_FILE = new URL("data/news.json", REPO_ROOT);

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const ONE_HOUR_MS = 60 * 60 * 1000; // допустимое влияние будущего времени
const MAX_ITEMS = 50;
const FETCH_TIMEOUT_MS = 15000;

// Источники перенесены из worker.js (референс Cloudflare Worker).
const RSS_SOURCES = [
  { name: "OpenAI", url: "https://openai.com/news/rss.xml" },
  { name: "Google AI", url: "https://blog.google/innovation-and-ai/technology/ai/rss/" },
  { name: "Google DeepMind", url: "https://deepmind.google/blog/rss.xml" },
  {
    name: "Anthropic & Claude Radar",
    url: "https://news.google.com/rss/search?q=Anthropic+OR+%22Claude%22+AI+when:7d&hl=en-US&gl=US&ceid=US:en"
  },
  {
    name: "Gemini & Frontier Radar",
    url: "https://news.google.com/rss/search?q=%22Gemini%22+model+OR+%22DeepSeek%22+OR+%22Qwen%22+OR+%22Mistral%22+when:7d&hl=en-US&gl=US&ceid=US:en"
  },
  { name: "Microsoft AI Research", url: "https://www.microsoft.com/en-us/research/feed/" },
  { name: "MIT Tech Review AI", url: "https://www.technologyreview.com/topic/artificial-intelligence/feed" },
  { name: "Hugging Face", url: "https://huggingface.co/blog/feed.xml" },
  { name: "Simon Willison", url: "https://simonwillison.net/atom/everything/" },
  { name: "Ars Technica AI", url: "https://arstechnica.com/ai/feed/" },
  { name: "The Verge AI", url: "https://www.theverge.com/rss/ai-artificial-intelligence/index.xml" },
  { name: "TechCrunch AI", url: "https://techcrunch.com/category/artificial-intelligence/feed/" },
  { name: "9to5Google", url: "https://9to5google.com/feed/" }
];

const EMPTY_SEED = { updated_at: null, sources: [], items: [] };

// ---------- URL / идентификаторы ----------

export function normalizeUrl(url) {
  if (!url) return "";
  return String(url)
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "")
    .toLowerCase();
}

function fnv1a32(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

export function generateId(url) {
  return `fain_${fnv1a32(normalizeUrl(url))}`;
}

// ---------- Текст и метрика похожести Этапа A (из старого worker.js) ----------

// Суффикс издателя «- <Издатель>» в конце заголовка/сводки.
// Regex зафиксирован задачей: \s+[-–—]\s+[A-Za-z0-9.&'\s]{2,35}$
export function stripPublisherSuffix(text) {
  if (!text) return "";
  return String(text).replace(/\s+[-–—]\s+[A-Za-z0-9.&'\s]{2,35}$/, "").trim();
}

// Стоп-слова для токенизации (зафиксированы задачей).
const STOP_WORDS = new Set([
  "the", "and", "for", "with", "from", "that", "this", "its",
  "new", "now", "how", "why", "what", "launches", "announces",
  "introduces", "releases", "says", "after", "over", "into",
  "more", "about", "can", "will", "just"
]);

// Токенизация по зафиксированной метрике:
// stripPublisherSuffix → lower → HTML-сущности (&nbsp; → пробел и др.)
// → всё кроме [a-z0-9] в пробел → слова длинее 2 без стоп-слов.
export function tokenizeTitle(str) {
  if (!str) return [];
  let s = stripPublisherSuffix(String(str));
  s = s.toLowerCase();
  s = decodeEntities(s);
  s = s.replace(/[^a-z0-9\s]/g, " ");
  return s.split(/\s+/).filter(w => w.length > 2 && !STOP_WORDS.has(w));
}

// Containment-похожесть (не Жаккард): matches / min(lenA, lenB) >= 0.5.
// Меньше 3 токенов с любой стороны — не похожи.
export function isSimilarTitle(a, b) {
  const tokensA = tokenizeTitle(a);
  const tokensB = tokenizeTitle(b);
  if (tokensA.length < 3 || tokensB.length < 3) return false;
  const setB = new Set(tokensB);
  let matches = 0;
  for (const token of tokensA) if (setB.has(token)) matches++;
  return matches / Math.min(tokensA.length, tokensB.length) >= 0.5;
}

// Очистка текста записи: суффикс издателя + сущности + схлопывание пробелов.
// Применяется к title и summary до любых сравнений и до записи.
export function prepareText(text) {
  if (!text) return "";
  return stripPublisherSuffix(cleanText(String(text)))
    .replace(/\s+/g, " ")
    .trim();
}

// Запрет summary≈title: нормализованное равенство или isSimilar >= 0.5.
// Проверяет пары (title, summary) и (title_ru, summary_ru), если обе есть.
export function isSummaryCloseToTitle(title, summary) {
  if (!title || !summary) return false;
  const normalize = text => stripPublisherSuffix(decodeEntities(String(text)))
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  const nTitle = normalize(title);
  const nSummary = normalize(summary);
  if (nTitle && nTitle === nSummary) return true;
  return isSimilarTitle(title, summary);
}

// ---------- XML / текст ----------

function decodeEntities(str) {
  if (!str) return "";
  return String(str)
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(Number(`0x${hex}`)));
}

function stripTagsAndCdata(text) {
  if (!text) return "";
  return String(text)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function cleanText(str) {
  return decodeEntities(stripTagsAndCdata(str || ""));
}

export function extractTag(block, tagName) {
  const regex = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, "i");
  const match = block.match(regex);
  if (!match) return "";
  return decodeEntities(match[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, "$1")).trim();
}

export function extractLink(block) {
  const atomHref =
    block.match(/<link[^>]+rel=["']alternate["'][^>]+href=["']([^"']+)["']/i) ||
    block.match(/<link[^>]+href=["']([^"']+)["']/i);
  if (atomHref && atomHref[1]) return decodeEntities(atomHref[1]);
  return decodeEntities(extractTag(block, "link"));
}

function guessLang(text) {
  if (!text) return "en";
  const cyrillic = (text.match(/[а-яёА-ЯЁ]/g) || []).length;
  const latin = (text.match(/[a-zA-Z]/g) || []).length;
  return cyrillic > latin ? "ru" : "en";
}

// ---------- Парсер RSS/Atom (регулярки, без npm) ----------

export function parseFeedXml(xml, sourceName, now = Date.now()) {
  const items = [];
  const blocks = xml.match(/<(item|entry)[\s>][\s\S]*?<\/\1>/gi) || [];
  const nowTs = now;

  for (const block of blocks) {
    const rawTitle = extractTag(block, "title");
    const link = extractLink(block);
    const dateStr =
      extractTag(block, "pubDate") ||
      extractTag(block, "published") ||
      extractTag(block, "updated") ||
      extractTag(block, "dc:date");
    const rawDesc =
      extractTag(block, "description") ||
      extractTag(block, "summary") ||
      extractTag(block, "content:encoded") ||
      extractTag(block, "content");

    if (!rawTitle || !link) continue;

    let pubTime = dateStr ? Date.parse(dateStr.trim()) : NaN;
    // Не валидная дата — item не пишется (отбросится валидацией при сборке).
    // Будущую дату не clamp'им в now — отбрасывается валидацией, если now+1ч.
    if (Number.isNaN(pubTime)) continue;
    if (nowTs - pubTime > THIRTY_DAYS_MS) continue;

    items.push({
      source: sourceName,
      url: link.trim(),
      rawTitle: cleanText(rawTitle),
      rawSnippet: cleanText(rawDesc).slice(0, 450),
      publishedAt: new Date(pubTime).toISOString()
    });
  }
  return items;
}

export function buildItem(raw, sourceName) {
  const title = prepareText(raw.rawTitle || raw.title || "");
  const summary = prepareText(raw.rawSnippet || raw.description || "");
  const url = raw.url || raw.link || "";
  if (!title || !url) return null;
  // Даты нет / она невалидна — оставляем пустую строку: валидация такой item
  // отбросит (никакой подмены на now здесь нет).
  const pubDate = raw.publishedAt ? new Date(raw.publishedAt) : null;
  const publishedAt =
    pubDate && !Number.isNaN(pubDate.getTime()) ? pubDate.toISOString() : "";
  return {
    id: generateId(url),
    title,
    url,
    source: sourceName,
    publishedAt,
    summary,
    analysis: "",
    lang: guessLang(title || summary)
  };
}

// ---------- Сеть ----------

async function fetchTextWithTimeout(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      headers: {
        "User-Agent": "fain-news-bot/1.0 (+https://github.com/free-autonomy-harness/harness-fain)"
      },
      signal: controller.signal
    });
    if (!response.ok) {
      console.warn(`RSS источник ${url} вернул ${response.status}`);
      return null;
    }
    return await response.text();
  } catch (err) {
    console.warn(`RSS источник недоступен ${url}: ${err.message}`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchFeed(source, now) {
  const xml = await fetchTextWithTimeout(source.url, FETCH_TIMEOUT_MS);
  if (!xml) return { items: [], failed: true };
  try {
    return { items: parseFeedXml(xml, source.name, now), failed: false };
  } catch (err) {
    console.warn(`Ошибка парсинга ${source.name}: ${err.message}`);
    return { items: [], failed: true }; // парсинг не удался — считаем источник упавшим
  }
}

// ---------- Опциональный ИИ-анализ через NVIDIA (ключ только из env) ----------

const NVIDIA_ENDPOINT = "https://integrate.api.nvidia.com/v1/chat/completions";
const NVIDIA_DEFAULT_MODEL = "nvidia/nemotron-3.5-super-vl-120b-a12b";
const NVIDIA_TIMEOUT_MS = 20000;
const MAX_NVIDIA_CALLS = 10;

export async function fetchNvidia(apiKey, prompt, options = {}) {
  const key = String(apiKey || "").trim();
  if (!key) return null;

  const {
    model = process.env.NVIDIA_MODEL || NVIDIA_DEFAULT_MODEL,
    fetchImpl = fetch,
    timeoutMs = NVIDIA_TIMEOUT_MS,
    logger = console
  } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(NVIDIA_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`
      },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: prompt }]
      })
    });
    if (!response.ok) {
      logger?.warn?.(`NVIDIA запрос не удался: HTTP ${response.status}`);
      return null;
    }
    const data = await response.json();
    const text = data?.choices?.[0]?.message?.content;
    return typeof text === "string" && text.trim() ? text.trim() : null;
  } catch (err) {
    // Не выводим err.message: ответ/ошибка fetch может содержать заголовок Authorization.
    const reason = err?.name === "AbortError" ? "таймаут" : "сеть или некорректный ответ";
    logger?.warn?.(`NVIDIA запрос не удался (${reason})`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Без NVIDIA_API_KEY summary остаётся текстом RSS, а analysis — пустым.
// Анализ пишется сразу на русском языке; не более 10 самых свежих новых
// item за прогон. Перевод title/summary — отдельный проход со своим
// бюджетом вызовов (см. translateNewsItems).
export async function enhanceWithNvidia(items, options = {}) {
  const apiKey = String(options.apiKey ?? process.env.NVIDIA_API_KEY ?? "").trim();
  if (!apiKey) return items;

  const candidates = (Array.isArray(items) ? items : [])
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => {
      if (!item) return false;
      return typeof item.analysis === "string"
        ? item.analysis.trim() === ""
        : !item.analysis;
    })
    .sort((a, b) => {
      const byDate = Date.parse(b.item.publishedAt) - Date.parse(a.item.publishedAt);
      return Number.isNaN(byDate) || byDate === 0 ? a.index - b.index : byDate;
    })
    .slice(0, Math.max(0, options.maxCalls ?? MAX_NVIDIA_CALLS));

  for (const { item } of candidates) {
    const prompt =
      `Напиши краткий ИИ-анализ новости (2-3 предложения) на русском языке.\n\n` +
      `Заголовок: ${item.title}\nИсточник: ${item.source}\nТекст: ${item.summary}\n` +
      `Верни только текст анализа.`;
    const text = await fetchNvidia(apiKey, prompt, {
      model: options.model,
      fetchImpl: options.fetchImpl,
      timeoutMs: options.timeoutMs,
      logger: options.logger
    });
    if (text) item.analysis = text;
  }
  return items;
}

// ---------- Перевод на русский через NVIDIA ----------

// Заголовок и описание переводятся в поля title_ru/summary_ru; оригинал
// (title/summary) остаётся в данных как fallback и «источник». Русский
// источник (lang: "ru") и уже переведённые item повторно не переводятся.
const TRANSLATION_SOURCE_MAX_CHARS = 1200; // кап длины текста в запросе
const TRANSLATION_OUTPUT_MAX_CHARS = 1200; // кап длины сохраняемого перевода
const MAX_TRANSLATION_CALLS = 10; // бюджет вызовов перевода на прогон
const CYRILLIC_RE = /[а-яёА-ЯЁ]/;

export function capTranslationSource(title, summary, cap = TRANSLATION_SOURCE_MAX_CHARS) {
  const limit = Math.max(0, cap);
  let cappedTitle = String(title || "").trim();
  let cappedSummary = String(summary || "").trim();
  if (cappedTitle.length > limit) cappedTitle = cappedTitle.slice(0, limit);
  const summaryBudget = limit - cappedTitle.length;
  if (cappedSummary.length > summaryBudget) {
    cappedSummary = summaryBudget > 0 ? cappedSummary.slice(0, summaryBudget) : "";
  }
  return { title: cappedTitle, summary: cappedSummary };
}

export function buildTranslationPrompt(title, summary) {
  const source = capTranslationSource(title, summary);
  return [
    "Переведи заголовок и краткое описание новости на русский язык.",
    "Названия продуктов, компаний и моделей оставляй в оригинале.",
    "Верни строго JSON без пояснений, в формате:",
    '{"title": "<перевод заголовка>", "summary": "<перевод описания>"}',
    "Если описания нет — верни для summary пустую строку.",
    "",
    `ЗАГОЛОВОК: ${source.title}`,
    source.summary ? `ОПИСАНИЕ: ${source.summary}` : "ОПИСАНИЕ: (отсутствует)"
  ].join("\n");
}

// Принимаем только ответ-JSON со строковыми полями; иначе null — item
// останется с оригинальным текстом и будет отброшен языковым гейтом ниже
// (fail-closed, регресс #85).
export function parseTranslationResponse(raw) {
  if (typeof raw !== "string") return null;
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(raw.slice(start, end + 1));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const title = typeof parsed.title === "string" ? parsed.title.trim() : "";
    const summary = typeof parsed.summary === "string" ? parsed.summary.trim() : "";
    if (!title && !summary) return null;
    return { title, summary };
  } catch {
    return null;
  }
}

// Перевод принимается, только если модель ответила кириллицей: латиница или
// мусор в ответе оставляют поля с оригиналом.
export function applyTranslation(item, parsed, outputCap = TRANSLATION_OUTPUT_MAX_CHARS) {
  if (!item || !parsed) return item;
  const limit = Math.max(0, outputCap);
  const title = String(parsed.title || "").trim();
  const summary = String(parsed.summary || "").trim();
  const originalSummary = String(item.summary || "").trim();
  if (title && CYRILLIC_RE.test(title)) {
    item.title_ru = title.slice(0, limit);
  }
  if (originalSummary && summary && CYRILLIC_RE.test(summary)) {
    item.summary_ru = summary.slice(0, limit);
  }
  return item;
}

// Русскоязычный источник или item с готовым title_ru переводить не нужно.
export function needsTranslation(item) {
  if (!item || typeof item.title !== "string" || !item.title.trim()) return false;
  if (typeof item.title_ru === "string" && item.title_ru.trim()) return false;
  const lang =
    typeof item.lang === "string" && item.lang
      ? item.lang
      : guessLang(`${item.title} ${item.summary || ""}`);
  return lang !== "ru";
}

// Не более MAX_TRANSLATION_CALLS вызовов за прогон, самыми свежими
// непереведёнными item. Ошибка/таймаут NVIDIA — item остаётся с оригиналом
// и не публикуется (языковой fail-closed гейт ниже).
export async function translateNewsItems(items, options = {}) {
  const apiKey = String(options.apiKey ?? process.env.NVIDIA_API_KEY ?? "").trim();
  if (!apiKey) return Array.isArray(items) ? items : [];

  const maxCalls = Math.max(0, options.maxCalls ?? MAX_TRANSLATION_CALLS);
  const candidates = (Array.isArray(items) ? items : [])
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => needsTranslation(item))
    .sort((a, b) => {
      const byDate = Date.parse(b.item.publishedAt) - Date.parse(a.item.publishedAt);
      return Number.isNaN(byDate) || byDate === 0 ? a.index - b.index : byDate;
    })
    .slice(0, maxCalls);

  for (const { item } of candidates) {
    const raw = await fetchNvidia(apiKey, buildTranslationPrompt(item.title, item.summary), {
      model: options.model,
      fetchImpl: options.fetchImpl,
      timeoutMs: options.timeoutMs,
      logger: options.logger
    });
    if (!raw) continue;
    applyTranslation(item, parseTranslationResponse(raw));
  }
  return items;
}

// ---------- Языковой контроль (fail-closed, регресс #85) ----------

// Канон #85/#372: карточка и 🤖-summary показываются только на русском.
// Непереведённый item не публикуется (fail-closed), причина попадает в отчёт
// прогона. Латиница внутри русского текста допустима (названия продуктов и
// компаний), любой третий алфавит («도입», «경쟁ников», греческий и т.п.) — нет.

// Минимальная доля кириллицы среди букв, ниже которой текст не считается русским.
export const RUSSIAN_MIN_RATIO = 0.3;

// true, если в тексте есть буквы вне кириллицы и латиницы.
export function hasForeignScript(text) {
  if (!text) return false;
  const withoutCyrillicAndLatin = String(text).replace(/[a-zA-Zа-яёА-ЯЁ]/g, "");
  return /\p{L}/u.test(withoutCyrillicAndLatin);
}

// Русский текст: непустой, с кириллицей, без чужого письма; кириллица — не
// меньшинство среди букв (заголовки типа «GPT-6, Claude и Gemini: сравнение»
// проходят, английский оригинал и мусор с 도입 — нет).
export function isRussianText(text, minRatio = RUSSIAN_MIN_RATIO) {
  const str = String(text || "");
  if (!str.trim()) return false;
  if (hasForeignScript(str)) return false;
  const cyrillic = (str.match(/[а-яёА-ЯЁ]/g) || []).length;
  if (cyrillic === 0) return false;
  const latin = (str.match(/[a-zA-Z]/g) || []).length;
  return cyrillic / (cyrillic + latin) >= minRatio;
}

// Основной показываемый текст карточки: _ru-перевод, если непустой, иначе оригинал.
export function primaryTitle(item) {
  if (!item) return "";
  const ru = typeof item.title_ru === "string" ? item.title_ru.trim() : "";
  return ru || String(item.title || "").trim();
}

export function primarySummary(item) {
  if (!item) return "";
  const ru = typeof item.summary_ru === "string" ? item.summary_ru.trim() : "";
  return ru || String(item.summary || "").trim();
}

// Причины, по которым item не пройдёт языковой контроль (пустой массив — ок).
export function itemLanguageIssues(item) {
  const issues = [];
  if (!item || typeof item !== "object") return issues;
  const title = primaryTitle(item);
  if (title && !isRussianText(title)) issues.push("title_not_russian");
  const summary = primarySummary(item);
  if (summary && !isRussianText(summary)) issues.push("summary_not_russian");
  const analysis = typeof item.analysis === "string" ? item.analysis.trim() : "";
  if (analysis && !isRussianText(analysis)) issues.push("analysis_not_russian");
  return issues;
}

// Гейт перед записью: item с нерусским заголовком или описанием не публикуется
// (fail-closed — перевод догонит в следующем прогоне, item придёт из RSS снова);
// нерусский analysis стирается — карточка покажет «Анализ недоступен», а
// следующий прогон сгенерирует его заново. Мутирует item (стирает analysis).
export function enforceRussianOnly(items) {
  const kept = [];
  const drops = [];
  const analysisResets = [];
  const reasonCounts = {};
  for (const item of Array.isArray(items) ? items : []) {
    if (!item || typeof item !== "object") continue;
    const issues = itemLanguageIssues(item);
    const textIssues = issues.filter(reason => reason !== "analysis_not_russian");
    if (textIssues.length > 0) {
      for (const reason of textIssues) {
        reasonCounts[reason] = (reasonCounts[reason] || 0) + 1;
      }
      drops.push({ id: String(item.id || ""), reasons: textIssues });
      continue;
    }
    if (issues.includes("analysis_not_russian")) {
      item.analysis = "";
      analysisResets.push(String(item.id || ""));
      reasonCounts.analysis_not_russian = (reasonCounts.analysis_not_russian || 0) + 1;
    }
    kept.push(item);
  }
  return { items: kept, drops, analysisResets, reasonCounts };
}

// ---------- Чтение / слияние / запись ленты ----------

// Строгая проверка ISO-даты: не только формат и Date.parse, но и реальность
// календарной даты. Иначе Date.parse нормализует, например, 2026-02-30.
export function isValidIsoDate(value) {
  if (typeof value !== "string") return false;
  const match = value
    .trim()
    .match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|([+-])(\d{2}):(\d{2}))$/);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) {
    return false;
  }
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (day < 1 || day > daysInMonth[month - 1]) return false;
  if (match[7]) {
    if (Number(match[8]) > 23 || Number(match[9]) > 59) return false;
  }
  return !Number.isNaN(Date.parse(value.trim()));
}

// Валидация записи перед записью (отбрасывается item, не прогон):
// id непустой и стабильный от normalized URL (fain_<fnv1a32> — по нему дедупит
// Telegram, расхождение = битый id); title/url/source — непустые строки;
// url — http(s) и парсится; summary непустой; publishedAt — валидная
// ISO-дата, не старше 30 дней и не больше now+1ч (будущее — DROP, не clamp).
export function isValidNewsItem(item, now = Date.now()) {
  if (!item || typeof item.id !== "string" || !item.id) return false;
  if (typeof item.title !== "string" || !prepareText(item.title)) return false;
  if (typeof item.url !== "string" || !item.url.trim()) return false;
  if (typeof item.source !== "string" || !item.source.trim()) return false;
  if (typeof item.summary !== "string" || !prepareText(item.summary)) return false;
  let urlObj;
  try {
    urlObj = new URL(item.url);
  } catch {
    return false;
  }
  if (!/^https?:$/i.test(urlObj.protocol)) return false;
  if (item.id !== generateId(item.url)) return false;
  if (!isValidIsoDate(item.publishedAt)) return false;
  const timestamp = Date.parse(item.publishedAt);
  const age = now - timestamp;
  return age >= -ONE_HOUR_MS && age <= THIRTY_DAYS_MS;
}

export function filterRecentItems(items, now = Date.now()) {
  if (!Array.isArray(items)) return [];
  return items.filter(item => isValidNewsItem(item, now));
}

// Инвариант записи: sources — отсортированный distinct source записанных item.
export function computeSources(items) {
  return [
    ...new Set(
      (Array.isArray(items) ? items : [])
        .map(item => (item && typeof item.source === "string" ? item.source : ""))
        .filter(Boolean)
    )
  ].sort();
}

// Слияние существующих item с входящим батчем:
// - существующие и входящие проходят валидацию и запрет summary≈title;
// - дедуп по normalizeUrl и по isSimilarTitle (против сохранённых и внутри батча);
// - при конфликте побеждает уже опубликованный item; внутри батча
//   (сортировка по publishedAt desc) — первый встреченный;
// - TTL 30 дней, сортировка desc, лимит 50.
// Возвращает { items, stats } со счётчиками приёма.
export function mergeNewsItems(existing, incoming, now = Date.now()) {
  const stats = {
    kept: 0,
    droppedUrlDup: 0,
    droppedTitleDup: 0,
    droppedSummaryEqTitle: 0,
    droppedInvalid: 0
  };
  const byUrl = new Map();
  const keptTitles = [];

  const accept = item => {
    const cleaned = {
      ...item,
      title: prepareText(item.title || ""),
      summary: prepareText(item.summary || "")
    };
    if (!isValidNewsItem(cleaned, now)) {
      stats.droppedInvalid++;
      return;
    }
    if (isSummaryCloseToTitle(cleaned.title, cleaned.summary)) {
      stats.droppedSummaryEqTitle++;
      return;
    }
    // Пара (title_ru, summary_ru) у уже хранимых item — тоже запрет summary≈title.
    if (
      typeof cleaned.title_ru === "string" && cleaned.title_ru.trim() &&
      typeof cleaned.summary_ru === "string" && cleaned.summary_ru.trim() &&
      isSummaryCloseToTitle(cleaned.title_ru, cleaned.summary_ru)
    ) {
      stats.droppedSummaryEqTitle++;
      return;
    }
    const key = normalizeUrl(cleaned.url);
    if (!key || byUrl.has(key)) {
      stats.droppedUrlDup++;
      return;
    }
    if (keptTitles.some(existingTitle => isSimilarTitle(existingTitle, cleaned.title))) {
      stats.droppedTitleDup++;
      return;
    }
    Object.assign(item, cleaned);
    byUrl.set(key, item);
    keptTitles.push(cleaned.title);
    stats.kept++;
  };

  const stored = [...(Array.isArray(existing) ? existing : [])].sort(
    (a, b) => (Date.parse(b?.publishedAt) || 0) - (Date.parse(a?.publishedAt) || 0)
  );
  for (const item of stored) accept(item);

  const batch = [...(Array.isArray(incoming) ? incoming : [])].sort(
    (a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt) || 0
  );
  for (const item of batch) accept(item);

  return {
    items: Array.from(byUrl.values())
      .sort(
        (a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt) || 0
      )
      .slice(0, MAX_ITEMS),
    stats
  };
}

function loadNews(filePath) {
  try {
    const raw = readFileSync(filePath, "utf8");
    const data = JSON.parse(raw);
    if (!data || typeof data !== "object" || Array.isArray(data))
      return structuredClone(EMPTY_SEED);
    return {
      updated_at: typeof data.updated_at === "string" ? data.updated_at : null,
      sources: Array.isArray(data.sources) ? data.sources : [],
      items: Array.isArray(data.items) ? data.items : []
    };
  } catch {
    return structuredClone(EMPTY_SEED);
  }
}

async function main() {
  const now = Date.now();
  const news = loadNews(NEWS_FILE.pathname);

  const results = await Promise.allSettled(
    RSS_SOURCES.map(source => fetchFeed(source, now))
  );

  let sourcesFailed = 0;
  const rawItems = [];
  for (const result of results) {
    if (result.status !== "fulfilled") {
      sourcesFailed++;
      continue;
    }
    const { items, failed } = result.value;
    if (failed) sourcesFailed++;
    rawItems.push(...items);
  }

  const candidates = rawItems.length;
  const built = [];
  let buildFailures = 0;
  for (const raw of rawItems) {
    const builtItem = buildItem(raw, raw.source);
    if (builtItem) built.push(builtItem);
    else buildFailures++;
  }

  const merged = mergeNewsItems(news.items, built, now);
  let items = merged.items;
  const stats = merged.stats;
  stats.droppedInvalid += buildFailures;

  await translateNewsItems(items);

  // Запрет summary≈title для пар title_ru/summary_ru, появившихся при переводе
  // (у хранимых item пара уже проверена в mergeNewsItems).
  const afterTranslation = [];
  for (const item of items) {
    if (
      typeof item.title_ru === "string" && item.title_ru.trim() &&
      typeof item.summary_ru === "string" && item.summary_ru.trim() &&
      isSummaryCloseToTitle(item.title_ru, item.summary_ru)
    ) {
      stats.droppedSummaryEqTitle++;
      continue;
    }
    afterTranslation.push(item);
  }
  items = afterTranslation;

  // Языковой контроль до ИИ-этапа: непереведённое не публикуется (fail-closed),
  // а нерусский analysis стирается и заполняется заново ниже — бюджет анализа
  // тратится только на публикуемые item.
  const languageGate = enforceRussianOnly(items);
  items = languageGate.items;
  const droppedLanguage = languageGate.drops.length;

  // ИИ-анализ после слияния: заполняет и свежие, и хранимые item с пустым
  // analysis (в том числе стёртые языковой чисткой) — не более 10 самых
  // свежих за прогон; уже заполненный analysis не перезаписывается.
  await enhanceWithNvidia(items);

  // Повторная чистка после генерации: модель могла ответить не по-русски —
  // такой analysis не попадает в ленту, следующий прогон сгенерирует заново.
  const analysisGate = enforceRussianOnly(items);
  items = analysisGate.items;
  const analysisReset = languageGate.analysisResets.length + analysisGate.analysisResets.length;

  for (const drop of [...languageGate.drops, ...analysisGate.drops]) {
    console.warn(`update_news: fail-closed ${drop.id}: ${drop.reasons.join(", ")}`);
  }
  for (const id of [...languageGate.analysisResets, ...analysisGate.analysisResets]) {
    console.warn(`update_news: analysis стёрт (не русский): ${id}`);
  }

  const sources = computeSources(items);

  const output = {
    updated_at: new Date(now).toISOString(),
    sources,
    items
  };

  writeFileSync(NEWS_FILE.pathname, JSON.stringify(output, null, 2) + "\n", "utf8");

  const kept = items.length;
  console.log(
    JSON.stringify({
      candidates,
      kept,
      droppedUrlDup: stats.droppedUrlDup,
      droppedTitleDup: stats.droppedTitleDup,
      droppedSummaryEqTitle: stats.droppedSummaryEqTitle,
      droppedInvalid: stats.droppedInvalid,
      droppedLanguage,
      analysisReset,
      languageDrops: [...languageGate.drops, ...analysisGate.drops].slice(0, 10),
      analysisResets: [...languageGate.analysisResets, ...analysisGate.analysisResets].slice(0, 10),
      sourcesFailed
    })
  );
}

if (import.meta.main) {
  main().catch(err => {
    console.error("Непредвиденная ошибка обновления ленты:", err);
    process.exit(1);
  });
}

export {
  EMPTY_SEED,
  RSS_SOURCES,
  NVIDIA_DEFAULT_MODEL,
  NVIDIA_TIMEOUT_MS,
  MAX_NVIDIA_CALLS,
  MAX_TRANSLATION_CALLS,
  TRANSLATION_SOURCE_MAX_CHARS
};
