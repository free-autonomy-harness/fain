import { applyUserPreferences, initAsciiSineWaves, initTopPanel } from "./ui.js";
import { getLocalCacheState, fetchAndSyncNews, filterNewsItems, t } from "./data.js";
import { renderFeed, showEmptyFeedStatus, showNoResultsStatus, updateFooterTimestamp } from "./feed.js";

// Текущее состояние ленты и активный поисковый запрос
let feedItems = [];
let activeSearchQuery = "";

document.addEventListener("DOMContentLoaded", () => {
  applyUserPreferences();
  applyStaticTranslations();
  initTopPanel();
  initAsciiSineWaves();
  initNewsSearch();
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

  const searchInput = document.getElementById("news-search");
  if (searchInput) {
    searchInput.placeholder = dict.searchPlaceholder;
    searchInput.setAttribute("aria-label", dict.searchPlaceholder);
  }
}

// Поиск по ленте: фильтрация в реальном времени по подстроке в заголовке и описании
function initNewsSearch() {
  const searchInput = document.getElementById("news-search");
  if (!searchInput) return;

  // «input» — ввод с клавиатуры, «search» — нативный крестик поля type="search"
  const onSearchInput = () => applyNewsSearch(searchInput.value);
  searchInput.addEventListener("input", onSearchInput);
  searchInput.addEventListener("search", onSearchInput);
}

// Очистка поля возвращает ленту; запрос переживает синхронизацию (applyActiveSearch ниже)
function applyNewsSearch(rawQuery) {
  activeSearchQuery = typeof rawQuery === "string" ? rawQuery : "";

  if (feedItems.length === 0) return; // лента ещё не отрисована — рендерит initNewsFeed

  // readMap перечитываем при каждом поиске: прочитанное не должно «возвращаться»
  const { readMap } = getLocalCacheState(Date.now());
  const query = activeSearchQuery.trim();

  if (query === "") {
    renderFeed(feedItems, readMap);
    return;
  }

  // Совпадения только среди прочитанных — видимый результат пуст, показываем «Ничего не найдено»
  const visibleMatches = filterNewsItems(feedItems, query).filter(item => !readMap[item.id]);
  if (visibleMatches.length > 0) {
    renderFeed(visibleMatches, readMap);
  } else {
    showNoResultsStatus();
  }
}

async function initNewsFeed() {
  const now = Date.now();
  const { cachedItems, readMap, lastUpdated } = getLocalCacheState(now);

  let renderedFromCache = false;

  // Мгновенно показываем закэшированные непрочитанные новости
  if (cachedItems.length > 0) {
    feedItems = cachedItems;
    renderFeedWithSearch(cachedItems, readMap);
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
      feedItems = updatedItems;
      renderFeedWithSearch(updatedItems, readMap);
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

// Рендер ленты с учётом активного запроса: запрос мог быть введён до завершения синхронизации
function renderFeedWithSearch(items, readMap) {
  if (activeSearchQuery.trim() !== "") {
    applyNewsSearch(activeSearchQuery);
    return;
  }
  renderFeed(items, readMap);
}