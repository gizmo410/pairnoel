import assert from "assert";
import {
  accessCodeIssue,
  emailIssue,
  firstNameIssue,
  lastNameIssue,
  parsePriceText,
  partyNameIssue,
  passwordIssue,
  personNameIssue,
  priceIssue,
  wishlistDescriptionIssue,
  wishlistFields,
  wishlistTitleIssue,
  wishlistUrlIssue,
} from "./formIssues";

describe("form issues", function () {
  it("accepts a trimmed party name and a person name", function () {
    assert.strictEqual(partyNameIssue("  Family Christmas  "), null);
    assert.strictEqual(personNameIssue("Ada"), null);
  });

  it("rejects an empty party name and an empty person name", function () {
    assert.strictEqual(partyNameIssue("   "), "party-name-required");
    assert.strictEqual(personNameIssue(" "), "name-required");
  });

  it("accepts a first and last name", function () {
    assert.strictEqual(firstNameIssue(" Ada "), null);
    assert.strictEqual(lastNameIssue("Lovelace"), null);
  });

  it("rejects an empty first or last name", function () {
    assert.strictEqual(firstNameIssue(" "), "first-name-required");
    assert.strictEqual(lastNameIssue(""), "last-name-required");
  });

  it("accepts an email address", function () {
    assert.strictEqual(emailIssue(" ada@example.com "), null);
  });

  it("rejects an email that is not an address", function () {
    assert.strictEqual(emailIssue("ada"), "invalid-email");
    assert.strictEqual(emailIssue(""), "invalid-email");
  });

  it("accepts a register password of 8 characters and any login password", function () {
    assert.strictEqual(passwordIssue("password1", "register"), null);
    assert.strictEqual(passwordIssue("short", "login"), null);
  });

  it("rejects an empty password and a short register password", function () {
    assert.strictEqual(passwordIssue("", "login"), "password-required");
    assert.strictEqual(passwordIssue("", "register"), "password-required");
    assert.strictEqual(passwordIssue("short", "register"), "weak-password");
  });

  it("accepts a private code and rejects a blank one", function () {
    assert.strictEqual(accessCodeIssue("ABC"), null);
    assert.strictEqual(accessCodeIssue("  "), "code-required");
  });

  it("accepts a wishlist title and an empty description", function () {
    assert.strictEqual(wishlistTitleIssue("Scarf"), null);
    assert.strictEqual(wishlistDescriptionIssue(""), null);
    assert.strictEqual(wishlistDescriptionIssue("Soft wool"), null);
  });

  it("rejects an empty title and a description that is too long", function () {
    assert.strictEqual(wishlistTitleIssue("  "), "title-required");
    assert.strictEqual(wishlistDescriptionIssue("d".repeat(501)), "invalid-description");
  });

  it("accepts an absolute http link", function () {
    assert.strictEqual(wishlistUrlIssue("https://example.com/gift"), null);
    assert.strictEqual(wishlistUrlIssue(""), null);
  });

  it("rejects a link that is not an http address", function () {
    assert.strictEqual(wishlistUrlIssue("example.com"), "invalid-url");
    assert.strictEqual(wishlistUrlIssue("javascript:alert(1)"), "invalid-url");
  });

  it("accepts a plain price with a dot or a comma", function () {
    assert.strictEqual(priceIssue(""), null);
    assert.strictEqual(priceIssue("12.50"), null);
    assert.strictEqual(priceIssue("12,50"), null);
    assert.strictEqual(parsePriceText("12,50"), 12.5);
    assert.strictEqual(parsePriceText("1000000"), 1000000);
  });

  it("rejects a price that is not a plain decimal", function () {
    assert.strictEqual(priceIssue("abc"), "invalid-price");
    assert.strictEqual(priceIssue("1e2"), "invalid-price");
    assert.strictEqual(priceIssue("-1"), "invalid-price");
    assert.strictEqual(priceIssue("12.345"), "invalid-price");
    assert.strictEqual(parsePriceText("1e2"), undefined);
  });

  it("returns cleaned wishlist fields when every value is valid", function () {
    const fields = wishlistFields({
      title: " Scarf ",
      description: "",
      url: "https://example.com/gift",
      price: "12,50",
    });
    assert.strictEqual(fields.title, "Scarf");
    assert.strictEqual(fields.description, "");
    assert.strictEqual(fields.url, "https://example.com/gift");
    assert.strictEqual(fields.price, 12.5);
  });

  it("reports every invalid wishlist field", function () {
    const fields = wishlistFields({
      title: " ",
      description: "d".repeat(501),
      url: "example.com",
      price: "abc",
    });
    assert.deepStrictEqual(fields.issues, {
      title: "title-required",
      description: "invalid-description",
      url: "invalid-url",
      price: "invalid-price",
    });
    assert.strictEqual(fields.title, undefined);
  });
});
