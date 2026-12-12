// Тесты фильтра ленты по источнику (node --test, без npm-зависимостей).
// Покрывают: collectSources/filterBySource из js/data.js (в т.ч. 1:1 с полем
// sources из data/news.json), i18n-ключи, возврат sources из fetchAndSyncNews,
// а также поведение страницы (js/main.js) на мини-шиме DOM: заполнение
// select'а, фильтрация, пустые состояния, выживание выбора после обновления
// и сброс исчезнувшего источника.
import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";

import { ALL_SOURCES_VALUE, collectSources, fetchAndSyncNews, filterBySource, I18N } from "../js/data.js";

// ---------- мини-шим DOM (по образцу test/settings-dom.test.js) ----------

const VOID_TAGS = new Set(["br", "img", "input", "meta", "link", "hr"]);

let Element = class Element {
  constructor(tagName) {
    this.tagName = tagName;
    this._attrs = new Map();
    this._classList = new Set();
    this._children = [];
    this._parentNode = null;
    this._listeners = {};
    this._text = null;
    this._dataset = {};
    this.hidden = false;
    this.value = "";
  }

  get parentElement() {
    return this._parentNode && this._parentNode.tagName !== "#document" ? this._parentNode : null;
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
    for (const node of parseHTML(String(value))) this.appendChild(node);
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

  remove() {
    if (this._parentNode) {
      const siblings = this._parentNode._children;
      const i = siblings.indexOf(this);
      if (i !== -1) siblings.splice(i, 1);
    }
  }

  setAttribute(name, value) {
    const v = String(value);
    this._attrs.set(name, v);
    if (name === "class") this._classList = new Set(v.split(/\s+/).filter(Boolean));
    if (name.startsWith("data-")) this._dataset[name.slice(5)] = v;
  }

  getAttribute(name) {
    return this._attrs.has(name) ? this._attrs.get(name) : null;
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
};

class DocumentShim extends Element {
  constructor() {
    super("#document");
    this.title = "";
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

function matchesSelector(el, selector) {
  if (selector.startsWith(".")) {
    return selector
      .split(".")
      .filter(Boolean)
      .every(cls => el._classList.has(cls));
  }
  if (selector.startsWith("#")) return el.getAttribute("id") === selector.slice(1);
  return el.tagName === selector;
}

function parseHTML(html) {
  const roots = [];
  const stack = [];
  const tokenRe = /<\/?([a-zA-Z][\w-]*)((?:\s+[\w-]+(?:="[^"]*")?)*)\s*\/?>|([^<]+)/g;
  let m;
  while ((m = tokenRe.exec(html)) !== null) {
    if (m[3] !== undefined) {
      const parent = stack[stack.length - 1];
      if (parent) {
        const node = new Element("#text");
        node._isTextNode = true;
        node._text = m[3];
        parent._children.push(node);
        node._parentNode = parent;
      }
      continue;
    }
    const full = m[0];
    const tag = m[1];
    const attrs = m[2] || "";
    if (full.startsWith("</")) {
      stack.pop();
      continue;
    }
    const el = new Element(tag);
    for (const am of attrs.matchAll(/([\w-]+)(?:="([^"]*)")?/g)) {
      el.setAttribute(am[1], am[2] ?? "");
    }
    if (stack.length) stack[stack.length - 1].appendChild(el);
    else roots.push(el);
    if (!full.endsWith("/>") && !VOID_TAGS.has(tag)) stack.push(el);
  }
  return roots;
}

function fire(target, type, props = {}) {
  const event = {
    type,
    target,
    ...props,
    defaultPrevented: false,
    _stopped: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
    stopPropagation() {
      this._stopped = true;
    }
  };
  let node = target;
  while (node && !event._stopped) {
    for (const listener of [...(node._listeners[type] || [])]) {
      if (event._stopped) break;
      listener.call(node, event);
    }
    node = node._parentNode;
  }
  return event;
}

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

function buildStaticDom() {
  const doc = new DocumentShim();
  const html = new Element("html");
  const head = new Element("head");
  const body = new Element("body");
  doc.appendChild(html);
  html.appendChild(head);
  html.appendChild(body);
  doc.documentElement = html;
  doc.head = head;
  doc.body = body;

  for (const side of ["left", "right"]) {
    const pre = new Element("pre");
    pre.id = `ascii-${side}`;
    pre.className = `ascii-side ascii-${side}`;
    body.appendChild(pre);
  }

  const nav = new Element("nav");
  nav.id = "top-panel";
  nav.className = "top-panel";
  body.appendChild(nav);

  const main = new Element("main");
  main.className = "container";

  const select = new Element("select");
  select.id = "source-filter";
  select.className = "source-filter";
  select.setAttribute("aria-label", "фильтр ленты по источнику");
  select.hidden = true;
  const allOption = new Element("option");
  allOption.setAttribute("value", ALL_SOURCES_VALUE);
  allOption.textContent = "все источники";
  select.appendChild(allOption);
  main.appendChild(select);

  const section = new Element("section");
  section.id = "news-feed";
  section.className = "news-feed";
  const initialStatus = new Element("div");
  initialStatus.id = "initial-status";
  initialStatus.className = "status-line";
  section.appendChild(initialStatus);
  main.appendChild(section);

  const footer = new Element("footer");
  footer.className = "site-footer";
  const updatedLabel = new Element("span");
  updatedLabel.id = "updated-label";
  const updatedDate = new Element("span");
  updatedDate.id = "updated-date";
  footer.appendChild(updatedLabel);
  footer.appendChild(updatedDate);
  main.appendChild(footer);

  body.appendChild(main);
  return doc;
}

// ---------- тестовое окружение ----------

let rafBudget = 0;
let moduleCounter = 0;

const tick = () => new Promise(resolve => setTimeout(resolve, 25));

function makeItem(id, source, hoursAgo = 1) {
  return {
    id,
    title: `title ${id}`,
    url: `https://example.com/${id}`,
    source,
    publishedAt: new Date(Date.now() - hoursAgo * 3600 * 1000).toISOString(),
    summary: `summary ${id}`,
    analysis: "",
    lang: "en"
  };
}

async function bootPage({ storageEntries = {}, payload = null, fetchError = false } = {}) {
  const storage = new ShimStorage();
  const mergedStorage = { "fain_lang_v1": "ru", ...storageEntries };
  for (const [key, value] of Object.entries(mergedStorage)) storage.setItem(key, value);
  globalThis.localStorage = storage;

  globalThis.window = {
    innerWidth: 1440,
    innerHeight: 900,
    scrollY: 0,
    addEventListener() {},
    removeEventListener() {}
  };
  rafBudget = 6;
  globalThis.requestAnimationFrame = cb => {
    if (rafBudget-- <= 0) return 0;
    return setTimeout(() => cb(Date.now()), 2);
  };

  // Мутируемый payload: позволяет имитировать ежечасное обновление data/news.json
  const state = { payload, fetchError };
  globalThis.fetch = async () => {
    if (state.fetchError) return { ok: false, status: 500, json: async () => ({}) };
    const data = typeof state.payload === "function" ? state.payload() : state.payload;
    return { ok: true, status: 200, json: async () => data };
  };

  const doc = buildStaticDom();
  globalThis.document = doc;

  await import(`../js/main.js?instance=${++moduleCounter}`);
  fire(doc, "DOMContentLoaded");
  await tick();

  return {
    doc,
    storage,
    updatePayload(next) {
      state.payload = next;
    },
    refetch: async () => {
      fire(doc, "DOMContentLoaded");
      await tick();
    }
  };
}

function feedItemIds(doc) {
  return doc.getElementById("news-feed").querySelectorAll(".news-item").map(el => el.dataset.id);
}

function feedStatusText(doc) {
  return doc.getElementById("news-feed").textContent;
}

function readRepoFile(relativePath) {
  return readFileSync(new URL(relativePath, import.meta.url), "utf8");
}

// ---------- чистые функции js/data.js ----------

describe("js/data.js — collectSources/filterBySource", () => {
  const newsData = JSON.parse(readRepoFile("../data/news.json"));

  it("ALL_SOURCES_VALUE === 'all'", () => {
    assert.equal(ALL_SOURCES_VALUE, "all");
  });

  it("collectSources воспроизводит поле sources из data/news.json 1:1", () => {
    assert.deepEqual(collectSources(newsData), newsData.sources);
  });

  it("collectSources объединяет поле sources и источники items, дедуплицирует и сортирует", () => {
    const data = {
      sources: ["Zeta", "Alpha"],
      items: [makeItem("i1", "mike"), makeItem("i2", "Alpha"), makeItem("i3", "Zeta")]
    };
    assert.deepEqual(collectSources(data), ["Alpha", "Zeta", "mike"]);
  });

  it("collectSources устойчив к пустому сиду и мусору", () => {
    assert.deepEqual(collectSources({ updated_at: null, sources: [], items: [] }), []);
    assert.deepEqual(collectSources(null), []);
    assert.deepEqual(collectSources(undefined), []);
    assert.deepEqual(collectSources({ sources: [42, null, "", "ok"], items: [{}, null] }), ["ok"]);
    assert.deepEqual(collectSources({ items: [{ source: "  " }, { source: "A" }] }), ["A"]);
  });

  it("filterBySource оставляет только выбранный источник", () => {
    const items = [makeItem("a", "Alpha"), makeItem("b", "Beta"), makeItem("c", "Alpha")];
    assert.deepEqual(filterBySource(items, "Alpha").map(i => i.id), ["a", "c"]);
    assert.deepEqual(filterBySource(items, "Beta").map(i => i.id), ["b"]);
  });

  it("filterBySource: «все источники» и неизвестный источник", () => {
    const items = [makeItem("a", "Alpha"), makeItem("b", "Beta")];
    assert.deepEqual(filterBySource(items, ALL_SOURCES_VALUE), items);
    assert.deepEqual(filterBySource(items, ""), items);
    assert.deepEqual(filterBySource(items, null), items);
    assert.deepEqual(filterBySource(items, "Ghost"), []);
    assert.deepEqual(filterBySource(null, "Alpha"), []);
  });
});

describe("js/data.js — fetchAndSyncNews возвращает sources", () => {
  it("sources строятся из ответа news.json без хардкода", async () => {
    globalThis.localStorage = new ShimStorage();
    const payload = {
      updated_at: "2026-12-12T21:00:00.000Z",
      sources: ["Beta & Co", "Alpha"],
      items: [makeItem("a", "Alpha"), makeItem("b", "Beta & Co")]
    };
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => payload });
    try {
      const result = await fetchAndSyncNews([], {});
      assert.deepEqual(result.sources, ["Alpha", "Beta & Co"]);
      assert.equal(result.lastUpdated, payload.updated_at);
      assert.equal(result.updatedItems.length, 2);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("i18n — ключи фильтра источников", () => {
  const keys = ["allSources", "sourceFilterAria", "emptySource"];

  for (const lang of ["ru", "en", "zh"]) {
    it(`I18N.${lang} содержит непустые allSources/sourceFilterAria/emptySource`, () => {
      for (const key of keys) {
        assert.equal(typeof I18N[lang][key], "string", `${lang}.${key} должен быть строкой`);
        assert.ok(I18N[lang][key].length > 0, `${lang}.${key} не должен быть пустым`);
      }
    });
  }
});

// ---------- страница ленты: boot js/main.js на шиме ----------

describe("страница ленты — фильтр по источнику", () => {
  it("select заполняется источниками из данных и фильтрует ленту", async () => {
    const { doc } = await bootPage({
      payload: {
        updated_at: new Date().toISOString(),
        sources: ["Beta", "Alpha"],
        items: [makeItem("a1", "Alpha", 2), makeItem("a2", "Alpha", 3), makeItem("b1", "Beta", 1)]
      }
    });

    const select = doc.getElementById("source-filter");
    assert.equal(select.hidden, false, "select должен быть показан при наличии источников");
    assert.deepEqual(
      select.querySelectorAll("option").map(o => o.value),
      ["all", "Alpha", "Beta"],
      "опции = «все источники» + отсортированные источники из данных"
    );
    assert.equal(
      select.querySelectorAll("option")[0].textContent,
      I18N.ru.allSources,
      "первая опция подписана из i18n"
    );
    assert.deepEqual(feedItemIds(doc), ["b1", "a1", "a2"], "по умолчанию видна вся лента");

    select.value = "Alpha";
    fire(select, "change");
    assert.deepEqual(feedItemIds(doc), ["a1", "a2"], "выбор источника оставляет только его новости");

    select.value = "all";
    fire(select, "change");
    assert.deepEqual(feedItemIds(doc), ["b1", "a1", "a2"], "«все источники» восстанавливает ленту");
  });

  it("источник с «&» передаётся в опцию без искажений (textContent, не innerHTML)", async () => {
    const name = "Anthropic & Claude Radar";
    const { doc } = await bootPage({
      payload: {
        updated_at: new Date().toISOString(),
        sources: [name],
        items: [makeItem("c1", name)]
      }
    });

    const select = doc.getElementById("source-filter");
    const option = select.querySelectorAll("option")[1];
    assert.equal(option.value, name);
    assert.equal(option.textContent, name);

    select.value = name;
    fire(select, "change");
    assert.deepEqual(feedItemIds(doc), ["c1"]);
  });

  it("источник без новостей показывает понятное пустое состояние", async () => {
    const { doc } = await bootPage({
      payload: {
        updated_at: new Date().toISOString(),
        sources: ["Alpha", "Ghost"],
        items: [makeItem("a1", "Alpha")]
      }
    });

    const select = doc.getElementById("source-filter");
    select.value = "Ghost";
    fire(select, "change");
    assert.equal(feedStatusText(doc), I18N.ru.emptySource);
    assert.equal(doc.getElementById("news-feed").querySelectorAll(".news-item").length, 0);

    select.value = "all";
    fire(select, "change");
    assert.deepEqual(feedItemIds(doc), ["a1"], "«все источники» восстанавливает ленту");
  });

  it("пустой сид: select скрыт, показано штатное пустое состояние ленты", async () => {
    const { doc } = await bootPage({
      payload: { updated_at: null, sources: [], items: [] }
    });

    const select = doc.getElementById("source-filter");
    assert.equal(select.hidden, true, "для пустого сида select скрыт");
    assert.equal(select.querySelectorAll("option").length, 0);
    assert.equal(feedStatusText(doc), I18N.ru.emptyFeed);
  });

  it("выбор источника переживает ежечасное обновление ленты", async () => {
    const page = await bootPage({
      payload: {
        updated_at: "2026-12-12T20:00:00.000Z",
        sources: ["Alpha", "Beta"],
        items: [makeItem("a1", "Alpha", 2), makeItem("b1", "Beta", 1)]
      }
    });

    const select = page.doc.getElementById("source-filter");
    select.value = "Alpha";
    fire(select, "change");
    assert.deepEqual(feedItemIds(page.doc), ["a1"]);

    // «Ежечасное обновление»: в news.json приехала новая новость Alpha
    page.updatePayload({
      updated_at: "2026-12-12T21:00:00.000Z",
      sources: ["Alpha", "Beta"],
      items: [makeItem("a1", "Alpha", 2), makeItem("a2", "Alpha", 1), makeItem("b1", "Beta", 1)]
    });
    await page.refetch();

    assert.equal(select.hidden, false);
    assert.equal(select.value, "Alpha", "выбор должен сохраниться после обновления");
    assert.deepEqual(feedItemIds(page.doc), ["a2", "a1"], "в ленте только новости Alpha, включая новые");
  });

  it("исчезнувший источник сбрасывает фильтр на «все источники»", async () => {
    const page = await bootPage({
      payload: {
        updated_at: "2026-12-12T20:00:00.000Z",
        sources: ["Alpha", "Beta"],
        items: [makeItem("a1", "Alpha", 2), makeItem("b1", "Beta", 1)]
      }
    });

    const select = page.doc.getElementById("source-filter");
    select.value = "Alpha";
    fire(select, "change");
    assert.deepEqual(feedItemIds(page.doc), ["a1"]);

    // Alpha исчезла из данных — выбор больше невалиден. Локальный кэш очищен:
    // иначе mergeNewsItems оставил бы кэшированную Alpha в ленте, и сброс
    // был бы некорректен (новости Alpha всё ещё видны пользователю).
    page.updatePayload({
      updated_at: "2026-12-12T21:00:00.000Z",
      sources: ["Beta"],
      items: [makeItem("b1", "Beta", 1), makeItem("b2", "Beta", 2)]
    });
    page.storage.removeItem("fain_cached_items_v2_ru");
    await page.refetch();

    assert.equal(select.value, ALL_SOURCES_VALUE, "невалидный выбор сбрасывается на «все источники»");
    assert.deepEqual(
      select.querySelectorAll("option").map(o => o.value),
      ["all", "Beta"]
    );
    assert.equal(feedItemIds(page.doc).length, 2, "показана вся доступная лента");
  });

  it("при недоступном news.json фильтр работает от локального кэша", async () => {
    const cachedItems = [makeItem("a1", "Alpha", 2), makeItem("b1", "Beta", 1)];
    const { doc } = await bootPage({
      fetchError: true,
      storageEntries: {
        "fain_cached_items_v2_ru": JSON.stringify(cachedItems)
      }
    });

    const select = doc.getElementById("source-filter");
    assert.equal(select.hidden, false, "источники собираются из кэшированных items");
    assert.deepEqual(select.querySelectorAll("option").map(o => o.value), ["all", "Alpha", "Beta"]);
    assert.equal(feedItemIds(doc).length, 2);

    select.value = "Beta";
    fire(select, "change");
    assert.deepEqual(feedItemIds(doc), ["b1"]);
  });
});

// ---------- статические проверки разметки и кода ----------

describe("статика — select в index.html, стиль и связывание", () => {
  const indexHtml = readRepoFile("../index.html");
  const css = readRepoFile("../css/styles.css");
  const mainJs = readRepoFile("../js/main.js");
  const feedJs = readRepoFile("../js/feed.js");

  it("index.html содержит select#source-filter над лентой с дефолтной опцией", () => {
    const selectStart = indexHtml.indexOf('<select id="source-filter"');
    const feedStart = indexHtml.indexOf('<section id="news-feed"');
    assert.notEqual(selectStart, -1, "select#source-filter должен существовать");
    assert.notEqual(feedStart, -1);
    assert.ok(selectStart < feedStart, "select должен быть выше ленты");
    assert.match(indexHtml, /<select id="source-filter" class="source-filter"[^>]*hidden>/);
    assert.match(indexHtml, /<option value="all">все источники<\/option>/);
  });

  it("css/styles.css оформляет .source-filter в терминальном стиле", () => {
    assert.match(css, /\.source-filter\s*\{/);
    assert.match(css, /\.source-filter\[hidden\]\s*\{\s*display:\s*none;/);
    assert.ok(!/url\(/.test(css.slice(css.indexOf(".source-filter"), css.indexOf("/* Страница настроек */"))), "без внешних ресурсов");
  });

  it("js/main.js связывает select с фильтром ленты", () => {
    assert.match(mainJs, /getElementById\("source-filter"\)/);
    assert.match(mainJs, /addEventListener\("change"/);
    assert.match(mainJs, /filterBySource\(/);
    assert.match(mainJs, /populateSourceFilter\(/);
  });

  it("js/feed.js строит опции через createElement, без HTML-шаблонов с именами источников", () => {
    assert.match(feedJs, /createElement\("option"\)/);
    assert.doesNotMatch(feedJs, /<option/, "имена источников не должны попадать в HTML-строки");
    assert.match(feedJs, /showEmptySourceStatus/);
  });
});
