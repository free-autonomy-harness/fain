import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { t } from "../js/data.js";

// Фейковое окно/документ: initBackToTop обращается к DOM только при вызове,
// поэтому подмена глобалов перед импортом ui.js достаточна. Модуль ui.js сам
// по себе безопасен для node (сторонних зависимостей нет).
let scrollY = 0;
let scrollCalls = [];
let scrollHandler;
let scrollOpts;
let reducedMatches = false;
const clickHandlers = [];

const windowFake = {
  innerHeight: 800,
  get scrollY() {
    return scrollY;
  },
  set scrollY(value) {
    scrollY = value;
  },
  addEventListener(name, handler, opts) {
    if (name === "scroll") {
      scrollHandler = handler;
      scrollOpts = opts;
    }
  },
  matchMedia() {
    return {
      get matches() {
        return reducedMatches;
      }
    };
  },
  scrollTo(opts) {
    scrollCalls.push(opts);
  },
  __testOnly: {
    fireScroll() {
      if (typeof scrollHandler === "function") scrollHandler();
    },
    get passive() {
      return Boolean(scrollOpts && scrollOpts.passive);
    }
  }
};

const buttonClasses = new Set();
const buttonAttrs = {};
const clickHandlersRegistered = clickHandlers;
const buttonFake = {
  textContent: "",
  classList: {
    add(c) {
      buttonClasses.add(c);
    },
    remove(c) {
      buttonClasses.delete(c);
    },
    contains(c) {
      return buttonClasses.has(c);
    }
  },
  setAttribute(k, v) {
    buttonAttrs[k] = String(v);
  },
  removeAttribute(k) {
    delete buttonAttrs[k];
  },
  getAttribute(k) {
    return Object.prototype.hasOwnProperty.call(buttonAttrs, k) ? buttonAttrs[k] : null;
  },
  addEventListener(name, handler) {
    if (name === "click") clickHandlersRegistered.push(handler);
  },
  __testOnly: {
    classes: buttonClasses,
    attributes: buttonAttrs,
    click() {
      clickHandlersRegistered.forEach((handler) => handler());
    }
  }
};

const documentFake = {
  documentElement: { scrollHeight: 100000 },
  getElementById() {
    return arguments[0] === "back-to-top" ? buttonFake : undefined;
  }
};

globalThis.window = windowFake;
globalThis.document = documentFake;
globalThis.localStorage = {
  getItem() {
    return null;
  },
  setItem() {},
  removeItem() {}
};

const ui = await import("../js/ui.js");
const dict = t();

function resetPage() {
  scrollY = 0;
  scrollCalls = [];
  buttonClasses.clear();
  Object.keys(buttonAttrs).forEach((key) => delete buttonAttrs[key]);
  clickHandlersRegistered.length = 0;
  reducedMatches = false;
  ui.initBackToTop();
}

describe("shouldShowBackToTop — порог показа кнопки «наверх»", () => {
  it("константа порога равна 400 px", () => {
    assert.strictEqual(ui.BACK_TO_TOP_THRESHOLD, 400);
  });

  it("в самом верху кнопка скрыта (scrollY = 0)", () => {
    assert.strictEqual(ui.shouldShowBackToTop(0), false);
  });

  it("непосредственно ниже порога скрыта (399 px по умолчанию)", () => {
    assert.strictEqual(ui.shouldShowBackToTop(399), false);
  });

  it("на значении порога (400 px) ещё скрыта — порог строго больше", () => {
    assert.strictEqual(ui.shouldShowBackToTop(400), false);
  });

  it("сразу после порога (401 px) показана", () => {
    assert.strictEqual(ui.shouldShowBackToTop(401), true);
  });

  it("при большой прокрутке (1000 px) показана", () => {
    assert.strictEqual(ui.shouldShowBackToTop(1000), true);
  });

  it("отрицательный scrollY — кнопка скрыта", () => {
    assert.strictEqual(ui.shouldShowBackToTop(-100), false);
    assert.strictEqual(ui.shouldShowBackToTop(-1), false);
  });

  it("кастомный порог: показывает и скрывает по переданному значению", () => {
    assert.strictEqual(ui.shouldShowBackToTop(300, 250), true);
    assert.strictEqual(ui.shouldShowBackToTop(250, 250), false);
    assert.strictEqual(ui.shouldShowBackToTop(249, 250), false);
    assert.strictEqual(ui.shouldShowBackToTop(0, 0), false);
    assert.strictEqual(ui.shouldShowBackToTop(1, 0), true);
  });
});

describe("initBackToTop — кнопка «наверх» в браузере", () => {
  it("скрыта в самом верху: tabindex=-1, aria-hidden, без класса видимости, скролл не вызван, слушатель passive", () => {
    resetPage();
    assert.strictEqual(buttonFake.__testOnly.attributes.tabindex, "-1");
    assert.strictEqual(buttonFake.__testOnly.attributes["aria-hidden"], "true");
    assert.strictEqual(buttonClasses.has("back-to-top--visible"), false);
    assert.strictEqual(scrollCalls.length, 0);
    assert.strictEqual(windowFake.__testOnly.passive, true);
    assert.strictEqual(buttonFake.textContent, dict.backToTop);
    assert.strictEqual(buttonFake.getAttribute("aria-label"), dict.backToTop);
    assert.strictEqual(buttonFake.getAttribute("title"), dict.backToTop);
  });

  it("при прокрутке свыше 400 px показывается, при возврате к верху скрывается (гистерезис 60 px)", () => {
    resetPage();
    scrollY = 500;
    windowFake.__testOnly.fireScroll();
    assert.strictEqual(buttonClasses.has("back-to-top--visible"), true);
    assert.strictEqual(buttonFake.getAttribute("tabindex"), null);
    assert.strictEqual(buttonFake.getAttribute("aria-hidden"), null);

    scrollY = 380; // 400 - 60 = 340: при гистерезисе всё ещё видима
    windowFake.__testOnly.fireScroll();
    assert.strictEqual(buttonClasses.has("back-to-top--visible"), true);

    scrollY = 340;
    windowFake.__testOnly.fireScroll();
    assert.strictEqual(buttonClasses.has("back-to-top--visible"), false);
    assert.strictEqual(buttonFake.getAttribute("tabindex"), "-1");
    assert.strictEqual(buttonFake.getAttribute("aria-hidden"), "true");
  });

  it("клик скроллит к началу плавно; при prefers-reduced-motion: reduce — мгновенно", () => {
    resetPage();
    scrollY = 500;
    windowFake.__testOnly.fireScroll();
    assert.strictEqual(buttonClasses.has("back-to-top--visible"), true);

    buttonFake.__testOnly.click();
    assert.deepEqual(scrollCalls, [{ top: 0, behavior: "smooth" }]);

    reducedMatches = true;
    buttonFake.__testOnly.click();
    assert.deepEqual(scrollCalls, [
      { top: 0, behavior: "smooth" },
      { top: 0, behavior: "auto" }
    ]);
  });

  it("скрывается у нижнего края документа, чтобы не перекрывать футер", () => {
    resetPage();
    scrollY = 500;
    windowFake.__testOnly.fireScroll();
    assert.strictEqual(buttonClasses.has("back-to-top--visible"), true);

    documentFake.documentElement.scrollHeight = scrollY + windowFake.innerHeight + 10;
    windowFake.__testOnly.fireScroll();
    assert.strictEqual(buttonClasses.has("back-to-top--visible"), false);
  });

  it("без разметки кнопки initBackToTop не падает (страница настроек settings.html)", () => {
    resetPage();
    const prevGetElementById = documentFake.getElementById;
    documentFake.getElementById = () => undefined;
    assert.doesNotThrow(() => ui.initBackToTop());
    documentFake.getElementById = prevGetElementById;
  });
});
