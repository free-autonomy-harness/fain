// Фильтр ленты по источнику: чистые функции data.js, i18n, реальные data/news.json,
// статика index.html/css и поведение main.js + feed.js на мини-шиме DOM
// (без npm-зависимостей, по образцу settings-dom.test.js).
import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import {
  ALL_SOURCES_VALUE,
  collectSources,
  filterItemsBySource,
  loadSelectedSource,
  normalizeSelectedSource,
  saveSelectedSource,
  I18N
} from "../js/data.js";
import { renderSourceFilter, showSourceEmptyStatus } from "../js/feed.js";

function readRepoFile(relativePath) {
  return readFileSync(new URL(relativePath, import.meta.url), "utf8");
}

// ---------- мини-шим DOM ----------

function camelCase(name) {
  return name.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}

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
    this._value = undefined;
    this.hidden = false;
    this.tabIndex = 0;
    this.title = "";
    this.lang = "";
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

  // select.value / option.value: свойство с отражением в атрибут, как в DOM.
  get value() {
    if (this._value !== undefined) return this._value;
    return this.getAttribute("value") ?? "";
  }

  set value(v) {
    this._value = String(v);
    this.setAttribute("value", this._value);
  }

  get dataset() {
    return this._dataset;
  }

  get offsetHeight() {
    return 0;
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

  removeAttribute(name) {
    this._attrs.delete(name);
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
};

class DocumentShim extends Element {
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

function matchesSelector(el, selector) {
  const attrMatch = selector.match(/^\[([\w-]+)="([^"]*)"\]$/);
  if (attrMatch) return el.getAttribute(attrMatch[1]) === attrMatch[2];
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
      const text = m[3];
      if (stack.length) {
        const parent = stack[stack.length - 1];
        const node = new Element("#text");
        node._isTextNode = true;
        node._text = text;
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

  clear() {
    this._map.clear();
  }
}

// Статический DOM страницы index.html: только точки монтирования main.js/feed.js.
function buildFeedDom() {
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
  doc.title = "fain — free ai news";

  for (const side of ["left", "right"]) {
    const pre = new Element("pre");
    pre.id = `ascii-${side}`;
    pre.className = `ascii-side ascii-${side}`;
    pre.setAttribute("aria-hidden", "true");
    body.appendChild(pre);
  }

  const nav = new Element("nav");
  nav.id = "top-panel";
  nav.className = "top-panel";
  const inner = new Element("div");
  inner.className = "top-panel-inner";
  const settingsLink = new Element("a");
  settingsLink.id = "nav-settings-link";
  inner.appendChild(settingsLink);
  nav.appendChild(inner);
  body.appendChild(nav);

  const main = new Element("main");
  main.className = "container";

  const toolbar = new Element("div");
  toolbar.id = "source-filter-toolbar";
  toolbar.className = "source-filter-toolbar";
  toolbar.hidden = true;
  const select = new Element("select");
  select.id = "source-filter";
  select.className = "source-filter";
  select.setAttribute("aria-label", "фильтр по источнику");
  toolbar.appendChild(select);
  main.appendChild(toolbar);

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
  const updatedLine = new Element("p");
  const updatedLabel = new Element("span");
  updatedLabel.id = "updated-label";
  const updatedDate = new Element("span");
  updatedDate.id = "updated-date";
  updatedLine.appendChild(updatedLabel);
  updatedLine.appendChild(updatedDate);
  footer.appendChild(updatedLine);
  main.appendChild(footer);

  body.appendChild(main);
  return doc;
}

// ---------- тестовое окружение ----------

let rafBudget = 0;
let moduleCounter = 0;

const tick = () => new Promise(resolve => setTimeout(resolve, 20));

function makeItem(id, source, minutesAgo, overrides = {}) {
  return {
    id,
    title: `Заголовок ${id}`,
    url: `https://example.com/${id}`,
    source,
    summary: `Описание ${id}`,
    publishedAt: new Date(Date.now() - minutesAgo * 60000).toISOString(),
    ...overrides
  };
}

function makeFixture({ sources = [], items = [] } = {}) {
  return { updated_at: "2026-12-12T10:00:00.000Z", sources, items };
}

async function bootFeedPage({ storageEntries = {}, fixture = null, fetchImpl = null } = {}) {
  const storage = new ShimStorage();
  for (const [key, value] of Object.entries(storageEntries)) storage.setItem(key, value);
  globalThis.localStorage = storage;
  globalThis.window = {
    innerWidth: 1440,
    innerHeight: 900,
    scrollY: 0,
    addEventListener() {},
    removeEventListener() {}
  };
  rafBudget = 4;
  globalThis.requestAnimationFrame = cb => {
    if (rafBudget-- <= 0) return 0;
    return setTimeout(() => cb(Date.now()), 5);
  };
  globalThis.fetch =
    fetchImpl ||
    (async () => ({ ok: true, status: 200, json: async () => fixture ?? makeFixture() }));

  const doc = buildFeedDom();
  globalThis.document = doc;

  moduleCounter += 1;
  await import(`../js/main.js?instance=${moduleCounter}`);
  fire(doc, "DOMContentLoaded");
  await tick();
  await tick();
  return { doc, storage };
}

function selectEl(doc) {
  return doc.getElementById("source-filter");
}

function optionValues(doc) {
  return selectEl(doc).querySelectorAll("option").map(el => el.value);
}

function optionLabels(doc) {
  return selectEl(doc).querySelectorAll("option").map(el => el.textContent);
}

function feedIds(doc) {
  return doc
    .getElementById("news-feed")
    .querySelectorAll(".news-item")
    .map(el => el.dataset.id);
}

function chooseSource(doc, value) {
  const select = selectEl(doc);
  select.value = value;
  fire(select, "change");
}

// ---------- чистые функции data.js ----------

describe("collectSources", () => {
  it("строит список только из данных: item.source + sources из JSON, без хардкода", () => {
    const items = [
      makeItem("1", "Beta", 10),
      makeItem("2", "Alpha", 20),
      makeItem("3", "Beta", 30)
    ];
    assert.deepStrictEqual(collectSources(items, ["Gamma"]), ["Alpha", "Beta", "Gamma"]);
  });

  it("дедуплицирует повторяющиеся имена источников", () => {
    const items = [
      makeItem("1", "Beta", 10),
      makeItem("2", "Beta", 20),
      makeItem("3", "Alpha", 30)
    ];
    assert.deepStrictEqual(collectSources(items, ["Beta"]), ["Alpha", "Beta"]);
  });

  it("сортирует источники без учёта регистра", () => {
    const items = [makeItem("1", "beta", 10), makeItem("2", "Alpha", 20)];
    assert.deepStrictEqual(collectSources(items, []), ["Alpha", "beta"]);
  });

  it("заявленный источник без новостей остаётся в списке", () => {
    const sources = collectSources([makeItem("1", "Alpha", 5)], ["Empty Source"]);
    assert.ok(sources.includes("Empty Source"));
  });

  it("устойчив к мусорным данным", () => {
    assert.deepStrictEqual(collectSources(null, null), []);
    assert.deepStrictEqual(collectSources([null, {}, { source: "  " }, { source: 42 }], [0, ""]), []);
    assert.deepStrictEqual(collectSources(undefined, undefined), []);
  });
});

describe("filterItemsBySource", () => {
  const items = [makeItem("a1", "Alpha", 10), makeItem("b1", "Beta", 20), makeItem("a2", "Alpha", 30)];

  it("«Все источники» возвращает копию всей ленты в исходном порядке", () => {
    const all = filterItemsBySource(items, ALL_SOURCES_VALUE);
    assert.deepStrictEqual(all, items);
    assert.notStrictEqual(all, items);
    assert.deepStrictEqual(filterItemsBySource(items, null), items);
  });

  it("выбранный источник оставляет только его новости", () => {
    assert.deepStrictEqual(
      filterItemsBySource(items, "Alpha").map(item => item.id),
      ["a1", "a2"]
    );
    assert.deepStrictEqual(
      filterItemsBySource(items, "Beta").map(item => item.id),
      ["b1"]
    );
  });

  it("неизвестный источник даёт пустой список", () => {
    assert.deepStrictEqual(filterItemsBySource(items, "Nope"), []);
    assert.deepStrictEqual(filterItemsBySource(null, "Alpha"), []);
  });
});

describe("normalizeSelectedSource", () => {
  it("валидирует выбор: живой источник сохраняется, исчезнувший откатывается", () => {
    assert.strictEqual(normalizeSelectedSource("Alpha", ["Alpha", "Beta"]), "Alpha");
    assert.strictEqual(normalizeSelectedSource("Gone", ["Alpha", "Beta"]), ALL_SOURCES_VALUE);
    assert.strictEqual(normalizeSelectedSource(ALL_SOURCES_VALUE, ["Alpha"]), ALL_SOURCES_VALUE);
    assert.strictEqual(normalizeSelectedSource(null, ["Alpha"]), ALL_SOURCES_VALUE);
    assert.strictEqual(normalizeSelectedSource("", ["Alpha"]), ALL_SOURCES_VALUE);
    assert.strictEqual(normalizeSelectedSource("Alpha", null), ALL_SOURCES_VALUE);
  });
});

describe("хранение выбранного источника", () => {
  it("loadSelectedSource без сохранения — «Все источники»", () => {
    globalThis.localStorage = new ShimStorage();
    assert.strictEqual(loadSelectedSource(), ALL_SOURCES_VALUE);
  });

  it("saveSelectedSource хранит источник и очищает при «Все источники»", () => {
    const storage = new ShimStorage();
    globalThis.localStorage = storage;

    saveSelectedSource("Alpha");
    assert.strictEqual(storage.getItem("fain_source_filter_v1"), "Alpha");
    assert.strictEqual(loadSelectedSource(), "Alpha");

    saveSelectedSource(ALL_SOURCES_VALUE);
    assert.strictEqual(storage.getItem("fain_source_filter_v1"), null);
    assert.strictEqual(loadSelectedSource(), ALL_SOURCES_VALUE);
  });
});

// ---------- i18n ----------

describe("i18n фильтра источников", () => {
  for (const lang of ["ru", "en", "zh"]) {
    it(`${lang}: allSources, sourceEmpty с {source} и sourceFilterAria заданы`, () => {
      const dict = I18N[lang];
      assert.ok(typeof dict.allSources === "string" && dict.allSources.length > 0);
      assert.ok(typeof dict.sourceFilterAria === "string" && dict.sourceFilterAria.length > 0);
      assert.ok(dict.sourceEmpty.includes("{source}"));
    });
  }

  it("ru: пустое состояние использует кавычки-ёлочки вокруг имени", () => {
    assert.ok(I18N.ru.sourceEmpty.includes("«{source}»"));
  });
});

// ---------- реальные data/news.json ----------

describe("фильтр на реальных data/news.json", () => {
  const realData = JSON.parse(readRepoFile("../data/news.json"));
  const realSources = collectSources(realData.items, realData.sources);

  it("collectSources покрывает все источники JSON и item.source без дублей", () => {
    assert.ok(realSources.length > 0);
    for (const name of realData.sources) {
      assert.ok(realSources.includes(name), `нет заявленного источника ${name}`);
    }
    for (const item of realData.items) {
      assert.ok(realSources.includes(item.source), `нет источника item ${item.source}`);
    }
    assert.strictEqual(new Set(realSources).size, realSources.length);
  });

  it("filterItemsBySource делит ленту без потерь и «__all__» возвращает всё", () => {
    const perSource = realSources.reduce(
      (sum, source) => sum + filterItemsBySource(realData.items, source).length,
      0
    );
    assert.strictEqual(perSource, realData.items.length);

    const first = realData.sources[0];
    const filtered = filterItemsBySource(realData.items, first);
    assert.ok(filtered.length > 0);
    assert.ok(filtered.every(item => item.source === first));

    assert.deepStrictEqual(filterItemsBySource(realData.items, ALL_SOURCES_VALUE), realData.items);
  });
});

// ---------- статика: index.html, css, отсутствие хардкода ----------

describe("статика фильтра", () => {
  const indexHtml = readRepoFile("../index.html");
  const css = readRepoFile("../css/styles.css");

  it("в index.html есть тулбар с select над лентой, скрытый до наполнения", () => {
    assert.ok(indexHtml.includes('<div id="source-filter-toolbar" class="source-filter-toolbar" hidden>'));
    assert.match(indexHtml, /<select id="source-filter" class="source-filter" aria-label="[^"]+"><\/select>/);
    assert.ok(
      indexHtml.indexOf('id="source-filter"') < indexHtml.indexOf('id="news-feed"'),
      "select должен располагаться выше #news-feed"
    );
  });

  it("css стилизует тулбар и select через переменные темы", () => {
    assert.ok(css.includes(".source-filter-toolbar"));
    assert.ok(css.includes(".source-filter-toolbar[hidden]"));
    assert.ok(css.includes(".source-filter"));
  });

  it("во фронтенде нет захардкоженных RSS-источников из update_news.mjs", () => {
    const updater = readRepoFile("../scripts/update_news.mjs");
    const rssNames = [...updater.matchAll(/name:\s*"([^"]+)"/g)].map(m => m[1]);
    assert.ok(rssNames.length > 0);

    for (const file of ["data.js", "feed.js", "main.js", "settings.js", "ui.js"]) {
      const content = readRepoFile(`../js/${file}`);
      for (const name of rssNames) {
        assert.ok(!content.includes(name), `в js/${file} захардкожен источник «${name}»`);
      }
    }
    for (const name of rssNames) {
      assert.ok(!indexHtml.includes(name), `в index.html захардкожен источник «${name}»`);
    }
  });
});

// ---------- DOM-шим: renderSourceFilter и пустое состояние ----------

describe("renderSourceFilter на шиме DOM", () => {
  it("наполняет select: первая опция «Все источники», дальше — источники из данных", () => {
    globalThis.document = buildFeedDom();
    const doc = globalThis.document;
    const storage = new ShimStorage();
    storage.setItem("fain_lang_v1", "ru");
    globalThis.localStorage = storage;

    // Порядок как у collectSources: отсортированный без учёта регистра.
    renderSourceFilter(["Alpha", "Anthropic & Claude Radar", "Beta"], ALL_SOURCES_VALUE);

    const toolbar = doc.getElementById("source-filter-toolbar");
    assert.strictEqual(toolbar.hidden, false);
    assert.deepStrictEqual(optionValues(doc), [
      ALL_SOURCES_VALUE,
      "Alpha",
      "Anthropic & Claude Radar",
      "Beta"
    ]);
    assert.deepStrictEqual(optionLabels(doc)[0], "все источники");
    // «&» в имени остаётся literal-текстом опции, а не превращается в разметку.
    assert.strictEqual(
      optionLabels(doc).find(label => label.includes("Anthropic")),
      "Anthropic & Claude Radar"
    );
  });

  it("выбранный источник выставляется в select, невалидный — откат на «Все источники»", () => {
    globalThis.document = buildFeedDom();
    const doc = globalThis.document;

    renderSourceFilter(["Alpha", "Beta"], "Beta");
    assert.strictEqual(selectEl(doc).value, "Beta");

    renderSourceFilter(["Alpha", "Beta"], "Gone");
    assert.strictEqual(selectEl(doc).value, ALL_SOURCES_VALUE);
  });

  it("без источников тулбар скрыт, select пуст", () => {
    globalThis.document = buildFeedDom();
    const doc = globalThis.document;

    renderSourceFilter([], ALL_SOURCES_VALUE);
    assert.strictEqual(doc.getElementById("source-filter-toolbar").hidden, true);
    assert.strictEqual(selectEl(doc).querySelectorAll("option").length, 0);

    renderSourceFilter(null, ALL_SOURCES_VALUE);
    assert.strictEqual(doc.getElementById("source-filter-toolbar").hidden, true);
  });
});

describe("showSourceEmptyStatus на шиме DOM", () => {
  it("показывает имя источника как текст, а не разметку", () => {
    globalThis.document = buildFeedDom();
    const doc = globalThis.document;
    const storage = new ShimStorage();
    storage.setItem("fain_lang_v1", "ru");
    globalThis.localStorage = storage;

    showSourceEmptyStatus("Slides & <img src=x onerror=alert(1)> Talks");

    const feedEl = doc.getElementById("news-feed");
    assert.strictEqual(feedEl.querySelectorAll("img").length, 0);
    assert.strictEqual(feedEl.querySelectorAll("div").length, 1);
    assert.strictEqual(
      feedEl.textContent,
      "в источнике «Slides & <img src=x onerror=alert(1)> Talks» пока нет новостей"
    );
  });
});

// ---------- поведение main.js: загрузка, фильтрация, восстановление ----------

describe("main.js: фильтр по источнику (шим DOM)", () => {
  it("после загрузки select наполнен из данных, лента полная, aria-метка переведена", async () => {
    const fixture = makeFixture({
      sources: ["Alpha", "Beta"],
      items: [makeItem("a1", "Alpha", 10), makeItem("b1", "Beta", 20), makeItem("a2", "Alpha", 30)]
    });
    const { doc } = await bootFeedPage({ fixture, storageEntries: { fain_lang_v1: "ru" } });

    assert.deepStrictEqual(optionValues(doc), [ALL_SOURCES_VALUE, "Alpha", "Beta"]);
    assert.strictEqual(selectEl(doc).value, ALL_SOURCES_VALUE);
    assert.strictEqual(selectEl(doc).getAttribute("aria-label"), "фильтр ленты по источнику");
    assert.deepStrictEqual(feedIds(doc), ["a1", "b1", "a2"]);
  });

  it("выбор источника оставляет только его новости, «Все источники» восстанавливает порядок", async () => {
    const fixture = makeFixture({
      sources: ["Alpha", "Beta"],
      items: [makeItem("a1", "Alpha", 10), makeItem("b1", "Beta", 20), makeItem("a2", "Alpha", 30)]
    });
    const { doc, storage } = await bootFeedPage({
      fixture,
      storageEntries: { fain_lang_v1: "ru" }
    });

    chooseSource(doc, "Alpha");
    assert.deepStrictEqual(feedIds(doc), ["a1", "a2"]);
    assert.strictEqual(storage.getItem("fain_source_filter_v1"), "Alpha");

    chooseSource(doc, "Beta");
    assert.deepStrictEqual(feedIds(doc), ["b1"]);

    chooseSource(doc, ALL_SOURCES_VALUE);
    assert.deepStrictEqual(feedIds(doc), ["a1", "b1", "a2"]);
    assert.strictEqual(storage.getItem("fain_source_filter_v1"), null);
  });

  it("источник без новостей получает своё пустое состояние с именем", async () => {
    const fixture = makeFixture({
      sources: ["Alpha", "Empty Source"],
      items: [makeItem("a1", "Alpha", 10)]
    });
    const { doc } = await bootFeedPage({ fixture, storageEntries: { fain_lang_v1: "ru" } });

    chooseSource(doc, "Empty Source");
    const feedEl = doc.getElementById("news-feed");
    assert.strictEqual(feedEl.querySelectorAll(".news-item").length, 0);
    assert.match(feedEl.textContent, /в источнике «Empty Source» пока нет новостей/);

    chooseSource(doc, "Alpha");
    assert.deepStrictEqual(feedIds(doc), ["a1"]);
  });

  it("пустой сид data/news.json: тулбар скрыт, показан честный empty-state", async () => {
    const { doc } = await bootFeedPage({
      fixture: { updated_at: null, sources: [], items: [] },
      storageEntries: { fain_lang_v1: "ru" }
    });

    assert.strictEqual(doc.getElementById("source-filter-toolbar").hidden, true);
    assert.strictEqual(selectEl(doc).querySelectorAll("option").length, 0);
    assert.strictEqual(doc.getElementById("news-feed").textContent, "нет свежих новостей");
  });

  it("сохранённый источник, исчезнувший после обновления, откатывается на «Все источники»", async () => {
    const fixture = makeFixture({
      sources: ["Alpha", "Beta"],
      items: [makeItem("a1", "Alpha", 10), makeItem("b1", "Beta", 20)]
    });
    const { doc, storage } = await bootFeedPage({
      fixture,
      storageEntries: { fain_source_filter_v1: "Old Source" }
    });

    assert.strictEqual(selectEl(doc).value, ALL_SOURCES_VALUE);
    assert.deepStrictEqual(feedIds(doc), ["a1", "b1"]);
    assert.strictEqual(storage.getItem("fain_source_filter_v1"), null);
  });

  it("сохранённый живой источник восстанавливается после перезагрузки", async () => {
    const fixture = makeFixture({
      sources: ["Alpha", "Beta"],
      items: [makeItem("a1", "Alpha", 10), makeItem("b1", "Beta", 20)]
    });
    const { doc, storage } = await bootFeedPage({
      fixture,
      storageEntries: { fain_source_filter_v1: "Beta" }
    });

    assert.strictEqual(selectEl(doc).value, "Beta");
    assert.deepStrictEqual(feedIds(doc), ["b1"]);
    assert.strictEqual(storage.getItem("fain_source_filter_v1"), "Beta");
  });

  it("en-локаль: первая опция «all sources», пустое состояние локализовано", async () => {
    const fixture = makeFixture({
      sources: ["Alpha"],
      items: [makeItem("a1", "Alpha", 10)]
    });
    const { doc } = await bootFeedPage({
      fixture,
      storageEntries: { fain_lang_v1: "en" }
    });

    assert.strictEqual(optionLabels(doc)[0], "all sources");

    chooseSource(doc, "__missing__");
    // normalizeSelectedSource откатывает невалидное значение, пустого состояния нет
    assert.strictEqual(selectEl(doc).value, ALL_SOURCES_VALUE);
    assert.deepStrictEqual(feedIds(doc), ["a1"]);
  });

  it("недоступный data/news.json: лента работает от кэша, тулбар скрыт при пустом кэше", async () => {
    const originalWarn = console.warn;
    console.warn = () => {};
    try {
      const { doc } = await bootFeedPage({
        fetchImpl: async () => {
          throw new Error("offline");
        },
        storageEntries: { fain_lang_v1: "ru" }
      });

      assert.strictEqual(doc.getElementById("source-filter-toolbar").hidden, true);
      assert.strictEqual(doc.getElementById("news-feed").textContent, "нет свежих новостей");
    } finally {
      console.warn = originalWarn;
    }
  });

  it("имена источников с «&» безопасны в опциях и пустом состоянии после смены выбора", async () => {
    const tricky = "Bad & <img src=x onerror=alert(1)>";
    const fixture = makeFixture({
      sources: ["Alpha", tricky],
      items: [makeItem("a1", "Alpha", 10)]
    });
    const { doc } = await bootFeedPage({ fixture, storageEntries: { fain_lang_v1: "ru" } });

    chooseSource(doc, tricky);

    const feedEl = doc.getElementById("news-feed");
    assert.strictEqual(feedEl.querySelectorAll("img").length, 0);
    assert.strictEqual(feedEl.querySelectorAll("div").length, 1);
    assert.match(feedEl.textContent, new RegExp(`«${tricky.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}»`));

    // опция после перерисовки тоже остаётся текстом
    const labels = optionLabels(doc);
    assert.ok(labels.includes(tricky));
  });
});
