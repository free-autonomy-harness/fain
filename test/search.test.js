import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import {
  filterNewsItems,
  initNewsSearch,
  normalizeSearchQuery,
  resolveSearchView
} from "../js/search.js";

function makeItem(index, overrides = {}) {
  return {
    id: `item_${index}`,
    title: `Новость ${index}`,
    summary: `Описание новости ${index}`,
    url: `https://example.com/${index}`,
    source: "Example Source",
    tag: "#тест",
    analysis: `Анализ новости ${index}`,
    publishedAt: new Date(Date.UTC(2026, 11, 1, index)).toISOString(),
    ...overrides
  };
}

// Минимальный фейк поля ввода: достаточно EventTarget + value
class FakeSearchInput extends EventTarget {
  constructor(value = "") {
    super();
    this.value = value;
  }
}

describe("normalizeSearchQuery — нормализация запроса", () => {
  it("обрезает пробелы и приводит к нижнему регистру (латиница и кириллица)", () => {
    assert.strictEqual(normalizeSearchQuery("  ПОИСК  "), "поиск");
    assert.strictEqual(normalizeSearchQuery("News AI"), "news ai");
    assert.strictEqual(normalizeSearchQuery("ПРИВЕТ Мир"), "привет мир");
    assert.strictEqual(normalizeSearchQuery("\tМодель GPT-5\n"), "модель gpt-5");
  });

  it("не-строка и пустая строка дают пустой запрос", () => {
    assert.strictEqual(normalizeSearchQuery(null), "");
    assert.strictEqual(normalizeSearchQuery(undefined), "");
    assert.strictEqual(normalizeSearchQuery(42), "");
    assert.strictEqual(normalizeSearchQuery(""), "");
    assert.strictEqual(normalizeSearchQuery("   "), "");
  });
});

describe("filterNewsItems — подстрока в заголовке и описании", () => {
  const items = [
    makeItem(1, { title: "OpenAI представила GPT-5", summary: "Новая модель от OpenAI" }),
    makeItem(2, { title: "Релиз llama.cpp 4.0", summary: "Локальный инференс ускорился" }),
    makeItem(3, { title: "Исследование DeepMind", summary: "Агенты научились планировать" })
  ];

  it("пустой запрос возвращает исходный список без изменений", () => {
    assert.deepStrictEqual(filterNewsItems(items, ""), items);
    assert.deepStrictEqual(filterNewsItems(items, "   "), items);
    assert.strictEqual(filterNewsItems(items, "  "), items);
  });

  it("ищет подстроку в заголовке", () => {
    const result = filterNewsItems(items, "llama.cpp");
    assert.deepStrictEqual(result.map(i => i.id), ["item_2"]);
  });

  it("ищет подстроку в описании", () => {
    const result = filterNewsItems(items, "инференс");
    assert.deepStrictEqual(result.map(i => i.id), ["item_2"]);
  });

  it("без учёта регистра: латиница и кириллица", () => {
    assert.deepStrictEqual(filterNewsItems(items, "GPT-5").map(i => i.id), ["item_1"]);
    assert.deepStrictEqual(filterNewsItems(items, "от openai").map(i => i.id), ["item_1"]);
    assert.deepStrictEqual(filterNewsItems(items, "РЕЛИЗ").map(i => i.id), ["item_2"]);
    assert.deepStrictEqual(filterNewsItems(items, "Глубокий План").map(i => i.id), []);
    assert.deepStrictEqual(filterNewsItems(items, "deepmind").map(i => i.id), ["item_3"]);
  });

  it("не ищет по url, source, tag и analysis", () => {
    assert.deepStrictEqual(filterNewsItems(items, "example.com"), []);
    assert.deepStrictEqual(filterNewsItems(items, "example source"), []);
    assert.deepStrictEqual(filterNewsItems(items, "тест"), []); // только в теге, не в title/summary
    assert.deepStrictEqual(filterNewsItems(items, "анализ"), []); // только в analysis
  });

  it("несовпадение в одном поле не мешает совпадению в другом", () => {
    const result = filterNewsItems(items, "новая модель");
    assert.deepStrictEqual(result.map(i => i.id), ["item_1"]);
  });

  it("не-массив и некорректные элементы не ломают фильтрацию", () => {
    assert.deepStrictEqual(filterNewsItems(null, "поиск"), []);
    assert.deepStrictEqual(filterNewsItems(undefined, ""), []);
    const messy = [null, "строка", { title: "Поиск тут", summary: 42 }];
    assert.deepStrictEqual(filterNewsItems(messy, "поиск"), [{ title: "Поиск тут", summary: 42 }]);
    assert.deepStrictEqual(filterNewsItems(messy, ""), messy);
  });
});

describe("resolveSearchView — что показывать при текущем запросе", () => {
  const items = [
    makeItem(1, { title: "Alpha запуск" }),
    makeItem(2, { title: "Beta запуск" }),
    makeItem(3, { title: "Gamma релиз" })
  ];

  it("без запроса возвращает непрочитанные как есть", () => {
    const view = resolveSearchView(items, { item_2: 123 }, "");
    assert.strictEqual(view.hasQuery, false);
    assert.strictEqual(view.isEmptyResult, false);
    assert.deepStrictEqual(view.items.map(i => i.id), ["item_1", "item_3"]);
  });

  it("с запросом фильтрует только непрочитанные и учитывает регистр", () => {
    const view = resolveSearchView(items, { item_1: 123 }, "ЗАПУСК");
    assert.strictEqual(view.hasQuery, true);
    assert.strictEqual(view.isEmptyResult, false);
    assert.deepStrictEqual(view.items.map(i => i.id), ["item_2"]);
  });

  it("непустой запрос без совпадений помечается как пустой результат", () => {
    const view = resolveSearchView(items, {}, "несуществующее слово");
    assert.strictEqual(view.hasQuery, true);
    assert.strictEqual(view.isEmptyResult, true);
    assert.deepStrictEqual(view.items, []);
  });

  it("прочитанное совпадение не resurrectается поиском", () => {
    const view = resolveSearchView(items, { item_1: 1, item_2: 2 }, "запуск");
    assert.strictEqual(view.isEmptyResult, true);
  });

  it("readMap null/undefined безопасен, не-массив items даёт пустой вид", () => {
    const viewNoMap = resolveSearchView(items, null, "gamma");
    assert.deepStrictEqual(viewNoMap.items.map(i => i.id), ["item_3"]);

    const emptyView = resolveSearchView(null, {}, "");
    assert.strictEqual(emptyView.hasQuery, false);
    assert.deepStrictEqual(emptyView.items, []);
  });
});

describe("initNewsSearch — подписка на ввод в поле", () => {
  it("событие input вызывает колбэк с нормализованным значением", () => {
    const input = new FakeSearchInput("  AI News ");
    const queries = [];
    initNewsSearch({ inputEl: input, onQueryChange: q => queries.push(q) });

    input.dispatchEvent(new Event("input"));

    assert.deepStrictEqual(queries, ["ai news"]);
  });

  it("каждое событие input передаёт актуальное значение поля", () => {
    const input = new FakeSearchInput("");
    const queries = [];
    initNewsSearch({ inputEl: input, onQueryChange: q => queries.push(q) });

    input.value = "Поиск";
    input.dispatchEvent(new Event("input"));
    input.value = "Поиск новостей";
    input.dispatchEvent(new Event("input"));
    input.value = "   ";
    input.dispatchEvent(new Event("input"));

    assert.deepStrictEqual(queries, ["поиск", "поиск новостей", ""]);
  });

  it("detach снимает обработчик — после отписки колбэк не вызывается", () => {
    const input = new FakeSearchInput("query");
    let calls = 0;
    const detach = initNewsSearch({ inputEl: input, onQueryChange: () => calls++ });

    input.dispatchEvent(new Event("input"));
    detach();
    input.dispatchEvent(new Event("input"));

    assert.strictEqual(calls, 1);
  });

  it("без inputEl или колбэка возвращает безопасную no-op отписку", () => {
    assert.strictEqual(typeof initNewsSearch({}).detachNewsSearch, "undefined");
    const noopDetach = initNewsSearch({ inputEl: new FakeSearchInput("") });
    assert.doesNotThrow(() => noopDetach());
    const noopDetach2 = initNewsSearch({ onQueryChange: () => {} });
    assert.doesNotThrow(() => noopDetach2());
  });
});
