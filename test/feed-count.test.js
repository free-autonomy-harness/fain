import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { formatNewsCount } from "../js/feed.js";

const ru = {
  newsCount: ["новость", "новости", "новостей"],
  newsCountTotal: "из %s"
};
const en = {
  newsCount: "news",
  newsCountTotal: "of %s"
};
const zh = {
  newsCount: "条新闻",
  newsCountTotal: "共 %s"
};

describe("formatNewsCount — счётчик показанных новостей", () => {
  it("ru: склонения 1 новость, 2 новости, 5 новостей, 11 новостей, 21 новость", () => {
    assert.strictEqual(formatNewsCount(1, 1, ru), "1 новость");
    assert.strictEqual(formatNewsCount(2, 2, ru), "2 новости");
    assert.strictEqual(formatNewsCount(5, 5, ru), "5 новостей");
    assert.strictEqual(formatNewsCount(11, 11, ru), "11 новостей");
    assert.strictEqual(formatNewsCount(21, 21, ru), "21 новость");
  });

  it("ru: с прочитанными в выборке — «N новостей из M»", () => {
    assert.strictEqual(formatNewsCount(12, 20, ru), "12 новостей из 20");
    assert.strictEqual(formatNewsCount(1, 5, ru), "1 новость из 5");
    assert.strictEqual(formatNewsCount(2, 20, ru), "2 новости из 20");
  });

  it("en: простая форма из словаря dict", () => {
    assert.strictEqual(formatNewsCount(1, 1, en), "1 news");
    assert.strictEqual(formatNewsCount(12, 20, en), "12 news of 20");
  });

  it("zh: простая форма из словаря dict", () => {
    assert.strictEqual(formatNewsCount(1, 1, zh), "1 条新闻");
    assert.strictEqual(formatNewsCount(12, 20, zh), "12 条新闻 共 20");
  });

  it("visible = 0 — пустая строка, счётчик скрыт", () => {
    assert.strictEqual(formatNewsCount(0, 5, ru), "");
    assert.strictEqual(formatNewsCount(0, 0, en), "");
    assert.strictEqual(formatNewsCount(0, 0, zh), "");
    assert.strictEqual(formatNewsCount(0, 100, ru), "");
  });
});
