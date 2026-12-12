import { applyUserPreferences, initAsciiSineWaves, initTopPanel } from "./ui.js";
import {
  ALL_SOURCES_VALUE,
  collectSources,
  fetchAndSyncNews,
  filterBySource,
  getLocalCacheState,
  t
} from "./data.js";
import {
  populateSourceFilter,
  renderFeed,
  showEmptyFeedStatus,
  showEmptySourceStatus,
  updateFooterTimestamp
} from "./feed.js";

// Текущее состояние ленты: все новости, карта прочитанного и выбранный источник
let feedItems = [];
let feedReadMap = {};
let selectedSource = ALL_SOURCES_VALUE;

document.addEventListener("DOMContentLoaded", () => {
  applyUserPreferences();
  applyStaticTranslations();
  initTopPanel();
  initAsciiSineWaves();
  initSourceFilter();
  initNewsFeed();
});

function applyStaticTranslations() {
  const dict = t();
  document.title = dict.pageTitleFeed;

  const settingsLink = document.getElementById("nav-settings-link");
  if (settingsLink) {
    settingsLink.setAttribute("aria-label", dict.settingsAria);
    settingsLink.setAttribute("title", dict.settingsAria);
  }

  const initialStatus = document.getElementById("initial-status");
  if (initialStatus) {
    initialStatus.textContent = dict.syncing;
  }

  const updatedLabel = document.getElementById("updated-label");
  if (updatedLabel) {
    updatedLabel.textContent = dict.updated;
  }

  const sourceFilter = document.getElementById("source-filter");
  if (sourceFilter) {
    sourceFilter.setAttribute("aria-label", dict.sourceFilterAria);
    const firstOption = sourceFilter.querySelector("option");
    if (firstOption) firstOption.textContent = dict.allSources;
  }
}

// select -> фильтр -> рендер
function initSourceFilter() {
  const select = document.getElementById("source-filter");
  if (!select) return;

  select.addEventListener("change", () => {
    selectedSource = typeof select.value === "string" && select.value !== ""
      ? select.value
      : ALL_SOURCES_VALUE;
    renderFeedWithFilter();
  });
}

function syncSourceFilter(sources) {
  const select = document.getElementById("source-filter");
  if (!select) return;
  // Валидный выбор сохраняется, исчезнувший источник сбрасывается на «все источники»
  selectedSource = populateSourceFilter(select, sources, selectedSource);
}

// Рендер ленты с учётом выбранного источника
function renderFeedWithFilter() {
  const filtered = filterBySource(feedItems, selectedSource);

  if (filtered.length === 0) {
    if (selectedSource !== ALL_SOURCES_VALUE) showEmptySourceStatus();
    else showEmptyFeedStatus();
    return;
  }

  renderFeed(filtered, feedReadMap);
}

async function initNewsFeed() {
  const now = Date.now();
  const { cachedItems, readMap, lastUpdated } = getLocalCacheState(now);

  feedItems = cachedItems;
  feedReadMap = readMap;
  let renderedFromCache = false;

  // Мгновенно показываем закэшированные непрочитанные новости
  if (cachedItems.length > 0) {
    syncSourceFilter(collectSources({ items: cachedItems }));
    renderFeedWithFilter();
    updateFooterTimestamp(lastUpdated);
    renderedFromCache = true;
  }

  // Запрашиваем свежие новости из data/news.json и объединяем с локальным кэшем
  try {
    const { updatedItems, lastUpdated: newTimestamp, sources } = await fetchAndSyncNews(
      cachedItems,
      readMap,
      now
    );
    feedItems = updatedItems;
    feedReadMap = readMap;
    syncSourceFilter(sources);
    renderFeedWithFilter();
    updateFooterTimestamp(newTimestamp);
    return;
  } catch (err) {
    console.warn("Источник ленты недоступен, используется локальный кэш:", err);
  }

  if (!renderedFromCache) {
    showEmptyFeedStatus();
  }
}
