import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import {
  parseFeedXml,
  buildItem,
  normalizeUrl,
  generateId,
  stripPublisherSuffix,
  tokenizeTitle,
  isSimilarTitle,
  isSummaryCloseToTitle,
  prepareText,
  isValidIsoDate,
  isValidNewsItem,
  mergeNewsItems,
  computeSources
} from "../scripts/update_news.mjs";

// Время прогона — дата замера из ишью.
const NOW = new Date("2026-12-16T12:00:00Z").getTime();

function item(overrides = {}) {
  return {
    id: generateId("https://example.com/item"),
    title: "Google Gemini Decision 2 launch details",
    url: "https://example.com/item",
    source: "A",
    summary: "old story about models",
    publishedAt: new Date("2026-12-16T00:00:00Z").toISOString(),
    ...overrides
  };
}

describe("Этап A — метрика похожести (из worker.js)", () => {
  it("stripPublisherSuffix убирает суффикс издателя у заголовка и сводки", () => {
    assert.strictEqual(
      stripPublisherSuffix("Google Sets Gemini Decision 2 Migration and Data Limits - Limapagi"),
      "Google Sets Gemini Decision 2 Migration and Data Limits"
    );
    assert.strictEqual(stripPublisherSuffix("Google Launches Gemini Decision 2 — cwibc.co.id"), "Google Launches Gemini Decision 2");
    assert.strictEqual(stripPublisherSuffix("Google Launches Gemini Decision 2 – TechCrunch"), "Google Launches Gemini Decision 2");
    assert.strictEqual(stripPublisherSuffix("No suffix here"), "No suffix here");
    // тире без пробела/хвоста после него — не суффикс
    assert.strictEqual(stripPublisherSuffix("Title-"), "Title-");
  });

  it("tokenizeTitle: &nbsp; → пробел, регистр, стоп-слова, длина > 2", () => {
    assert.deepEqual(
      tokenizeTitle("Google Gemini Decision 2 launches - Newsweek"),
      ["google", "gemini", "decision"]
    );
    assert.deepEqual(tokenizeTitle("AI News&nbsp;&nbsp;Publisher"), ["news", "publisher"]);
    assert.deepEqual(tokenizeTitle("The new AI model"), ["model"]);
    assert.deepEqual(tokenizeTitle(""), []);
  });

  it("isSimilarTitle: одинаковые заголовки похожи, меньше 3 токенов — нет, граница 0.5", () => {
    assert.ok(isSimilarTitle("Google Gemini Decision 2 launch details", "Google Gemini Decision 2 launch details"));
    assert.ok(isSimilarTitle("Google Gemini Decision 2 launch details - Newsweek", "Google Gemini Decision 2 launch details - The Verge"));
    assert.ok(!isSimilarTitle("AI News", "AI News Publisher")); // меньше 3 токенов у заголовка
    assert.ok(isSimilarTitle("alpha beta gamma delta", "alpha beta epsilon zeta")); // 2/4 = 0.5
    assert.ok(!isSimilarTitle("alpha beta gamma delta", "alpha epsilon zeta eta")); // 1/4 = 0.25
  });

  it("isSummaryCloseToTitle: равенство после нормализации и radar-паттерн title&nbsp;&nbsp;издатель", () => {
    assert.ok(isSummaryCloseToTitle("Google Gemini Decision 2 launch details", "Google Gemini Decision 2 launch details"));
    assert.ok(
      isSummaryCloseToTitle("Google Gemini Decision 2 launch details", "Google Gemini Decision 2 launch details&nbsp;&nbsp;Newsweek")
    );
    assert.ok(!isSummaryCloseToTitle("Google Gemini Decision 2 launch details", "Unrelated story about something completely different"));
    // одинаковые после нормализации — близки (даже если токенов < 3)
    assert.ok(isSummaryCloseToTitle("Short title", "Short title"));
  });
});

describe("Этап A — очистка перед записью и валидация", () => {
  it("prepareText убирает суффикс и декодирует &nbsp;", () => {
    assert.strictEqual(
      prepareText("Google Sets Gemini Decision 2 Migration and Data Limits - Limapagi"),
      "Google Sets Gemini Decision 2 Migration and Data Limits"
    );
    assert.strictEqual(
      prepareText("Google Sets Gemini Decision 2 Migration and Data Limits&nbsp;&nbsp; Limapagi"),
      "Google Sets Gemini Decision 2 Migration and Data Limits Limapagi"
    );
    assert.strictEqual(prepareText(" 多 пробелов   здесь "), "多 пробелов здесь");
  });

  it("buildItem чистит title/summary и не подменяет будущую дату now", () => {
    const raw = {
      url: "https://news.google.com/rss/articles/1",
      rawTitle: "Google Sets Gemini Decision 2 Migration and Data Limits - Limapagi",
      rawSnippet: "Google Sets Gemini Decision 2 Migration and Data Limits&nbsp;&nbsp; Limapagi",
      publishedAt: new Date(NOW + 2 * 60 * 60 * 1000).toISOString() // +2ч — больше now+1ч
    };
    const built = buildItem(raw, "Radar");
    assert.strictEqual(built.title, "Google Sets Gemini Decision 2 Migration and Data Limits");
    assert.strictEqual(built.summary, "Google Sets Gemini Decision 2 Migration and Data Limits Limapagi");
    assert.ok(!isValidNewsItem(built, NOW)); // будущее — отбрасывается валидацией, дата не now
  });

  it("isValidNewsItem отбрасывает пустой summary, невалидный URL, старые и будущие даты", () => {
    const base = {
      id: generateId("https://example.com/1"),
      title: "Google Gemini Decision 2 launch details",
      url: "https://example.com/1",
      source: "A",
      summary: "some summary text here",
      publishedAt: new Date("2026-12-16T00:00:00Z").toISOString()
    };
    assert.ok(isValidNewsItem(base, NOW));
    assert.ok(!isValidNewsItem({ ...base, summary: "" }, NOW));
    assert.ok(!isValidNewsItem({ ...base, url: "ftp://example.com/x" }, NOW));
    assert.ok(!isValidNewsItem({ ...base, url: "not-a-url" }, NOW));
    assert.ok(!isValidNewsItem({ ...base, publishedAt: new Date(NOW + 2 * 60 * 60 * 1000).toISOString() }, NOW));
    assert.ok(!isValidNewsItem({ ...base, publishedAt: new Date(NOW - 31 * 24 * 60 * 60 * 1000).toISOString() }, NOW));
    assert.ok(!isValidNewsItem({ ...base, id: "" }, NOW));
    assert.ok(!isValidNewsItem({ ...base, id: "fain_otherhash" }, NOW)); // id не от normalized URL
    // Календарно невозможные даты не проходят даже при успешном Date.parse.
    assert.ok(!isValidIsoDate("2026-02-30T00:00:00Z"));
    assert.ok(!isValidIsoDate("2026-13-01T00:00:00Z"));
    assert.ok(!isValidIsoDate("2026-12-16T24:00:00Z"));
    assert.ok(!isValidNewsItem({ ...base, publishedAt: "2026-02-30T00:00:00Z" }, NOW));
    // Строка только из HTML-сущности не является непустым summary/title.
    assert.ok(!isValidNewsItem({ ...base, summary: "&nbsp;" }, NOW));
    assert.ok(!isValidNewsItem({ ...base, title: "&nbsp;" }, NOW));
  });

  it("buildItem без publishedAt не выдумывает now — валидация такой item отбросит", () => {
    const built = buildItem({ url: "https://example.com/no-date", rawTitle: "Some title here", rawSnippet: "some summary text here" }, "S");
    assert.strictEqual(built.publishedAt, "");
    assert.ok(!isValidNewsItem(built, NOW));
    // невалидная строка даты — тоже пустая строка, не now
    const bad = buildItem({ url: "https://example.com/bad-date", rawTitle: "Some title here", rawSnippet: "some summary text here", publishedAt: "not-a-date" }, "S");
    assert.strictEqual(bad.publishedAt, "");
  });

  it("parseFeedXml не clamp'ит будущую дату", () => {
    const future = new Date(NOW + 2 * 60 * 60 * 1000).toISOString();
    const xml = `<rss version="2.0"><channel><item><title>Future</title><link>https://example.com/future</link><pubDate>${new Date(future).toUTCString()}</pubDate><description>some summary text here</description></item></channel></rss>`;
    const items = parseFeedXml(xml, "S", NOW);
    assert.strictEqual(items.length, 1);
    assert.strictEqual(items[0].publishedAt, new Date(future).toISOString()); // не now
  });
});

describe("Этап A — дедуп и запрет summary≈title в mergeNewsItems", () => {
  it("три синдицированных заголовка одного сюжета с разными суффиксами издателя → ровно 1 item", () => {
    const incoming = [
      item({ id: generateId("https://example.com/a"), url: "https://example.com/a", title: "Google Gemini Decision 2 launch details - Newsweek", publishedAt: new Date("2026-12-16T09:00:00Z").toISOString() }),
      item({ id: generateId("https://example.com/b"), url: "https://example.com/b", title: "Google Gemini Decision 2 launch details - The Verge", publishedAt: new Date("2026-12-16T09:05:00Z").toISOString() }),
      item({ id: generateId("https://example.com/c"), url: "https://example.com/c", title: "Google Gemini Decision 2 launch details - TechCrunch", publishedAt: new Date("2026-12-16T09:10:00Z").toISOString() })
    ];
    const { items, stats } = mergeNewsItems([], incoming, NOW);
    assert.strictEqual(items.length, 1);
    assert.strictEqual(items[0].title, "Google Gemini Decision 2 launch details"); // суффикс срезан
    assert.strictEqual(stats.droppedTitleDup, 2);
  });

  it("radar vs прямой источник, один title → ровно 1 item (сохранённый выигрывает)", () => {
    const existing = item({ id: generateId("https://example.com/direct"), url: "https://example.com/direct", publishedAt: new Date("2026-12-16T08:00:00Z").toISOString() });
    const incoming = [
      item({ id: generateId("https://news.google.com/rss/articles/1"), url: "https://news.google.com/rss/articles/1", source: "Radar", title: "Google Gemini Decision 2 launch details - Newsweek", publishedAt: new Date("2026-12-16T09:00:00Z").toISOString() })
    ];
    const { items, stats } = mergeNewsItems([existing], incoming, NOW);
    assert.strictEqual(items.length, 1);
    assert.strictEqual(items[0].url, "https://example.com/direct");
    assert.strictEqual(stats.droppedTitleDup, 1);
  });

  it("хранимый item с summary_ru ≈ title_ru отбрасывается при слиянии", () => {
    const existing = item({
      id: generateId("https://example.com/ru-pair"),
      url: "https://example.com/ru-pair",
      title: "Google Gemini Decision 2 launch details",
      title_ru: "Google Gemini решение 2 детали запуска",
      summary: "some summary text here",
      summary_ru: "Google Gemini решение 2 детали запуска"
    });
    const { items, stats } = mergeNewsItems([existing], [], NOW);
    assert.strictEqual(items.length, 0);
    assert.strictEqual(stats.droppedSummaryEqTitle, 1);
  });

  it("summary = title с разделителем &nbsp;&nbsp; → item отсутствует в выводе", () => {
    const incoming = [
      item({ id: generateId("https://example.com/d1"), url: "https://example.com/d1", summary: "Google Gemini Decision 2 launch details&nbsp;&nbsp;Newsweek", publishedAt: new Date("2026-12-16T09:00:00Z").toISOString() })
    ];
    const { items, stats } = mergeNewsItems([], incoming, NOW);
    assert.strictEqual(items.length, 0);
    assert.strictEqual(stats.droppedSummaryEqTitle, 1);
  });

  it("будущее publishedAt (> now+1ч) → item отброшен, дата не подменяется now", () => {
    const incoming = [
      item({ id: generateId("https://example.com/fut"), url: "https://example.com/fut", publishedAt: new Date(NOW + 2 * 60 * 60 * 1000).toISOString() })
    ];
    const { items, stats } = mergeNewsItems([], incoming, NOW);
    assert.strictEqual(items.length, 0);
    assert.strictEqual(stats.droppedInvalid, 1);
  });

  it("старше 30 дней, пустой summary, невалидный URL → отброшены", () => {
    const base = { id: generateId("https://example.com/ok"), url: "https://example.com/ok", publishedAt: new Date("2026-12-16T00:00:00Z").toISOString() };
    const incoming = [
      item({ ...base, id: generateId("https://example.com/old"), url: "https://example.com/old", publishedAt: new Date(NOW - 31 * 24 * 60 * 60 * 1000).toISOString() }),
      item({ ...base, id: generateId("https://example.com/no-summary"), url: "https://example.com/no-summary", summary: "" }),
      item({ ...base, id: generateId("https://example.com/bad-url"), url: "ftp://example.com/x" })
    ];
    const { items, stats } = mergeNewsItems([], incoming, NOW);
    assert.strictEqual(items.length, 0);
    assert.strictEqual(stats.droppedInvalid, 3);
  });

  it("55 валидных item → ровно 50, даты по убыванию, sources пересчитаны", () => {
    const existing = Array.from({ length: 55 }, (_, index) => ({
      id: generateId(`https://example.com/slot/${index}`),
      title: `models news word${index} extra${index} more${index}`,
      url: `https://example.com/slot/${index}`,
      source: index % 3 === 0 ? "OpenAI" : index % 3 === 1 ? "Google AI" : "9to5Google",
      summary: "some summary text here",
      publishedAt: new Date(NOW - index * 60 * 60 * 1000).toISOString()
    }));
    const { items, stats } = mergeNewsItems(existing, [], NOW);
    assert.strictEqual(items.length, 50);
    // stats.kept — принятые кандидаты до лимита 50; в stdout kept = записанные item
    assert.strictEqual(stats.kept, 55);
    for (let i = 1; i < items.length; i++) {
      assert.ok(new Date(items[i - 1].publishedAt).getTime() >= new Date(items[i].publishedAt).getTime());
    }
    // sources — тот же код, что пишет main(): отсортированный distinct source записанных item
    assert.deepEqual(computeSources(items), ["9to5Google", "Google AI", "OpenAI"]);
    assert.deepEqual(
      computeSources(items),
      [...new Set(items.map(i => i.source))].sort()
    );
  });

  it("computeSources: пустые/битые source отбрасываются, результат отсортирован и уникален", () => {
    assert.deepEqual(computeSources([{ source: "B" }, { source: "A" }, { source: "B" }, null, { source: "" }, {}]), ["A", "B"]);
    assert.deepEqual(computeSources([]), []);
    assert.deepEqual(computeSources(null), []);
  });

  it("перефразы с isSimilar < 0.5 не дедупятся (ограничение, фиксируется для Этапа B)", () => {
    const incoming = [
      item({ id: generateId("https://example.com/p1"), url: "https://example.com/p1", title: "models news word0 extra0 more0", publishedAt: new Date("2026-12-16T09:00:00Z").toISOString() }),
      item({ id: generateId("https://example.com/p2"), url: "https://example.com/p2", title: "models news word1 extra1 more1", publishedAt: new Date("2026-12-16T09:05:00Z").toISOString() })
    ];
    assert.ok(!isSimilarTitle(incoming[0].title, incoming[1].title)); // 2/5 = 0.4 < 0.5
    const { items, stats } = mergeNewsItems([], incoming, NOW);
    assert.strictEqual(items.length, 2);
    assert.strictEqual(stats.droppedTitleDup, 0);
  });

  it("mergeNewsItems возвращает отчёт со всеми счётчиками", () => {
    const { stats } = mergeNewsItems([], [], NOW);
    assert.deepEqual(Object.keys(stats).sort(), ["droppedInvalid", "droppedSummaryEqTitle", "droppedTitleDup", "droppedUrlDup", "kept"]);
  });
});
