import { applyUserPreferences, initAsciiSineWaves, initTopPanel } from "./ui.js";
import { getLocalCacheState, fetchAndSyncNews, t } from "./data.js";
import { renderFeed, showEmptyFeedStatus, updateFooterTimestamp } from "./feed.js";
import {
  getNewsSearchInput,
  initNewsSearch,
  resolveSearchView
} from "./search.js";

// Текущее состояние ленты для повторного рендера при поиске
let currentItems = [];
let currentReadMap = {};
let searchInput = null;

document.addEventListener("DOMContentLoaded", () => {
  applyUserPreferences();
  applyStaticTranslations();
  initTopPanel();
  initAsciiSineWaves();
  initNewsSearchControl();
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

  const searchField = document.getElementById("news-search");
  if (searchField) {
    searchField.placeholder = dict.searchPlaceholder;
    searchField.setAttribute("aria-label", dict.searchAria);
  }
}

// Поле поиска: на каждый ввод — перерисовка ленты с учётом запроса
function initNewsSearchControl() {
  searchInput = getNewsSearchInput();
  initNewsSearch({
    inputEl: searchInput,
    onQueryChange: () => applySearchFilter()
  });
}

// Рендер ленты с запоминанием состояния и применением активного запроса
function renderWithSearch(items, readMap) {
  currentItems = items;
  currentReadMap = readMap;
  applySearchFilter();
}

function applySearchFilter() {
  const query = searchInput ? searchInput.value : "";
  const view = resolveSearchView(currentItems, currentReadMap, query);

  if (view.hasQuery && view.isEmptyResult) {
    renderSearchNoResults();
    return;
  }

  renderFeed(view.items, currentReadMap);
}

function renderSearchNoResults() {
  const feedEl = document.getElementById("news-feed");
  if (feedEl) {
    feedEl.innerHTML = `<div class="status-line">${t().searchNoResults}</div>`;
  }
}

async function initNewsFeed() {
  const now = Date.now();
  const { cachedItems, readMap, lastUpdated } = getLocalCacheState(now);

  let renderedFromCache = false;

  // Мгновенно показываем закэшированные непрочитанные новости
  if (cachedItems.length > 0) {
    renderWithSearch(cachedItems, readMap);
    updateFooterTimestamp(lastUpdated);
    renderedFromCache = true;
  }

  // Запрашиваем свежие новости из data/news.json и объединяем с локальным кэшем
  try {
    const { updatedItems, lastUpdated: newTimestamp } = await fetchAndSyncNews(
      cachedItems,
      readMap,
      now
    );
    if (updatedItems.length > 0) {
      renderWithSearch(updatedItems, readMap);
      updateFooterTimestamp(newTimestamp);
    } else if (!renderedFromCache) {
      // Пустой JSON — честный empty-state, а не «все новости прочитаны»
      showEmptyFeedStatus();
    }
    return;
  } catch (err) {
    console.warn("Источник ленты недоступен, используется локальный кэш:", err);
  }

  if (!renderedFromCache) {
    showEmptyFeedStatus();
  }
}
