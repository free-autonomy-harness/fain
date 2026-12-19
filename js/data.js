const NEWS_DATA_URL = "./data/news.json";
const SUPPORTED_LANGUAGES = ["ru", "en", "zh"];
const SUPPORTED_THEMES = ["dark", "light", "amber", "phosphor"];
const SUPPORTED_ASCII_VALUES = ["on", "off"];
const ACCORDION_SECTION_IDS = ["interface", "language", "other"];

export const STORAGE_KEYS = {
  ITEMS_BASE: "fain_cached_items_v2",
  READ_IDS: "fain_read_ids_v1",
  LAST_UPDATED_BASE: "fain_last_updated_v1",
  LANG: "fain_lang_v1",
  THEME: "fain_theme_v1",
  ASCII: "fain_ascii_v1",
  CUSTOM_CSS: "fain_custom_css_v1",
  SETTINGS_SECTIONS: "fain_settings_sections_v1"
};

export function getCacheKey(base, lang) {
  return `${base}_${lang}`;
}

export function normalizePreferences(preferences = {}, fallbackLang = "ru") {
  const lang = SUPPORTED_LANGUAGES.includes(preferences.lang)
    ? preferences.lang
    : (SUPPORTED_LANGUAGES.includes(fallbackLang) ? fallbackLang : "ru");

  return {
    lang,
    theme: SUPPORTED_THEMES.includes(preferences.theme) ? preferences.theme : "dark",
    ascii: SUPPORTED_ASCII_VALUES.includes(preferences.ascii) ? preferences.ascii : "on",
    customCss: typeof preferences.customCss === "string" ? preferences.customCss : ""
  };
}

export function normalizeAccordionState(value) {
  if (!Array.isArray(value)) return ["interface"];
  return [...new Set(value.filter(id => ACCORDION_SECTION_IDS.includes(id)))];
}

export function updateAccordionState(openSections, id, shouldOpen) {
  const sections = normalizeAccordionState(openSections);
  if (!ACCORDION_SECTION_IDS.includes(id)) return sections;
  if (shouldOpen) return sections.includes(id) ? sections : [...sections, id];
  return sections.filter(sectionId => sectionId !== id);
}

export function migrateCacheIfNeeded() {
  const lang = getUserLang();
  
  // Миграция Items
  const oldItemsKey = STORAGE_KEYS.ITEMS_BASE;
  const newItemsKey = getCacheKey(STORAGE_KEYS.ITEMS_BASE, lang);
  
  try {
    const oldItems = localStorage.getItem(oldItemsKey);
    if (oldItems && !localStorage.getItem(newItemsKey)) {
      localStorage.setItem(newItemsKey, oldItems);
      localStorage.removeItem(oldItemsKey);
    }
  } catch {}

  // Миграция Last Updated
  const oldLastUpdatedKey = STORAGE_KEYS.LAST_UPDATED_BASE;
  const newLastUpdatedKey = getCacheKey(STORAGE_KEYS.LAST_UPDATED_BASE, lang);

  try {
    const oldLastUpdated = localStorage.getItem(oldLastUpdatedKey);
    if (oldLastUpdated && !localStorage.getItem(newLastUpdatedKey)) {
      localStorage.setItem(newLastUpdatedKey, oldLastUpdated);
      localStorage.removeItem(oldLastUpdatedKey);
    }
  } catch {}
}

// ---------- Языковой контроль карточек (fail-closed, регресс #85) ----------

// Канон #85/#372: карточка и 🤖-summary показываются только на русском.
// Логика зеркалит scripts/update_news.mjs (общего модуля нет: scripts/ тянет
// node:-модули и в браузер не попадает). Клиент не доверяет данным и скрывает
// непереведённую карточку вместо показа английского оригинала.

const RUSSIAN_MIN_RATIO = 0.3;

// Буквы вне кириллицы и латиницы («도입» и любой третий алфавит).
export function hasForeignScript(text) {
  if (!text) return false;
  const withoutCyrillicAndLatin = String(text).replace(/[a-zA-Zа-яёА-ЯЁ]/g, "");
  return /\p{L}/u.test(withoutCyrillicAndLatin);
}

// Русский = непустой, с кириллицей, без чужого письма; латиница-названия
// продуктов допустимы, но кириллица не должна быть меньшинством.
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

// Карточку можно показывать: русский заголовок и (если есть) русское описание.
export function isRussianCard(item) {
  if (!item) return false;
  if (!isRussianText(primaryTitle(item))) return false;
  const summary = primarySummary(item);
  return !summary || isRussianText(summary);
}

// 🤖-summary безопасен: пустой (покажем «Анализ недоступен») или русский.
export function isRussianAnalysis(analysis) {
  const text = typeof analysis === "string" ? analysis.trim() : "";
  return !text || isRussianText(text);
}

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

export const I18N = {
  ru: {
    locale: "ru-RU",
    pageTitleFeed: "fain — free ai news",
    pageTitleSettings: "настройки — fain",
    settingsAria: "Настройки",
    backToFeed: "← назад",
    syncing: "синхронизация потока...",
    allRead: "все новости прочитаны",
    emptyFeed: "нет свежих новостей",
    updated: "обновлено:",
    time: {
      justNow: "только что",
      minutes: ["минута назад", "минуты назад", "минут назад"],
      hours: ["час назад", "часа назад", "часов назад"],
      days: ["день назад", "дня назад", "дней назад"]
    },
    aiAnalysis: "// ии-анализ",
    analysisUnavailable: "Анализ недоступен.",
    clickToMarkRead: "Нажмите, чтобы отметить прочитанным и скрыть",
    source: "источник",
    buckets: {
      today: "сегодня",
      yesterday: "вчера",
      week: "на этой неделе",
      month: "в этом месяце"
    },
    tags: {
      "#релиз": "#релиз",
      "#анонс": "#анонс",
      "#исследование": "#исследование",
      "release": "#релиз",
      "announce": "#анонс",
      "research": "#исследование"
    },
    settings: {
      langLabel: "// язык",
      themeLabel: "// тема оформления",
      interfaceSection: "интерфейс",
      languageSection: "язык",
      otherSection: "прочее",
      themes: {
        dark: "монохром",
        light: "газетная",
        amber: "янтарная",
        phosphor: "фосфор"
      },
      asciiLabel: "// боковые ascii-волны (пк)",
      asciiOn: "вкл",
      asciiOff: "выкл",
      customCssLabel: "// пользовательский css (в кэше)",
      customCssHint: "Стили применяются поверх текущей темы и сохраняются локально в браузере.",
      customCssPlaceholder: ":root {\n  --bg: #050505;\n  --text-main: #e0e0e0;\n}",
      applyCss: "применить",
      uploadCss: "загрузить .css",
      resetCss: "сбросить",
      savedToast: "сохранено"
    }
  },
  en: {
    locale: "en-US",
    pageTitleFeed: "fain — free ai news",
    pageTitleSettings: "settings — fain",
    settingsAria: "Settings",
    backToFeed: "← back",
    syncing: "synchronizing feed...",
    allRead: "all news read",
    emptyFeed: "no recent news",
    updated: "updated:",
    time: {
      justNow: "just now",
      minutes: "minutes ago",
      hours: "hours ago",
      days: "days ago"
    },
    aiAnalysis: "// ai-analysis",
    analysisUnavailable: "Analysis unavailable.",
    clickToMarkRead: "Click to mark as read and dismiss",
    source: "source",
    buckets: {
      today: "today",
      yesterday: "yesterday",
      week: "this week",
      month: "this month"
    },
    tags: {
      "#релиз": "#release",
      "#анонс": "#announce",
      "#исследование": "#research",
      "release": "#release",
      "announce": "#announce",
      "research": "#research"
    },
    settings: {
      langLabel: "// language",
      themeLabel: "// color theme",
      interfaceSection: "interface",
      languageSection: "language",
      otherSection: "other",
      themes: {
        dark: "monochrome",
        light: "e-ink",
        amber: "amber",
        phosphor: "phosphor"
      },
      asciiLabel: "// side ascii waves (desktop)",
      asciiOn: "on",
      asciiOff: "off",
      customCssLabel: "// custom css (cached)",
      customCssHint: "Styles override the active theme and persist in local storage.",
      customCssPlaceholder: ":root {\n  --bg: #050505;\n  --text-main: #e0e0e0;\n}",
      applyCss: "apply",
      uploadCss: "upload .css",
      resetCss: "reset",
      savedToast: "saved"
    }
  },
  zh: {
    locale: "zh-CN",
    pageTitleFeed: "fain — 免费 AI 资讯",
    pageTitleSettings: "设置 — fain",
    settingsAria: "设置",
    backToFeed: "← 返回",
    syncing: "正在同步资讯流...",
    allRead: "所有资讯已读",
    emptyFeed: "暂无最新资讯",
    updated: "更新于:",
    time: {
      justNow: "刚刚",
      minutes: "分钟前",
      hours: "小时前",
      days: "天前"
    },
    aiAnalysis: "// ai 深度分析",
    analysisUnavailable: "暂无分析。",
    clickToMarkRead: "点击标记为已读并隐藏",
    source: "来源",
    buckets: {
      today: "今天",
      yesterday: "昨天",
      week: "本周",
      month: "本月"
    },
    tags: {
      "#релиз": "#发布",
      "#анонс": "#预告",
      "#исследование": "#研究",
      "release": "#发布",
      "announce": "#预告",
      "research": "#研究"
    },
    settings: {
      langLabel: "// 语言 / language",
      themeLabel: "// 界面主题",
      interfaceSection: "界面",
      languageSection: "语言",
      otherSection: "其他",
      themes: {
        dark: "黑白终端",
        light: "电子墨水",
        amber: "复古琥珀",
        phosphor: "荧光绿"
      },
      asciiLabel: "// 侧边 ascii 波形 (桌面端)",
      asciiOn: "开启",
      asciiOff: "关闭",
      customCssLabel: "// 自定义 css (本地缓存)",
      customCssHint: "自定义样式将覆盖当前主题并保存在本地浏览器缓存中。",
      customCssPlaceholder: ":root {\n  --bg: #050505;\n  --text-main: #e0e0e0;\n}",
      applyCss: "应用",
      uploadCss: "上传 .css",
      resetCss: "重置",
      savedToast: "已保存"
    }
  }
};

export function getUserLang() {
  try {
    const saved = localStorage.getItem(STORAGE_KEYS.LANG);
    if (SUPPORTED_LANGUAGES.includes(saved)) return saved;
  } catch {}

  const nav = (globalThis.navigator?.language || globalThis.navigator?.userLanguage || "ru").toLowerCase();
  if (nav.startsWith("zh")) return "zh";
  if (nav.startsWith("en")) return "en";
  if (nav.startsWith("ru") || nav.startsWith("uk") || nav.startsWith("be") || nav.startsWith("kk")) {
    return "ru";
  }
  return "en";
}

export function setUserLang(lang) {
  if (!SUPPORTED_LANGUAGES.includes(lang)) return;
  try {
    localStorage.setItem(STORAGE_KEYS.LANG, lang);
  } catch {}
}

export function t() {
  return I18N[getUserLang()] || I18N.ru;
}

export function getUserPreferences() {
  let stored = {};

  try {
    stored = {
      theme: localStorage.getItem(STORAGE_KEYS.THEME),
      ascii: localStorage.getItem(STORAGE_KEYS.ASCII),
      customCss: localStorage.getItem(STORAGE_KEYS.CUSTOM_CSS)
    };
  } catch {}

  return normalizePreferences({ ...stored, lang: getUserLang() });
}

export function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function saveJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    console.warn("Ошибка сохранения в localStorage:", e);
  }
}

export function loadAccordionState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.SETTINGS_SECTIONS);
    return normalizeAccordionState(raw ? JSON.parse(raw) : null);
  } catch {
    return ["interface"];
  }
}

export function saveAccordionState(ids) {
  try {
    const normalized = normalizeAccordionState(ids);
    localStorage.setItem(STORAGE_KEYS.SETTINGS_SECTIONS, JSON.stringify(normalized));
  } catch {}
}

export function getLocalCacheState(now = Date.now()) {
  migrateCacheIfNeeded();
  const lang = getUserLang();

  let cachedItems = loadJson(getCacheKey(STORAGE_KEYS.ITEMS_BASE, lang), []);
  let readMap = loadJson(STORAGE_KEYS.READ_IDS, {});
  let lastUpdated = null;
  try {
    lastUpdated = localStorage.getItem(getCacheKey(STORAGE_KEYS.LAST_UPDATED_BASE, lang)) || null;
  } catch {}

  cachedItems = filterRecentItems(cachedItems, now);
  readMap = cleanOldReadIds(readMap, now);

  return { cachedItems, readMap, lastUpdated };
}

export async function fetchAndSyncNews(cachedItems, readMap, now = Date.now(), previousLastUpdated = null) {
  const lang = getUserLang();
  const response = await fetch(NEWS_DATA_URL, {
    method: "GET",
    cache: "no-store",
    headers: { "Accept": "application/json" }
  });
  if (!response.ok) {
    throw new Error(`HTTP error: ${response.status}`);
  }

  const remoteData = await response.json();
  if (!remoteData || !Array.isArray(remoteData.items)) {
    throw new Error("Некорректный формат data/news.json");
  }

  const updatedItems = mergeNewsItems(cachedItems, remoteData.items, now);
  const lastUpdated = typeof remoteData.updated_at === "string"
    ? remoteData.updated_at
    : previousLastUpdated;

  saveJson(getCacheKey(STORAGE_KEYS.ITEMS_BASE, lang), updatedItems);
  saveJson(STORAGE_KEYS.READ_IDS, readMap);
  try {
    if (lastUpdated) {
      localStorage.setItem(getCacheKey(STORAGE_KEYS.LAST_UPDATED_BASE, lang), lastUpdated);
    }
  } catch {}

  return { updatedItems, lastUpdated };
}

export function markNewsIdAsRead(id) {
  const stored = loadJson(STORAGE_KEYS.READ_IDS, {});
  const readMap = stored && typeof stored === "object" && !Array.isArray(stored) ? stored : {};
  readMap[id] = Date.now();
  saveJson(STORAGE_KEYS.READ_IDS, readMap);
}

function mergeNewsItems(localItems, remoteItems, now) {
  const byId = new Map();

  for (const item of Array.isArray(localItems) ? localItems : []) {
    if (isValidNewsItem(item)) byId.set(item.id, item);
  }
  for (const item of Array.isArray(remoteItems) ? remoteItems : []) {
    if (isValidNewsItem(item)) byId.set(item.id, item);
  }

  return filterRecentItems(Array.from(byId.values()), now)
    .sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime());
}

function isValidNewsItem(item) {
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

function filterRecentItems(items, now) {
  if (!Array.isArray(items)) return [];
  return items.filter(item => {
    if (!isValidNewsItem(item)) return false;
    const timestamp = new Date(item.publishedAt).getTime();
    return !Number.isNaN(timestamp) && (now - timestamp) <= THIRTY_DAYS_MS;
  });
}

function cleanOldReadIds(readMap, now) {
  const cleaned = {};
  if (!readMap || typeof readMap !== "object" || Array.isArray(readMap)) return cleaned;
  for (const [id, readAt] of Object.entries(readMap)) {
    if (Number.isFinite(Number(readAt)) && now - Number(readAt) <= THIRTY_DAYS_MS) {
      cleaned[id] = readAt;
    }
  }
  return cleaned;
}