// Скрипт обновления ленты fain: RSS/Atom -> data/news.json
// Node 22+, без npm-зависимостей. NVIDIA_API_KEY берётся только из окружения.
// Запуск: node scripts/update_news.mjs

import { readFileSync, writeFileSync } from "node:fs";

const SCRIPT_DIR = new URL(".", import.meta.url);
const REPO_ROOT = new URL("../", SCRIPT_DIR);
const NEWS_FILE = new URL("data/news.json", REPO_ROOT);

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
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

// ---------- XML / текст ----------

function decodeEntities(str) {
  if (!str) return "";
  return String(str)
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

    let pubTime = dateStr ? Date.parse(dateStr.trim()) : nowTs;
    if (Number.isNaN(pubTime) || pubTime > nowTs) pubTime = nowTs;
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

function buildItem(raw, sourceName) {
  const title = cleanText(raw.rawTitle || raw.title || "");
  const summary = cleanText(raw.rawSnippet || raw.description || "");
  const url = raw.url || raw.link || "";
  if (!title || !url) return null;
  return {
    id: generateId(url),
    title,
    url,
    source: sourceName,
    publishedAt: raw.publishedAt ? new Date(raw.publishedAt).toISOString() : new Date().toISOString(),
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
  if (!xml) return [];
  try {
    return parseFeedXml(xml, source.name, now);
  } catch (err) {
    console.warn(`Ошибка парсинга ${source.name}: ${err.message}`);
    return [];
  }
}

// ---------- Тематический и рекламный фильтр (LLM step1 + fail-soft) ----------

const MAX_SELECTION_CANDIDATES = 45;
const MAX_SELECTED_ITEMS = 10;

// Обычная цена или упоминание магазина сами по себе не означают рекламу:
// например, новость об Amazon Nova или стоимости API должна остаться в ленте.
const PROMOTIONAL_PATTERNS = [
  /\b(?:deals|discount|discounts|discounted|price[ -]drop|on sale|freebies|coupon|promo[ -]?code|all[ -]time low|lowest price)\b/i,
  /\b(?:save|off)\s*[$£€]\s*\d/i,
  /[$£€]\s*\d(?:[\d.,]*)\s*(?:off|discount)\b/i,
  /\b\d+(?:[.,]\d+)?\s*%\s*(?:off|discount)\b/i,
  /\b(?:deal|sale)\b(?=[^.!?\n]{0,80}(?:[$£€]\s*\d|amazon|walmart|best buy|aliexpress))/i,
  /\b(?:just|only)\s*[$£€]\s*\d/i,
  /\b(?:now|currently)\b[^.!?\n]{0,60}\b(?:just|only)\s*[$£€]\s*\d/i,
  /\b(?:buy|order|shop|purchase)\b[^.!?\n]{0,80}\b(?:amazon|walmart|best buy|aliexpress)\b/i,
  /\b(?:amazon|walmart|best buy|aliexpress)\b[^.!?\n]{0,80}\b(?:deal|discount|sale|lowest|all[ -]time low|\d+\s*%\s*off)\b/i,
  /\b(?:affiliate links?|sponsored (?:post|content|by)|partner content|paid partnership|advertorial)\b/i,
  // [а-яё] вместо \w: в JS \w не матчит кириллицу, из-за чего
  // «Партнёрский материал» и «скидкой» могли не пойматься.
  /(?:на правах рекламы|партн[её]рск[а-яё]*\s+(?:материал[а-яё]*|текст[а-яё]*|контент[а-яё]*|публикац[а-яё]*|ссылк[а-яё]*)|промокод|купон|распродаж[а-яё]*|скидк[а-яё]*|купить\s+(?:на|в)\s+(?:amazon|aliexpress))/iu
];

// Маркеры ищутся только в исходных RSS-полях. Анализ модели нельзя
// использовать: он может «додумать» ИИ-тему для потребительской новости.
const AI_TOPIC_PATTERN = new RegExp(
  [
    "\\bai\\b",
    "\\bartificial intelligence\\b",
    "\\bmachine learning\\b",
    "\\bdeep learning\\b",
    "\\bneural (?:network|networks|net|nets)\\b",
    "\\b(?:large |foundation |language )?language models?\\b",
    "\\bllms?\\b",
    "\\bgen(?:erative)?[ -]?ai\\b",
    "\\btext[ -]to[ -](?:image|video|speech)\\b",
    "\\bdiffusion models?\\b",
    "\\b(?:ai[ -]?)?agents?\\b",
    "\\bagentic\\b",
    "\\binference\\b",
    "\\bvibe[ -]?cod\\w*\\b",
    "\\bopenai\\b",
    "\\bchatgpt\\b",
    "\\bgpt(?:[ -]?\\d|o\\d)\\w*\\b",
    "\\banthropic\\b",
    "\\bclaude\\b",
    "\\bgemini\\b",
    "\\bdeepmind\\b",
    "\\bdeepseek\\b",
    "\\bqwen\\b",
    "\\bmistral\\b",
    "\\bllama\\b",
    "\\bperplexity\\b",
    "\\bcopilot\\b",
    "\\bxai\\b",
    "\\bgrok\\b",
    "\\bmidjourney\\b",
    "\\bstable diffusion\\b",
    "\\bhugging ?face\\b",
    "\\bsora\\b",
    "\\blyria\\b",
    "\\bnotebooklm\\b",
    "\\balphafold\\b",
    "\\btensorflow\\b",
    "\\bpytorch\\b",
    "\\bcohere\\b",
    "\\bmanus\\b",
    "\\bkimi\\b",
    "\\bcursor\\b",
    "\\bwindsurf\\b",
    "\\bsuno\\b",
    "\\brunway\\b",
    "\\bsiri\\b",
    // [а-яё] вместо \\w: \\w не матчит кириллицу (искусственного интеллекта и т.п.).
    "искусственн[а-яё]*\\s+интеллект[а-яё]*",
    "\\bии\\b",
    "нейросет[а-яё]*",
    "нейронн[а-яё]*\\s+сет[а-яё]*",
    "машинн[а-яё]*\\s+обучен[а-яё]*",
    "языков[а-яё]*\\s+модел[а-яё]*",
    "\\bинференс\\b"
  ].join("|"),
  "iu"
);

function newsSourceText(item) {
  if (!item || typeof item !== "object") return "";
  return [
    item.rawTitle,
    item.rawSnippet,
    item.title,
    item.summary,
    item.title_ru,
    item.summary_ru
  ].filter(value => typeof value === "string").join("\n");
}

export function isPromotionalNewsItem(item) {
  const text = newsSourceText(item);
  return Boolean(text) && PROMOTIONAL_PATTERNS.some(pattern => pattern.test(text));
}

export function isAiNewsItem(item) {
  const text = newsSourceText(item);
  return Boolean(text) && !isPromotionalNewsItem(item) && AI_TOPIC_PATTERN.test(text);
}

export function buildSelectionPrompt(items) {
  const candidates = items.map((item, id) => ({
    id,
    source: item.source || "",
    title: item.rawTitle || item.title || "",
    snippet: item.rawSnippet || item.summary || ""
  }));
  return `Ты — главный фильтр ИИ-новостей проекта fain.
Из списка кандидатов выбери только прорывные и значимые новости строго про ИИ.
СТРОГИЕ ПРАВИЛА:
1. Центральная тема — ИИ: модели, исследования, функции, релизы ИИ-компаний и их инфраструктура.
2. Отбрось бытовую электронику, игры и обычный софт, если ИИ не является центральной темой.
3. Отбрось рекламу и партнёрские тексты: товары, скидки, deals, промокоды и предложения купить на Amazon — даже при упоминании ИИ.
4. ПРАВИЛО ОДНОГО СЮЖЕТА: если сюжет один — выбери ОДНУ самую полную новость.
5. Максимум ${MAX_SELECTED_ITEMS} новостей. Если подходящих нет, верни пустой массив.
Верни строго JSON без пояснений: {"selectedIds": [числа id]}

Кандидаты:
${JSON.stringify(candidates)}`;
}

// null означает некорректный ответ и включает детерминированный fallback.
// Валидный пустой selectedIds — осмысленный ответ «ничего не выбрано».
export function parseSelectionResponse(raw, candidateCount) {
  if (typeof raw !== "string") return null;
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(raw.slice(start, end + 1));
    if (!parsed || !Array.isArray(parsed.selectedIds)) return null;
    const selectedIds = [];
    const seen = new Set();
    for (const id of parsed.selectedIds) {
      if (!Number.isInteger(id) || id < 0 || id >= candidateCount || seen.has(id)) continue;
      seen.add(id);
      selectedIds.push(id);
    }
    // Все id в непустом ответе невалидны — модель не справилась с форматом:
    // это мусорный ответ (null -> эвристика), а не «ничего не выбрано».
    if (selectedIds.length === 0 && parsed.selectedIds.length > 0) return null;
    return selectedIds;
  } catch {
    return null;
  }
}

// Сначала жёсткий детерминированный gate не даёт рекламе и не-ИИ item
// попасть даже в LLM-запрос. Затем один батч-вызов повторяет старый step1.
// Без ключа, при сетевой ошибке или мусорном JSON остаются только item,
// прошедшие ту же эвристику; сырой RSS без отбора никогда не публикуется.
export async function selectAiNewsItems(items, options = {}) {
  const pool = (Array.isArray(items) ? items : [])
    .filter(isAiNewsItem)
    .slice(0, MAX_SELECTION_CANDIDATES);
  const fallback = pool.slice(0, MAX_SELECTED_ITEMS);
  const apiKey = String(options.apiKey ?? process.env.NVIDIA_API_KEY ?? "").trim();
  if (!apiKey || pool.length === 0) return fallback;

  const raw = await fetchNvidia(apiKey, buildSelectionPrompt(pool), {
    model: options.model,
    fetchImpl: options.fetchImpl,
    timeoutMs: options.timeoutMs,
    logger: options.logger
  });
  const selectedIds = parseSelectionResponse(raw, pool.length);
  if (selectedIds === null) {
    options.logger?.warn?.("NVIDIA отбор сюжетов недоступен: используется тематическая эвристика");
    return fallback;
  }
  return selectedIds.slice(0, MAX_SELECTED_ITEMS).map(id => pool[id]);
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
// останется с оригинальным текстом (fail-soft).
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
// непереведёнными item. Ошибка/таймаут NVIDIA — item остаётся с оригиналом.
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

// ---------- Чтение / слияние / запись ленты ----------

export function isValidNewsItem(item) {
  return Boolean(
    item &&
    (typeof item.id === "string" || typeof item.id === "number") &&
    typeof item.title === "string" &&
    typeof item.url === "string" &&
    typeof item.source === "string" &&
    typeof item.summary === "string" &&
    typeof item.publishedAt === "string"
  );
}

export function filterRecentItems(items, now) {
  if (!Array.isArray(items)) return [];
  return items.filter(item => {
    if (!isValidNewsItem(item)) return false;
    const timestamp = new Date(item.publishedAt).getTime();
    return !Number.isNaN(timestamp) && now - timestamp <= THIRTY_DAYS_MS;
  });
}

// Слияние старых и новых предметов по канонической ссылке.
// Применяются TTL 30 дней, сортировка по publishedAt desc и лимит 50 item.
export function mergeNewsItems(existing, incoming, now) {
  const byUrl = new Map();
  for (const item of Array.isArray(existing) ? existing : []) {
    if (isValidNewsItem(item)) byUrl.set(normalizeUrl(item.url), item);
  }
  for (const item of Array.isArray(incoming) ? incoming : []) {
    if (!isValidNewsItem(item)) continue;
    const key = normalizeUrl(item.url);
    if (!key) continue;
    byUrl.set(key, item);
  }
  return filterRecentItems(Array.from(byUrl.values()), now)
    .sort(
      (a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
    )
    .slice(0, MAX_ITEMS);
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
  // Чистим и старый backlog: иначе опубликованная до появления фильтра
  // реклама оставалась бы в ленте ещё до 30 дней.
  const existingItems = news.items.filter(isAiNewsItem);
  const existingUrls = new Set(existingItems.map(item => normalizeUrl(item.url)).filter(Boolean));

  const results = await Promise.allSettled(
    RSS_SOURCES.map(source => fetchFeed(source, now))
  );

  const seenUrls = new Set(existingUrls);
  const incoming = [];
  for (const result of results) {
    if (result.status !== "fulfilled") continue;
    for (const raw of result.value) {
      const key = normalizeUrl(raw.url);
      if (!key || seenUrls.has(key)) continue;
      seenUrls.add(key);
      incoming.push(raw);
    }
  }

  const built = incoming.map(item => buildItem(item, item.source)).filter(Boolean);
  const selected = await selectAiNewsItems(built);
  await enhanceWithNvidia(selected);

  // Перевод после слияния: первыми — самые свежие item, включая уже лежащие
  // в news.json без title_ru (старый backlog догоняется по бюджету вызовов).
  const merged = mergeNewsItems(existingItems, selected, now);
  await translateNewsItems(merged);

  const sources = [...new Set(merged.map(item => item.source).filter(Boolean))].sort();

  const output = {
    updated_at: new Date(now).toISOString(),
    sources,
    items: merged
  };

  writeFileSync(NEWS_FILE.pathname, JSON.stringify(output, null, 2) + "\n", "utf8");

  const failed = results.filter(result => result.status === "rejected").length;
  const translated = merged.filter(item => item.title_ru || item.summary_ru).length;
  console.log(`Обновлено: ${new Date(now).toISOString()}`);
  console.log(`Источников в ленте: ${sources.length}, кандидатов: ${built.length}, отобрано: ${selected.length}, переведено: ${translated}, всего item: ${merged.length}, ошибок источников: ${failed}`);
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
