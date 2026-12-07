import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import {
  normalizePreferences,
  normalizeAccordionState,
  updateAccordionState
} from "../js/data.js";

describe("normalizePreferences — язык/тема/ASCII/CSS", () => {
  it("валидные значения проходят, невалидные — фолбэки", () => {
    assert.deepStrictEqual(
      normalizePreferences({ lang: "ru", theme: "dark", ascii: "off", customCss: ":root { --bg: #000; }" }),
      { lang: "ru", theme: "dark", ascii: "off", customCss: ":root { --bg: #000; }" }
    );
    assert.deepStrictEqual(
      normalizePreferences({ lang: "xx", theme: "neon", ascii: "maybe", customCss: 123 }),
      { lang: "ru", theme: "dark", ascii: "on", customCss: "" }
    );
    assert.deepStrictEqual(
      normalizePreferences({ lang: "en", theme: "amber", ascii: "on", customCss: "" }),
      { lang: "en", theme: "amber", ascii: "on", customCss: "" }
    );
    assert.deepStrictEqual(normalizePreferences({}, "en"), {
      lang: "en",
      theme: "dark",
      ascii: "on",
      customCss: ""
    });
    assert.deepStrictEqual(normalizePreferences({}, "xx"), {
      lang: "ru",
      theme: "dark",
      ascii: "on",
      customCss: ""
    });
  });
});

describe("normalizeAccordionState — секции аккордеона", () => {
  it("не-массив — дефолт [interface], дубли и чужые id убираются", () => {
    assert.deepStrictEqual(normalizeAccordionState(null), ["interface"]);
    assert.deepStrictEqual(normalizeAccordionState("interface"), ["interface"]);
    assert.deepStrictEqual(normalizeAccordionState([123, "other"]), ["other"]);
    assert.deepStrictEqual(normalizeAccordionState(["interface", "interface", "language"]), ["interface", "language"]);
    assert.deepStrictEqual(normalizeAccordionState(["language", "interface", "other"]), ["language", "interface", "other"]);
    assert.deepStrictEqual(normalizeAccordionState([]), []);
  });
});

describe("updateAccordionState — открытие/закрытие секций", () => {
  it("добавляет, убирает, не ломает текущее состояние и игнорирует чужой id", () => {
    const base = ["interface"];
    assert.deepStrictEqual(updateAccordionState(base, "language", true), ["interface", "language"]);
    assert.deepStrictEqual(updateAccordionState(["interface", "language"], "language", false), ["interface"]);
    assert.deepStrictEqual(updateAccordionState(["interface", "language"], "language", true), ["interface", "language"]);
    assert.deepStrictEqual(updateAccordionState(["interface"], "interface", false), []);
    assert.deepStrictEqual(updateAccordionState(["interface"], "nope", true), ["interface"]);
    assert.deepStrictEqual(updateAccordionState(["interface"], "nope", false), ["interface"]);
    assert.deepStrictEqual(updateAccordionState(null, "other", true), ["interface", "other"]);
  });
});
