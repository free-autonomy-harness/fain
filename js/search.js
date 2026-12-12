import { loadJson, STORAGE_KEYS, t } from "./data.js";
import { renderFeed, showEmptyFeedStatus } from "./feed.js";

const SEARCH_INPUT_ID = "news-search";

// Полный список новостей, поверх которого работает поиск (обновляется при каждом рендере ленты)
let sourceItems = [];
let currentQuery = "";

// Нормализация запроса: обрезка пробелов и нижний регистр (включая кириллицу)
export function normalizeSearchQuery(query) {
  return String(query ?? "").trim().toLowerCase();
}

function containsNormalized(value, normalizedQuery) {
  return typeof value === "string" && value.toLowerCase().includes(normalizedQuery);
}

// Совпадение по подстроке в заголовке и описании новости; остальные поля
// (analysis, source, url, tag) в поиске не участвуют
export function matchesSearchQuery(item, normalizedQuery) {
  if (!normalizedQuery) return true;
  return (
    containsNormalized(item?.title, normalizedQuery) ||
    containsNormalized(item?.summary, normalizedQuery)
  );
}

// Чистая фильтрация списка новостей по запросу; пустой запрос возвращает все новости
export function filterNewsItems(items, query) {
  if (!Array.isArray(items)) return [];
  const normalized = normalizeSearchQuery(query);
  if (!normalized) return items.slice();
  return items.filter(item => matchesSearchQuery(item, normalized));
}

// Что показать при текущем запросе: отфильтрованный список и/или сообщение «ничего не найдено».
// Лента показывает только непрочитанные новости, поэтому поиск ведётся по ним;
// пустой запрос возвращает исходный список без перезагрузки данных.
export function resolveSearchView(items, readMap, query) {
  const source = Array.isArray(items) ? items : [];
  const normalized = normalizeSearchQuery(query);

  if (!normalized) {
    return { query: normalized, items: source, showNoResults: false };
  }

  const map = readMap && typeof readMap === "object" && !Array.isArray(readMap) ? readMap : {};
  const unread = source.filter(item => !map[item.id]);
  const matched = filterNewsItems(unread, normalized);

  return { query: normalized, items: matched, showNoResults: matched.length === 0 };
}

// Свежая карта прочитанного из localStorage: отмеченные прочитанными во время поиска
// новости не должны «воскресать» при перерисовке ленты
function getLiveReadMap() {
  const stored = loadJson(STORAGE_KEYS.READ_IDS, {});
  return stored && typeof stored === "object" && !Array.isArray(stored) ? stored : {};
}

// Запоминаем источник, поверх которого работает поиск
export function syncSearchSource(items) {
  sourceItems = Array.isArray(items) ? items : [];
}

function setSearchQuery(query) {
  currentQuery = String(query ?? "");
}

// Перерисовка ленты с учётом активного поискового запроса
export function applySearchFilter() {
  const feedEl = document.getElementById("news-feed");
  if (!feedEl) return;

  const readMap = getLiveReadMap();
  const view = resolveSearchView(sourceItems, readMap, currentQuery);

  // Пустой запрос — исходное состояние ленты, существующие статусы не подменяем
  if (!view.query) {
    if (sourceItems.length === 0) {
      showEmptyFeedStatus();
    } else {
      renderFeed(sourceItems, readMap);
    }
    return;
  }

  if (view.showNoResults) {
    const dict = t();
    feedEl.innerHTML = `<div class="status-line">${dict.searchNoResults}</div>`;
    return;
  }

  renderFeed(view.items, readMap);
}

// Точка входа для main.js вместо прямого renderFeed: обновляет источник и применяет поиск
export function renderWithSearch(items) {
  syncSearchSource(items);
  applySearchFilter();
}

// Подписка поля поиска: фильтрация на каждый ввод без submit, сброс очисткой поля
export function initNewsSearch() {
  const input = document.getElementById(SEARCH_INPUT_ID);
  if (!input) return;

  setSearchQuery(input.value);

  input.addEventListener("input", () => {
    setSearchQuery(input.value);
    applySearchFilter();
  });
}
