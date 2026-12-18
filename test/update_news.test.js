import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import {
  parseFeedXml,
  normalizeUrl,
  generateId,
  mergeNewsItems,
  filterRecentItems,
  isValidNewsItem,
  extractTag,
  extractLink,
  cleanText
} from "../scripts/update_news.mjs";

const NOW = new Date("2026-12-07T12:00:00Z").getTime();

describe("parseFeedXml — RSS 2.0", () => {
  it("парсит item с title/link/pubDate/description", () => {
    const xml = `<?xml version="1.0"?>\n<rss version="2.0"><channel>\n  <item>\n    <title>OpenAI releases model</title>\n    <link>https://openai.com/news/model/</link>\n    <pubDate>Mon, 07 Dec 2026 10:00:00 GMT</pubDate>\n    <description>Новый релиз модели.</description>\n  </item>\n  <item>\n    <title>Без ссылки</title>\n    <description>должен быть пропущен</description>\n  </item>\n</channel></rss>`;
    const items = parseFeedXml(xml, "OpenAI", NOW);
    assert.strictEqual(items.length, 1);
    assert.strictEqual(items[0].source, "OpenAI");
    assert.strictEqual(items[0].rawTitle, "OpenAI releases model");
    assert.strictEqual(items[0].url, "https://openai.com/news/model/");
    assert.strictEqual(items[0].publishedAt, new Date("Mon, 07 Dec 2026 10:00:00 GMT").toISOString());
    assert.ok(items[0].rawSnippet.includes("Новый релиз"));
  });

  it("парсит Atom entry с link rel=alternate", () => {
    const xml = `<?xml version="1.0"?>\n<feed xmlns="http://www.w3.org/2005/Atom">\n  <entry>\n    <title>Atom news</title>\n    <link rel="alternate" href="https://example.com/atom/1"/>\n    <published>2026-12-07T08:00:00Z</published>\n    <summary>суммарий</summary>\n  </entry>\n</feed>`;
    const items = parseFeedXml(xml, "Simon Willison", NOW);
    assert.strictEqual(items.length, 1);
    assert.strictEqual(items[0].url, "https://example.com/atom/1");
    assert.strictEqual(items[0].publishedAt, "2026-12-07T08:00:00.000Z");
  });

  it("CDATA и HTML-теги в description очищаются", () => {
    const xml = `<rss version="2.0"><channel><item>\n      <title>T</title><link>https://example.com/1</link>\n      <pubDate>Mon, 07 Dec 2026 10:00:00 GMT</pubDate>\n      <description><![CDATA[<b>жирный</b> текст &amp; пробелы   ]]></description>\n    </item></channel></rss>`;
    const items = parseFeedXml(xml, "S", NOW);
    assert.strictEqual(items[0].rawSnippet, "жирный текст & пробелы");
  });

  it("не clamp'ит будущую дату в now на этапе парсинга", () => {
    const future = new Date(NOW + 24 * 60 * 60 * 1000).toISOString();
    const xml = `<rss version="2.0"><channel>\n      <item><title>Future</title><link>https://example.com/future</link><pubDate>${new Date(future).toUTCString()}</pubDate></item>\n    </channel></rss>`;
    const items = parseFeedXml(xml, "S", NOW);
    assert.strictEqual(items.length, 1);
    assert.strictEqual(items[0].rawTitle, "Future");
    assert.strictEqual(items[0].publishedAt, new Date(future).toISOString());
  });

  it("отбрасывает старше 30 дней на этапе парсинга", () => {
    const old = new Date(NOW - 31 * 24 * 60 * 60 * 1000).toISOString();
    const xml = `<rss version="2.0"><channel>\n      <item><title>Old</title><link>https://example.com/old</link><pubDate>${new Date(old).toUTCString()}</pubDate></item>\n    </channel></rss>`;
    const items = parseFeedXml(xml, "S", NOW);
    assert.strictEqual(items.length, 0);
  });
});

describe("normalizeUrl / generateId", () => {
  it("канонизирует URL (схема, слэши, регистр)", () => {
    assert.strictEqual(normalizeUrl("HTTPS://Example.com/Path/"), "example.com/path");
    assert.strictEqual(normalizeUrl("http://example.com/path"), "example.com/path");
    assert.strictEqual(normalizeUrl(""), "");
  });

  it("генерирует стабильный идентификатор по URL", () => {
    const a = generateId("https://example.com/news/1");
    const b = generateId("HTTPS://EXAMPLE.COM/news/1");
    const c = generateId("https://example.com/news/2");
    assert.strictEqual(a, b);
    assert.notStrictEqual(a, c);
    assert.match(a, /^fain_[a-z0-9]+$/);
  });
});

describe("mergeNewsItems — приёмка Этапа A", () => {
  const now = new Date("2026-12-07T12:00:00Z").getTime();

  const make = (overrides) => ({
    id: generateId("https://example.com/item"),
    title: "Google Gemini launch details",
    url: "https://example.com/item",
    source: "A",
    summary: "old story about models",
    publishedAt: new Date("2026-11-25T00:00:00Z").toISOString(),
    ...overrides
  });

  it("дедуп по URL: при конфликте побеждает сохранённый item; TTL; сортировка desc", () => {
    const old = make({ id: generateId("https://example.com/old/"), title: "Google Gemini launch details", url: "https://example.com/old/" });
    const expired = make({ id: generateId("https://example.com/expired"), title: "Просроченная", url: "https://example.com/expired", publishedAt: new Date("2026-10-01T00:00:00Z").toISOString() }); // 67 дней
    const incoming = [
      make({ id: generateId("HTTPS://EXAMPLE.COM/OLD/"), title: "Обновлённая новость о запуске", url: "HTTPS://EXAMPLE.COM/OLD/", publishedAt: new Date("2026-12-07T10:00:00Z").toISOString() }), // канонический дубль старого
      make({ id: generateId("https://example.com/new"), title: "Separate fresh news item", url: "https://example.com/new", source: "B", summary: "fresh summary text here", publishedAt: new Date("2026-12-07T09:00:00Z").toISOString() })
    ];

    const { items, stats } = mergeNewsItems([old, expired], incoming, now);
    assert.strictEqual(items.length, 2);
    assert.strictEqual(items[0].title, "Separate fresh news item");
    assert.strictEqual(items[0].id, generateId("https://example.com/new"));
    assert.strictEqual(items[1].title, "Google Gemini launch details");
    assert.strictEqual(items[1].id, generateId("https://example.com/old/")); // сохранённый победил при конфликте URL
    assert.strictEqual(stats.droppedUrlDup, 1);
    assert.strictEqual(stats.droppedInvalid, 1); // expired по TTL
  });

  it("дедуп по похожести заголовков против сохранённых: сохранённый выигрывает", () => {
    const existing = make({ id: generateId("https://example.com/existing"), title: "Google Gemini Decision 2 launch details", url: "https://example.com/existing", publishedAt: new Date("2026-12-07T08:00:00Z").toISOString() });
    const incoming = [
      make({ id: generateId("https://news.google.com/rss/articles/1"), title: "Google Gemini Decision 2 launch details - Newsweek", url: "https://news.google.com/rss/articles/1", source: "Radar", publishedAt: new Date("2026-12-07T09:00:00Z").toISOString() })
    ];

    const { items, stats } = mergeNewsItems([existing], incoming, now);
    assert.strictEqual(items.length, 1);
    assert.strictEqual(items[0].id, generateId("https://example.com/existing"));
    assert.strictEqual(stats.droppedTitleDup, 1);
  });

  it("внутри батча при сортировке desc первый встреченный выигрывает", () => {
    const incoming = [
      make({ id: generateId("https://example.com/b"), title: "Google Gemini Decision 2 launch details", url: "https://example.com/b", publishedAt: new Date("2026-12-07T07:00:00Z").toISOString() }),
      make({ id: generateId("https://example.com/a"), title: "Google Gemini Decision 2 launch details - The Verge", url: "https://example.com/a", publishedAt: new Date("2026-12-07T09:00:00Z").toISOString() }),
      make({ id: generateId("https://example.com/c"), title: "Google Gemini Decision 2 launch details / TechCrunch", url: "https://example.com/c", publishedAt: new Date("2026-12-07T08:00:00Z").toISOString() })
    ];

    const { items, stats } = mergeNewsItems([], incoming, now);
    assert.strictEqual(items.length, 1);
    assert.strictEqual(items[0].id, generateId("https://example.com/a")); // самый свежий в батче
    assert.strictEqual(stats.droppedTitleDup, 2);
  });

  it("оставляет только 50 самых свежих item после слияния", () => {
    const items = Array.from({ length: 60 }, (_, index) => ({
      id: generateId(`https://example.com/news/${index}`),
      title: `models news word${index} extra${index} more${index}`,
      url: `https://example.com/news/${index}`,
      source: "S",
      summary: "some summary text here",
      publishedAt: new Date(NOW - index * 60 * 60 * 1000).toISOString()
    }));

    const { items: merged, stats } = mergeNewsItems(items, [], NOW);

    assert.strictEqual(merged.length, 50);
    assert.deepEqual(
      merged.map(item => item.id),
      Array.from({ length: 50 }, (_, index) => generateId(`https://example.com/news/${index}`))
    );
    // даты по убыванию
    for (let i = 1; i < merged.length; i++) {
      assert.ok(new Date(merged[i - 1].publishedAt).getTime() >= new Date(merged[i].publishedAt).getTime());
    }
  });

  it("не теряет старые item без совпадений во входящих", () => {
    const existing = [{
      id: generateId("https://example.com/keep"),
      title: "Keep this item about models",
      url: "https://example.com/keep",
      source: "A",
      summary: "keep summary text",
      publishedAt: new Date("2026-12-01T00:00:00Z").toISOString()
    }];
    const { items } = mergeNewsItems(existing, [], now);
    assert.strictEqual(items.length, 1);
    assert.strictEqual(items[0].id, generateId("https://example.com/keep"));
  });

  it("summary≈title — item целиком не попадает в результат", () => {
    const existing = [];
    const incoming = [
      make({ id: generateId("https://example.com/d1"), title: "Google Gemini launch details", url: "https://example.com/d1", summary: "Google Gemini launch details", publishedAt: new Date("2026-12-07T10:00:00Z").toISOString() })
    ];
    const { items, stats } = mergeNewsItems(existing, incoming, now);
    assert.strictEqual(items.length, 0);
    assert.strictEqual(stats.droppedSummaryEqTitle, 1);
  });
});

describe("filterRecentItems / isValidNewsItem", () => {
  const now = new Date("2026-12-07T12:00:00Z").getTime();

  it("фильтрует невалидные и старые item", () => {
    const items = [
      { id: generateId("https://example.com/1"), title: "T", url: "https://example.com/1", source: "S", summary: "s", publishedAt: new Date("2026-12-07T00:00:00Z").toISOString() },
      { id: generateId("https://example.com/2"), title: "T2", url: "https://example.com/2", source: "S", summary: "s", publishedAt: new Date("2026-10-01T00:00:00Z").toISOString() },
      { title: "без id", url: "https://example.com/3", source: "S", summary: "s", publishedAt: new Date().toISOString() }
    ];
    const filtered = filterRecentItems(items, now);
    assert.strictEqual(filtered.length, 1);
    assert.strictEqual(filtered[0].id, generateId("https://example.com/1"));
  });

  it("isValidNewsItem проверяет обязательные поля, дату и URL", () => {
    const base = {
      id: generateId("https://example.com/1"),
      title: "T",
      url: "https://example.com/1",
      source: "S",
      summary: "s",
      publishedAt: new Date("2026-12-07T00:00:00Z").toISOString()
    };
    assert.ok(isValidNewsItem(base, now));
    assert.ok(!isValidNewsItem({ ...base, summary: "" }, now)); // пустой summary
    assert.ok(!isValidNewsItem({ ...base, publishedAt: new Date(now + 2 * 60 * 60 * 1000).toISOString() }, now)); // будущее больше now+1ч
    assert.ok(!isValidNewsItem({ ...base, publishedAt: new Date(now - 31 * 24 * 60 * 60 * 1000).toISOString() }, now)); // старше 30 дней
    assert.ok(!isValidNewsItem({ ...base, url: "ftp://example.com/x" }, now)); // не http(s)
    assert.ok(!isValidNewsItem({ ...base, url: "not-a-url" }, now));
    assert.ok(!isValidNewsItem({ ...base, id: "" }, now));
    assert.ok(!isValidNewsItem({ ...base, id: "fain_otherhash" }, now)); // id не от normalized URL
    // publishedAt — строго ISO-дата: Date.parse-able не-ISO строки не проходят
    assert.ok(!isValidNewsItem({ ...base, publishedAt: "Mon, 07 Dec 2026 10:00:00 GMT" }, now));
    assert.ok(!isValidNewsItem({ ...base, publishedAt: "12/07/2026" }, now));
    assert.ok(!isValidNewsItem({ ...base, publishedAt: "" }, now));
    assert.ok(isValidNewsItem({ ...base, publishedAt: "2026-12-07T00:00:00+02:00" }, now)); // ISO со смещением — валидна
    assert.ok(!isValidNewsItem(null, now));
    assert.ok(!isValidNewsItem({ id: generateId("https://example.com/1"), title: "T", url: "https://example.com/1", source: "S", summary: "s", publishedAt: 12345 }, now));
  });
});

describe("extractTag / extractLink / cleanText", () => {
  it("извлекает теги и ссылки, чистит HTML и сущности", () => {
    assert.strictEqual(extractTag("<title>Привет &lt;мир&gt;</title>", "title"), "Привет <мир>");
    assert.strictEqual(extractTag("<summary></summary>", "summary"), "");
    assert.strictEqual(
      extractLink('<link rel="alternate" href="https://example.com/a"/><link href="https://example.com/b"/>'),
      "https://example.com/a"
    );
    assert.strictEqual(cleanText("<b>жирный</b>   текст &amp; entities"), "жирный текст & entities");
  });
});
