// Unit-тесты чистой сортировки новостей по дате внутри одной временной группы.
// Запуск: node --test test/ (npm test)
import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import {
  sortItemsByDate,
  SORT_ORDER_NEW,
  SORT_ORDER_OLD
} from "../js/feed.js";

const item = (id, publishedAt) => ({ id, title: `News ${id}`, publishedAt });

const base = [
  item("a", "2026-12-29T10:00:00Z"),
  item("b", "2026-12-28T09:00:00Z"),
  item("c", "2026-12-29T12:00:00Z")
];

describe("sortItemsByDate", () => {
  it("по умолчанию — сначала новые (по убыванию publishedAt)", () => {
    const result = sortItemsByDate(base);
    assert.deepStrictEqual(result.map(i => i.id), ["c", "a", "b"]);
  });

  it("явно переданный «сначала новые» совпадает с default", () => {
    assert.deepStrictEqual(
      sortItemsByDate(base, SORT_ORDER_NEW).map(i => i.id),
      sortItemsByDate(base).map(i => i.id)
    );
  });

  it("«сначала старые» — по возрастанию publishedAt", () => {
    const result = sortItemsByDate(base, SORT_ORDER_OLD);
    assert.deepStrictEqual(result.map(i => i.id), ["b", "a", "c"]);
  });

  it("пустые и битые publishedAt уходят в конец в обоих порядках", () => {
    const items = [
      item("ok", "2026-12-29T10:00:00Z"),
      item("empty", ""),
      item("bad", "not-a-date"),
      item("missing"),
      item("older", "2026-12-28T09:00:00Z")
    ];

    const desc = sortItemsByDate(items, SORT_ORDER_NEW).map(i => i.id);
    const asc = sortItemsByDate(items, SORT_ORDER_OLD).map(i => i.id);

    assert.deepStrictEqual(desc, ["ok", "older", "empty", "bad", "missing"]);
    assert.deepStrictEqual(asc, ["older", "ok", "empty", "bad", "missing"]);
    assert.deepStrictEqual(desc.slice(-3), ["empty", "bad", "missing"]);
    assert.deepStrictEqual(asc.slice(-3), ["empty", "bad", "missing"]);
  });

  it("одинаковые даты сохраняют относительный порядок из входного массива", () => {
    const items = [
      item("a", "2026-12-29T10:00:00Z"),
      item("b", "2026-12-29T10:00:00Z")
    ];
    assert.deepStrictEqual(
      sortItemsByDate(items, SORT_ORDER_NEW).map(i => i.id),
      ["a", "b"]
    );
    assert.deepStrictEqual(
      sortItemsByDate(items, SORT_ORDER_OLD).map(i => i.id),
      ["a", "b"]
    );
  });

  it("не мутирует входной массив при переключении порядков", () => {
    const snapshot = base.map(i => ({ ...i }));
    sortItemsByDate(base, SORT_ORDER_NEW);
    sortItemsByDate(base, SORT_ORDER_OLD);
    sortItemsByDate(base, "unknown");
    assert.deepStrictEqual(base, snapshot);
    assert.strictEqual(base.length, 3);
  });

  it("пустой массив возвращает пустой массив", () => {
    assert.deepStrictEqual(sortItemsByDate([], SORT_ORDER_NEW), []);
    assert.deepStrictEqual(sortItemsByDate([], SORT_ORDER_OLD), []);
  });
});
