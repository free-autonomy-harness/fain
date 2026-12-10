// Скрипт обновления ленты fain: RSS/Atom -> data/news.json
// Node 22+, без npm-зависимостей. Секреты (GEMINI_KEYS) только из окружения.
// Запуск: node scripts/update_news.mjs

import { readFileSync, writeFileSync, cpSync, existsSync } from "node:fs";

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

// ---------- Ключи ИИ (только из env) ----------

export function getGeminiKeys() {
  const raw = process.env.GEMINI_KEYS;
  if (!raw) return [];
  return String(raw)
    .split(",")
    .map(key => key.replace(/[\s"'\\n\\r]+/g, ""))
    .filter(Boolean);
}

async function fetchGemini(apiKey, model, prompt) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })
    });
    if (!response.ok) return null;
    const data = await response.json();
    return data?.candidates?.[0]?.content?.parts?.[0]?.text || null;
  } catch (err) {
    console.warn(`Gemini запрос не удался (${model}): ${err.message}`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Опциональное ИИ-улучшение анализа. Без GEMINI_KEYS — режим «без ИИ»:
// summary берётся из RSS-описания, analysis остаётся пустым.
async function enhanceWithGemini(items, keys) {
  if (!keys.length) return items;
  const model = process.env.GEMINI_MODEL || "gemini-3.1-flash-lite";
  for (const item of items) {
    if (item.analysis && item.analysis.trim() !== "") continue;
    const prompt =
      `Напиши краткий ИИ-анализ новости (2-3 предложения) на языке новости.\n\n` +
      `Заголовок: ${item.title}\nИсточник: ${item.source}\nТекст: ${item.summary}\n` +
      `Верни только текст анализа.`;
    const text = await fetchGemini(keys[0], model, prompt);
    if (text) item.analysis = text.trim();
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
  const existingUrls = new Set(news.items.map(item => normalizeUrl(item.url)).filter(Boolean));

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
  await enhanceWithGemini(built, getGeminiKeys());

  const merged = mergeNewsItems(news.items, built, now);
  const sources = [...new Set(merged.map(item => item.source).filter(Boolean))].sort();

  const output = {
    updated_at: new Date(now).toISOString(),
    sources,
    items: merged
  };

  writeFileSync(NEWS_FILE.pathname, JSON.stringify(output, null, 2) + "\n", "utf8");

  const failed = results.filter(result => result.status === "rejected").length;
  console.log(`Обновлено: ${new Date(now).toISOString()}`);
  console.log(`Источников в ленте: ${sources.length}, новых: ${built.length}, всего item: ${merged.length}, ошибок источников: ${failed}`);
}

if (import.meta.main) {
  main().catch(err => {
    console.error("Непредвиденная ошибка обновления ленты:", err);
    process.exit(1);
  });
}

export { EMPTY_SEED, RSS_SOURCES };
