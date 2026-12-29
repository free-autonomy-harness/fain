import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { renderFeed } from "../js/feed.js";

// ---------- мини-шим DOM, достаточный для renderFeed (без npm-зависимостей) ----------

const VOID_TAGS = new Set(["br", "img", "input", "meta", "link", "hr"]);

function matches(el, selector) {
  const cm = selector.match(/^([a-zA-Z][\w-]*)\.([\w-]+)$/);
  if (cm) {
    return el.tagName.toLowerCase() === cm[1].toLowerCase() && el._classList.has(cm[2]);
  }
  if (selector.startsWith(".")) {
    return selector.slice(1).split(".").filter(Boolean).every(cls => el._classList.has(cls));
  }
  const m = selector.match(/^\[([\w-]+)="([^"]*)"\]$/);
  if (m) return el.getAttribute(m[1]) === m[2];
  return el.tagName.toLowerCase() === selector.toLowerCase();
}

class Element {
  constructor(tagName) {
    this.tagName = String(tagName).toUpperCase();
    this._attrs = new Map();
    this._classList = new Set();
    this._children = [];
    this._parentNode = null;
    this._text = null;
    this._dataset = {};
    this._listeners = {};
    this.title = "";
  }
  get id() { return this.getAttribute("id"); }
  set id(value) { this.setAttribute("id", String(value)); }
  get className() { return [...this._classList].join(" "); }
  set className(value) {
    this._classList = new Set(String(value).split(/\s+/).filter(Boolean));
  }
  get classList() {
    const self = this;
    return {
      add: (...names) => names.forEach(n => self._classList.add(n)),
      remove: (...names) => names.forEach(n => self._classList.delete(n)),
      contains: n => self._classList.has(n),
      toggle: (n, force) => {
        const target = force === undefined ? !self._classList.has(n) : Boolean(force);
        if (target) self._classList.add(n); else self._classList.delete(n);
        return target;
      }
    };
  }
  get dataset() { return this._dataset; }
  get parentElement() {
    return this._parentNode && this._parentNode.tagName !== "#document" ? this._parentNode : null;
  }
  setAttribute(k, v) {
    this._attrs.set(k, String(v));
    if (k === "class") this.className = String(v);
    if (k.startsWith("data-")) this._dataset[k.slice(5)] = String(v);
  }
  getAttribute(k) { return this._attrs.has(k) ? this._attrs.get(k) : null; }
  appendChild(c) {
    if (c._parentNode) {
      const siblings = c._parentNode._children;
      const i = siblings.indexOf(c);
      if (i !== -1) siblings.splice(i, 1);
    }
    c._parentNode = this;
    this._children.push(c);
    return c;
  }
  removeChild(c) {
    const i = this._children.indexOf(c);
    if (i !== -1) this._children.splice(i, 1);
    c._parentNode = null;
  }
  remove() {
    if (this._parentNode) {
      this._parentNode.removeChild(this);
    }
  }
  querySelector(selector) {
    const found = this.querySelectorAll(selector);
    return found[0] || null;
  }
  querySelectorAll(selector) {
    const found = [];
    const walk = (node) => {
      for (const child of node._children) {
        if (child._isTextNode) continue;
        if (matches(child, selector)) found.push(child);
        walk(child);
      }
    };
    walk(this);
    return found;
  }
  closest(selector) {
    let node = this;
    while (node) {
      if (matches(node, selector)) return node;
      node = node._parentNode;
    }
    return null;
  }
  addEventListener(type, fn) {
    (this._listeners[type] ||= []).push(fn);
  }
  removeEventListener() {}
  click() {
    for (const fn of (this._listeners["click"] || [])) fn({ preventDefault() {} });
  }
  set textContent(value) {
    this._children = [];
    this._text = String(value);
  }
  get textContent() {
    if (this._text !== null) return this._text;
    return this._children.map(c => c.textContent).join("");
  }
  set innerHTML(value) {
    this._children = [];
    this._text = null;
  }
  get innerHTML() { return ""; }
}

class Document extends Element {
  constructor() {
    super("#document");
    this._byId = new Map();
  }
  createElement(tag) { return new Element(tag); }
  createDocumentFragment() {
    const frag = new Element("#fragment");
    frag._isFragment = true;
    return frag;
  }
  getElementById(id) { return this._byId.get(id) || null; }
  _registerById(el) {
    const id = el.getAttribute("id");
    if (id) this._byId.set(id, el);
  }
}

const doc = new Document();
const feedEl = doc.createElement("section");
feedEl.id = "news-feed";
feedEl.className = "news-feed";
doc._registerById(feedEl);
doc.appendChild(feedEl);

globalThis.document = doc;
globalThis.window = { addEventListener() {}, removeEventListener() {} };

// Русский словарь по умолчанию для t() внутри renderFeed.
Object.defineProperty(globalThis, "navigator", {
  value: { language: "ru-RU" },
  configurable: true
});

function makeItem(id, offsetMs) {
  return {
    id,
    title: `News ${id}`,
    url: `https://example.com/${id}`,
    source: `Source ${id}`,
    summary: `Summary ${id}`,
    publishedAt: new Date(Date.now() - offsetMs).toISOString()
  };
}

const renderNow = Date.now();
const items = [
  makeItem("a", 5 * 60 * 1000),     // 5 минут назад
  makeItem("b", 3 * 60 * 60 * 1000)  // 3 часа назад
];

describe("карточка новости: .news-relative", () => {
  it("ровно один .news-relative на карточку с datetime и абсолютной датой в title", () => {
    renderFeed(items, {});
    const cards = doc.querySelectorAll(".news-item");
    assert.strictEqual(cards.length, 2);

    for (const card of cards) {
      const times = card.querySelectorAll("time.news-relative");
      assert.strictEqual(times.length, 1, "ровно один .news-relative в карточке");
      const time = times[0];
      const item = items.find(i => i.id === card.dataset.id);
      assert.ok(item, "карточка связана с item");
      assert.strictEqual(time.getAttribute("datetime"), item.publishedAt, "datetime заполнен ISO");
      assert.ok(time.textContent.trim().length > 0, "текст относительного времени не пуст");
      assert.ok(time.title, "title — абсолютная дата");
      assert.ok(time.title.includes(new Date(item.publishedAt).getFullYear().toString()), "title содержит год");
    }
  });

  it("текст соответствует времени публикации на момент рендера", () => {
    renderFeed(items, {});
    const times = doc.querySelectorAll("time.news-relative");
    assert.strictEqual(times.length, 2);
    assert.strictEqual(times[0].textContent, "5 минут назад");
    assert.strictEqual(times[1].textContent, "3 часа назад");
  });

  it("повторный renderFeed не плодит дубли .news-relative", () => {
    renderFeed(items, {});
    const first = doc.querySelectorAll("time.news-relative").length;
    const firstCards = doc.querySelectorAll(".news-item").length;
    assert.strictEqual(first, 2);
    assert.strictEqual(firstCards, 2);

    renderFeed(items, {});
    assert.strictEqual(doc.querySelectorAll("time.news-relative").length, 2, "нет дублей после повторного рендера");
    assert.strictEqual(doc.querySelectorAll(".news-item").length, 2, "количество карточек не выросло");
  });

  it("клик по времени не отмечает новость прочитанной", () => {
    renderFeed(items, {});
    const timeEls = doc.querySelectorAll("time.news-relative");
    assert.strictEqual(timeEls.length, 2);

    const before = doc.querySelectorAll(".news-item").length;
    timeEls[0].click();
    const after = doc.querySelectorAll(".news-item").length;

    assert.strictEqual((timeEls[0]._listeners.click || []).length, 0, "нет слушателя click на time");
    assert.strictEqual(after, before, "карточка не удалена после клика по времени");
  });
});
