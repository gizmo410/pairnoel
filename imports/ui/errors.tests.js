import assert from "assert";
import { isAccountExists, messageFor } from "./errors";

function t(key) {
  return key;
}

describe("messageFor", function () {
  it("maps an existing email to the account-exists message", function () {
    const error = { error: 403, reason: "Email already exists." };
    assert.strictEqual(isAccountExists(error), true);
    assert.strictEqual(messageFor(error, t), "errors.account-exists");
  });

  it("maps a missing user and a wrong password to the same login message", function () {
    assert.strictEqual(
      messageFor({ error: 403, reason: "User not found" }, t),
      "errors.invalid-login",
    );
    assert.strictEqual(
      messageFor({ error: 403, reason: "Incorrect password" }, t),
      "errors.invalid-login",
    );
  });

  it("maps an impossible exclusion to its message", function () {
    assert.strictEqual(
      messageFor({ error: "exclusions-impossible" }, t),
      "errors.exclusions-impossible",
    );
  });

  it("maps a missing first name to its message", function () {
    assert.strictEqual(
      messageFor({ error: "first-name-required" }, t),
      "errors.first-name-required",
    );
  });

  it("keeps an unknown failure generic", function () {
    const error = { error: 500, reason: "Something else" };
    assert.strictEqual(isAccountExists(error), false);
    assert.strictEqual(messageFor(error, t), "errors.generic");
  });
});
