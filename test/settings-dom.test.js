// Поведенческие тесты страницы настроек на мини-шиме DOM (без npm-зависимостей).
// Проверяются: подключение стилей и ассетов, рендер аккордеона/комбобоксов,
// переключение темы/языка/ASCII/кастом-CSS и отсутствие утечек слушателей document.
import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync, existsSync, statSync } from "node:fs";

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
    this.hidden = false;
    this.tabIndex = 0;
    this.title = "";
    this.lang = "";
    this.spellcheck = false;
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

  focus() {
    this._focused = true;
  }

  scrollIntoView() {}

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

class DocumentFragmentShim extends Element {
  constructor() {
    super("#document-fragment");
    this._isFragment = true;
  }
}

class DocumentShim extends Element {
  constructor() {
    super("#document");
  }

  createElement(tag) {
    return new Element(tag);
  }

  createDocumentFragment() {
    return new DocumentFragmentShim();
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

function buildStaticDom(doc) {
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
    pre.setAttribute("aria-hidden", "true");
    body.appendChild(pre);
  }

  const nav = new Element("nav");
  nav.id = "top-panel";
  nav.className = "top-panel";
  const inner = new Element("div");
  inner.className = "top-panel-inner top-panel-inner--between";
  const backLink = new Element("a");
  backLink.id = "back-link";
  backLink.setAttribute("href", "./index.html");
  backLink.textContent = "← назад";
  const closeLink = new Element("a");
  closeLink.id = "close-settings-link";
  closeLink.setAttribute("href", "./index.html");
  inner.appendChild(backLink);
  inner.appendChild(closeLink);
  nav.appendChild(inner);
  body.appendChild(nav);

  const main = new Element("main");
  main.className = "container";
  const section = new Element("section");
  section.id = "settings-content";
  section.className = "settings-content";
  main.appendChild(section);
  body.appendChild(main);

  doc.title = "настройки — fain";
  return doc;
}

// ---------- тестовое окружение ----------

// Ограниченный бюджет кадров: requestAnimationFrame в ui.js зациклен,
// без лимита тестовый процесс не завершится.
let rafBudget = 0;

function setupPage(storageEntries = {}) {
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
  const doc = buildStaticDom(new DocumentShim());
  globalThis.document = doc;
  return { doc, storage };
}

let moduleCounter = 0;
async function loadSettingsModule() {
  moduleCounter += 1;
  return import(`../js/settings.js?instance=${moduleCounter}`);
}

async function bootPage(storageEntries = {}) {
  const ctx = setupPage(storageEntries);
  await loadSettingsModule();
  fire(ctx.doc, "DOMContentLoaded");
  return ctx;
}

const tick = () => new Promise(resolve => setTimeout(resolve, 20));

function readRepoFile(relativePath) {
  return readFileSync(new URL(relativePath, import.meta.url), "utf8");
}

// ---------- статические проверки: подключение стилей и ассетов ----------

describe("settings.html — подключение стилей и ассетов", () => {
  const settingsHtml = readRepoFile("../settings.html");
  const indexHtml = readRepoFile("../index.html");
  const css = readRepoFile("../css/styles.css");
  const settingsJs = readRepoFile("../js/settings.js");
  const dataJs = readRepoFile("../js/data.js");

  it("подключён существующий локальный css, а не внешний", () => {
    assert.match(settingsHtml, /<link rel="stylesheet" href="\.\/css\/styles\.css" \/>/);
    assert.match(indexHtml, /<link rel="stylesheet" href="\.\/css\/styles\.css" \/>/);
    const cssPath = new URL("../css/styles.css", import.meta.url);
    assert.ok(existsSync(cssPath), "css/styles.css должен существовать");
    assert.ok(statSync(cssPath).size > 0, "css/styles.css не должен быть пустым");
    assert.doesNotMatch(settingsHtml, /https?:\/\/[^"']+\.css/);
  });

  it("подключён существующий локальный module-скрипт", () => {
    assert.match(settingsHtml, /<script type="module" src="\.\/js\/settings\.js"><\/script>/);
    assert.ok(existsSync(new URL("../js/settings.js", import.meta.url)));
    assert.match(indexHtml, /<script type="module" src="\.\/js\/main\.js"><\/script>/);
  });

  it("каждый класс из js/settings.js имеет селектор в css/styles.css", () => {
    const emitted = new Set();
    for (const m of settingsJs.matchAll(/className\s*=\s*"([^"]+)"/g)) {
      m[1].split(/\s+/).forEach(c => c && emitted.add(c));
    }
    for (const m of settingsJs.matchAll(/class="([^"]+)"/g)) {
      m[1].split(/\s+/).forEach(c => c && emitted.add(c));
    }
    for (const m of settingsJs.matchAll(/classList\.(?:add|remove|toggle)\("([^"]+)"/g)) {
      emitted.add(m[1]);
    }
    const missing = [...emitted].filter(c => !css.includes(`.${c}`));
    assert.deepStrictEqual(missing, [], "классы без стилей: " + missing.join(", "));
  });

  it("раскрытая панель аккордеона перестаёт обрезать содержимое (регрессия #191)", () => {
    assert.match(
      css,
      /\.accordion-panel\s*\{[^}]*overflow:\s*hidden/,
      "базовая панель должна обрезать контент для анимаций раскрытия/схлопывания"
    );
    assert.match(
      css,
      /\.accordion-panel--expanded\s*\{[^}]*overflow:\s*visible/,
      "полностью раскрытая панель должна разрешать overflow, иначе выпадающие списки комбобоксов обрезаются следующей секцией"
    );
  });

  it("css содержит блоки всех тем, предлагаемых настройками", () => {
    for (const theme of ["dark", "light", "amber", "phosphor"]) {
      assert.ok(settingsJs.includes(`value: "${theme}"`), `настройки должны предлагать тему ${theme}`);
      assert.ok(css.includes(`[data-theme="${theme}"]`), `в css нет темы ${theme}`);
    }
  });

  it("ключи localStorage совпадают между data.js и inline-скриптами страниц", () => {
    const themeKey = dataJs.match(/THEME:\s*"([^"]+)"/)[1];
    const cssKey = dataJs.match(/CUSTOM_CSS:\s*"([^"]+)"/)[1];
    for (const html of [settingsHtml, indexHtml]) {
      assert.ok(html.includes(`'${themeKey}'`), `в html нет ключа ${themeKey}`);
      assert.ok(html.includes(`'${cssKey}'`), `в html нет ключа ${cssKey}`);
    }
  });

  it("в settings.html есть точки монтирования для JS", () => {
    for (const id of ["settings-content", "ascii-left", "ascii-right", "top-panel", "back-link"]) {
      assert.ok(settingsHtml.includes(`id="${id}"`), `нет элемента #${id}`);
    }
  });
});

// ---------- поведенческие проверки на шиме DOM ----------

describe("рендер страницы настроек", () => {
  it("три секции аккордеона, по умолчанию открыта только «интерфейс»", async () => {
    const { doc } = await bootPage();
    const container = doc.getElementById("settings-content");
    const sections = container.querySelectorAll(".accordion-section");
    assert.strictEqual(sections.length, 3);

    const ids = ["interface", "language", "other"];
    ids.forEach((id, index) => {
      const btn = doc.getElementById(`accordion-btn-${id}`);
      const panel = doc.getElementById(`accordion-panel-${id}`);
      assert.ok(btn, `нет кнопки секции ${id}`);
      assert.ok(panel, `нет панели секции ${id}`);
      const expectedOpen = id === "interface";
      assert.strictEqual(btn.getAttribute("aria-expanded"), String(expectedOpen));
      assert.strictEqual(panel.hidden, !expectedOpen);
      assert.strictEqual(panel.classList.contains("accordion-panel--open"), expectedOpen);
      assert.strictEqual(sections[index].querySelector(`#accordion-btn-${id}`), btn);
    });
  });

  it("комбобоксы темы/ascii/языка и поле кастом-CSS отрендерены", async () => {
    const { doc } = await bootPage({ fain_lang_v1: "ru" });
    for (const id of ["theme", "ascii", "lang"]) {
      const trigger = doc.getElementById(`combobox-trigger-${id}`);
      assert.ok(trigger, `нет комбобокса ${id}`);
      assert.ok(trigger.querySelector(".combobox-label-text"));
      assert.ok(doc.getElementById(`combobox-listbox-${id}`));
    }
    assert.match(doc.getElementById("combobox-value-theme").textContent, /монохром/);
    const textarea = doc.querySelector(".custom-css-area");
    assert.ok(textarea, "нет textarea кастом-CSS");
    assert.ok(doc.querySelector(".settings-hint"), "нет подсказки кастом-CSS");
    assert.strictEqual(doc.querySelectorAll(".term-btn").length, 3);
  });
});

describe("комбобокс темы", () => {
  it("клавиатура: Enter открывает, ArrowDown двигает ровно на одну опцию", async () => {
    const { doc } = await bootPage();
    const trigger = doc.getElementById("combobox-trigger-theme");
    const listbox = doc.getElementById("combobox-listbox-theme");

    fire(trigger, "keydown", { key: "Enter" });
    assert.strictEqual(trigger.getAttribute("aria-expanded"), "true");
    assert.strictEqual(listbox.hidden, false);
    await tick();
    assert.ok(listbox.classList.contains("combobox-listbox--open"));

    fire(trigger, "keydown", { key: "ArrowDown" });
    assert.strictEqual(trigger.getAttribute("aria-activedescendant"), "combobox-option-theme-1");

    fire(trigger, "keydown", { key: "Enter" });
    assert.strictEqual(globalThis.localStorage.getItem("fain_theme_v1"), "light");
    assert.strictEqual(doc.documentElement.getAttribute("data-theme"), "light");
    assert.strictEqual(trigger.getAttribute("aria-expanded"), "false");
  });

  it("мышь: выбор опции применяет тему и не оставляет слушателей на document", async () => {
    const { doc } = await bootPage({ fain_lang_v1: "ru" });
    const trigger = doc.getElementById("combobox-trigger-theme");
    const option = doc.getElementById("combobox-option-theme-3");

    fire(trigger, "click");
    assert.strictEqual(trigger.getAttribute("aria-expanded"), "true");
    assert.ok(doc._listeners.keydown.length >= 1, "при открытии должен быть слушатель keydown");
    assert.ok(doc._listeners.click.length >= 1, "при открытии должен быть слушатель click");

    fire(option, "click");
    assert.strictEqual(globalThis.localStorage.getItem("fain_theme_v1"), "phosphor");
    assert.strictEqual(doc.documentElement.getAttribute("data-theme"), "phosphor");
    assert.match(doc.getElementById("combobox-value-theme").textContent, /фосфор/);
    assert.strictEqual(trigger.getAttribute("aria-expanded"), "false");
    assert.strictEqual(
      (doc._listeners.keydown || []).length,
      0,
      "после выбора мышью слушатель keydown на document должен быть снят"
    );
    assert.strictEqual(
      (doc._listeners.click || []).length,
      0,
      "после выбора мышью слушатель click на document должен быть снят"
    );
  });

  it("после выбора мышью пробел в textarea кастом-CSS не открывает список", async () => {
    const { doc } = await bootPage();
    const trigger = doc.getElementById("combobox-trigger-theme");
    fire(trigger, "click");
    fire(doc.getElementById("combobox-option-theme-1"), "click");

    const textarea = doc.querySelector(".custom-css-area");
    fire(textarea, "keydown", { key: " " });

    assert.strictEqual(
      trigger.getAttribute("aria-expanded"),
      "false",
      "нажатие пробела вне комбобокса не должно открывать список"
    );
    assert.strictEqual((doc._listeners.keydown || []).length, 0);
  });

  it("Escape закрывает список и снимает слушателей document", async () => {
    const { doc } = await bootPage();
    const trigger = doc.getElementById("combobox-trigger-theme");
    const listbox = doc.getElementById("combobox-listbox-theme");

    fire(trigger, "click");
    fire(trigger, "keydown", { key: "Escape" });
    assert.strictEqual(trigger.getAttribute("aria-expanded"), "false");
    assert.strictEqual((doc._listeners.keydown || []).length, 0);
    assert.strictEqual((doc._listeners.click || []).length, 0);

    fire(listbox, "transitionend");
    assert.strictEqual(listbox.hidden, true);
  });
});

describe("переключатель языка", () => {
  it("выбор en сохраняет язык, перерисовывает страницу и переводы", async () => {
    const { doc } = await bootPage();
    const trigger = doc.getElementById("combobox-trigger-lang");
    fire(trigger, "click");
    fire(doc.getElementById("combobox-option-lang-1"), "click");

    assert.strictEqual(globalThis.localStorage.getItem("fain_lang_v1"), "en");
    assert.strictEqual(doc.documentElement.lang, "en");
    assert.strictEqual(doc.title, "settings — fain");
    assert.strictEqual(doc.getElementById("back-link").textContent, "← back");
    assert.strictEqual(doc.querySelectorAll(".accordion-section").length, 3);
    assert.strictEqual((doc._listeners.keydown || []).length, 0);
    assert.strictEqual((doc._listeners.click || []).length, 0);
  });
});

describe("аккордеон секций", () => {
  it("клик открывает и закрывает секцию, состояние сохраняется", async () => {
    const { doc, storage } = await bootPage();
    const btn = doc.getElementById("accordion-btn-language");
    const panel = doc.getElementById("accordion-panel-language");

    fire(btn, "click");
    assert.strictEqual(btn.getAttribute("aria-expanded"), "true");
    assert.strictEqual(panel.hidden, false);
    assert.ok(panel.classList.contains("accordion-panel--open"));
    assert.deepStrictEqual(JSON.parse(storage.getItem("fain_settings_sections_v1")), ["interface", "language"]);

    fire(btn, "click");
    assert.strictEqual(btn.getAttribute("aria-expanded"), "false");
    assert.ok(!panel.classList.contains("accordion-panel--open"));
    assert.deepStrictEqual(JSON.parse(storage.getItem("fain_settings_sections_v1")), ["interface"]);
  });

  it("Enter на заголовке секции переключает её ровно один раз", async () => {
    const { doc } = await bootPage();
    const btn = doc.getElementById("accordion-btn-other");
    fire(btn, "keydown", { key: "Enter" });
    assert.strictEqual(btn.getAttribute("aria-expanded"), "true");
    fire(btn, "keydown", { key: "Enter" });
    assert.strictEqual(btn.getAttribute("aria-expanded"), "false");
  });

  it("после анимации раскрытия панель разрешает overflow, при закрытии возвращает обрезку", async () => {
    const { doc } = await bootPage();
    // Изначально открытая секция не должна обрезать выпадающие списки сразу
    const interfacePanel = doc.getElementById("accordion-panel-interface");
    assert.ok(
      interfacePanel.classList.contains("accordion-panel--expanded"),
      "изначально открытая панель рендерится без анимации и сразу не обрезает списки"
    );

    const btn = doc.getElementById("accordion-btn-language");
    const panel = doc.getElementById("accordion-panel-language");

    fire(btn, "click");
    assert.ok(panel.classList.contains("accordion-panel--open"));
    assert.ok(
      !panel.classList.contains("accordion-panel--expanded"),
      "пока идёт анимация раскрытия, панель обрезает контент"
    );

    fire(panel, "transitionend", { propertyName: "max-height" });
    assert.ok(
      panel.classList.contains("accordion-panel--expanded"),
      "после анимации раскрытия выпадающий список не должен обрезаться панелью"
    );

    fire(btn, "click");
    assert.ok(
      !panel.classList.contains("accordion-panel--expanded"),
      "при закрытии обрезка возвращается до анимации схлопывания"
    );
    assert.ok(!panel.classList.contains("accordion-panel--open"));
  });

  it("transitionend от дочерних элементов не отключает обрезку панели", async () => {
    const { doc } = await bootPage();
    const btn = doc.getElementById("accordion-btn-language");
    const panel = doc.getElementById("accordion-panel-language");
    const listbox = doc.getElementById("combobox-listbox-lang");

    fire(btn, "click");
    // Всплывшее от listbox событие (opacity/transform) не должно раскрывать панель
    fire(listbox, "transitionend", { propertyName: "opacity" });
    assert.ok(!panel.classList.contains("accordion-panel--expanded"));

    // Открывшийся список комбобокса виден (listbox не hidden), а панель expansion
    // получит только после собственного transitionend по max-height
    fire(panel, "transitionend", { propertyName: "max-height" });
    assert.ok(panel.classList.contains("accordion-panel--expanded"));
  });
});

describe("кастом-CSS", () => {
  it("«применить» сохраняет CSS и добавляет <style>, «сбросить» убирает", async () => {
    const { doc, storage } = await bootPage({ fain_lang_v1: "ru" });
    const textarea = doc.querySelector(".custom-css-area");
    const [applyBtn, , resetBtn] = doc.querySelectorAll(".term-btn");

    textarea.value = ":root { --bg: #123456; }";
    fire(applyBtn, "click");
    assert.strictEqual(storage.getItem("fain_custom_css_v1"), ":root { --bg: #123456; }");
    const styleEl = doc.head._children.find(el => el.getAttribute("id") === "fain-custom-css");
    assert.ok(styleEl, "кастом-CSS должен попасть в <style id=fain-custom-css>");
    assert.strictEqual(styleEl.textContent, ":root { --bg: #123456; }");
    assert.match(applyBtn.textContent, /сохранено/);

    textarea.value = "";
    fire(resetBtn, "click");
    assert.strictEqual(storage.getItem("fain_custom_css_v1"), null);
    assert.strictEqual(
      doc.head._children.filter(el => el.getAttribute("id") === "fain-custom-css").length,
      0,
      "после сброса <style> кастом-CSS должен быть удалён"
    );
  });
});

describe("ascii-переключатель", () => {
  it("«выкл» скрывает волны через класс ascii-hidden", async () => {
    const { doc, storage } = await bootPage();
    const trigger = doc.getElementById("combobox-trigger-ascii");
    fire(trigger, "click");
    fire(doc.getElementById("combobox-option-ascii-1"), "click");

    assert.strictEqual(storage.getItem("fain_ascii_v1"), "off");
    assert.ok(doc.getElementById("ascii-left").classList.contains("ascii-hidden"));
    assert.ok(doc.getElementById("ascii-right").classList.contains("ascii-hidden"));
  });
});

describe("заголовок и фокус после выбора", () => {
  it("aria-activedescendant снимается после закрытия списка", async () => {
    const { doc } = await bootPage();
    const trigger = doc.getElementById("combobox-trigger-theme");
    fire(trigger, "click");
    fire(trigger, "keydown", { key: "ArrowDown" });
    fire(trigger, "keydown", { key: "Escape" });
    assert.strictEqual(trigger.getAttribute("aria-activedescendant"), null);
  });
});
