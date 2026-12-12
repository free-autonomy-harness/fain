import { describe, it } from "node:test";
import { strict as assert } from "node:assert";

import { I18N, t } from "../js/data.js";
import {
  filterNewsItems,
  initNewsSearch,
  normalizeSearchQuery,
  renderWithSearch,
  resolveSearchView
} from "../js/search.js";

// --- Минимальная эмуляция DOM для интеграционных тестов ---
// search.js и feed.js используют только перечисленные ниже возможности DOM.

function createFakeElement(tag) {
  const listeners = {};
  const element = {
    tagName: tag,
    className: "",
    dataset: {},
    textContent: "",
    href: "",
    target: "",
    rel: "",
    title: "",
    value: "",
    children: [],
    classList: {
      add() {},
      remove() {},
      toggle() { return false; },
      contains() { return false; }
    },
    appendChild(child) {
      element.children.push(child);
      return child;
    },
    addEventListener(type, handler) {
      (listeners[type] ??= []).push(handler);
    },
    dispatch(type) {
      for (const handler of listeners[type] ?? []) handler({ type });
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    closest() { return null; },
    remove() {}
  };
  // Установка innerHTML в реальном DOM очищает детей
  Object.defineProperty(element, "innerHTML", {
    get() {
      return element._innerHTML ?? "";
    },
    set(value) {
      element._innerHTML = value;
      element.children = [];
    }
  });
  return element;
}

const elementById = {};

globalThis.document = {
  getElementById(id) {
    return elementById[id] ?? null;
  },
  createElement(tag) {
    return createFakeElement(tag);
  }
};

// --- Инлайн-фикстуры (стабильные, без data/news.json) ---

const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
const dayAgo = new Date(Date.now() - 26 * 60 * 60 * 1000).toISOString();
const twoDaysAgo = new Date(Date.now() - 50 * 60 * 60 * 1000).toISOString();

const FEED_FIXTURES = [
  {
    id: "item-title-match",
    title: "OpenAI выпускает GPT-5",
    summary: "Компания представила новую языковую модель",
    analysis: "Значительный прирост в рассуждениях и математике",
    source: "techcrunch",
    url: "https://example.com/gpt5",
    publishedAt: hourAgo,
    tag: "#релиз"
  },
  {
    id: "item-summary-match",
    title: "DeepMind ускоряет обучение",
    summary: "Исследователи описали квантовую коррекцию ошибок",
    analysis: "Квантовая схема обещает прорыв в вычислениях",
    source: "nature",
    url: "https://example.com/qec",
    publishedAt: dayAgo,
    tag: "#исследование"
  },
  {
    id: "item-cyrillic-case",
    title: "НЕЙРОСЕТИ научились рассуждать",
    summary: "Новый подход к обучению языковых моделей",
    analysis: "Методика подробно разобрана в статье",
    source: "arstechnica",
    url: "https://example.com/reasoning",
    publishedAt: twoDaysAgo,
    tag: "#research"
  }
];

function findNewsCards(feedEl) {
  const cards = [];
  for (const group of feedEl.children) {
    for (const child of group.children ?? []) {
      if (child.className === "news-item") cards.push(child);
    }
  }
  return cards;
}

function countNewsItems(feedEl) {
  return findNewsCards(feedEl).length;
}

// --- Чистые функции поиска ---

describe("normalizeSearchQuery — нормализация запроса", () => {
  it("обрезает пробелы и приводит к нижнему регистру, не-строка — пустая строка", () => {
    assert.strictEqual(normalizeSearchQuery("  GPT-5  "), "gpt-5");
    assert.strictEqual(normalizeSearchQuery("НЕЙРОСЕТИ"), "нейросети");
    assert.strictEqual(normalizeSearchQuery("   "), "");
    assert.strictEqual(normalizeSearchQuery(""), "");
    assert.strictEqual(normalizeSearchQuery(null), "");
    assert.strictEqual(normalizeSearchQuery(undefined), "");
  });
});

describe("filterNewsItems — подстрока в title и summary без учёта регистра", () => {
  it("находит совпадение только в заголовке", () => {
    assert.deepStrictEqual(
      filterNewsItems(FEED_FIXTURES, "выпускает").map(item => item.id),
      ["item-title-match"]
    );
    assert.deepStrictEqual(
      filterNewsItems(FEED_FIXTURES, "gpt-5").map(item => item.id),
      ["item-title-match"]
    );
  });

  it("находит совпадение только в описании (summary)", () => {
    assert.deepStrictEqual(
      filterNewsItems(FEED_FIXTURES, "квантовую").map(item => item.id),
      ["item-summary-match"]
    );
  });

  it("не учитывает регистр запроса и текста, включая кириллицу", () => {
    assert.deepStrictEqual(
      filterNewsItems(FEED_FIXTURES, "нейросети").map(item => item.id),
      ["item-cyrillic-case"]
    );
    assert.deepStrictEqual(
      filterNewsItems(FEED_FIXTURES, "OPENAI").map(item => item.id),
      ["item-title-match"]
    );
  });

  it("игнорирует поля вне области поиска: analysis, source, url, tag", () => {
    assert.deepStrictEqual(filterNewsItems(FEED_FIXTURES, "рассуждениях"), []);
    assert.deepStrictEqual(filterNewsItems(FEED_FIXTURES, "techcrunch"), []);
    assert.deepStrictEqual(filterNewsItems(FEED_FIXTURES, "example.com"), []);
    assert.deepStrictEqual(filterNewsItems(FEED_FIXTURES, "релиз"), []);
  });

  it("нет совпадений — пустой результат", () => {
    assert.deepStrictEqual(filterNewsItems(FEED_FIXTURES, "блокчейн"), []);
    assert.deepStrictEqual(filterNewsItems([], "gpt"), []);
    assert.deepStrictEqual(filterNewsItems(null, "gpt"), []);
  });

  it("пустой запрос возвращает все новости", () => {
    assert.deepStrictEqual(filterNewsItems(FEED_FIXTURES, ""), FEED_FIXTURES);
    assert.deepStrictEqual(filterNewsItems(FEED_FIXTURES, "   "), FEED_FIXTURES);
  });
});

describe("resolveSearchView — решение показать «Ничего не найдено»", () => {
  it("есть совпадения — отфильтрованный список без сообщения", () => {
    const view = resolveSearchView(FEED_FIXTURES, {}, "выпускает");
    assert.deepStrictEqual(view.items.map(item => item.id), ["item-title-match"]);
    assert.strictEqual(view.showNoResults, false);
  });

  it("нет совпадений — пустой список и showNoResults true", () => {
    const view = resolveSearchView(FEED_FIXTURES, {}, "блокчейн");
    assert.deepStrictEqual(view.items, []);
    assert.strictEqual(view.showNoResults, true);
  });

  it("очистка запроса возвращает исходный список без сообщения", () => {
    const view = resolveSearchView(FEED_FIXTURES, {}, "");
    assert.deepStrictEqual(view.items, FEED_FIXTURES);
    assert.strictEqual(view.showNoResults, false);
  });

  it("прочитанные новости исключаются из результатов поиска", () => {
    const readMap = { "item-title-match": Date.now() };
    const view = resolveSearchView(FEED_FIXTURES, readMap, "выпускает");
    assert.deepStrictEqual(view.items, []);
    assert.strictEqual(view.showNoResults, true);
  });

  it("при очистке запроса прочитанные возвращаются в исходный список", () => {
    const readMap = { "item-title-match": Date.now() };
    const view = resolveSearchView(FEED_FIXTURES, readMap, "");
    assert.deepStrictEqual(view.items, FEED_FIXTURES);
    assert.strictEqual(view.showNoResults, false);
  });
});

describe("словарь поиска", () => {
  it("ru — точные тексты placeholder и «Ничего не найдено», en/zh заполнены", () => {
    assert.strictEqual(I18N.ru.searchPlaceholder, "Поиск по новостям…");
    assert.strictEqual(I18N.ru.searchNoResults, "Ничего не найдено");
    assert.ok(I18N.en.searchPlaceholder.length > 0);
    assert.ok(I18N.en.searchNoResults.length > 0);
    assert.ok(I18N.zh.searchPlaceholder.length > 0);
    assert.ok(I18N.zh.searchNoResults.length > 0);
  });
});

// --- Интеграция с рендером ленты (fake DOM) ---

describe("поиск по ленте — интеграция с рендером", () => {
  it("ввод фильтрует ленту на каждый input без submit, ноль совпадений даёт сообщение", () => {
    const feedEl = createFakeElement("section");
    const searchInput = createFakeElement("input");
    elementById["news-feed"] = feedEl;
    elementById["news-search"] = searchInput;

    renderWithSearch(FEED_FIXTURES);
    initNewsSearch();
    assert.strictEqual(countNewsItems(feedEl), 3);

    searchInput.value = "выпускает";
    searchInput.dispatch("input");
    assert.strictEqual(countNewsItems(feedEl), 1);
    assert.strictEqual(findNewsCards(feedEl)[0].dataset.id, "item-title-match");

    searchInput.value = "блокчейн";
    searchInput.dispatch("input");
    assert.strictEqual(countNewsItems(feedEl), 0);
    assert.ok(feedEl.innerHTML.includes("status-line"));
    assert.ok(feedEl.innerHTML.includes(t().searchNoResults));
  });

  it("очистка поля восстанавливает все новости и убирает сообщение", () => {
    const feedEl = createFakeElement("section");
    const searchInput = createFakeElement("input");
    elementById["news-feed"] = feedEl;
    elementById["news-search"] = searchInput;

    renderWithSearch(FEED_FIXTURES);
    initNewsSearch();

    searchInput.value = "блокчейн";
    searchInput.dispatch("input");
    assert.ok(feedEl.innerHTML.includes(t().searchNoResults));

    searchInput.value = "";
    searchInput.dispatch("input");
    assert.strictEqual(feedEl.innerHTML, "");
    assert.strictEqual(countNewsItems(feedEl), 3);
    assert.ok(!feedEl.innerHTML.includes(t().searchNoResults));
  });

  it("initNewsSearch подписывается именно на событие input и сбрасывает очисткой", () => {
    const feedEl = createFakeElement("section");
    const searchInput = createFakeElement("input");
    elementById["news-feed"] = feedEl;
    elementById["news-search"] = searchInput;

    renderWithSearch(FEED_FIXTURES);
    initNewsSearch();

    searchInput.value = "квантовую";
    searchInput.dispatch("input");
    assert.strictEqual(countNewsItems(feedEl), 1);
    assert.strictEqual(findNewsCards(feedEl)[0].dataset.id, "item-summary-match");

    searchInput.value = "";
    searchInput.dispatch("input");
    assert.strictEqual(countNewsItems(feedEl), 3);
  });

  it("сообщение «ничего не найдено» не подменяет статусы при пустом запросе", () => {
    const feedEl = createFakeElement("section");
    const searchInput = createFakeElement("input");
    elementById["news-feed"] = feedEl;
    elementById["news-search"] = searchInput;

    // Пустой источник — состояние пустой ленты, а не поиска
    renderWithSearch([]);
    searchInput.value = "";
    searchInput.dispatch("input");
    assert.ok(feedEl.innerHTML.includes(t().emptyFeed));
    assert.ok(!feedEl.innerHTML.includes(t().searchNoResults));
  });
});
