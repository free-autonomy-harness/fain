import { applyUserPreferences, initAsciiSineWaves, initTopPanel } from "./ui.js";
import {
  STORAGE_KEYS,
  fetchAndSyncNews,
  filterNewsItems,
  getLocalCacheState,
  loadJson,
  t
} from "./data.js";
import { renderFeed, showEmptyFeedStatus, showNoResultsStatus, updateFooterTimestamp } from "./feed.js";

// Текущий полный набор новостей ленты — нужен живому поиску между рендерами
let feedItems = [];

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
    searchInput.setAttribute("placeholder", dict.searchPlaceholder);
    searchInput.setAttribute("aria-label", dict.searchPlaceholder);
  }
}

// Живой поиск по ленте: фильтрация на каждый ввод, сброс очисткой поля
function initNewsSearch() {
  const searchInput = document.getElementById("news-search");
  if (!searchInput) return;

  searchInput.addEventListener("input", () => {
    applyNewsSearch(searchInput.value);
  });
  // Нативная очистка (крестик/Esc) в части браузеров шлёт только search
  searchInput.addEventListener("search", () => {
    applyNewsSearch(searchInput.value);
  });
}

function applyNewsSearch(rawQuery) {
  const query = typeof rawQuery === "string" ? rawQuery : "";

  // Пустой запрос — лента возвращается к обычному состоянию (существующая логика)
  if (query.trim() === "") {
    restoreFeed();
    return;
  }

  const readMap = getFreshReadMap();
  const matches = filterNewsItems(feedItems, query);

  // Лента показывает только непрочитанное: если совпадения есть,
  // но всё прочитано — для пользователя это «ничего не найдено»
  const visibleMatches = matches.filter(item => !readMap[item.id]);

  if (visibleMatches.length === 0) {
    showNoResultsStatus();
    return;
  }

  renderFeed(matches, readMap);
}

function restoreFeed() {
  if (feedItems.length > 0) {
    renderFeed(feedItems, getFreshReadMap());
  } else {
    showEmptyFeedStatus();
  }
}

// readMap мог измениться (новости отмечены прочитанными) — читаем заново
function getFreshReadMap() {
  const stored = loadJson(STORAGE_KEYS.READ_IDS, {});
  return stored && typeof stored === "object" && !Array.isArray(stored) ? stored : {};
}

// Повторно применяем активный запрос поверх свежезагруженных данных
function applyActiveSearch() {
  const searchInput = document.getElementById("news-search");
  const value = searchInput ? searchInput.value : "";
  if (typeof value === "string" && value.trim() !== "") {
    applyNewsSearch(value);
  }
}

async function initNewsFeed() {
  const now = Date.now();
  const { cachedItems, readMap, lastUpdated } = getLocalCacheState(now);

  let renderedFromCache = false;

  // Мгновенно показываем закэшированные непрочитанные новости
  if (cachedItems.length > 0) {
    feedItems = cachedItems;
    renderFeed(cachedItems, readMap);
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
      renderFeed(updatedItems, readMap);
      updateFooterTimestamp(newTimestamp);
    } else if (!renderedFromCache) {
      // Пустой JSON — честный empty-state, а не «все новости прочитаны»
      showEmptyFeedStatus();
    }
    // Если запрос уже введён — применяем его к свежим данным
    applyActiveSearch();
    return;
  } catch (err) {
    console.warn("Источник ленты недоступен, используется локальный кэш:", err);
  }

  if (!renderedFromCache) {
    showEmptyFeedStatus();
  }
}