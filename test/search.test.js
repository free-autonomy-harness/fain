import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { filterNewsItems, I18N } from "../js/data.js";

const ITEMS = [
  {
    id: "fain_a1",
    title: "OpenAI releases GPT-5",
    summary: "Новый релиз модели от OpenAI"
  },
  {
    id: "fain_b2",
    title: "Gemini обновление",
    summary: "Google updated the Gemini model"
  },
  {
    id: "fain_c3",
    title: "Local LLM guide",
    summary: "Как запускать модели локально"
  },
  {
    id: "fain_d4",
    title: "Слияние роботов и животных",
    summary: "Research on robot animals"
  }
];

describe("filterNewsItems — поиск по заголовку", () => {
  it("находит по подстроке заголовка без учёта регистра", () => {
    const mixed = filterNewsItems(ITEMS, "oPeNaI");
    assert.deepStrictEqual(mapped(mixed), ["fain_a1"]);

    const upper = filterNewsItems(ITEMS, "GPT-5");
    assert.deepStrictEqual(mapped(upper), ["fain_a1"]);

    // Кириллица в заголовке
    assert.deepStrictEqual(mapped(filterNewsItems(ITEMS, "СЛИЯНИЕ")), ["fain_d4"]);
  });
});

describe("filterNewsItems — поиск по описанию", () => {
  it("находит по подстроке summary, даже если в заголовке её нет", () => {
    assert.deepStrictEqual(mapped(filterNewsItems(ITEMS, "локально")), ["fain_c3"]);
    assert.deepStrictEqual(mapped(filterNewsItems(ITEMS, "GOOGLE UPDATED")), ["fain_b2"]);
  });
});

describe("filterNewsItems — исключение без совпадений", () => {
  it("убирает несовпавшие item, сохраняя порядок совпавших", () => {
    const matches = filterNewsItems(ITEMS, "МОДЕЛ");
    assert.deepStrictEqual(mapped(matches), ["fain_a1", "fain_c3"]);
    assert.ok(!matches.some(item => item.id === "fain_b2"));
    assert.ok(!matches.some(item => item.id === "fain_d4"));
  });
});

describe("filterNewsItems — нет совпадений", () => {
  it("возвращает пустой массив для бессмысленного запроса", () => {
    assert.deepStrictEqual(filterNewsItems(ITEMS, "quantum-teleport-xyz"), []);
    assert.deepStrictEqual(filterNewsItems([], "любой"), []);
  });

  it("сообщение о пустом результате — ровно «Ничего не найдено»", () => {
    assert.strictEqual(I18N.ru.noResults, "Ничего не найдено");
  });

  it("у всех локалей есть строки поиска", () => {
    assert.strictEqual(I18N.ru.searchPlaceholder, "Поиск по новостям…");
    for (const lang of ["ru", "en", "zh"]) {
      assert.strictEqual(typeof I18N[lang].searchPlaceholder, "string");
      assert.ok(I18N[lang].searchPlaceholder.length > 0);
      assert.strictEqual(typeof I18N[lang].noResults, "string");
      assert.ok(I18N[lang].noResults.length > 0);
    }
  });
});

describe("filterNewsItems — очистка запроса", () => {
  it("пустой запрос возвращает все исходные item", () => {
    const cleared = filterNewsItems(ITEMS, "");
    assert.deepStrictEqual(cleared, ITEMS);
    // Лента возвращается без копий и перестановок
    assert.strictEqual(cleared, ITEMS);
  });

  it("запрос из одних пробелов тоже сбрасывает поиск", () => {
    assert.deepStrictEqual(filterNewsItems(ITEMS, "   "), ITEMS);
  });
});

describe("filterNewsItems — живой ввод и мусорные данные", () => {
  it("обрезает пробелы по краям запроса при поиске", () => {
    assert.deepStrictEqual(mapped(filterNewsItems(ITEMS, "  gpt  ")), ["fain_a1"]);
  });

  it("не падает на нестроках и неполных item", () => {
    assert.deepStrictEqual(filterNewsItems(null, "gpt"), []);
    assert.deepStrictEqual(filterNewsItems(undefined, "gpt"), []);
    assert.deepStrictEqual(filterNewsItems(ITEMS, null), ITEMS);
    assert.deepStrictEqual(filterNewsItems(ITEMS, 42), ITEMS);
    const partial = [{ id: "fain_x", title: "Only title" }, { summary: "only summary" }, {}];
    assert.deepStrictEqual(filterNewsItems(partial, "only title"), [partial[0]]);
    assert.deepStrictEqual(filterNewsItems(partial, "ONLY SUMMARY"), [partial[1]]);
  });
});

function mapped(items) {
  return items.map(item => item.id);
}
