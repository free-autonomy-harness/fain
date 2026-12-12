import { applyUserPreferences, initAsciiSineWaves, initTopPanel } from "./ui.js";
import {
  ALL_SOURCES_VALUE,
  collectSources,
  fetchAndSyncNews,
  filterItemsBySource,
  getLocalCacheState,
  loadSelectedSource,
  normalizeSelectedSource,
  saveSelectedSource,
  t
} from "./data.js";
import {
  renderFeed,
  renderSourceFilter,
  showEmptyFeedStatus,
  showSourceEmptyStatus,
  updateFooterTimestamp
} from "./feed.js";

// Актуальное состояние ленты: наполняется из кэша, затем из data/news.json.
const feedState = {
  items: [],
  readMap: {},
  declaredSources: [],
  selectedSource: ALL_SOURCES_VALUE
};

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
  }
}

// Выбор источника восстанавливается между посещениями и всегда валидируется
// по данным: исчезнувший источник мягко откатывается на «Все источники».
function initSourceFilter() {
  const select = document.getElementById("source-filter");
  if (!select) return;

  feedState.selectedSource = loadSelectedSource();

  select.addEventListener("change", () => {
    feedState.selectedSource = normalizeSelectedSource(
      select.value,
      collectSources(feedState.items, feedState.declaredSources)
    );
    saveSelectedSource(feedState.selectedSource);
    applyFilterAndRender();
  });
}

function applyFilterAndRender() {
  const sources = collectSources(feedState.items, feedState.declaredSources);
  const normalized = normalizeSelectedSource(feedState.selectedSource, sources);

  if (normalized !== feedState.selectedSource) {
    feedState.selectedSource = normalized;
    saveSelectedSource(normalized);
  }

  renderSourceFilter(sources, feedState.selectedSource);

  // Пустой сид data/news.json — честный empty-state без спиннера.
  if (feedState.items.length === 0) {
    showEmptyFeedStatus();
    return;
  }

  const visibleItems = filterItemsBySource(feedState.items, feedState.selectedSource);

  // Источник заявлен, но новостей в нём нет — отдельное пустое состояние.
  if (visibleItems.length === 0) {
    showSourceEmptyStatus(feedState.selectedSource);
    return;
  }

  renderFeed(visibleItems, feedState.readMap);
}

async function initNewsFeed() {
  const now = Date.now();
  const { cachedItems, readMap, lastUpdated } = getLocalCacheState(now);

  feedState.items = cachedItems;
  feedState.readMap = readMap;

  let renderedFromCache = false;

  // Мгновенно показываем закэшированные непрочитанные новости
  if (cachedItems.length > 0) {
    applyFilterAndRender();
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
    feedState.items = updatedItems;
    feedState.declaredSources = Array.isArray(sources) ? sources : [];
    // Источники могли измениться за почасовое обновление: normalizeSelectedSource
    // внутри applyFilterAndRender откатит исчезнувший выбор на «Все источники».
    applyFilterAndRender();
    updateFooterTimestamp(newTimestamp);
  } catch (err) {
    console.warn("Источник ленты недоступен, используется локальный кэш:", err);
    if (!renderedFromCache) {
      applyFilterAndRender();
    }
  }
}
