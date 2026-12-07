import assert from "assert";
import {
  cleanGivenName,
  cleanPartyName,
  cleanPersonName,
  cleanPrice,
  cleanWishlistDescription,
  cleanWishlistTitle,
  cleanWishlistUrl,
  isEmail,
  isShareToken,
  nameKey,
  participantNameFromAccount,
} from "./validate";

describe("validate", function () {
  it("trims and collapses a party name", function () {
    assert.strictEqual(cleanPartyName("  Family   Christmas  "), "Family Christmas");
  });

  it("rejects a party name that is empty or too long", function () {
    assert.strictEqual(cleanPartyName("   "), "");
    assert.strictEqual(cleanPartyName("x".repeat(61)), "");
    assert.strictEqual(cleanPartyName(null), "");
  });

  it("accepts a person name at the limit", function () {
    const name = "n".repeat(40);
    assert.strictEqual(cleanPersonName(`  ${name}  `), name);
  });

  it("accepts a given name and rejects an empty or long one", function () {
    assert.strictEqual(cleanGivenName("  Ada  "), "Ada");
    assert.strictEqual(cleanGivenName("   "), "");
    assert.strictEqual(cleanGivenName("n".repeat(41)), "");
    assert.strictEqual(cleanGivenName(null), "");
  });

  it("uses the account name when it fits, and the first name when it does not", function () {
    assert.strictEqual(
      participantNameFromAccount({ firstName: "Yves", lastName: "Hulet" }, "Nope"),
      "Yves Hulet",
    );
    assert.strictEqual(
      participantNameFromAccount({ firstName: "A".repeat(30), lastName: "B".repeat(30) }, "Nope"),
      "A".repeat(30),
    );
    assert.strictEqual(participantNameFromAccount({}, "  Cam "), "Cam");
  });

  it("builds a case-insensitive name key", function () {
    assert.strictEqual(nameKey("Ada"), "ada");
  });

  it("checks an email shape", function () {
    assert.strictEqual(isEmail("ada@example.com"), true);
    assert.strictEqual(isEmail("ada.example.com"), false);
    assert.strictEqual(isEmail("ada@example"), false);
  });

  it("accepts a share token only inside the length cap", function () {
    assert.strictEqual(isShareToken("abc"), true);
    assert.strictEqual(isShareToken(""), false);
    assert.strictEqual(isShareToken("x".repeat(129)), false);
    assert.strictEqual(isShareToken(12), false);
  });

  it("trims a wishlist title and keeps one at the limit", function () {
    assert.strictEqual(cleanWishlistTitle("  Wool scarf  "), "Wool scarf");
    assert.strictEqual(cleanWishlistTitle("t".repeat(80)), "t".repeat(80));
  });

  it("rejects a wishlist title that is empty or too long", function () {
    assert.strictEqual(cleanWishlistTitle("   "), "");
    assert.strictEqual(cleanWishlistTitle("t".repeat(81)), "");
    assert.strictEqual(cleanWishlistTitle(null), "");
  });

  it("keeps an empty wishlist description and rejects a long one", function () {
    assert.strictEqual(cleanWishlistDescription("  Soft wool  "), "Soft wool");
    assert.strictEqual(cleanWishlistDescription(""), "");
    assert.strictEqual(cleanWishlistDescription("d".repeat(500)), "d".repeat(500));
    assert.strictEqual(cleanWishlistDescription("d".repeat(501)), null);
    assert.strictEqual(cleanWishlistDescription(12), null);
  });

  it("accepts an http link and rejects anything else", function () {
    assert.strictEqual(cleanWishlistUrl(""), "");
    assert.strictEqual(
      cleanWishlistUrl(" https://shop.example/scarf "),
      "https://shop.example/scarf",
    );
    assert.strictEqual(cleanWishlistUrl("http://shop.example/scarf"), "http://shop.example/scarf");
    assert.strictEqual(cleanWishlistUrl("javascript:alert(1)"), null);
    assert.strictEqual(cleanWishlistUrl("shop.example"), null);
    assert.strictEqual(cleanWishlistUrl("ftp://shop.example/scarf"), null);
  });

  it("accepts a price with at most two decimal places", function () {
    assert.strictEqual(cleanPrice(null), null);
    assert.strictEqual(cleanPrice(""), null);
    assert.strictEqual(cleanPrice(0), 0);
    assert.strictEqual(cleanPrice(10.5), 10.5);
    assert.strictEqual(cleanPrice(1000000), 1000000);
  });

  it("rejects a price that is negative, too fine, or too large", function () {
    assert.strictEqual(cleanPrice(-1), undefined);
    assert.strictEqual(cleanPrice(1.234), undefined);
    assert.strictEqual(cleanPrice(1000000.01), undefined);
    assert.strictEqual(cleanPrice(Number.NaN), undefined);
    assert.strictEqual(cleanPrice("10"), undefined);
  });
});
