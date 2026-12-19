// Поиск по ленте новостей: чистые функции фильтрации + минимальный DOM-слой.
// Поиск идёт по подстроке в title и summary без учёта регистра и только
// по тем новостям, которые сейчас показывает лента (непрочитанным).

export function normalizeSearchQuery(query) {
  if (typeof query !== "string") return "";
  return query.trim().toLowerCase();
}

function matchesSearchText(text, normalizedQuery) {
  if (typeof text !== "string") return false;
  return text.toLowerCase().includes(normalizedQuery);
}

export function filterNewsItems(items, query) {
  if (!Array.isArray(items)) return [];

  const normalized = normalizeSearchQuery(query);
  // Пустой запрос — лента без изменений (тот же массив, без копирования)
  if (!normalized) return items;

  return items.filter(item => {
    if (!item || typeof item !== "object") return false;
    return (
      matchesSearchText(item.title, normalized) ||
      matchesSearchText(item.summary, normalized)
    );
  });
}

// Единая точка принятия решения для рендера: что показывать при текущем запросе.
// Как и сама лента (js/feed.js), поиск учитывает только непрочитанные новости.
export function resolveSearchView(items, readMap, query) {
  const sourceItems = Array.isArray(items) ? items : [];
  const unreadItems = sourceItems.filter(item => {
    if (!item || typeof item !== "object") return false;
    return !readMap || !readMap[item.id];
  });

  const normalized = normalizeSearchQuery(query);
  if (!normalized) {
    return {
      query: normalized,
      hasQuery: false,
      items: unreadItems,
      isEmptyResult: false
    };
  }

  const matches = filterNewsItems(unreadItems, normalized);
  return {
    query: normalized,
    hasQuery: true,
    items: matches,
    isEmptyResult: matches.length === 0
  };
}

// Подписка на ввод в поле поиска. Возвращает функцию отписки.
export function initNewsSearch({ inputEl, onQueryChange }) {
  if (!inputEl || typeof onQueryChange !== "function") return () => {};

  const handleInput = () => {
    onQueryChange(normalizeSearchQuery(inputEl.value));
  };

  inputEl.addEventListener("input", handleInput);
  return function detachNewsSearch() {
    inputEl.removeEventListener("input", handleInput);
  };
}

export function getNewsSearchInput(doc = document) {
  try {
    return doc ? doc.getElementById("news-search") : null;
  } catch {
    return null;
  }
}
