import { applyUserPreferences, initAsciiSineWaves, initTopPanel, initBackToTop } from "./ui.js";
import { getLocalCacheState, fetchAndSyncNews, t } from "./data.js";
import { renderFeed, showEmptyFeedStatus, updateFooterTimestamp } from "./feed.js";

document.addEventListener("DOMContentLoaded", () => {
  applyUserPreferences();
  applyStaticTranslations();
  initTopPanel();
  initBackToTop();
  initAsciiSineWaves();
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
}

async function initNewsFeed() {
  const now = Date.now();
  const { cachedItems, readMap, lastUpdated } = getLocalCacheState(now);

  let renderedFromCache = false;

  // Мгновенно показываем закэшированные непрочитанные новости
  if (cachedItems.length > 0) {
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
      renderFeed(updatedItems, readMap);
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