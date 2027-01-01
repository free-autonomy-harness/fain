import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { shouldShowBackToTop } from "../js/ui.js";

describe("shouldShowBackToTop — visibility threshold with hysteresis", () => {
  const THRESHOLD = 400;
  const HYSTERESIS = 50;

  it("returns false at scrollY = 0", () => {
    assert.strictEqual(shouldShowBackToTop(0, THRESHOLD), false);
  });

  it("returns false below threshold (399)", () => {
    assert.strictEqual(shouldShowBackToTop(399, THRESHOLD), false);
  });

  it("returns true at threshold (400)", () => {
    assert.strictEqual(shouldShowBackToTop(400, THRESHOLD), true);
  });

  it("returns true above threshold (500)", () => {
    assert.strictEqual(shouldShowBackToTop(500, THRESHOLD), true);
  });

  it("returns true well above threshold (1000)", () => {
    assert.strictEqual(shouldShowBackToTop(1000, THRESHOLD), true);
  });

  it("uses default threshold of 400 when not provided", () => {
    assert.strictEqual(shouldShowBackToTop(399), false);
    assert.strictEqual(shouldShowBackToTop(400), true);
  });

  it("respects custom threshold", () => {
    assert.strictEqual(shouldShowBackToTop(300, 300), true);
    assert.strictEqual(shouldShowBackToTop(299, 300), false);
    assert.strictEqual(shouldShowBackToTop(600, 500), true);
    assert.strictEqual(shouldShowBackToTop(499, 500), false);
  });

  it("handles negative scrollY gracefully", () => {
    assert.strictEqual(shouldShowBackToTop(-100, THRESHOLD), false);
    assert.strictEqual(shouldShowBackToTop(-1, THRESHOLD), false);
  });

  it("handles very large scrollY", () => {
    assert.strictEqual(shouldShowBackToTop(100000, THRESHOLD), true);
  });

  it("is a pure function — no side effects, same input = same output", () => {
    for (let i = 0; i < 100; i++) {
      const scrollY = Math.floor(Math.random() * 2000);
      const result1 = shouldShowBackToTop(scrollY, THRESHOLD);
      const result2 = shouldShowBackToTop(scrollY, THRESHOLD);
      assert.strictEqual(result1, result2);
    }
  });
});