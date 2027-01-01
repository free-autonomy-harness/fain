import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { formatNewsCount, plural } from "../js/feed.js";

function makeRuDict(overrides = {}) {
  return {
    locale: "ru-RU",
    newsCount: {
      forms: ["новость", "новости", "новостей"],
      ...overrides
    }
  };
}

function makeEnDict(overrides = {}) {
  return {
    locale: "en-US",
    newsCount: {
      singular: "news item",
      plural: "news items",
      ...overrides
    }
  };
}

function makeZhDict(overrides = {}) {
  return {
    locale: "zh-CN",
    newsCount: {
      unit: "条资讯",
      ...overrides
    }
  };
}

describe("formatNewsCount — форматирование счётчика новостей", () => {
  describe("ru-RU — русские склонения", () => {
    const dict = makeRuDict();

    it("visible=0 -> пустая строка (счётчик скрыт)", () => {
      assert.strictEqual(formatNewsCount(0, 0, dict), "");
      assert.strictEqual(formatNewsCount(0, 10, dict), "");
    });

    it("1 -> '1 новость'", () => {
      assert.strictEqual(formatNewsCount(1, 1, dict), "1 новость");
    });

    it("2 -> '2 новости'", () => {
      assert.strictEqual(formatNewsCount(2, 2, dict), "2 новости");
    });

    it("5 -> '5 новостей'", () => {
      assert.strictEqual(formatNewsCount(5, 5, dict), "5 новостей");
    });

    it("11 -> '11 новостей' (исключение)", () => {
      assert.strictEqual(formatNewsCount(11, 11, dict), "11 новостей");
    });

    it("21 -> '21 новость'", () => {
      assert.strictEqual(formatNewsCount(21, 21, dict), "21 новость");
    });

    it("12 -> '12 новостей' (исключение)", () => {
      assert.strictEqual(formatNewsCount(12, 12, dict), "12 новостей");
    });

    it("видимых меньше всего -> 'X из Y'", () => {
      assert.strictEqual(formatNewsCount(12, 20, dict), "12 новостей из 20");
      assert.strictEqual(formatNewsCount(1, 5, dict), "1 новость из 5");
      assert.strictEqual(formatNewsCount(2, 10, dict), "2 новости из 10");
    });

    it("кастомные формы из dict.newsCount.forms", () => {
      const customDict = makeRuDict({ forms: ["шт.", "шт.", "шт."] });
      assert.strictEqual(formatNewsCount(1, 1, customDict), "1 шт.");
      assert.strictEqual(formatNewsCount(2, 2, customDict), "2 шт.");
      assert.strictEqual(formatNewsCount(5, 5, customDict), "5 шт.");
    });
  });

  describe("en-US — английский (простые формы)", () => {
    const dict = makeEnDict();

    it("visible=0 -> пустая строка", () => {
      assert.strictEqual(formatNewsCount(0, 0, dict), "");
      assert.strictEqual(formatNewsCount(0, 10, dict), "");
    });

    it("1 -> '1 news item'", () => {
      assert.strictEqual(formatNewsCount(1, 1, dict), "1 news item");
    });

    it("2 -> '2 news items'", () => {
      assert.strictEqual(formatNewsCount(2, 2, dict), "2 news items");
    });

    it("5 -> '5 news items'", () => {
      assert.strictEqual(formatNewsCount(5, 5, dict), "5 news items");
    });

    it("видимых меньше всего -> 'X of Y'", () => {
      assert.strictEqual(formatNewsCount(12, 20, dict), "12 news items of 20");
      assert.strictEqual(formatNewsCount(1, 5, dict), "1 news item of 5");
    });

    it("кастомные формы из dict.newsCount", () => {
      const customDict = makeEnDict({ singular: "article", plural: "articles" });
      assert.strictEqual(formatNewsCount(1, 1, customDict), "1 article");
      assert.strictEqual(formatNewsCount(2, 2, customDict), "2 articles");
    });
  });

  describe("zh-CN — китайский (простая форма с единицей)", () => {
    const dict = makeZhDict();

    it("visible=0 -> пустая строка", () => {
      assert.strictEqual(formatNewsCount(0, 0, dict), "");
      assert.strictEqual(formatNewsCount(0, 10, dict), "");
    });

    it("1 -> '1条资讯'", () => {
      assert.strictEqual(formatNewsCount(1, 1, dict), "1条资讯");
    });

    it("2 -> '2条资讯'", () => {
      assert.strictEqual(formatNewsCount(2, 2, dict), "2条资讯");
    });

    it("5 -> '5条资讯'", () => {
      assert.strictEqual(formatNewsCount(5, 5, dict), "5条资讯");
    });

    it("видимых меньше всего -> 'X / Y'", () => {
      assert.strictEqual(formatNewsCount(12, 20, dict), "12条资讯 / 20");
      assert.strictEqual(formatNewsCount(1, 5, dict), "1条资讯 / 5");
    });

    it("кастомная единица из dict.newsCount.unit", () => {
      const customDict = makeZhDict({ unit: "条" });
      assert.strictEqual(formatNewsCount(1, 1, customDict), "1条");
      assert.strictEqual(formatNewsCount(5, 5, customDict), "5条");
    });
  });

  describe("фолбэк для неизвестных локалей", () => {
    it("возвращает строку числа", () => {
      const dict = { locale: "fr-FR" };
      assert.strictEqual(formatNewsCount(5, 10, dict), "5");
    });
  });

  describe("edge cases", () => {
    it("null/undefined dict -> фолбэк на ru-RU", () => {
      assert.strictEqual(formatNewsCount(1, 1, null), "1 новость");
      assert.strictEqual(formatNewsCount(2, 2, undefined), "2 новости");
      assert.strictEqual(formatNewsCount(5, 5, {}), "5 новостей");
    });

    it("total < visible не показывает 'из total' (показывает только visible)", () => {
      const dict = makeRuDict();
      assert.strictEqual(formatNewsCount(10, 5, dict), "10 новостей");
    });
  });
});