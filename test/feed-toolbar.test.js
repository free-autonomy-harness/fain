// Поведенческие тесты панели #feed-toolbar и обратимости порядка карточек
// на мини-шиме DOM (без npm-зависимостей).
import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import {
  renderFeed,
  ensureFeedToolbar,
  SORT_ORDER_NEW,
  SORT_ORDER_OLD
} from "../js/feed.js";

// ---------- мини-шим DOM (субсет, достаточный для js/feed.js) ----------

function camelCase(name) {
  return name.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}

const VOID_TAGS = new Set(["br", "img", "input", "meta", "link", "hr"]);

class Element {
  constructor(tagName) {
    this.tagName = tagName;
    this._attrs = new Map();
    this._classList = new Set();
    this._children = [];
    this._parentNode = null;
    this._listeners = {};
    this._text = null;
    this._dataset = {};
  }

  get parentElement() {
    return this._parentNode && this._parentNode.tagName !== "#document"
      ? this._parentNode
      : null;
  }

  get parentNode() {
    return this._parentNode;
  }

  get id() {
    return this.getAttribute("id");
  }

  set id(value) {
    this.setAttribute("id", value);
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
      add: (...names) => names.forEach(n => self._classList.add(n)),
      remove: (...names) => names.forEach(n => self._classList.delete(n)),
      contains: n => self._classList.has(n),
      toggle: (n, force) => {
        const target = force === undefined ? !self._classList.has(n) : Boolean(force);
        if (target) self._classList.add(n);
        else self._classList.delete(n);
        return target;
      }
    };
  }

  get dataset() {
    return this._dataset;
  }

  get textContent() {
    if (this._text !== null) return this._text;
    return this._children.map(c => c.textContent).join("");
  }

  set textContent(value) {
    this._children = [];
    this._text = String(value);
  }

  get innerHTML() {
    return "";
  }

  set innerHTML(value) {
    this._children = [];
    this._text = null;
    if (value !== "") {
      for (const node of parseHTML(String(value))) this.appendChild(node);
    }
  }

  appendChild(child) {
    if (child && child._isFragment) {
      for (const node of [...child._children]) this.appendChild(node);
      child._children = [];
      return child;
    }
    if (child._parentNode) {
      const siblings = child._parentNode._children;
      const i = siblings.indexOf(child);
      if (i !== -1) siblings.splice(i, 1);
    }
    child._parentNode = this;
    this._children.push(child);
    return child;
  }

  insertBefore(newChild, refChild) {
    if (newChild._parentNode) {
      const siblings = newChild._parentNode._children;
      const i = siblings.indexOf(newChild);
      if (i !== -1) siblings.splice(i, 1);
    }
    const siblings = this._children;
    const i = refChild ? siblings.indexOf(refChild) : -1;
    if (i === -1) siblings.push(newChild);
    else siblings.splice(i, 0, newChild);
    newChild._parentNode = this;
    return newChild;
  }

  remove() {
    if (this._parentNode) {
      const siblings = this._parentNode._children;
      const i = siblings.indexOf(this);
      if (i !== -1) siblings.splice(i, 1);
      this._parentNode = null;
    }
  }

  contains(other) {
    let node = other;
    while (node) {
      if (node === this) return true;
      node = node._parentNode;
    }
    return false;
  }

  setAttribute(name, value) {
    const v = String(value);
    this._attrs.set(name, v);
    if (name === "class") this._classList = new Set(v.split(/\s+/).filter(Boolean));
    if (name.startsWith("data-")) this._dataset[camelCase(name.slice(5))] = v;
  }

  getAttribute(name) {
    return this._attrs.has(name) ? this._attrs.get(name) : null;
  }

  hasAttribute(name) {
    return this._attrs.has(name);
  }

  addEventListener(type, fn) {
    (this._listeners[type] ||= []).push(fn);
  }

  removeEventListener(type, fn) {
    const list = this._listeners[type];
    if (!list) return;
    const i = list.indexOf(fn);
    if (i !== -1) list.splice(i, 1);
  }

  dispatchEvent(event) {
    const list = this._listeners[event.type];
    if (list) for (const fn of [...list]) fn(event);
    return true;
  }

  focus() {}

  _dfs(collect) {
    for (const child of this._children) {
      if (child._isTextNode) continue;
      collect(child);
      child._dfs(collect);
    }
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }

  querySelectorAll(selector) {
    const found = [];
    this._dfs(el => found.push(el));
    return found.filter(el => matchesSelector(el, selector));
  }

  closest(selector) {
    let node = this;
    while (node) {
      if (matchesSelector(node, selector)) return node;
      node = node._parentNode;
    }
    return null;
  }
}

class Document extends Element {
  constructor() {
    super("#document");
  }

  createElement(tag) {
    return new Element(tag);
  }

  getElementById(id) {
    const found = [];
    this._dfs(el => found.push(el));
    return found.find(el => el.getAttribute("id") === id) || null;
  }
}

class Event {
  constructor(type) {
    this.type = type;
  }
}

class Storage {
  constructor() {
    this._map = new Map();
  }
  getItem(key) {
    return this._map.has(String(key)) ? this._map.get(String(key)) : null;
  }
  setItem(key, value) {
    this._map.set(String(key), String(value));
  }
  removeItem(key) {
    this._map.delete(String(key));
  }
}

function matchOne(el, part) {
  const attrMatch = part.match(/^\[([\w-]+)="([^"]*)"\]$/);
  if (attrMatch) return el.getAttribute(attrMatch[1]) === attrMatch[2];
  if (part.startsWith(".")) {
    return part
      .split(".")
      .filter(Boolean)
      .every(cls => el._classList.has(cls));
  }
  if (part.startsWith("#")) return el.getAttribute("id") === part.slice(1);
  return el.tagName === part;
}

function matchesSelector(el, selector) {
  const parts = selector.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return matchOne(el, parts[0]);
  // descendent комбинатор: ищем цепочку предков от внутренней к внешней
  const last = parts[parts.length - 1];
  let node = el;
  while (node) {
    if (matchOne(node, last)) {
      let ok = true;
      let ancestor = node._parentNode;
      for (let i = parts.length - 2; i >= 0; i--) {
        while (ancestor && !matchOne(ancestor, parts[i])) ancestor = ancestor._parentNode;
        if (!ancestor) { ok = false; break; }
        ancestor = ancestor._parentNode;
      }
      if (ok) return true;
    }
    node = node._parentNode;
  }
  return false;
}

function parseHTML(html) {
  const roots = [];
  const stack = [];
  const tokenRe =
    /<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:\s+[\w-]+(?:="[^"]*")?)\s*)\/?>|([^<]+)/g;
  let m;
  while ((m = tokenRe.exec(html)) !== null) {
    if (m[4] !== undefined) {
      if (stack.length) {
        const node = new Element("#text");
        node._isTextNode = true;
        node._text = m[4];
        stack[stack.length - 1]._children.push(node);
        node._parentNode = stack[stack.length - 1];
      }
      continue;
    }
    if (m[1] !== undefined) {
      stack.pop();
      continue;
    }
    const tag = m[2];
    const attrs = m[3] || "";
    const el = new Element(tag);
    for (const am of attrs.matchAll(/([\w-]+)(?:="([^"]*)")?/g)) {
      el.setAttribute(am[1], am[2] ?? "");
    }
    if (stack.length) stack[stack.length - 1].appendChild(el);
    else roots.push(el);
    if (!VOID_TAGS.has(tag)) stack.push(el);
  }
  return roots;
}

function buildPage({ lang = "ru" } = {}) {
  const storage = new Storage();
  storage.setItem("fain_lang_v1", lang);
  globalThis.localStorage = storage;

  const doc = new Document();
  const html = new Element("html");
  const head = new Element("head");
  const body = new Element("body");
  doc.appendChild(html);
  html.appendChild(head);
  html.appendChild(body);

  const feed = new Element("section");
  feed.id = "news-feed";
  feed.className = "news-feed";
  body.appendChild(feed);

  doc.documentElement = html;
  doc.head = head;
  doc.body = body;
  globalThis.document = doc;
  return { doc, storage, feed };
}

const items = [
  {
    id: "a",
    title: "A",
    url: "https://example.com/a",
    source: "s",
    summary: "sum A",
    publishedAt: "2026-12-29T08:00:00Z"
  },
  {
    id: "b",
    title: "B",
    url: "https://example.com/b",
    source: "s",
    summary: "sum B",
    publishedAt: "2026-12-29T09:00:00Z"
  },
  {
    id: "c",
    title: "C",
    url: "https://example.com/c",
    source: "s",
    summary: "sum C",
    publishedAt: "2026-12-29T10:00:00Z"
  }
];

function cardIds(feed) {
  return feed.querySelectorAll(".news-item").map(c => c.dataset.id);
}

function groupCount(feed) {
  return feed.querySelectorAll(".time-group").length;
}

describe("feed toolbar + порядок карточек", () => {
  it("создаёт #feed-toolbar перед #news-feed с одним <select> и aria-label", () => {
    const { doc, feed } = buildPage();
    const toolbar = ensureFeedToolbar({ initialOrder: SORT_ORDER_NEW });
    assert.ok(toolbar, "панель должна создаться");
    assert.strictEqual(toolbar.id, "feed-toolbar");
    assert.strictEqual(toolbar.className, "feed-toolbar");
    assert.strictEqual(
      doc.body._children.indexOf(toolbar) < doc.body._children.indexOf(feed),
      true,
      "панель должна быть над лентой"
    );
    const select = toolbar.querySelector("select");
    assert.ok(select, "в панели должен быть <select>");
    assert.strictEqual(select.hasAttribute("aria-label"), true, "у контрола должен быть aria-label");
    assert.strictEqual(select.getAttribute("aria-label"), "Порядок новостей в группе");
    assert.strictEqual(select.value, SORT_ORDER_NEW);
    assert.strictEqual(select.querySelectorAll("option").length, 2);

    ensureFeedToolbar({ initialOrder: SORT_ORDER_NEW });
    assert.strictEqual(
      toolbar.querySelectorAll("select").length,
      1,
      "повторный вызов не дублирует селект"
    );
  });

  it("initialOrder 'old' выбирает опцию «сначала старые»", () => {
    const { feed } = buildPage();
    const toolbar = ensureFeedToolbar({ initialOrder: SORT_ORDER_OLD });
    assert.strictEqual(toolbar.querySelector("select").value, SORT_ORDER_OLD);
  });

  it("переключение туда-обратно возвращает исходный порядок карточек, группы не ломаются", () => {
    const { feed } = buildPage();
    const readMap = {};

    renderFeed(items, readMap, { order: SORT_ORDER_NEW });
    assert.deepStrictEqual(cardIds(feed), ["c", "b", "a"]);
    assert.strictEqual(groupCount(feed), 1);

    renderFeed(items, readMap, { order: SORT_ORDER_OLD });
    assert.deepStrictEqual(cardIds(feed), ["a", "b", "c"]);
    assert.strictEqual(groupCount(feed), 1);

    renderFeed(items, readMap, { order: SORT_ORDER_NEW });
    assert.deepStrictEqual(cardIds(feed), ["c", "b", "a"]);
    assert.strictEqual(groupCount(feed), 1);
    assert.ok(
      feed.querySelector(".time-group .time-divider"),
      "разделитель группы на месте"
    );
    assert.strictEqual(
      feed.querySelectorAll(".news-analysis-wrap.open").length,
      0,
      "ИИ-анализы не открыты"
    );
  });

  it("переключение через селект панели перерисовывает ленту без потери карточек", () => {
    const { feed } = buildPage();
    const readMap = {};
    const toolbar = ensureFeedToolbar({ initialOrder: SORT_ORDER_NEW });
    const select = toolbar.querySelector("select");

    renderFeed(items, readMap, { order: select.value });
    assert.deepStrictEqual(cardIds(feed), ["c", "b", "a"]);

    select.value = SORT_ORDER_OLD;
    select.dispatchEvent(new Event("change"));
    renderFeed(items, readMap, { order: select.value });
    assert.deepStrictEqual(cardIds(feed), ["a", "b", "c"]);
    assert.strictEqual(groupCount(feed), 1);

    select.value = SORT_ORDER_NEW;
    select.dispatchEvent(new Event("change"));
    renderFeed(items, readMap, { order: select.value });
    assert.deepStrictEqual(cardIds(feed), ["c", "b", "a"]);
    assert.strictEqual(groupCount(feed), 1);
  });

  it("пустые и битые даты уходят в конец группы в обоих порядках", () => {
    const mixed = [
      { id: "ok", title: "Ok", url: "https://example.com/ok", source: "s", summary: "s", publishedAt: "2026-12-29T10:00:00Z" },
      { id: "bad", title: "Bad", url: "https://example.com/bad", source: "s", summary: "s", publishedAt: "not-a-date" },
      { id: "old", title: "Old", url: "https://example.com/old", source: "s", summary: "s", publishedAt: "2026-12-29T09:00:00Z" },
      { id: "empty", title: "Empty", url: "https://example.com/empty", source: "s", summary: "s", publishedAt: "" }
    ];
    const readMap = {};
    const { feed } = buildPage();

    renderFeed(mixed, readMap, { order: SORT_ORDER_NEW });
    // все «сегодня» — сортировка внутри группы: новые сначала, битые даты в конце
    assert.deepStrictEqual(cardIds(feed), ["ok", "old", "bad", "empty"]);

    renderFeed(mixed, readMap, { order: SORT_ORDER_OLD });
    // внутри группы «сегодня» — старые сначала, битые даты всё ещё в конце
    assert.deepStrictEqual(cardIds(feed), ["old", "ok", "bad", "empty"]);
  });
});
