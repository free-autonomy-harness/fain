import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { sortItemsByDate } from "../js/feed.js";

describe("sortItemsByDate — сортировка элементов внутри группы по дате", () => {
  const baseTime = new Date("2026-12-31T12:00:00.000Z").getTime();

  function makeItem(id, hoursOffset, publishedAt = null) {
    return {
      id,
      publishedAt: publishedAt ?? new Date(baseTime + hoursOffset * 3600000).toISOString(),
      title: `Item ${id}`,
      url: `https://example.com/${id}`,
      source: "Test",
      summary: "Summary"
    };
  }

  it("возвращает новый массив, не мутирует исходный", () => {
    const items = [makeItem("a", -2), makeItem("b", -1), makeItem("c", 0)];
    const originalOrder = [...items];
    const result = sortItemsByDate(items, "newest");
    assert.notStrictEqual(result, items);
    assert.deepStrictEqual(items, originalOrder);
  });

  it("порядок 'newest' — по убыванию publishedAt (свежие первые)", () => {
    const items = [makeItem("old", -5), makeItem("mid", -2), makeItem("new", -1)];
    const result = sortItemsByDate(items, "newest");
    assert.deepStrictEqual(result.map(i => i.id), ["new", "mid", "old"]);
  });

  it("порядок 'oldest' — по возрастанию publishedAt (старые первые)", () => {
    const items = [makeItem("old", -5), makeItem("mid", -2), makeItem("new", -1)];
    const result = sortItemsByDate(items, "oldest");
    assert.deepStrictEqual(result.map(i => i.id), ["old", "mid", "new"]);
  });

  it("пустые/невалидные publishedAt уходят в конец при 'newest'", () => {
    const items = [
      makeItem("valid-new", -1),
      { ...makeItem("invalid-empty", 0), publishedAt: "" },
      makeItem("valid-old", -3),
      { ...makeItem("invalid-null", 0), publishedAt: null },
      { ...makeItem("invalid-bad", 0), publishedAt: "not-a-date" },
      { ...makeItem("invalid-undefined", 0) }
    ];
    const result = sortItemsByDate(items, "newest");
    const validIds = result.filter(i => i.id.startsWith("valid")).map(i => i.id);
    const invalidIds = result.filter(i => i.id.startsWith("invalid")).map(i => i.id);
    assert.deepStrictEqual(validIds, ["valid-new", "valid-old"]);
    assert.strictEqual(result.length, 6);
    assert.ok(result.indexOf(items.find(i => i.id === "invalid-empty")) > result.indexOf(items.find(i => i.id === "valid-old")));
  });

  it("пустые/невалидные publishedAt уходят в конец при 'oldest'", () => {
    const items = [
      makeItem("valid-new", -1),
      { ...makeItem("invalid-empty", 0), publishedAt: "" },
      makeItem("valid-old", -3),
      { ...makeItem("invalid-null", 0), publishedAt: null },
      { ...makeItem("invalid-bad", 0), publishedAt: "not-a-date" },
      { ...makeItem("invalid-undefined", 0) }
    ];
    const result = sortItemsByDate(items, "oldest");
    const validIds = result.filter(i => i.id.startsWith("valid")).map(i => i.id);
    const invalidIds = result.filter(i => i.id.startsWith("invalid")).map(i => i.id);
    assert.deepStrictEqual(validIds, ["valid-old", "valid-new"]);
    assert.strictEqual(result.length, 6);
    assert.ok(result.indexOf(items.find(i => i.id === "invalid-empty")) > result.indexOf(items.find(i => i.id === "valid-new")));
  });

  it("пустой массив возвращает пустой массив", () => {
    assert.deepStrictEqual(sortItemsByDate([], "newest"), []);
    assert.deepStrictEqual(sortItemsByDate([], "oldest"), []);
  });

  it("один элемент возвращается как есть", () => {
    const items = [makeItem("single", 0)];
    assert.deepStrictEqual(sortItemsByDate(items, "newest"), items);
    assert.deepStrictEqual(sortItemsByDate(items, "oldest"), items);
  });

  it("неизвестный order фолбэчит на 'newest'", () => {
    const items = [makeItem("a", -2), makeItem("b", -1)];
    const result = sortItemsByDate(items, "unknown");
    assert.deepStrictEqual(result.map(i => i.id), ["b", "a"]);
  });
});