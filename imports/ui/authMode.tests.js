import assert from "assert";
import { authModeFromSearch } from "./authMode";

describe("authModeFromSearch", function () {
  it("opens login by default and when the login query is present", function () {
    assert.strictEqual(authModeFromSearch(""), "login");
    assert.strictEqual(authModeFromSearch("?login"), "login");
    assert.strictEqual(authModeFromSearch("login"), "login");
    assert.strictEqual(authModeFromSearch(null), "login");
  });

  it("opens register only when the register query is present", function () {
    assert.strictEqual(authModeFromSearch("?register"), "register");
    assert.strictEqual(authModeFromSearch("register"), "register");
  });
});
