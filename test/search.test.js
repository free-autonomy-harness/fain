import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { filterNewsItems, I18N } from "../js/data.js";

const items = [
  {
    id: "n1",
    title: "Gemini Embedding 2: новый релиз",
    summary: "Google обновила модель эмбеддингов",
    publishedAt: "2026-12-12T10:00:00.000Z"
  },
  {
    id: "n2",
    title: "OpenAI показала агентов",
    summary: "Model runs Gemini internally for tests",
    publishedAt: "2026-12-11T10:00:00.000Z"
  },
  {
    id: "n3",
    title: "Исследование: нейросети и reasoning",
    summary: "Обзор свежих статей о planning в LLM",
    publishedAt: "2026-12-10T10:00:00.000Z"
  }
];

describe("filterNewsItems — регистронезависимый поиск", () => {
  it("запрос в другом регистре находит заголовок", () => {
    const result = filterNewsItems(items, "gemini");
    assert.deepStrictEqual(result.map(i => i.id), ["n1", "n2"]);
  });

  it("находит по подстроке только в описании", () => {
    const result = filterNewsItems(items, "эмбеддингов");
    assert.deepStrictEqual(result.map(i => i.id), ["n1"]);
  });

  it("частичное слово и смешанный регистр («НЕЙРосеТ»)", () => {
    const result = filterNewsItems(items, "НЕЙРосеТ");
    assert.deepStrictEqual(result.map(i => i.id), ["n3"]);
  });

  it("несовпавшие элементы исключаются", () => {
    const result = filterNewsItems(items, "quantum computing");
    assert.deepStrictEqual(result, []);
  });

  it("исходный массив не мутируется, порядок совпавших сохраняется", () => {
    const copy = [...items];
    const result = filterNewsItems(items, "e");
    assert.deepStrictEqual(items, copy);
    assert.ok(result.length >= 2);
    const ids = result.map(i => i.id);
    const expected = items.filter(i => i.title.toLowerCase().includes("e") || i.summary.toLowerCase().includes("e")).map(i => i.id);
    assert.deepStrictEqual(ids, expected);
  });
});

describe("filterNewsItems — пустой и мусорный ввод", () => {
  it("пустой запрос возвращает ленту без изменений (тот же массив)", () => {
    assert.strictEqual(filterNewsItems(items, ""), items);
    assert.strictEqual(filterNewsItems(items, null), items);
    assert.strictEqual(filterNewsItems(items, undefined), items);
  });

  it("запрос из одних пробелов обрезается и не трогает ленту", () => {
    assert.strictEqual(filterNewsItems(items, "   \t\n "), items);
  });

  it("не-массив возвращает пустой массив", () => {
    assert.deepStrictEqual(filterNewsItems(null, "gemini"), []);
    assert.deepStrictEqual(filterNewsItems(undefined, ""), []);
    assert.deepStrictEqual(filterNewsItems("abc", "a"), []);
  });

  it("мусорные элементы и поля не ломают фильтрацию", () => {
    const messy = [
      null,
      { title: 42, summary: null },
      { title: "Gemini 3", summary: "новость" },
      { id: "n9", title: "Plain title", summary: "упоминание gemini в описании" }
    ];
    const result = filterNewsItems(messy, "gemini");
    assert.deepStrictEqual(result.map(i => i.title), ["Gemini 3", "Plain title"]);
    assert.deepStrictEqual(filterNewsItems(messy, ""), messy);
  });
});

describe("i18n — строки поиска в ru/en/zh", () => {
  it("searchPlaceholder и noResults определены во всех языках", () => {
    for (const lang of ["ru", "en", "zh"]) {
      const dict = I18N[lang];
      assert.equal(typeof dict.searchPlaceholder, "string");
      assert.ok(dict.searchPlaceholder.length > 0, `${lang}: searchPlaceholder пуст`);
      assert.equal(typeof dict.noResults, "string");
      assert.ok(dict.noResults.length > 0, `${lang}: noResults пуст`);
    }
  });

  it("русская локаль содержит точные строки задачи", () => {
    assert.equal(I18N.ru.searchPlaceholder, "Поиск по новостям…");
    assert.equal(I18N.ru.noResults, "Ничего не найдено");
  });
});
