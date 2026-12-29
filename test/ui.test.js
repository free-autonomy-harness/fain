import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { shouldShowBackToTop, BACK_TO_TOP_THRESHOLD } from "../js/ui.js";

describe("shouldShowBackToTop — чистый предикат показа кнопки «наверх»", () => {
  it("дефолтный порог равен 400 px", () => {
    assert.strictEqual(BACK_TO_TOP_THRESHOLD, 400);
  });

  it("в самом верху и ниже порога — скрыта", () => {
    assert.strictEqual(shouldShowBackToTop(0), false);
    assert.strictEqual(shouldShowBackToTop(1), false);
    assert.strictEqual(shouldShowBackToTop(399), false);
  });

  it("строго после порога — показана (на самом пороге ещё нет)", () => {
    assert.strictEqual(shouldShowBackToTop(400), false);
    assert.strictEqual(shouldShowBackToTop(401), true);
  });

  it("при сильной прокрутке — показана", () => {
    assert.strictEqual(shouldShowBackToTop(500), true);
    assert.strictEqual(shouldShowBackToTop(1000), true);
    assert.strictEqual(shouldShowBackToTop(10000), true);
  });

  it("отрицательная прокрутка — скрыта", () => {
    assert.strictEqual(shouldShowBackToTop(-100), false);
    assert.strictEqual(shouldShowBackToTop(-400), false);
  });

  it("порог переопределяется вторым аргументом threshold", () => {
    assert.strictEqual(shouldShowBackToTop(299, 300), false);
    assert.strictEqual(shouldShowBackToTop(300, 300), false);
    assert.strictEqual(shouldShowBackToTop(301, 300), true);
    assert.strictEqual(shouldShowBackToTop(100, 200), false);
    assert.strictEqual(shouldShowBackToTop(201, 200), true);
  });
});
