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
    const xml = `<?xml version="1.0"?>
<rss version="2.0"><channel>
  <item>
    <title>OpenAI releases model</title>
    <link>https://openai.com/news/model/</link>
    <pubDate>Mon, 07 Dec 2026 10:00:00 GMT</pubDate>
    <description>Новый релиз модели.</description>
  </item>
  <item>
    <title>Без ссылки</title>
    <description>должен быть пропущен</description>
  </item>
</channel></rss>`;
    const items = parseFeedXml(xml, "OpenAI", NOW);
    assert.strictEqual(items.length, 1);
    assert.strictEqual(items[0].source, "OpenAI");
    assert.strictEqual(items[0].rawTitle, "OpenAI releases model");
    assert.strictEqual(items[0].url, "https://openai.com/news/model/");
    assert.strictEqual(items[0].publishedAt, new Date("Mon, 07 Dec 2026 10:00:00 GMT").toISOString());
    assert.ok(items[0].rawSnippet.includes("Новый релиз"));
  });

  it("парсит Atom entry с link rel=alternate", () => {
    const xml = `<?xml version="1.0"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <entry>
    <title>Atom news</title>
    <link rel="alternate" href="https://example.com/atom/1"/>
    <published>2026-12-07T08:00:00Z</published>
    <summary>суммарий</summary>
  </entry>
</feed>`;
    const items = parseFeedXml(xml, "Simon Willison", NOW);
    assert.strictEqual(items.length, 1);
    assert.strictEqual(items[0].url, "https://example.com/atom/1");
    assert.strictEqual(items[0].publishedAt, "2026-12-07T08:00:00.000Z");
  });

  it("CDATA и HTML-теги в description очищаются", () => {
    const xml = `<rss version="2.0"><channel><item>
      <title>T</title><link>https://example.com/1</link>
      <description><![CDATA[<b>жирный</b> текст &amp; пробелы   ]]></description>
    </item></channel></rss>`;
    const items = parseFeedXml(xml, "S", NOW);
    assert.strictEqual(items[0].rawSnippet, "жирный текст & пробелы");
  });

  it("игнорирует старше 30 дней и будущие даты", () => {
    const old = new Date(NOW - 31 * 24 * 60 * 60 * 1000).toISOString();
    const future = new Date(NOW + 24 * 60 * 60 * 1000).toISOString();
    const xml = `<rss version="2.0"><channel>
      <item><title>Old</title><link>https://example.com/old</link><pubDate>${new Date(old).toUTCString()}</pubDate></item>
      <item><title>Future</title><link>https://example.com/future</link><pubDate>${new Date(future).toUTCString()}</pubDate></item>
    </channel></rss>`;
    const items = parseFeedXml(xml, "S", NOW);
    assert.strictEqual(items.length, 1);
    assert.strictEqual(items[0].rawTitle, "Future");
    assert.strictEqual(items[0].publishedAt, new Date(NOW).toISOString());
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

describe("mergeNewsItems", () => {
  it("дедуплицирует по канонической ссылке, хранит старые item, TTL 30 дней, сортировка desc", () => {
    const now = new Date("2026-12-07T12:00:00Z").getTime();
    const old = {
      id: "fain_old",
      title: "Старая",
      url: "https://example.com/old/",
      source: "A",
      summary: "старая",
      publishedAt: new Date("2026-11-25T00:00:00Z").toISOString()
    }; // 12 дней — жива
    const expired = {
      id: "fain_expired",
      title: "Просроченная",
      url: "https://example.com/expired",
      source: "A",
      summary: "старая",
      publishedAt: new Date("2026-10-01T00:00:00Z").toISOString()
    }; // 67 дней — удалится по TTL
    const incoming = [
      {
        id: "fain_dup",
        title: "Обновлённая",
        url: "HTTPS://EXAMPLE.COM/OLD/", // канонический дубль старой
        source: "A",
        summary: "новая",
        publishedAt: new Date("2026-12-07T10:00:00Z").toISOString()
      },
      {
        id: "fain_new",
        title: "Новая",
        url: "https://example.com/new",
        source: "B",
        summary: "новинка",
        publishedAt: new Date("2026-12-07T09:00:00Z").toISOString()
      }
    ];

    const merged = mergeNewsItems([old, expired], incoming, now);
    const urls = merged.map(item => item.url);
    assert.strictEqual(merged.length, 2);
    assert.ok(urls.includes("https://example.com/old/") || urls.includes("HTTPS://EXAMPLE.COM/OLD/"));
    assert.ok(urls.includes("https://example.com/new"));
    assert.ok(!urls.includes("https://example.com/expired"));
    assert.strictEqual(merged[0].title, "Обновлённая");
    assert.strictEqual(merged[0].id, "fain_dup");
    assert.strictEqual(merged[1].title, "Новая");
  });

  it("оставляет только 50 самых свежих item после слияния", () => {
    const items = Array.from({ length: 60 }, (_, index) => ({
      id: `fain_${index}`,
      title: `Новость ${index}`,
      url: `https://example.com/news/${index}`,
      source: "S",
      summary: "summary",
      publishedAt: new Date(NOW - index * 60 * 60 * 1000).toISOString()
    }));

    const merged = mergeNewsItems(items, [], NOW);

    assert.strictEqual(merged.length, 50);
    assert.deepEqual(
      merged.map(item => item.id),
      Array.from({ length: 50 }, (_, index) => `fain_${index}`)
    );
  });

  it("сохраняет дедупликацию и TTL 30 дней при применении лимита", () => {
    const existing = Array.from({ length: 55 }, (_, index) => ({
      id: `fain_limit_${index}`,
      title: `Новость ${index}`,
      url: `https://example.com/limit/${index}`,
      source: "S",
      summary: "summary",
      publishedAt: new Date(NOW - index * 60 * 60 * 1000).toISOString()
    }));
    const duplicate = {
      ...existing[0],
      id: "fain_replacement",
      title: "Обновлённый дубль",
      url: "HTTPS://EXAMPLE.COM/LIMIT/0/"
    };
    const expired = {
      ...existing[54],
      id: "fain_expired_over_limit",
      url: "https://example.com/expired-over-limit",
      publishedAt: new Date(NOW - 31 * 24 * 60 * 60 * 1000).toISOString()
    };

    const merged = mergeNewsItems(existing, [duplicate, expired], NOW);
    const normalizedUrls = merged.map(item => normalizeUrl(item.url));

    assert.strictEqual(merged.length, 50);
    assert.strictEqual(new Set(normalizedUrls).size, 50);
    assert.ok(!normalizedUrls.includes(normalizeUrl(expired.url)));
    assert.strictEqual(merged[0].id, "fain_replacement");
    assert.strictEqual(merged[0].title, "Обновлённый дубль");
    assert.ok(!merged.some(item => item.id === "fain_limit_54"));
  });

  it("не теряет старые item без совпадений во входящих", () => {
    const now = new Date("2026-12-07T12:00:00Z").getTime();
    const existing = [{
      id: "fain_keep",
      title: "Keep",
      url: "https://example.com/keep",
      source: "A",
      summary: "keep",
      publishedAt: new Date("2026-12-01T00:00:00Z").toISOString()
    }];
    const merged = mergeNewsItems(existing, [], now);
    assert.strictEqual(merged.length, 1);
    assert.strictEqual(merged[0].id, "fain_keep");
  });
});

describe("filterRecentItems / isValidNewsItem", () => {
  it("фильтрует невалидные и старые item", () => {
    const now = new Date("2026-12-07T12:00:00Z").getTime();
    const items = [
      { id: "1", title: "T", url: "https://example.com/1", source: "S", summary: "s", publishedAt: new Date("2026-12-07T00:00:00Z").toISOString() },
      { id: "2", title: "T2", url: "https://example.com/2", source: "S", summary: "s", publishedAt: new Date("2026-10-01T00:00:00Z").toISOString() },
      { title: "без id", url: "https://example.com/3", source: "S", summary: "s", publishedAt: new Date().toISOString() }
    ];
    const filtered = filterRecentItems(items, now);
    assert.strictEqual(filtered.length, 1);
    assert.strictEqual(filtered[0].id, "1");
  });

  it("isValidNewsItem проверяет обязательные поля", () => {
    assert.ok(isValidNewsItem({
      id: "1", title: "T", url: "https://example.com/1", source: "S", summary: "s", publishedAt: "2026-12-07T00:00:00Z"
    }));
    assert.ok(!isValidNewsItem({ id: "1", title: "T", url: "https://example.com/1", source: "S", summary: "s" }));
    assert.ok(!isValidNewsItem(null));
    assert.ok(!isValidNewsItem({ id: "1", title: "T", url: "https://example.com/1", source: "S", summary: "s", publishedAt: 12345 }));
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
