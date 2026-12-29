import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { getRelativeTime, renderFeed } from "../js/feed.js";
import { t } from "../js/data.js";

const NOW = new Date("2026-12-29T12:00:00.000Z").getTime();

function ruDict() {
  return {
    locale: "ru-RU",
    time: {
      justNow: "только что",
      minutes: ["минута назад", "минуты назад", "минут назад"],
      hours: ["час назад", "часа назад", "часов назад"],
      days: ["день назад", "дня назад", "дней назад"]
    }
  };
}

function enDict() {
  return {
    locale: "en-US",
    time: {
      justNow: "just now",
      minutes: "minutes ago",
      hours: "hours ago",
      days: "days ago"
    }
  };
}

function zhDict() {
  return {
    locale: "zh-CN",
    time: {
      justNow: "刚刚",
      minutes: "分钟前",
      hours: "小时前",
      days: "天前"
    }
  };
}

function iso(msAgo) {
  return new Date(NOW - msAgo).toISOString();
}

function absolute(isoDate, locale) {
  return new Date(isoDate).toLocaleString(locale, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function fullDict(base) {
  return {
    ...base,
    allRead: "все новости прочитаны",
    clickToMarkRead: "Отметить прочитанным",
    aiAnalysis: "// ии-анализ",
    analysisUnavailable: "Анализ недоступен.",
    buckets: { today: "сегодня", yesterday: "вчера", week: "неделя", month: "месяц" }
  };
}

describe("getRelativeTime с фиксированным now", () => {
  it("менее минуты назад — justNow", () => {
    assert.strictEqual(getRelativeTime(iso(30000), ruDict(), NOW), "только что");
    assert.strictEqual(getRelativeTime(iso(5000), enDict(), NOW), "just now");
    assert.strictEqual(getRelativeTime(iso(1000), zhDict(), NOW), "刚刚");
  });

  it("минуты назад со склонениями (ru)", () => {
    assert.strictEqual(getRelativeTime(iso(60000), ruDict(), NOW), "1 минута назад");
    assert.strictEqual(getRelativeTime(iso(2 * 60000), ruDict(), NOW), "2 минуты назад");
    assert.strictEqual(getRelativeTime(iso(5 * 60000), ruDict(), NOW), "5 минут назад");
    assert.strictEqual(getRelativeTime(iso(21 * 60000), ruDict(), NOW), "21 минута назад");
    assert.strictEqual(getRelativeTime(iso(22 * 60000), ruDict(), NOW), "22 минуты назад");
    assert.strictEqual(getRelativeTime(iso(59 * 60000), ruDict(), NOW), "59 минут назад");
  });

  it("минуты без склонений (en/zh)", () => {
    assert.strictEqual(getRelativeTime(iso(5 * 60000), enDict(), NOW), "5 minutes ago");
    assert.strictEqual(getRelativeTime(iso(5 * 60000), zhDict(), NOW), "5 分钟前");
  });

  it("часы назад со склонениями (ru)", () => {
    assert.strictEqual(getRelativeTime(iso(60 * 60000), ruDict(), NOW), "1 час назад");
    assert.strictEqual(getRelativeTime(iso(3 * 60 * 60000), ruDict(), NOW), "3 часа назад");
    assert.strictEqual(getRelativeTime(iso(5 * 60 * 60000), ruDict(), NOW), "5 часов назад");
    assert.strictEqual(getRelativeTime(iso(23 * 60 * 60000), ruDict(), NOW), "23 часа назад");
  });

  it("дни назад со склонениями (ru)", () => {
    assert.strictEqual(getRelativeTime(iso(24 * 60 * 60000), ruDict(), NOW), "1 день назад");
    assert.strictEqual(getRelativeTime(iso(2 * 24 * 60 * 60000), ruDict(), NOW), "2 дня назад");
    assert.strictEqual(getRelativeTime(iso(5 * 24 * 60 * 60000), ruDict(), NOW), "5 дней назад");
    assert.strictEqual(getRelativeTime(iso(21 * 24 * 60 * 60000), ruDict(), NOW), "21 день назад");
    assert.strictEqual(getRelativeTime(iso(22 * 24 * 60 * 60000), ruDict(), NOW), "22 дня назад");
    assert.strictEqual(getRelativeTime(iso(30 * 24 * 60 * 60000), ruDict(), NOW), "30 дней назад");
  });

  it("часы и дни без склонений (en/zh)", () => {
    assert.strictEqual(getRelativeTime(iso(3 * 60 * 60000), enDict(), NOW), "3 hours ago");
    assert.strictEqual(getRelativeTime(iso(2 * 24 * 60 * 60000), enDict(), NOW), "2 days ago");
    assert.strictEqual(getRelativeTime(iso(3 * 60 * 60000), zhDict(), NOW), "3 小时前");
    assert.strictEqual(getRelativeTime(iso(2 * 24 * 60 * 60000), zhDict(), NOW), "2 天前");
  });

  it("граница 30 дней — ещё относительная дата", () => {
    assert.strictEqual(getRelativeTime(iso(30 * 24 * 60 * 60000), ruDict(), NOW), "30 дней назад");
  });

  it("старше 30 дней — 절대/абсолютная дата через toLocaleString", () => {
    const oldIso = iso(31 * 24 * 60 * 60000);
    assert.strictEqual(getRelativeTime(oldIso, ruDict(), NOW), absolute(oldIso, "ru-RU"));
    assert.strictEqual(getRelativeTime(oldIso, enDict(), NOW), absolute(oldIso, "en-US"));
    const veryOldIso = iso(400 * 24 * 60 * 60000);
    assert.strictEqual(getRelativeTime(veryOldIso, ruDict(), NOW), absolute(veryOldIso, "ru-RU"));
  });

  it("невалидная дата — пустая строка, без ошибки", () => {
    assert.strictEqual(getRelativeTime("not-a-date", ruDict(), NOW), "");
    assert.strictEqual(getRelativeTime("", ruDict(), NOW), "");
    assert.strictEqual(getRelativeTime(undefined, ruDict(), NOW), "");
    assert.strictEqual(getRelativeTime(null, ruDict(), NOW), "");
  });

  it("now задаёт точку отсчёта (заменяет внутреннюю дату)", () => {
    const fixed = new Date("2026-01-01T00:10:00.000Z").getTime();
    assert.strictEqual(
      getRelativeTime(new Date("2026-01-01T00:05:00.000Z").toISOString(), ruDict(), fixed),
      "5 минут назад"
    );
    const oldIso = new Date("2025-12-01T00:00:00.000Z").toISOString();
    assert.strictEqual(getRelativeTime(oldIso, ruDict(), fixed), absolute(oldIso, "ru-RU"));
    const future = new Date(fixed + 60000).toISOString();
    assert.strictEqual(getRelativeTime(future, ruDict(), fixed), "только что");
  });
});

// ---------- мини-шим DOM для теста карточки без браузера ----------

class TestElement {
  constructor(tagName) {
    this.tagName = String(tagName).toUpperCase();
    this.children = [];
    this.attrs = {};
    this.classSet = new Set();
    this.dataset = {};
    this.textContent = "";
    this.title = "";
    this._parent = null;
    this.listeners = {};
    this.innerHTMLValue = "";
  }

  get className() {
    return [...this.classSet].join(" ");
  }

  set className(value) {
    this.classSet = new Set(String(value).split(/\s+/).filter(Boolean));
  }

  get classList() {
    const self = this;
    return {
      add: (...names) => names.forEach(n => self.classSet.add(n)),
      remove: (...names) => names.forEach(n => self.classSet.delete(n)),
      contains: n => self.classSet.has(n),
      toggle: (n, force) => {
        const has = self.classSet.has(n);
        if (force === undefined) force = !has;
        force ? self.classSet.add(n) : self.classSet.delete(n);
        return force;
      }
    };
  }

  setAttribute(name, value) {
    this.attrs[name] = String(value);
  }

  getAttribute(name) {
    return this.attrs[name];
  }

  appendChild(child) {
    child._parent = this;
    this.children.push(child);
    return child;
  }

  remove() {
    if (this._parent) {
      this._parent.children = this._parent.children.filter(c => c !== this);
      this._parent = null;
    }
  }

  closest(selector) {
    let node = this._parent;
    while (node) {
      if (matches(node, selector)) return node;
      node = node._parent;
    }
    return null;
  }

  addEventListener(type, handler) {
    (this.listeners[type] || (this.listeners[type] = [])).push(handler);
  }

  querySelectorAll(selector) {
    const out = [];
    (function walk(node) {
      for (const child of node.children) {
        if (matches(child, selector)) out.push(child);
        walk(child);
      }
    })(this);
    return out;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0];
  }

  set innerHTML(value) {
    this.children = [];
    this.textContent = "";
    this.innerHTMLValue = String(value);
  }

  get innerHTML() {
    return this.innerHTMLValue;
  }
}

function matches(el, selector) {
  if (selector.startsWith(".")) return el.classSet.has(selector.slice(1));
  return el.tagName === selector.toUpperCase();
}

function querySelectorAll(root, selector) {
  const out = [];
  (function walk(node) {
    for (const child of node.children) {
      if (matches(child, selector)) out.push(child);
      walk(child);
    }
  })(root);
  return out;
}

function querySelector(root, selector) {
  return querySelectorAll(root, selector)[0];
}

function makeDocument() {
  const feedEl = new TestElement("div");
  return {
    getElementById: id => (id === "news-feed" ? feedEl : null),
    createElement: tagName => new TestElement(tagName),
    get feedEl() {
      return feedEl;
    }
  };
}

describe("карточка новости (DOM)", () => {
  const now = new Date("2026-12-29T12:00:00.000Z").getTime();
  // renderFeed берёт словарь через t() — используем тот же источник, чтобы
  // ожидаемый текст не зависел от языка окружения.
  const dict = t();

  const item = {
    id: "fain_card_1",
    title: "Заголовок новости",
    url: "https://example.com/1",
    source: "Тестовый источник",
    summary: "Краткое описание новости",
    publishedAt: iso(3 * 60 * 60000) // 3 часа назад относительно now
  };
  const expectedTime = getRelativeTime(item.publishedAt, dict, now);

  it("ровно один .news-relative в карточке, внутри .news-meta", () => {
    globalThis.document = makeDocument();
    const feed = globalThis.document.getElementById("news-feed");
    renderFeed([item], {}, now);

    const cards = querySelectorAll(feed, ".news-item");
    assert.strictEqual(cards.length, 1);

    const times = querySelectorAll(feed, ".news-relative");
    assert.strictEqual(times.length, 1, "должен быть ровно один элемент времени");

    const timeEl = times[0];
    assert.strictEqual(timeEl.tagName, "TIME");
    assert.strictEqual(timeEl.getAttribute("datetime"), item.publishedAt);
    assert.strictEqual(timeEl.textContent, expectedTime);

    const meta = querySelector(cards[0], ".news-meta");
    assert.ok(meta.children.includes(timeEl),
      "время должно находиться внутри .news-meta");

    const published = new Date(item.publishedAt);
    assert.strictEqual(
      timeEl.title,
      published.toLocaleString(dict.locale, {
        day: "2-digit", month: "2-digit", year: "numeric",
        hour: "2-digit", minute: "2-digit"
      })
    );
    assert.strictEqual(timeEl.listeners.click, undefined, "время не кликабельное");
  });

  it("повторный renderFeed не плодит дубликаты .news-relative", () => {
    globalThis.document = makeDocument();
    const feed = globalThis.document.getElementById("news-feed");

    renderFeed([item], {}, now);
    assert.strictEqual(querySelectorAll(feed, ".news-relative").length, 1);

    renderFeed([item], {}, now);
    assert.strictEqual(querySelectorAll(feed, ".news-relative").length, 1);
    assert.strictEqual(querySelectorAll(feed, ".news-item").length, 1);
  });

  it("клик по времени не отмечает новость прочитанной", async () => {
    globalThis.document = makeDocument();
    const feed = globalThis.document.getElementById("news-feed");
    renderFeed([item], {}, now);

    const timeEl = querySelector(feed, ".news-relative");
    const desc = querySelector(feed, ".news-description");
    const before = querySelectorAll(feed, ".news-item").length;

    // Клик по времени: обработчиков нет, карточка остаётся на месте.
    (timeEl.listeners.click || []).forEach(handler => handler({ preventDefault() {} }));
    assert.strictEqual(querySelectorAll(feed, ".news-item").length, before);

    // Клик по описанию — новость исчезает (асинхронная анимация удаления).
    (desc.listeners.click || []).forEach(handler => handler());
    await new Promise(resolve => setTimeout(resolve, 400));
    assert.strictEqual(querySelectorAll(feed, ".news-item").length, 0);
  });
});
