// Поведенческие тесты кнопки «Скопировать ссылку» в ленте (мини-шима DOM,
// без npm-зависимостей — тот же подход, что в settings-dom.test.js).
// Проверяются: рендер кнопки у каждой новости, clipboard API, fallback
// на document.execCommand('copy'), подтверждение «Скопировано» с возвратом
// по таймеру, сообщение об ошибке и независимость карточек друг от друга.
import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import {
  renderFeed,
  COPY_FEEDBACK_MS,
  COPY_ERROR_FEEDBACK_MS
} from "../js/feed.js";

// ---------- мини-шима DOM ----------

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
    this.title = "";
    this.type = "";
    this.href = "";
    this.target = "";
    this.rel = "";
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
      this._parentNode = null;
    }
  }

  closest(selector) {
    let node = this;
    while (node) {
      if (matchesSelector(node, selector)) return node;
      node = node._parentNode;
    }
    return null;
  }

  setAttribute(name, value) {
    const v = String(value);
    this._attrs.set(name, v);
    if (name === "class") this._classList = new Set(v.split(/\s+/).filter(Boolean));
    if (name.startsWith("data-")) this._dataset[camelCase(name.slice(5))] = v;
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

  getAttribute(name) {
    return this._attrs.has(name) ? this._attrs.get(name) : null;
  }

  // Для textarea-helper'а: фиксируем, что перед execCommand('copy') текст был выделен
  select() {
    this._selectCalled = true;
    if (globalThis.document) globalThis.document._selectedValue = this.value;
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
    this._selectedValue = null;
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

function camelCase(name) {
  return name.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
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
    if (m[3] !== undefined) continue; // текст статусов в этих тестах не проверяем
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

function fire(target, type) {
  const event = {
    type,
    target,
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

// ---------- тестовое окружение ----------

const REAL_NAVIGATOR = Object.getOwnPropertyDescriptor(globalThis, "navigator");

function setNavigator(value) {
  Object.defineProperty(globalThis, "navigator", {
    value,
    configurable: true,
    writable: true
  });
}

function restoreNavigator() {
  if (REAL_NAVIGATOR) Object.defineProperty(globalThis, "navigator", REAL_NAVIGATOR);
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

  const feed = new Element("section");
  feed.id = "news-feed";
  feed.className = "news-feed";
  body.appendChild(feed);

  return doc;
}

// Десктруктор шима: между тестами globals пересоздаются, поэтому каждый тест
// начинает с setupFeed(). navigator восстанавливаем, чтобы не влиять на node:test.
function setupFeed() {
  const storage = new ShimStorage();
  storage.setItem("fain_lang_v1", "ru");
  globalThis.localStorage = storage;
  setNavigator({ language: "ru-RU" });
  const doc = buildFeedDom();
  globalThis.document = doc;
  return doc;
}

function makeItem(index, overrides = {}) {
  return {
    id: `fain_${index}`,
    title: `News number ${index}`,
    url: `https://example.com/news-${index}`,
    source: "Example",
    summary: `Summary ${index}`,
    publishedAt: new Date(Date.now() - (index + 1) * 60 * 60 * 1000).toISOString(),
    ...overrides
  };
}

function render(items, doc = globalThis.document) {
  renderFeed(items, {});
  return doc.getElementById("news-feed").querySelectorAll(".news-item");
}

function getCopyButton(card) {
  return card.querySelector(".news-copy-link");
}

// Полный флеш микрозадач: setImmediate выполняется после опустошения очереди
const flush = () => new Promise(resolve => setImmediate(resolve));

const COPY_LINK_TEXT = "Скопировать ссылку";
const COPIED_TEXT = "Скопировано";
const ERROR_TEXT = "Не удалось скопировать";

// ---------- тесты ----------

describe("кнопка «Скопировать ссылку» в ленте", () => {
  it("есть у каждой отрисованной новости с исходным текстом", () => {
    setupFeed();
    const cards = render([makeItem(0), makeItem(1), makeItem(2)]);

    assert.strictEqual(cards.length, 3);
    for (const card of cards) {
      const button = getCopyButton(card);
      assert.ok(button, "кнопка копирования отсутствует в карточке");
      assert.strictEqual(button.tagName, "button");
      assert.strictEqual(button.textContent, COPY_LINK_TEXT);
      // В шиме type — обычное свойство элемента (как его ставит feed.js)
      assert.strictEqual(button.type, "button");
      assert.ok(button.classList.contains("news-copy-link"));
    }
  });

  it("при успехе navigator.clipboard.writeText получает url именно выбранной новости", async t => {
    const doc = setupFeed();
    const written = [];
    setNavigator({
      language: "ru-RU",
      clipboard: {
        writeText: async text => {
          written.push(text);
        }
      }
    });
    t.mock.timers.enable({ apis: ["setTimeout"] });

    const cards = render([makeItem(0), makeItem(1)]);
    fire(getCopyButton(cards[1]), "click");
    await flush();

    assert.deepStrictEqual(written, ["https://example.com/news-1"]);
    assert.strictEqual(getCopyButton(cards[1]).textContent, COPIED_TEXT);
    assert.ok(getCopyButton(cards[1]).classList.contains("copied"));
    // Помощник execCommand не создавался и ничего не осталось в body
    assert.strictEqual(doc.body.querySelectorAll("textarea").length, 0);
  });

  it("подтверждение держится 1.5 с, затем текст и классы возвращаются", async t => {
    setupFeed();
    setNavigator({
      language: "ru-RU",
      clipboard: { writeText: async () => {} }
    });
    t.mock.timers.enable({ apis: ["setTimeout"] });

    const cards = render([makeItem(0)]);
    const button = getCopyButton(cards[0]);
    fire(button, "click");
    await flush();

    assert.strictEqual(button.textContent, COPIED_TEXT);

    t.mock.timers.tick(COPY_FEEDBACK_MS - 1);
    assert.strictEqual(button.textContent, COPIED_TEXT, "текст вернулся слишком рано");

    t.mock.timers.tick(1);
    assert.strictEqual(button.textContent, COPY_LINK_TEXT);
    assert.ok(!button.classList.contains("copied"));
    assert.ok(!button.classList.contains("error"));
  });

  it("повторные нажатия не оставляют кнопку в неверном состоянии", async t => {
    setupFeed();
    let resolveWrite;
    let calls = 0;
    setNavigator({
      language: "ru-RU",
      clipboard: {
        writeText: text => {
          calls += 1;
          return new Promise(resolve => {
            resolveWrite = () => resolve(text);
          });
        }
      }
    });
    t.mock.timers.enable({ apis: ["setTimeout"] });

    const cards = render([makeItem(0)]);
    const button = getCopyButton(cards[0]);

    fire(button, "click");
    fire(button, "click"); // второй клик, пока копирование в процессе — игнорируется
    await flush();
    assert.strictEqual(calls, 1, "pending-клик не должен дублировать запись в clipboard");

    resolveWrite();
    await flush();
    assert.strictEqual(button.textContent, COPIED_TEXT);

    fire(button, "click"); // клик во время показа подтверждения
    await flush();
    assert.strictEqual(calls, 2);
    assert.strictEqual(button.textContent, COPIED_TEXT);

    t.mock.timers.tick(COPY_FEEDBACK_MS);
    assert.strictEqual(button.textContent, COPY_LINK_TEXT);
    assert.ok(!button.classList.contains("copied"));
    assert.ok(!button.classList.contains("error"));
  });

  it("без clipboard API используется execCommand('copy'), helper удаляется", async t => {
    const doc = setupFeed();
    const execCalls = [];
    setNavigator({ language: "ru-RU" }); // navigator.clipboard отсутствует
    doc.execCommand = command => {
      execCalls.push({ command, value: doc._selectedValue });
      return true;
    };
    t.mock.timers.enable({ apis: ["setTimeout"] });

    const cards = render([makeItem(3)]);
    const button = getCopyButton(cards[0]);
    fire(button, "click");
    await flush();

    assert.deepStrictEqual(
      execCalls.map(call => call.command),
      ["copy"]
    );
    assert.strictEqual(execCalls[0].value, "https://example.com/news-3");
    // Временный textarea удалён из body после копирования
    assert.strictEqual(doc.body.querySelectorAll("textarea").length, 0);
    assert.strictEqual(button.textContent, COPIED_TEXT);
  });

  it("ошибка clipboard и fallback показывает сообщение и не влияет на другие карточки", async t => {
    const doc = setupFeed();
    setNavigator({
      language: "ru-RU",
      clipboard: {
        writeText: async () => {
          throw new Error("denied");
        }
      }
    });
    doc.execCommand = () => false; // fallback тоже не сработал
    t.mock.timers.enable({ apis: ["setTimeout"] });

    const cards = render([makeItem(0), makeItem(1)]);
    const buttonA = getCopyButton(cards[0]);
    const buttonB = getCopyButton(cards[1]);

    fire(buttonA, "click");
    await flush();

    assert.strictEqual(buttonA.textContent, ERROR_TEXT);
    assert.ok(buttonA.classList.contains("error"));
    assert.ok(!buttonA.classList.contains("copied"));

    // Ошибка одной карточки не мешает копированию из другой
    setNavigator({
      language: "ru-RU",
      clipboard: { writeText: async () => {} }
    });
    fire(buttonB, "click");
    await flush();

    assert.strictEqual(buttonB.textContent, COPIED_TEXT);
    assert.strictEqual(buttonA.textContent, ERROR_TEXT, "чужой таймер не должен сбрасывать ошибку");

    // Возврат из ошибки по своему таймеру (2 с)
    t.mock.timers.tick(COPY_ERROR_FEEDBACK_MS);
    assert.strictEqual(buttonA.textContent, COPY_LINK_TEXT);
    assert.ok(!buttonA.classList.contains("error"));
  });

  it("ошибка fallback (execCommand бросает исключение) не роняет ленту", async t => {
    const doc = setupFeed();
    setNavigator({ language: "ru-RU" }); // без clipboard API
    doc.execCommand = () => {
      throw new Error("execCommand is not supported");
    };
    t.mock.timers.enable({ apis: ["setTimeout"] });

    const cards = render([makeItem(0)]);
    const button = getCopyButton(cards[0]);
    fire(button, "click");
    await flush();

    assert.strictEqual(button.textContent, ERROR_TEXT);
    // helper удалён даже при исключении внутри execCommand
    assert.strictEqual(doc.body.querySelectorAll("textarea").length, 0);
    // Лента жива: карточка на месте и текст можно вернуть повторным кликом
    doc.execCommand = () => true;
    fire(button, "click");
    await flush();
    assert.strictEqual(button.textContent, COPIED_TEXT);
  });
});
