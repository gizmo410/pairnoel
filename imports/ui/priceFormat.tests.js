import assert from "assert";
import { formatPrice } from "./priceFormat";

describe("price format", function () {
  it("formats a price in euros for each language", function () {
    const english = formatPrice("en", 12.5);
    const french = formatPrice("fr", 12.5);
    const dutch = formatPrice("nl", 12.5);
    assert.ok(english.includes("€") && english.includes("12.50"));
    assert.ok(french.includes("€") && french.includes("12,50"));
    assert.ok(dutch.includes("€") && dutch.includes("12,50"));
  });

  it("leaves a price that is not a finite number blank", function () {
    assert.strictEqual(formatPrice("en", Number.NaN), "");
    assert.strictEqual(formatPrice("en", "12.5"), "");
  });
});
