import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { getRelativeTime } from "../js/feed.js";

// Фиксированная точка отсчёта, чтобы тесты не зависели от системного времени.
// 2026-12-29T12:00:00Z
const base = Date.UTC(2026, 11, 29, 12, 0, 0);

const ru = {
  locale: "ru-RU",
  time: {
    justNow: "только что",
    minutes: ["минута назад", "минуты назад", "минут назад"],
    hours: ["час назад", "часа назад", "часов назад"],
    days: ["день назад", "дня назад", "дней назад"]
  }
};

const en = {
  locale: "en-US",
  time: {
    justNow: "just now",
    minutes: "minutes ago",
    hours: "hours ago",
    days: "days ago"
  }
};

const zh = {
  locale: "zh-CN",
  time: {
    justNow: "刚刚",
    minutes: "分钟前",
    hours: "小时前",
    days: "天前"
  }
};

function iso(offsetMs) {
  return new Date(base + offsetMs).toISOString();
}

const localeOptions = {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit"
};

describe("getRelativeTime с фиксированным now", () => {
  it("менее минуты назад — justNow (ru/en/zh)", () => {
    assert.strictEqual(getRelativeTime(iso(0), ru, base), ru.time.justNow);
    assert.strictEqual(getRelativeTime(iso(-30 * 1000), ru, base), ru.time.justNow);
    assert.strictEqual(getRelativeTime(iso(0), en, base), en.time.justNow);
    assert.strictEqual(getRelativeTime(iso(0), zh, base), zh.time.justNow);
  });

  it("минуты назад с русскими склонениями", () => {
    assert.strictEqual(getRelativeTime(iso(-1 * 60000), ru, base), "1 минута назад");
    assert.strictEqual(getRelativeTime(iso(-2 * 60000), ru, base), "2 минуты назад");
    assert.strictEqual(getRelativeTime(iso(-5 * 60000), ru, base), "5 минут назад");
    assert.strictEqual(getRelativeTime(iso(-21 * 60000), ru, base), "21 минута назад");
    assert.strictEqual(getRelativeTime(iso(-22 * 60000), ru, base), "22 минуты назад");
    assert.strictEqual(getRelativeTime(iso(-59 * 60000), ru, base), "59 минут назад");
  });

  it("минуты назад без склонений (en/zh)", () => {
    assert.strictEqual(getRelativeTime(iso(-60000), en, base), "1 minutes ago");
    assert.strictEqual(getRelativeTime(iso(-5 * 60000), en, base), "5 minutes ago");
    assert.strictEqual(getRelativeTime(iso(-5 * 60000), zh, base), "5 分钟前");
  });

  it("часы назад с русскими склонениями", () => {
    assert.strictEqual(getRelativeTime(iso(-3600000), ru, base), "1 час назад");
    assert.strictEqual(getRelativeTime(iso(-3 * 3600000), ru, base), "3 часа назад");
    assert.strictEqual(getRelativeTime(iso(-5 * 3600000), ru, base), "5 часов назад");
    assert.strictEqual(getRelativeTime(iso(-23 * 3600000), ru, base), "23 часа назад");
  });

  it("часы назад (en/zh)", () => {
    assert.strictEqual(getRelativeTime(iso(-3 * 3600000), en, base), "3 hours ago");
    assert.strictEqual(getRelativeTime(iso(-3 * 3600000), zh, base), "3 小时前");
  });

  it("дни назад с русскими склонениями", () => {
    assert.strictEqual(getRelativeTime(iso(-86400000), ru, base), "1 день назад");
    assert.strictEqual(getRelativeTime(iso(-2 * 86400000), ru, base), "2 дня назад");
    assert.strictEqual(getRelativeTime(iso(-5 * 86400000), ru, base), "5 дней назад");
    assert.strictEqual(getRelativeTime(iso(-21 * 86400000), ru, base), "21 день назад");
  });

  it("дни назад (en/zh)", () => {
    assert.strictEqual(getRelativeTime(iso(-4 * 86400000), en, base), "4 days ago");
    assert.strictEqual(getRelativeTime(iso(-4 * 86400000), zh, base), "4 天前");
  });

  it("ровно 30 дней назад — всё ещё относительная дата", () => {
    assert.strictEqual(
      getRelativeTime(iso(-30 * 86400000), ru, base),
      "30 дней назад"
    );
  });

  it("старше 30 дней — абсолютная дата через toLocaleString, как в футере", () => {
    const d = new Date(base - 31 * 86400000);
    const isoDate = d.toISOString();
    const expected = d.toLocaleString(ru.locale, localeOptions);
    assert.strictEqual(getRelativeTime(isoDate, ru, base), expected);
    const enResult = getRelativeTime(isoDate, en, base);
    assert.ok(enResult.includes(String(d.getFullYear())), "en: год в абсолютной дате");
    const zhResult = getRelativeTime(isoDate, zh, base);
    assert.ok(zhResult.includes(String(d.getFullYear())), "zh: год в абсолютной дате");
  });

  it("невалидная дата — пустая строка, без падения", () => {
    assert.strictEqual(getRelativeTime("not-a-date", ru, base), "");
    assert.strictEqual(getRelativeTime("", ru, base), "");
    assert.strictEqual(getRelativeTime(null, ru, base), "");
    assert.strictEqual(getRelativeTime(undefined, ru, base), "");
  });

  it("использует переданный now, а не системное время", () => {
    const recent = iso(-5 * 60000);
    const old = iso(-3 * 86400000);
    assert.strictEqual(getRelativeTime(recent, ru, base), "5 минут назад");
    assert.strictEqual(getRelativeTime(old, ru, base), "3 дня назад");
    // Зафиксирован now в прошлом относительно даты публикации — по-прежнему без падения.
    assert.strictEqual(getRelativeTime(iso(0), ru, base - 86400000), ru.time.justNow);
  });
});
