// Счётчик показанных новостей: unit-тесты formatNewsCount и DOM-интеграция.
// Зависимостей от npm нет — используется мини-шим DOM.
import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import {
  formatNewsCount,
  updateFeedCount,
  renderFeed,
  showEmptyFeedStatus
} from "../js/feed.js";
import { I18N } from "../js/data.js";

// ---------- словари для unit-тестов ----------

const ruDict = { locale: "ru-RU", newsCount: ["новость", "новости", "новостей"], newsCountOf: "из" };
const enDict = { locale: "en-US", newsCount: "news", newsCountOf: "of" };
const zhDict = { locale: "zh-CN", newsCount: "条新闻" };

function tick(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function makeItem(index) {
  return {
    id: `fain-${index}`,
    title: `News ${index}`,
    url: `https://example.com/${index}`,
    source: "Test Source",
    summary: `Summary ${index}`,
    publishedAt: new Date(Date.UTC(2026, 11, 28, index)).toISOString()
  };
}

// ---------- мини-шим DOM (без npm-зависимостей) ----------

class ShimStorage {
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

function matchesSelector(el, selector) {
  const mAttr = selector.match(/^\[([\w-]+)="([^"]*)"\]$/);
  if (mAttr) return el.getAttribute(mAttr[1]) === mAttr[2];
  if (selector.startsWith(".")) {
    return selector.split(".").filter(Boolean).every(cls => el._classList.has(cls));
  }
  if (selector.startsWith("#")) return el.getAttribute("id") === selector.slice(1);
  return el.tagName === selector;
}

class Element {
  constructor(tagName) {
    this.tagName = tagName;
    this._attrs = new Map();
    this._classList = new Set();
    this._children = [];
    this._parentNode = null;
    this._listeners = {};
    this._text = null;
    this.style = {};
    this.dataset = new Proxy({}, {
      set: (target, key, value) => {
        target[key] = String(value);
        this.setAttribute(`data-${key}`, String(value));
        return true;
      },
      get: (target, key) => target[key] !== undefined ? target[key] : this.getAttribute(`data-${key}`)
    });
  }
  get parentElement() {
    return this._parentNode && this._parentNode.tagName !== "#document" ? this._parentNode : null;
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
  setAttribute(name, value) {
    this._attrs.set(name, String(value));
    if (name === "class") this._classList = new Set(String(value).split(/\s+/).filter(Boolean));
  }
  getAttribute(name) {
    return this._attrs.has(name) ? this._attrs.get(name) : null;
  }
  hasAttribute(name) {
    return this._attrs.has(name);
  }
  appendChild(child) {
    if (child._parentNode) {
      const siblings = child._parentNode._children;
      const i = siblings.indexOf(child);
      if (i !== -1) siblings.splice(i, 1);
    }
    child._parentNode = this;
    this._children.push(child);
    return child;
  }
  insertBefore(child, ref) {
    if (!ref) return this.appendChild(child);
    const i = this._children.indexOf(ref);
    if (i === -1) return this.appendChild(child);
    if (child._parentNode) {
      const siblings = child._parentNode._children;
      const j = siblings.indexOf(child);
      if (j !== -1) siblings.splice(j, 1);
    }
    child._parentNode = this;
    this._children.splice(i, 0, child);
    return child;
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
  addEventListener(type, fn) {
    (this._listeners[type] ||= []).push(fn);
  }
  removeEventListener() {}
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
    const html = String(value).trim();
    if (!html) return;
    const rootRe = /^<([a-zA-Z][\w-]*)([^>]*)>([\s\S]*?)<\/\1>$/s;
    const m = rootRe.exec(html);
    if (!m) return;
    const el = new Element(m[1]);
    const attrs = m[2];
    for (const am of attrs.matchAll(/([\w-]+)="([^"]*)"/g)) el.setAttribute(am[1], am[2]);
    el._text = m[3];
    this.appendChild(el);
  }
  _dfs(collect) {
    for (const child of this._children) {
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
    let node = this._parentNode;
    while (node && node.tagName !== "#document") {
      if (matchesSelector(node, selector)) return node;
      node = node._parentNode;
    }
    return null;
  }
}

class DocumentShim extends Element {
  constructor() {
    super("#document");
    this.body = new Element("body");
    this.appendChild(this.body);
    this.documentElement = new Element("html");
    this.appendChild(this.documentElement);
  }
  getElementById(id) {
    const found = [];
    this._dfs(el => found.push(el));
    return found.find(el => el.getAttribute("id") === id) || null;
  }
  createElement(tag) {
    return new Element(tag);
  }
}

function fire(el, type) {
  for (const fn of el._listeners[type] || []) fn({ type, target: el });
}

function setupPage(lang, withToolbar = true) {
  const storage = new ShimStorage();
  storage.setItem("fain_lang_v1", lang);
  globalThis.localStorage = storage;

  const doc = new DocumentShim();
  if (withToolbar) {
    const toolbar = new Element("div");
    toolbar.id = "feed-toolbar";
    toolbar.className = "feed-toolbar";
    doc.body.appendChild(toolbar);
  }
  const section = new Element("section");
  section.id = "news-feed";
  section.className = "news-feed";
  section.setAttribute("aria-live", "polite");
  doc.body.appendChild(section);
  globalThis.document = doc;
  return { doc, storage };
}

describe("formatNewsCount — чистая функция форматирования счётчика", () => {
  it("при нуле новостей возвращает пустую строку (не «0 новостей»)", () => {
    assert.strictEqual(formatNewsCount(0, 5, ruDict), "");
    assert.strictEqual(formatNewsCount(0, 0, enDict), "");
    assert.strictEqual(formatNewsCount(0, 10, zhDict), "");
    assert.strictEqual(formatNewsCount(0, null, ruDict), "");
  });

  it("русские склонения: 1 новость, 2 новости, 5 новостей, 11 новостей, 21 новость", () => {
    assert.strictEqual(formatNewsCount(1, 0, ruDict), "1 новость");
    assert.strictEqual(formatNewsCount(2, 0, ruDict), "2 новости");
    assert.strictEqual(formatNewsCount(5, 0, ruDict), "5 новостей");
    assert.strictEqual(formatNewsCount(11, 0, ruDict), "11 новостей");
    assert.strictEqual(formatNewsCount(21, 0, ruDict), "21 новость");
  });

  it("en — простая форма из dict без склонений", () => {
    assert.strictEqual(formatNewsCount(1, 0, enDict), "1 news");
    assert.strictEqual(formatNewsCount(2, 0, enDict), "2 news");
    assert.strictEqual(formatNewsCount(5, 0, enDict), "5 news");
  });

  it("zh — простая форма из dict без склонений", () => {
    assert.strictEqual(formatNewsCount(1, 0, zhDict), "1条新闻");
    assert.strictEqual(formatNewsCount(5, 0, zhDict), "5条新闻");
  });

  it("если есть прочитанные в выборке — «visible из total»", () => {
    assert.strictEqual(formatNewsCount(12, 20, ruDict), "12 из 20 новостей");
    assert.strictEqual(formatNewsCount(1, 5, ruDict), "1 из 5 новостей");
    assert.strictEqual(formatNewsCount(2, 3, ruDict), "2 из 3 новости");
    assert.strictEqual(formatNewsCount(12, 12, ruDict), "12 новостей"); // total == visible — без «из»
    assert.strictEqual(formatNewsCount(3, 10, enDict), "3 of 10 news");
    assert.strictEqual(formatNewsCount(3, 10, zhDict), "3条新闻 / 10条新闻");
    assert.strictEqual(formatNewsCount(12, 12, enDict), "12 news");
  });

  it("работает с реальными словарями I18N из js/data.js", () => {
    assert.strictEqual(formatNewsCount(1, 0, I18N.ru), "1 новость");
    assert.strictEqual(formatNewsCount(2, 0, I18N.ru), "2 новости");
    assert.strictEqual(formatNewsCount(5, 0, I18N.ru), "5 новостей");
    assert.strictEqual(formatNewsCount(11, 0, I18N.ru), "11 новостей");
    assert.strictEqual(formatNewsCount(1, 0, I18N.en), "1 news");
    assert.strictEqual(formatNewsCount(5, 0, I18N.en), "5 news");
    assert.strictEqual(formatNewsCount(1, 0, I18N.zh), "1条新闻");
    assert.strictEqual(formatNewsCount(5, 0, I18N.zh), "5条新闻");
    assert.strictEqual(formatNewsCount(12, 20, I18N.ru), "12 из 20 новостей");
    assert.strictEqual(formatNewsCount(0, 5, I18N.ru), "");
  });
});

describe("feed count — DOM-интеграция (#feed-count в #feed-toolbar)", () => {
  it("создаёт #feed-count внутри #feed-toolbar после renderFeed, aria-hidden, не дублируется при перерендере", () => {
    const { doc } = setupPage("ru");
    const items = [makeItem(1), makeItem(2), makeItem(3)];
    renderFeed(items, {});

    const countEl = doc.getElementById("feed-count");
    assert.ok(countEl, "#feed-count должен появиться после renderFeed");
    assert.strictEqual(countEl.getAttribute("aria-hidden"), "true");
    assert.strictEqual(doc.getElementById("feed-toolbar").contains(countEl), true);
    assert.strictEqual(countEl.textContent, "3 новости");

    renderFeed(items, {});
    assert.strictEqual(doc.querySelectorAll("#feed-count").length, 1);
    assert.strictEqual(doc.getElementById("feed-count").textContent, "3 новости");
  });

  it("не перезаписывает чужой существующий #feed-count", () => {
    const { doc } = setupPage("ru");
    const toolbar = doc.getElementById("feed-toolbar");
    const foreign = doc.createElement("span");
    foreign.id = "feed-count";
    foreign.textContent = "чужой элемент";
    toolbar.appendChild(foreign);

    renderFeed([makeItem(1), makeItem(2)], {});
    const count = doc.getElementById("feed-count");
    assert.strictEqual(count, foreign, "чужой элемент не заменён");
    assert.strictEqual(count.textContent, "2 новости", "текст обновлён через textContent");
  });

  it("при наличии прочитанных в выборке показывает «visible из total»", () => {
    const { doc } = setupPage("ru");
    const items = [makeItem(1), makeItem(2), makeItem(3)];
    renderFeed(items, { [items[1].id]: true });
    assert.strictEqual(doc.getElementById("feed-count").textContent, "2 из 3 новости");
  });

  it("при нуле новостей счётчик скрыт (showEmptyFeedStatus)", () => {
    const { doc } = setupPage("ru");
    renderFeed([makeItem(1)], {});
    assert.strictEqual(doc.getElementById("feed-count").textContent, "1 новость");

    showEmptyFeedStatus();
    const countEl = doc.getElementById("feed-count");
    assert.strictEqual(countEl.textContent, "");
    assert.strictEqual(countEl.style.display, "none");
  });

  it("создаёт панель и счётчик лениво, если в разметке нет #feed-toolbar", () => {
    const storage = new ShimStorage();
    storage.setItem("fain_lang_v1", "ru");
    globalThis.localStorage = storage;
    const doc = new DocumentShim();
    const section = new Element("section");
    section.id = "news-feed";
    section.className = "news-feed";
    doc.body.appendChild(section);
    globalThis.document = doc;

    renderFeed([makeItem(1)], {});
    assert.ok(doc.getElementById("feed-toolbar"), "#feed-toolbar создана лениво");
    assert.ok(doc.getElementById("feed-count"), "#feed-count создан лениво");
    assert.strictEqual(doc.getElementById("feed-toolbar").contains(doc.getElementById("feed-count")), true);
    assert.strictEqual(doc.getElementById("feed-count").textContent, "1 новость");
  });

  it("en / zh — формы из словаря текущего языка", () => {
    const { doc } = setupPage("en");
    renderFeed([makeItem(1), makeItem(2)], {});
    assert.strictEqual(doc.getElementById("feed-count").textContent, "2 news");

    const { doc: docZh } = setupPage("zh");
    renderFeed([makeItem(1)], {});
    assert.strictEqual(docZh.getElementById("feed-count").textContent, "1条新闻");
  });

  it("уменьшается после отметки карточки прочитанной, без перезагрузки", async () => {
    const { doc } = setupPage("ru");
    const feedEl = doc.getElementById("news-feed");
    const items = [makeItem(1), makeItem(2), makeItem(3)];
    renderFeed(items, {});

    assert.strictEqual(feedEl.querySelectorAll(".news-item").length, 3);
    assert.strictEqual(doc.getElementById("feed-count").textContent, "3 новости");

    fire(feedEl.querySelectorAll(".news-item")[0].querySelector(".news-description"), "click");
    await tick(400);

    assert.strictEqual(feedEl.querySelectorAll(".news-item").length, 2);
    assert.strictEqual(doc.getElementById("feed-count").textContent, "2 новости");
  });

  it("скрывается, когда все карточки помечены прочитанными", async () => {
    const { doc } = setupPage("ru");
    const feedEl = doc.getElementById("news-feed");
    renderFeed([makeItem(1), makeItem(2)], {});

    for (const card of [...feedEl.querySelectorAll(".news-item")]) {
      fire(card.querySelector(".news-description"), "click");
      await tick(400);
    }

    assert.strictEqual(feedEl.querySelectorAll(".news-item").length, 0);
    assert.ok(feedEl.querySelector(".status-line"), "остался статус «все прочитано»");
    const count = doc.getElementById("feed-count");
    assert.strictEqual(count.textContent, "");
    assert.strictEqual(count.style.display, "none");
  });
});

describe("updateFeedCount — напрямую", () => {
  it("0 скрывает счётчик, ненулевой показывает, «из total» работает", () => {
    const { doc } = setupPage("ru");
    updateFeedCount(0, 5);
    const count = doc.getElementById("feed-count");
    assert.ok(count, "#feed-count создан лениво");
    assert.strictEqual(count.textContent, "");
    assert.strictEqual(count.style.display, "none");

    updateFeedCount(3, 5);
    assert.strictEqual(doc.getElementById("feed-count").textContent, "3 из 5 новостей");
    assert.strictEqual(count.style.display, "");
  });
});
