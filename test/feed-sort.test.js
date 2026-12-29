import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import {
  sortItemsByDate,
  FEED_ORDER_NEW_FIRST,
  FEED_ORDER_OLD_FIRST
} from "../js/feed.js";

function item(id, publishedAt) {
  return {
    id,
    title: `News ${id}`,
    url: `https://example.com/${id}`,
    source: "Test Source",
    summary: `Summary ${id}`,
    publishedAt
  };
}

const fresh = item("fresh", "2026-12-29T12:00:00Z");
const older = item("older", "2026-12-28T12:00:00Z");
const oldest = item("oldest", "2026-12-27T12:00:00Z");
const emptyDate = item("empty", "");
const brokenDate = item("broken", "not-a-date");
const nullDate = item("null", null);
const undefinedDate = item("undefined", undefined);

describe("sortItemsByDate — порядок новостей внутри групп времени", () => {
  it("по умолчанию сортирует сначала новые (по убыванию publishedAt)", () => {
    const items = [older, fresh, oldest];
    const sorted = sortItemsByDate(items);

    assert.deepStrictEqual(sorted.map(i => i.id), ["fresh", "older", "oldest"]);
  });

  it("при «сначала старые» сортирует по возрастанию publishedAt", () => {
    const items = [fresh, oldest, older];
    const sorted = sortItemsByDate(items, FEED_ORDER_OLD_FIRST);

    assert.deepStrictEqual(sorted.map(i => i.id), ["oldest", "older", "fresh"]);
  });

  it("пустые и битые даты уходят в конец при «сначала новые»", () => {
    const items = [fresh, brokenDate, older, emptyDate, nullDate];
    const sorted = sortItemsByDate(items);

    assert.deepStrictEqual(
      sorted.slice(0, 2).map(i => i.id),
      ["fresh", "older"]
    );
    assert.deepStrictEqual(
      sorted.slice(2).map(i => i.id),
      ["broken", "empty", "null"]
    );
  });

  it("пустые и битые даты уходят в конец при «сначала старые»", () => {
    const items = [fresh, emptyDate, older, brokenDate, undefinedDate];
    const sorted = sortItemsByDate(items, FEED_ORDER_OLD_FIRST);

    assert.deepStrictEqual(
      sorted.slice(0, 2).map(i => i.id),
      ["older", "fresh"]
    );
    assert.deepStrictEqual(
      sorted.slice(2).map(i => i.id),
      ["empty", "broken", "undefined"]
    );
  });

  it("не меняет входной массив", () => {
    const items = [older, fresh, oldest, emptyDate];
    const before = items.map(i => ({ ...i }));
    sortItemsByDate(items, FEED_ORDER_OLD_FIRST);
    sortItemsByDate(items);

    assert.deepStrictEqual(items, before);
  });

  it("пустой массив возвращает пустой массив", () => {
    assert.deepStrictEqual(sortItemsByDate([]), []);
    assert.deepStrictEqual(sortItemsByDate([], FEED_ORDER_OLD_FIRST), []);
  });

  it("один элемент без изменений", () => {
    assert.deepStrictEqual(sortItemsByDate([fresh]), [fresh]);
  });

  it("сохраняет порядок вхождения для одинаковых дат (стабильная сортировка)", () => {
    const items = [
      item("a", "2026-12-29T12:00:00Z"),
      item("b", "2026-12-29T12:00:00Z"),
      item("c", "2026-12-29T12:00:00Z")
    ];
    const sorted = sortItemsByDate(items);

    assert.deepStrictEqual(sorted.map(i => i.id), ["a", "b", "c"]);
  });

  it("экспортирует константы порядков", () => {
    assert.strictEqual(FEED_ORDER_NEW_FIRST, "newFirst");
    assert.strictEqual(FEED_ORDER_OLD_FIRST, "oldFirst");
  });
});
