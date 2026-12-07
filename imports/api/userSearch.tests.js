import assert from "assert";
import { userMatchesSearch, userSearchSelector } from "./userSearch";

const yves = {
  profile: { firstName: "Yves", lastName: "Hulet" },
  emails: [{ address: "yves@pairnoel.test" }],
};

describe("user search", function () {
  it("matches a first and last name from the second character", function () {
    assert.strictEqual(userMatchesSearch(yves, "Yv"), true);
    assert.strictEqual(userMatchesSearch(yves, "Yves Hu"), true);
    assert.strictEqual(userMatchesSearch(yves, "stone"), false);
  });

  it("ignores a query shorter than two characters", function () {
    assert.strictEqual(userSearchSelector("Y"), null);
    assert.strictEqual(userSearchSelector("  a  "), null);
    assert.strictEqual(userMatchesSearch(yves, "Y"), false);
  });

  it("treats regex characters as plain text", function () {
    const selector = userSearchSelector("a.b*");
    assert.strictEqual(selector.$and[0].$or[0]["profile.firstName"].$regex, "a\\.b\\*");
    assert.strictEqual(userMatchesSearch(yves, ".*"), false);
  });
});
