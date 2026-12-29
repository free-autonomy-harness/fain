import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { getRelativeTime, renderFeed } from "../js/feed.js";
import { t, I18N } from "../js/data.js";

const NOW = new Date("2026-12-29T12:00:00Z").getTime();
const ABSOLUTE_OPTS = {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit"
};

function ruDict() {
  return { locale: "ru-RU", time: I18N.ru.time };
}
function enDict() {
  return { locale: "en-US", time: I18N.en.time };
}
function zhDict() {
  return { locale: "zh-CN", time: I18N.zh.time };
}
function iso(offsetMs) {
  return new Date(NOW + offsetMs).toISOString();
}
function absolute(d, locale) {
  return d.toLocaleString(locale, ABSOLUTE_OPTS);
}

// ---------- getRelativeTime: фиксированное now ----------

describe("getRelativeTime с фиксированным now", () => {
  it("меняется в зависимости от переданного now (тестируемо)", () => {
    const published = iso(-5 * 60 * 1000);
    assert.strictEqual(getRelativeTime(published, ruDict(), NOW), "5 минут назад");
    assert.strictEqual(
      getRelativeTime(published, ruDict(), NOW - 4 * 60 * 60 * 1000),
      "только что"
    );
  });

  it("< 1 минуты — justNow (в т.ч. будущая дата)", () => {
    const d = ruDict();
    assert.strictEqual(getRelativeTime(iso(-30), d, NOW), d.time.justNow);
    assert.strictEqual(getRelativeTime(iso(-59999), d, NOW), d.time.justNow);
    assert.strictEqual(getRelativeTime(iso(5 * 60 * 1000), d, NOW), d.time.justNow);
  });

  it("минуты с русскими склонениями", () => {
    const d = ruDict();
    const cases = [
      [iso(-1 * 60 * 1000), "1 минута назад"],
      [iso(-2 * 60 * 1000), "2 минуты назад"],
      [iso(-5 * 60 * 1000), "5 минут назад"],
      [iso(-21 * 60 * 1000), "21 минута назад"],
      [iso(-22 * 60 * 1000), "22 минуты назад"],
      [iso(-25 * 60 * 1000), "25 минут назад"],
      [iso(-44 * 60 * 1000), "44 минуты назад"],
      [iso(-59 * 60 * 1000), "59 минут назад"]
    ];
    for (const [published, expected] of cases) {
      assert.strictEqual(getRelativeTime(published, d, NOW), expected);
    }
  });

  it("часы с русскими склонениями", () => {
    const d = ruDict();
    assert.strictEqual(getRelativeTime(iso(-1 * 60 * 60 * 1000), d, NOW), "1 час назад");
    assert.strictEqual(getRelativeTime(iso(-3 * 60 * 60 * 1000), d, NOW), "3 часа назад");
    assert.strictEqual(getRelativeTime(iso(-5 * 60 * 60 * 1000), d, NOW), "5 часов назад");
    assert.strictEqual(getRelativeTime(iso(-23 * 60 * 60 * 1000), d, NOW), "23 часа назад");
  });

  it("дни до 30 включительно с русскими склонениями", () => {
    const d = ruDict();
    assert.strictEqual(getRelativeTime(iso(-1 * 24 * 60 * 60 * 1000), d, NOW), "1 день назад");
    assert.strictEqual(getRelativeTime(iso(-2 * 24 * 60 * 60 * 1000), d, NOW), "2 дня назад");
    assert.strictEqual(getRelativeTime(iso(-5 * 24 * 60 * 60 * 1000), d, NOW), "5 дней назад");
    assert.strictEqual(
      getRelativeTime(iso(-30 * 24 * 60 * 60 * 1000), d, NOW),
      "30 дней назад"
    );
  });

  it("en / zh без склонений", () => {
    assert.strictEqual(
      getRelativeTime(iso(-5 * 60 * 1000), enDict(), NOW),
      "5 minutes ago"
    );
    assert.strictEqual(
      getRelativeTime(iso(-3 * 60 * 60 * 1000), enDict(), NOW),
      "3 hours ago"
    );
    assert.strictEqual(
      getRelativeTime(iso(-2 * 24 * 60 * 60 * 1000), enDict(), NOW),
      "2 days ago"
    );

    assert.strictEqual(
      getRelativeTime(iso(-5 * 60 * 1000), zhDict(), NOW),
      "5 分钟前"
    );
    assert.strictEqual(
      getRelativeTime(iso(-3 * 60 * 60 * 1000), zhDict(), NOW),
      "3 小时前"
    );
    assert.strictEqual(
      getRelativeTime(iso(-2 * 24 * 60 * 60 * 1000), zhDict(), NOW),
      "2 天前"
    );
  });

  it("старше 30 дней — абсолютная дата в локали", () => {
    const published = iso(-31 * 24 * 60 * 60 * 1000);
    const date = new Date(published);
    assert.strictEqual(
      getRelativeTime(published, ruDict(), NOW),
      absolute(date, "ru-RU")
    );
    assert.strictEqual(
      getRelativeTime(published, enDict(), NOW),
      absolute(date, "en-US")
    );
    assert.strictEqual(
      getRelativeTime(published, zhDict(), NOW),
      absolute(date, "zh-CN")
    );
    assert.ok(
      !/минут|час|день|дня|дней|минута|минуты/.test(
        getRelativeTime(published, ruDict(), NOW)
      )
    );
  });

  it("невалидная дата — пустая строка, без исключений", () => {
    const d = ruDict();
    for (const bad of ["not-a-date", "", null, undefined, new Date("")]) {
      assert.doesNotThrow(() => getRelativeTime(bad, d, NOW));
      assert.strictEqual(getRelativeTime(bad, d, NOW), "");
    }
  });

  it("now принимает число и Date одинаково", () => {
    const published = iso(-2 * 60 * 60 * 1000);
    assert.strictEqual(
      getRelativeTime(published, ruDict(), NOW),
      "2 часа назад"
    );
    assert.strictEqual(
      getRelativeTime(published, ruDict(), new Date(NOW)),
      "2 часа назад"
    );
  });
});

// ---------- мини-DOM для проверки карточки без браузера ----------

class ElementShim {
  constructor(tag = "div") {
    this.tag = tag;
    this.tagName = tag.toUpperCase();
    this.children = [];
    this._parentNode = null;
    this._classList = new Set();
    this._text = null;
    this.attrs = {};
    this.listeners = {};
    this._dataset = {};
  }

  get className() {
    return [...this._classList].join(" ");
  }
  set className(value) {
    this._classList = new Set(String(value).split(/\s+/).filter(Boolean));
  }

  get classList() {
    const self = this;
    return {
      add: (...cs) => cs.forEach((c) => self._classList.add(c)),
      remove: (...cs) => cs.forEach((c) => self._classList.delete(c)),
      contains: (c) => self._classList.has(c),
      toggle: (c) => {
        const present = self._classList.has(c);
        if (present) self._classList.delete(c);
        else self._classList.add(c);
        return !present;
      }
    };
  }

  get dataset() {
    return this._dataset;
  }

  get id() {
    return this.getAttribute("id");
  }
  set id(value) {
    this.setAttribute("id", value);
  }

  get textContent() {
    if (this._text !== null) return this._text;
    return this.children.map((c) => c.textContent).join("");
  }
  set textContent(value) {
    this.children = [];
    this._text = String(value);
  }

  get innerHTML() {
    return "";
  }
  set innerHTML(value) {
    this.children = [];
    this._text = null;
  }

  setAttribute(name, value) {
    this.attrs[name] = String(value);
    if (name === "class") this.className = value;
    if (name.startsWith("data-")) this._dataset[name.slice(5)] = String(value);
  }
  getAttribute(name) {
    return name in this.attrs ? this.attrs[name] : null;
  }
  hasAttribute(name) {
    return name in this.attrs;
  }
  removeAttribute(name) {
    delete this.attrs[name];
  }

  addEventListener(type, fn) {
    (this.listeners[type] || (this.listeners[type] = [])).push(fn);
  }
  removeEventListener(type, fn) {
    const list = this.listeners[type];
    if (!list) return;
    const i = list.indexOf(fn);
    if (i !== -1) list.splice(i, 1);
  }

  appendChild(child) {
    if (child._parentNode) {
      const siblings = child._parentNode.children;
      const i = siblings.indexOf(child);
      if (i !== -1) siblings.splice(i, 1);
    }
    child._parentNode = this;
    this.children.push(child);
    return child;
  }

  remove() {
    if (this._parentNode) {
      const siblings = this._parentNode.children;
      const i = siblings.indexOf(this);
      if (i !== -1) siblings.splice(i, 1);
      this._parentNode = null;
    }
  }

  matches(selector) {
    if (selector.startsWith(".")) {
      return selector.split(".").filter(Boolean).every((c) => this._classList.has(c));
    }
    if (selector.startsWith("#")) {
      return this.attrs.id === selector.slice(1);
    }
    return this.tagName === selector;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }

  querySelectorAll(selector) {
    const out = [];
    const walk = (node) => {
      for (const child of node.children) {
        if (child.matches(selector)) out.push(child);
        walk(child);
      }
    };
    walk(this);
    return out;
  }

  closest(selector) {
    let node = this._parentNode;
    while (node) {
      if (node.matches(selector)) return node;
      node = node._parentNode;
    }
    return null;
  }
}

class DocumentShim extends ElementShim {
  constructor() {
    super("#document");
    this.documentElement = this;
    this.head = new ElementShim("head");
    this.body = new ElementShim("body");
    this.appendChild(this.head);
    this.appendChild(this.body);
  }
  createElement(tag) {
    return new ElementShim(tag);
  }
  getElementById(id) {
    let found = null;
    const walk = (node) => {
      for (const child of node.children) {
        if (child.getAttribute("id") === id) {
          found = child;
          return true;
        }
        if (walk(child)) return true;
      }
      return false;
    };
    walk(this);
    return found;
  }
}

function installDocument(doc) {
  const previous = globalThis.document;
  globalThis.document = doc;
  return () => {
    globalThis.document = previous;
  };
}

function makeItem(id, publishedAt) {
  return {
    id,
    title: `News ${id}`,
    url: `https://example.com/${id}`,
    source: "Test Source",
    summary: "summary text",
    publishedAt
  };
}

describe("renderFeed — время публикации в карточке", () => {
  it("ровно один .news-relative: time, datetime, absolute title, без клика", () => {
    const doc = new DocumentShim();
    const feed = new ElementShim("section");
    feed.id = "news-feed";
    doc.body.appendChild(feed);
    const restore = installDocument(doc);
    try {
      const dict = t();
      const base = Date.now();
      const item = makeItem("fain_card_1", new Date(base - 2 * 60 * 60 * 1000).toISOString());

      renderFeed([item], {});

      const times = feed.querySelectorAll(".news-relative");
      assert.strictEqual(times.length, 1, "должен быть ровно один .news-relative");

      const time = times[0];
      assert.strictEqual(time.tag, "time");
      assert.strictEqual(time.getAttribute("datetime"), item.publishedAt);
      assert.strictEqual(
        time.textContent,
        getRelativeTime(item.publishedAt, dict, base)
      );
      assert.ok(time.title, "title с абсолютной датой должен быть заполнен");
      assert.ok(time.title.includes("2026"), "в title есть год");
      assert.strictEqual(time.title, absolute(new Date(item.publishedAt), dict.locale));
      assert.strictEqual(time.listeners.click, undefined, "клик по времени не отмечает прочитанной");

      const cards = feed.querySelectorAll(".news-item");
      assert.strictEqual(cards.length, 1);
      assert.strictEqual(cards[0].querySelectorAll(".news-relative").length, 1);

      const descs = feed.querySelectorAll(".news-description");
      assert.strictEqual(descs.length, 1);
      assert.ok(descs[0].listeners.click, "описание по-прежнему помечает прочитанным");
    } finally {
      restore();
    }
  });

  it("повторный renderFeed не плодит дубли .news-relative", () => {
    const doc = new DocumentShim();
    const feed = new ElementShim("section");
    feed.id = "news-feed";
    doc.body.appendChild(feed);
    const restore = installDocument(doc);
    try {
      const dict = t();
      const base = Date.now();
      const items = [
        makeItem("fain_card_1", new Date(base - 5 * 60 * 1000).toISOString()),
        makeItem("fain_card_2", new Date(base - 180 * 60 * 1000).toISOString())
      ];

      renderFeed(items, {});
      renderFeed(items, {});

      assert.strictEqual(feed.querySelectorAll(".news-item").length, 2);
      const times = feed.querySelectorAll(".news-relative");
      assert.strictEqual(times.length, 2, "нет дублей .news-relative при повторном рендере");
      assert.strictEqual(
        times[0].textContent,
        getRelativeTime(items[0].publishedAt, dict, base)
      );
      assert.strictEqual(
        times[1].textContent,
        getRelativeTime(items[1].publishedAt, dict, base)
      );
      assert.strictEqual(times[0].getAttribute("datetime"), items[0].publishedAt);
      assert.strictEqual(times[1].getAttribute("datetime"), items[1].publishedAt);
    } finally {
      restore();
    }
  });
});
