import { applyUserPreferences, initAsciiSineWaves, initTopPanel } from "./ui.js";
import { getLocalCacheState, fetchAndSyncNews, t } from "./data.js";
import {
  renderFeed,
  showEmptyFeedStatus,
  updateFooterTimestamp,
  ensureFeedToolbar,
  SORT_ORDER_NEW
} from "./feed.js";

let currentItems = [];
let currentOrder = SORT_ORDER_NEW;

document.addEventListener("DOMContentLoaded", () => {
  applyUserPreferences();
  applyStaticTranslations();
  initTopPanel();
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
  // Панель управления порядком новостей над лентой (создаётся лениво)
  ensureFeedToolbar();

  const now = Date.now();
  const { cachedItems, readMap, lastUpdated } = getLocalCacheState(now);

  let renderedFromCache = false;

  // Текущий порядок из переключателя панели (по умолчанию — сначала новые)
  const orderSelect = document.getElementById("feed-order-select");
  if (orderSelect) {
    currentOrder = orderSelect.value || SORT_ORDER_NEW;
    orderSelect.addEventListener("change", () => {
      currentOrder = orderSelect.value;
      // Перерисовка набора без перезагрузки страницы:
      // readMap (fain_read_ids_v1) не меняется, ИИ-анализы не открываются.
      renderFeed(currentItems, readMap, { order: currentOrder });
    });
  }

  // Мгновенно показываем закэшированные непрочитанные новости
  if (cachedItems.length > 0) {
    currentItems = cachedItems;
    renderFeed(cachedItems, readMap, { order: currentOrder });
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
      currentItems = updatedItems;
      renderFeed(updatedItems, readMap, { order: currentOrder });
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