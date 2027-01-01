import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { getRelativeTime, plural } from "../js/feed.js";

const FIXED_NOW = new Date("2026-12-31T12:00:00.000Z").getTime();

function makeDict(locale = "ru-RU") {
  return {
    locale,
    time: {
      justNow: locale === "ru-RU" ? "только что" : locale === "en-US" ? "just now" : "刚刚",
      minutes: locale === "ru-RU" ? ["минута назад", "минуты назад", "минут назад"] : locale === "en-US" ? "minutes ago" : "分钟前",
      hours: locale === "ru-RU" ? ["час назад", "часа назад", "часов назад"] : locale === "en-US" ? "hours ago" : "小时前",
      days: locale === "ru-RU" ? ["день назад", "дня назад", "дней назад"] : locale === "en-US" ? "days ago" : "天前"
    }
  };
}

describe("plural — русские склонения", () => {
  const forms = ["минута назад", "минуты назад", "минут назад"];

  it("1 -> форма 0", () => assert.strictEqual(plural(1, forms), forms[0]));
  it("2 -> форма 1", () => assert.strictEqual(plural(2, forms), forms[1]));
  it("3 -> форма 1", () => assert.strictEqual(plural(3, forms), forms[1]));
  it("4 -> форма 1", () => assert.strictEqual(plural(4, forms), forms[1]));
  it("5 -> форма 2", () => assert.strictEqual(plural(5, forms), forms[2]));
  it("11 -> форма 2 (исключение)", () => assert.strictEqual(plural(11, forms), forms[2]));
  it("12 -> форма 2 (исключение)", () => assert.strictEqual(plural(12, forms), forms[2]));
  it("13 -> форма 2 (исключение)", () => assert.strictEqual(plural(13, forms), forms[2]));
  it("14 -> форма 2 (исключение)", () => assert.strictEqual(plural(14, forms), forms[2]));
  it("21 -> форма 0", () => assert.strictEqual(plural(21, forms), forms[0]));
  it("22 -> форма 1", () => assert.strictEqual(plural(22, forms), forms[1]));
  it("25 -> форма 2", () => assert.strictEqual(plural(25, forms), forms[2]));
});

describe("getRelativeTime — ru-RU с фиксированным now", () => {
  const dict = makeDict("ru-RU");

  it("<1 минуты -> 'только что'", () => {
    const iso = new Date(FIXED_NOW - 30000).toISOString(); // 30 сек назад
    assert.strictEqual(getRelativeTime(iso, dict, new Date(FIXED_NOW)), "только что");
  });

  it("1 минута -> '1 минута назад'", () => {
    const iso = new Date(FIXED_NOW - 60000).toISOString(); // 1 мин назад
    assert.strictEqual(getRelativeTime(iso, dict, new Date(FIXED_NOW)), "1 минута назад");
  });

  it("2 минуты -> '2 минуты назад'", () => {
    const iso = new Date(FIXED_NOW - 120000).toISOString(); // 2 мин назад
    assert.strictEqual(getRelativeTime(iso, dict, new Date(FIXED_NOW)), "2 минуты назад");
  });

  it("5 минут -> '5 минут назад'", () => {
    const iso = new Date(FIXED_NOW - 300000).toISOString(); // 5 мин назад
    assert.strictEqual(getRelativeTime(iso, dict, new Date(FIXED_NOW)), "5 минут назад");
  });

  it("11 минут -> '11 минут назад' (исключение)", () => {
    const iso = new Date(FIXED_NOW - 660000).toISOString(); // 11 мин назад
    assert.strictEqual(getRelativeTime(iso, dict, new Date(FIXED_NOW)), "11 минут назад");
  });

  it("1 час -> '1 час назад'", () => {
    const iso = new Date(FIXED_NOW - 3600000).toISOString(); // 1 час назад
    assert.strictEqual(getRelativeTime(iso, dict, new Date(FIXED_NOW)), "1 час назад");
  });

  it("3 часа -> '3 часа назад'", () => {
    const iso = new Date(FIXED_NOW - 10800000).toISOString(); // 3 часа назад
    assert.strictEqual(getRelativeTime(iso, dict, new Date(FIXED_NOW)), "3 часа назад");
  });

  it("5 часов -> '5 часов назад'", () => {
    const iso = new Date(FIXED_NOW - 18000000).toISOString(); // 5 часов назад
    assert.strictEqual(getRelativeTime(iso, dict, new Date(FIXED_NOW)), "5 часов назад");
  });

  it("23 часа -> '23 часа назад'", () => {
    const iso = new Date(FIXED_NOW - 23 * 3600000).toISOString();
    assert.strictEqual(getRelativeTime(iso, dict, new Date(FIXED_NOW)), "23 часа назад");
  });

  it("1 день -> '1 день назад'", () => {
    const iso = new Date(FIXED_NOW - 86400000).toISOString(); // 1 день назад
    assert.strictEqual(getRelativeTime(iso, dict, new Date(FIXED_NOW)), "1 день назад");
  });

  it("2 дня -> '2 дня назад'", () => {
    const iso = new Date(FIXED_NOW - 172800000).toISOString(); // 2 дня назад
    assert.strictEqual(getRelativeTime(iso, dict, new Date(FIXED_NOW)), "2 дня назад");
  });

  it("5 дней -> '5 дней назад'", () => {
    const iso = new Date(FIXED_NOW - 432000000).toISOString(); // 5 дней назад
    assert.strictEqual(getRelativeTime(iso, dict, new Date(FIXED_NOW)), "5 дней назад");
  });

  it("11 дней -> '11 дней назад' (исключение)", () => {
    const iso = new Date(FIXED_NOW - 950400000).toISOString(); // 11 дней назад
    assert.strictEqual(getRelativeTime(iso, dict, new Date(FIXED_NOW)), "11 дней назад");
  });

  it("30 дней -> '30 дней назад' (граничное значение)", () => {
    const iso = new Date(FIXED_NOW - 30 * 86400000).toISOString(); // 30 дней назад
    assert.strictEqual(getRelativeTime(iso, dict, new Date(FIXED_NOW)), "30 дней назад");
  });

  it(">30 дней -> абсолютная дата (toLocaleString)", () => {
    const iso = new Date(FIXED_NOW - 31 * 86400000).toISOString(); // 31 день назад
    const result = getRelativeTime(iso, dict, new Date(FIXED_NOW));
    // Должен содержать день, месяц, год, часы, минуты
    assert.ok(result.includes("30.11.2026") || result.includes("30/11/2026") || result.match(/\d{2}[./]\d{2}[./]\d{4}/));
    assert.ok(result.includes("12:00") || result.match(/\d{2}:\d{2}/));
  });

  it("невалидная дата -> возвращает absolute fallback (toLocaleString на Invalid Date)", () => {
    const result = getRelativeTime("not-a-date", dict, new Date(FIXED_NOW));
    assert.ok(typeof result === "string" && result.length > 0);
  });

  it("пустая строка даты -> невалидная дата", () => {
    const result = getRelativeTime("", dict, new Date(FIXED_NOW));
    assert.ok(typeof result === "string" && result.length > 0);
  });
});

describe("getRelativeTime — en-US с фиксированным now", () => {
  const dict = makeDict("en-US");

  it("<1 минуты -> 'just now'", () => {
    const iso = new Date(FIXED_NOW - 30000).toISOString();
    assert.strictEqual(getRelativeTime(iso, dict, new Date(FIXED_NOW)), "just now");
  });

  it("1 минута -> '1 minutes ago' (нет склонений в en)", () => {
    const iso = new Date(FIXED_NOW - 60000).toISOString();
    assert.strictEqual(getRelativeTime(iso, dict, new Date(FIXED_NOW)), "1 minutes ago");
  });

  it("5 минут -> '5 minutes ago'", () => {
    const iso = new Date(FIXED_NOW - 300000).toISOString();
    assert.strictEqual(getRelativeTime(iso, dict, new Date(FIXED_NOW)), "5 minutes ago");
  });

  it("1 час -> '1 hours ago'", () => {
    const iso = new Date(FIXED_NOW - 3600000).toISOString();
    assert.strictEqual(getRelativeTime(iso, dict, new Date(FIXED_NOW)), "1 hours ago");
  });

  it("3 часа -> '3 hours ago'", () => {
    const iso = new Date(FIXED_NOW - 10800000).toISOString();
    assert.strictEqual(getRelativeTime(iso, dict, new Date(FIXED_NOW)), "3 hours ago");
  });

  it("1 день -> '1 days ago'", () => {
    const iso = new Date(FIXED_NOW - 86400000).toISOString();
    assert.strictEqual(getRelativeTime(iso, dict, new Date(FIXED_NOW)), "1 days ago");
  });

  it("5 дней -> '5 days ago'", () => {
    const iso = new Date(FIXED_NOW - 432000000).toISOString();
    assert.strictEqual(getRelativeTime(iso, dict, new Date(FIXED_NOW)), "5 days ago");
  });

  it(">30 дней -> абсолютная дата", () => {
    const iso = new Date(FIXED_NOW - 31 * 86400000).toISOString();
    const result = getRelativeTime(iso, dict, new Date(FIXED_NOW));
    assert.ok(result.includes("11/30/2026") || result.match(/\d{1,2}[./]\d{1,2}[./]\d{4}/));
    assert.ok(result.match(/\d{1,2}:\d{2}/));
  });
});

describe("getRelativeTime — zh-CN с фиксированным now", () => {
  const dict = makeDict("zh-CN");

  it("<1 минуты -> '刚刚'", () => {
    const iso = new Date(FIXED_NOW - 30000).toISOString();
    assert.strictEqual(getRelativeTime(iso, dict, new Date(FIXED_NOW)), "刚刚");
  });

  it("5 минут -> '5 分钟前'", () => {
    const iso = new Date(FIXED_NOW - 300000).toISOString();
    assert.strictEqual(getRelativeTime(iso, dict, new Date(FIXED_NOW)), "5 分钟前");
  });

  it("3 часа -> '3 小时前'", () => {
    const iso = new Date(FIXED_NOW - 10800000).toISOString();
    assert.strictEqual(getRelativeTime(iso, dict, new Date(FIXED_NOW)), "3 小时前");
  });

  it("5 дней -> '5 天前'", () => {
    const iso = new Date(FIXED_NOW - 432000000).toISOString();
    assert.strictEqual(getRelativeTime(iso, dict, new Date(FIXED_NOW)), "5 天前");
  });

  it(">30 дней -> абсолютная дата", () => {
    const iso = new Date(FIXED_NOW - 31 * 86400000).toISOString();
    const result = getRelativeTime(iso, dict, new Date(FIXED_NOW));
    assert.ok(typeof result === "string" && result.length > 0);
  });
});

describe("getRelativeTime — параметр now по умолчанию", () => {
  it("работает без третьего аргумента (использует реальное время)", () => {
    const dict = makeDict("ru-RU");
    const iso = new Date(Date.now() - 60000).toISOString(); // 1 минуту назад от реального сейчас
    const result = getRelativeTime(iso, dict);
    assert.ok(typeof result === "string" && result.length > 0);
  });
});