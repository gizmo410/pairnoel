import assert from "assert";
import { createHash } from "crypto";
import { Accounts } from "meteor/accounts-base";
import { Email } from "meteor/email";
import { DDP } from "meteor/ddp-client";
import { Meteor } from "meteor/meteor";
import { Random } from "meteor/random";
import { Parties } from "/imports/api/parties";
import { Participants } from "/imports/api/participants";
import { WishlistItems } from "/imports/api/wishlists";
import { Assignments } from "/server/assignments";
import { ownerParticipantFields, participantFields } from "/server/publish";

const userIds = [];
const owners = new Map();
const sessions = new Map();
const connections = [];

function passwordDigest(password) {
  return {
    digest: createHash("sha256").update(password, "utf8").digest("hex"),
    algorithm: "sha-256",
  };
}

function openConnection() {
  const connection = DDP.connect(Meteor.absoluteUrl());
  connections.push(connection);
  return connection;
}

async function login(email, password) {
  const connection = openConnection();
  await connection.callAsync("login", {
    user: { email },
    password: passwordDigest(password),
  });
  return connection;
}

async function sessionFor(userId) {
  if (!userId) return openConnection();
  const existing = sessions.get(userId);
  if (existing) return existing;
  const owner = owners.get(userId);
  const connection = await login(owner.email, owner.password);
  sessions.set(userId, connection);
  return connection;
}

async function call(name, userId, args) {
  const connection = await sessionFor(userId);
  return connection.callAsync(name, ...args);
}

async function addPeople(ownerId, partyId, names) {
  const people = [];
  for (const name of names) {
    people.push(await call("parties.addParticipant", ownerId, [partyId, name]));
  }
  return people;
}

async function recordDraws(partyId, pairs) {
  for (const [giver, giftee] of pairs) {
    await Assignments.insertAsync({
      partyId,
      participantId: giver.participantId,
      gifteeId: giftee.participantId,
      drawnAt: new Date(),
    });
  }
}

async function errorCode(fn) {
  try {
    await fn();
  } catch (error) {
    return error.error;
  }
  assert.fail("expected the call to fail");
}

async function createOwner(profile = { firstName: "Ada", lastName: "Lovelace" }) {
  const email = `${Random.id()}@giftmas.test`;
  const password = "password1";
  const userId = await Accounts.createUserAsync({ email, password, profile });
  userIds.push(userId);
  owners.set(userId, { email, password });
  return userId;
}

async function removeOwned(userId) {
  const parties = await Parties.find({ ownerId: userId }).fetchAsync();
  const partyIds = parties.map((party) => party._id);
  if (partyIds.length > 0) {
    await Assignments.removeAsync({ partyId: { $in: partyIds } });
    await Participants.removeAsync({ partyId: { $in: partyIds } });
    await Parties.removeAsync({ _id: { $in: partyIds } });
  }
  await Participants.updateAsync({ userId }, { $unset: { userId: "" } }, { multi: true });
  await WishlistItems.removeAsync({ userId });
  await Meteor.users.removeAsync({ _id: userId });
}

async function track(connection, names) {
  const docs = {};
  const register = connection.registerStoreServer
    ? (name, store) => connection.registerStoreServer(name, store)
    : (name, store) => connection.registerStore(name, store);
  for (const name of names) {
    const bucket = new Map();
    docs[name] = bucket;
    const registered = await register(name, {
      beginUpdate() {},
      endUpdate() {},
      saveOriginals() {},
      retrieveOriginals() {},
      update(msg) {
        if (msg.msg === "added") bucket.set(msg.id, { _id: msg.id, ...(msg.fields || {}) });
        if (msg.msg === "changed") {
          const current = { ...(bucket.get(msg.id) || { _id: msg.id }) };
          Object.assign(current, msg.fields || {});
          for (const key of msg.cleared || []) delete current[key];
          bucket.set(msg.id, current);
        }
        if (msg.msg === "removed") bucket.delete(msg.id);
      },
    });
    assert.strictEqual(registered, true, name);
  }
  return docs;
}

function subscribe(connection, name, ...params) {
  return new Promise((resolve, reject) => {
    connection.subscribe(name, ...params, {
      onReady: () => resolve(),
      onStop: (error) => {
        if (error) reject(error);
      },
    });
  });
}

async function settled() {
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
}

const testEmail = /@(giftmas\.test|example\.com)$/i;

async function removeTestAccounts() {
  const users = await Meteor.users
    .find({ "emails.address": testEmail }, { fields: { _id: 1 } })
    .fetchAsync();
  for (const user of users) {
    await removeOwned(user._id);
  }
}

describe("party methods", function () {
  afterEach(async function () {
    sessions.clear();
    owners.clear();
    while (connections.length > 0) connections.pop().disconnect();
    const ids = userIds.splice(0);
    for (const userId of ids) {
      await removeOwned(userId);
    }
  });

  after(async function () {
    await removeTestAccounts();
  });

  it("refuses a second account with the same email", async function () {
    const userId = await createOwner();
    const owner = owners.get(userId);
    try {
      await Accounts.createUserAsync({
        email: owner.email,
        password: "password2",
        profile: { firstName: "Ada", lastName: "Lovelace" },
      });
      assert.fail("expected the call to fail");
    } catch (error) {
      assert.match(`${error.reason || ""} ${error.message || ""}`, /email already exists/i);
    }
  });

  it("keeps access hashes and assignments out of publications", function () {
    assert.deepStrictEqual(Object.keys(participantFields).sort(), [
      "createdAt",
      "hasDrawn",
      "name",
      "partyId",
    ]);
    assert.deepStrictEqual(Object.keys(ownerParticipantFields).sort(), [
      "createdAt",
      "excludedIds",
      "hasDrawn",
      "name",
      "partyId",
    ]);
  });

  it("lets the owner create a party and refuses everyone else", async function () {
    const ownerId = await createOwner();
    const strangerId = await createOwner();
    assert.strictEqual(
      await errorCode(() => call("parties.create", null, ["Tree"])),
      "not-authorized",
    );
    assert.strictEqual(
      await errorCode(() => call("parties.create", ownerId, ["   "])),
      "party-name-required",
    );

    const partyId = await call("parties.create", ownerId, ["  Family   tree "]);
    const party = await Parties.findOneAsync(partyId);
    assert.strictEqual(party.name, "Family tree");
    assert.strictEqual(party.ownerId, ownerId);

    assert.strictEqual(
      await errorCode(() => call("parties.addParticipant", strangerId, [partyId, "Ada"])),
      "not-authorized",
    );
    assert.strictEqual(
      await errorCode(() => call("parties.delete", strangerId, [partyId])),
      "not-authorized",
    );
  });

  it("returns one private code and rejects a duplicate name", async function () {
    const ownerId = await createOwner();
    const partyId = await call("parties.create", ownerId, ["Tree"]);
    const added = await call("parties.addParticipant", ownerId, [partyId, " Ada "]);
    assert.ok(added.participantId);
    assert.ok(added.accessToken);
    const stored = await Participants.findOneAsync(added.participantId);
    assert.strictEqual(stored.name, "Ada");
    assert.strictEqual(stored.accessToken, undefined);
    assert.notStrictEqual(stored.accessTokenHash, added.accessToken);

    assert.strictEqual(
      await errorCode(() => call("parties.addParticipant", ownerId, [partyId, "ada"])),
      "name-taken",
    );

    const party = await Parties.findOneAsync(partyId);
    const joined = await call("participants.join", null, [party.shareToken, "Bea"]);
    const unlocked = await call("participants.unlock", null, [
      party.shareToken,
      joined.participantId,
      joined.accessToken,
    ]);
    assert.deepStrictEqual(unlocked, { hasDrawn: false });
    assert.strictEqual(
      await errorCode(() =>
        call("participants.unlock", null, [
          party.shareToken,
          joined.participantId,
          added.accessToken,
        ]),
      ),
      "invalid-token",
    );
    assert.strictEqual(
      await errorCode(() =>
        call("participants.unlock", null, [
          "x".repeat(200),
          joined.participantId,
          joined.accessToken,
        ]),
      ),
      "party-not-found",
    );
  });

  it("draws and reveals only with that person's code", async function () {
    const ownerId = await createOwner();
    const partyId = await call("parties.create", ownerId, ["Tree"]);
    const ada = await call("parties.addParticipant", ownerId, [partyId, "Ada"]);
    const bea = await call("parties.addParticipant", ownerId, [partyId, "Bea"]);
    const party = await Parties.findOneAsync(partyId);

    assert.strictEqual(
      await errorCode(() =>
        call("participants.draw", null, [party.shareToken, ada.participantId, ""]),
      ),
      "invalid-token",
    );
    assert.strictEqual(
      await errorCode(() =>
        call("participants.draw", null, [party.shareToken, ada.participantId, bea.accessToken]),
      ),
      "invalid-token",
    );

    const drawn = await call("participants.draw", null, [
      party.shareToken,
      ada.participantId,
      ada.accessToken,
    ]);
    assert.strictEqual(drawn.gifteeName, "Bea");
    assert.strictEqual(drawn.claimToken, undefined);
    assert.strictEqual(
      await errorCode(() =>
        call("participants.draw", null, [party.shareToken, ada.participantId, ada.accessToken]),
      ),
      "already-drawn",
    );

    const revealed = await call("participants.reveal", null, [
      party.shareToken,
      ada.participantId,
      ada.accessToken,
    ]);
    assert.deepStrictEqual(revealed, { gifteeName: "Bea" });
    assert.strictEqual(
      await errorCode(() =>
        call("participants.reveal", null, [party.shareToken, ada.participantId, "nope"]),
      ),
      "invalid-token",
    );
    assert.strictEqual(
      await errorCode(() =>
        call("parties.removeParticipant", ownerId, [partyId, ada.participantId]),
      ),
      "in-draw",
    );

    await call("parties.resetDraw", ownerId, [partyId, ada.participantId]);
    const redraw = await call("participants.draw", null, [
      party.shareToken,
      ada.participantId,
      ada.accessToken,
    ]);
    assert.strictEqual(redraw.gifteeName, "Bea");
  });

  it("blocks a draw that would leave someone with only themselves", async function () {
    const ownerId = await createOwner();
    const partyId = await call("parties.create", ownerId, ["Tree"]);
    const ada = await call("parties.addParticipant", ownerId, [partyId, "Ada"]);
    const bea = await call("parties.addParticipant", ownerId, [partyId, "Bea"]);
    const cam = await call("parties.addParticipant", ownerId, [partyId, "Cam"]);
    await Assignments.insertAsync({
      partyId,
      participantId: ada.participantId,
      gifteeId: bea.participantId,
      drawnAt: new Date(),
    });
    await Assignments.insertAsync({
      partyId,
      participantId: bea.participantId,
      gifteeId: ada.participantId,
      drawnAt: new Date(),
    });
    await Participants.updateAsync({ _id: ada.participantId }, { $set: { hasDrawn: true } });
    await Participants.updateAsync({ _id: bea.participantId }, { $set: { hasDrawn: true } });

    const party = await Parties.findOneAsync(partyId);
    assert.strictEqual(
      await errorCode(() =>
        call("participants.draw", null, [party.shareToken, cam.participantId, cam.accessToken]),
      ),
      "draw-blocked",
    );
  });

  it("lets the owner exclude people from one member's draw", async function () {
    const ownerId = await createOwner();
    const strangerId = await createOwner();
    const memberId = await createOwner();
    const partyId = await call("parties.create", ownerId, ["Tree"]);
    const party = await Parties.findOneAsync(partyId);
    const ada = await call("parties.addParticipant", ownerId, [partyId, "Ada"]);
    const bea = await call("parties.addParticipant", ownerId, [partyId, "Bea"]);

    assert.strictEqual(
      await errorCode(() =>
        call("parties.setExclusions", strangerId, [
          partyId,
          ada.participantId,
          [bea.participantId],
        ]),
      ),
      "not-authorized",
    );
    assert.strictEqual(
      await errorCode(() =>
        call("parties.setExclusions", ownerId, [partyId, ada.participantId, [ada.participantId]]),
      ),
      "participant-not-found",
    );
    assert.strictEqual(
      await errorCode(() =>
        call("parties.setExclusions", ownerId, [partyId, ada.participantId, ["missing"]]),
      ),
      "participant-not-found",
    );
    assert.strictEqual(
      await errorCode(() =>
        call("parties.setExclusions", ownerId, [partyId, ada.participantId, [bea.participantId]]),
      ),
      "exclusions-impossible",
    );
    assert.strictEqual((await Participants.findOneAsync(ada.participantId)).excludedIds, undefined);

    const cam = await call("parties.addParticipant", ownerId, [partyId, "Cam"]);
    const dee = await call("parties.addParticipant", ownerId, [partyId, "Dee"]);
    await call("parties.setExclusions", ownerId, [
      partyId,
      ada.participantId,
      [bea.participantId, bea.participantId, dee.participantId],
    ]);
    assert.deepStrictEqual((await Participants.findOneAsync(ada.participantId)).excludedIds, [
      bea.participantId,
      dee.participantId,
    ]);
    assert.strictEqual(
      await errorCode(() =>
        call("parties.setExclusions", ownerId, [
          partyId,
          ada.participantId,
          [bea.participantId, cam.participantId, dee.participantId],
        ]),
      ),
      "exclusions-impossible",
    );
    assert.deepStrictEqual((await Participants.findOneAsync(ada.participantId)).excludedIds, [
      bea.participantId,
      dee.participantId,
    ]);

    await call("parties.removeParticipant", ownerId, [partyId, dee.participantId]);
    assert.deepStrictEqual((await Participants.findOneAsync(ada.participantId)).excludedIds, [
      bea.participantId,
    ]);
    await call("parties.setExclusions", ownerId, [partyId, cam.participantId, [ada.participantId]]);

    const owner = owners.get(ownerId);
    const ownerConnection = await login(owner.email, owner.password);
    const owned = await track(ownerConnection, ["participants"]);
    await subscribe(ownerConnection, "parties.mine");
    await settled();
    assert.deepStrictEqual(owned.participants.get(ada.participantId)?.excludedIds, [
      bea.participantId,
    ]);

    await call("participants.unlock", memberId, [
      party.shareToken,
      cam.participantId,
      cam.accessToken,
    ]);
    const member = owners.get(memberId);
    const memberConnection = await login(member.email, member.password);
    const joined = await track(memberConnection, ["participants"]);
    await subscribe(memberConnection, "parties.joined");
    await settled();
    assert.strictEqual(joined.participants.get(cam.participantId)?.excludedIds, undefined);

    const publicConnection = openConnection();
    const published = await track(publicConnection, ["participants"]);
    await subscribe(publicConnection, "party.byToken", party.shareToken);
    await settled();
    for (const person of published.participants.values()) {
      assert.strictEqual(person.excludedIds, undefined);
    }

    const drawnAda = await call("participants.draw", null, [
      party.shareToken,
      ada.participantId,
      ada.accessToken,
    ]);
    assert.strictEqual(drawnAda.gifteeName, "Cam");
    const drawnBea = await call("participants.draw", null, [
      party.shareToken,
      bea.participantId,
      bea.accessToken,
    ]);
    assert.strictEqual(drawnBea.gifteeName, "Ada");
    assert.strictEqual(
      await errorCode(() =>
        call("parties.setExclusions", ownerId, [partyId, ada.participantId, []]),
      ),
      "already-drawn",
    );
  });

  it("avoids the giftee from the owner's previous party", async function () {
    const ownerId = await createOwner();
    const firstId = await call("parties.create", ownerId, ["Last year"]);
    await Parties.updateAsync({ _id: firstId }, { $set: { createdAt: new Date("2020-01-01") } });
    const [ada, bea, cam] = await addPeople(ownerId, firstId, ["Ada", "Bea", "Cam"]);
    await recordDraws(firstId, [
      [ada, bea],
      [bea, cam],
      [cam, ada],
    ]);

    const secondId = await call("parties.create", ownerId, ["This year"]);
    const [adaNow, beaNow, camNow] = await addPeople(ownerId, secondId, ["ada", "bea", "cam"]);
    const party = await Parties.findOneAsync(secondId);
    const drawn = {};
    for (const person of [adaNow, beaNow, camNow]) {
      const result = await call("participants.draw", null, [
        party.shareToken,
        person.participantId,
        person.accessToken,
      ]);
      drawn[person.participantId] = result.gifteeName;
    }

    assert.strictEqual(drawn[adaNow.participantId], "cam");
    assert.strictEqual(drawn[beaNow.participantId], "ada");
    assert.strictEqual(drawn[camNow.participantId], "bea");
  });

  it("repeats a giftee only when no other match exists", async function () {
    const ownerId = await createOwner();
    const firstId = await call("parties.create", ownerId, ["Last year"]);
    await Parties.updateAsync({ _id: firstId }, { $set: { createdAt: new Date("2020-01-01") } });
    const [ada, bea] = await addPeople(ownerId, firstId, ["Ada", "Bea"]);
    await recordDraws(firstId, [
      [ada, bea],
      [bea, ada],
    ]);

    const secondId = await call("parties.create", ownerId, ["This year"]);
    const [adaNow, beaNow] = await addPeople(ownerId, secondId, ["Ada", "Bea"]);
    const party = await Parties.findOneAsync(secondId);
    assert.strictEqual(
      (
        await call("participants.draw", null, [
          party.shareToken,
          adaNow.participantId,
          adaNow.accessToken,
        ])
      ).gifteeName,
      "Bea",
    );
    assert.strictEqual(
      (
        await call("participants.draw", null, [
          party.shareToken,
          beaNow.participantId,
          beaNow.accessToken,
        ])
      ).gifteeName,
      "Ada",
    );

    const otherId = await createOwner();
    const otherPartyId = await call("parties.create", otherId, ["Elsewhere"]);
    await Parties.updateAsync(
      { _id: otherPartyId },
      { $set: { createdAt: new Date("2024-01-01") } },
    );
    const [otherAda, otherBea, otherCam] = await addPeople(otherId, otherPartyId, [
      "Ada",
      "Bea",
      "Cam",
    ]);
    await recordDraws(otherPartyId, [
      [otherAda, otherBea],
      [otherBea, otherCam],
      [otherCam, otherAda],
    ]);

    const groupId = await createOwner();
    const priorId = await call("parties.create", groupId, ["Prior"]);
    await Parties.updateAsync({ _id: priorId }, { $set: { createdAt: new Date("2021-01-01") } });
    const [priorAda, priorBea, priorCam] = await addPeople(groupId, priorId, ["Ada", "Bea", "Cam"]);
    await recordDraws(priorId, [
      [priorAda, priorCam],
      [priorBea, priorAda],
      [priorCam, priorBea],
    ]);
    const currentId = await call("parties.create", groupId, ["Current"]);
    const [adaAgain] = await addPeople(groupId, currentId, ["Ada", "Bea", "Cam"]);
    const current = await Parties.findOneAsync(currentId);
    assert.strictEqual(
      (
        await call("participants.draw", null, [
          current.shareToken,
          adaAgain.participantId,
          adaAgain.accessToken,
        ])
      ).gifteeName,
      "Bea",
    );
  });

  it("replaces a code without changing an existing draw", async function () {
    const ownerId = await createOwner();
    const strangerId = await createOwner();
    const partyId = await call("parties.create", ownerId, ["Tree"]);
    const ada = await call("parties.addParticipant", ownerId, [partyId, "Ada"]);
    const bea = await call("parties.addParticipant", ownerId, [partyId, "Bea"]);
    const party = await Parties.findOneAsync(partyId);
    await call("participants.draw", null, [party.shareToken, ada.participantId, ada.accessToken]);

    assert.strictEqual(
      await errorCode(() =>
        call("parties.rotateAccessCode", strangerId, [partyId, ada.participantId]),
      ),
      "not-authorized",
    );

    const rotated = await call("parties.rotateAccessCode", ownerId, [partyId, ada.participantId]);
    assert.notStrictEqual(rotated.accessToken, ada.accessToken);
    assert.strictEqual(
      await errorCode(() =>
        call("participants.reveal", null, [party.shareToken, ada.participantId, ada.accessToken]),
      ),
      "invalid-token",
    );
    const revealed = await call("participants.reveal", null, [
      party.shareToken,
      ada.participantId,
      rotated.accessToken,
    ]);
    assert.strictEqual(revealed.gifteeName, "Bea");

    const assignment = await Assignments.findOneAsync({
      partyId,
      participantId: ada.participantId,
    });
    assert.strictEqual(assignment.gifteeId, bea.participantId);
    await call("parties.delete", ownerId, [partyId]);
    assert.strictEqual(await Parties.findOneAsync(partyId), undefined);
  });

  it("resets every draw and keeps the private codes", async function () {
    const ownerId = await createOwner();
    const strangerId = await createOwner();
    const partyId = await call("parties.create", ownerId, ["Tree"]);
    const ada = await call("parties.addParticipant", ownerId, [partyId, "Ada"]);
    const bea = await call("parties.addParticipant", ownerId, [partyId, "Bea"]);
    const party = await Parties.findOneAsync(partyId);
    await call("participants.draw", null, [party.shareToken, ada.participantId, ada.accessToken]);
    await call("participants.draw", null, [party.shareToken, bea.participantId, bea.accessToken]);

    assert.strictEqual(
      await errorCode(() => call("parties.resetAllDraws", null, [partyId])),
      "not-authorized",
    );
    assert.strictEqual(
      await errorCode(() => call("parties.resetAllDraws", strangerId, [partyId])),
      "not-authorized",
    );

    await call("parties.resetAllDraws", ownerId, [partyId]);
    assert.strictEqual((await Assignments.find({ partyId }).fetchAsync()).length, 0);
    assert.strictEqual((await Participants.findOneAsync(ada.participantId)).hasDrawn, false);
    assert.strictEqual((await Participants.findOneAsync(bea.participantId)).hasDrawn, false);
    assert.strictEqual(
      await errorCode(() =>
        call("participants.reveal", null, [party.shareToken, ada.participantId, ada.accessToken]),
      ),
      "not-drawn",
    );
    assert.deepStrictEqual(
      await call("participants.unlock", null, [
        party.shareToken,
        ada.participantId,
        ada.accessToken,
      ]),
      { hasDrawn: false },
    );
    assert.deepStrictEqual(
      await call("participants.unlock", null, [
        party.shareToken,
        bea.participantId,
        bea.accessToken,
      ]),
      { hasDrawn: false },
    );

    const redraw = await call("participants.draw", null, [
      party.shareToken,
      ada.participantId,
      ada.accessToken,
    ]);
    assert.strictEqual(redraw.gifteeName, "Bea");
  });

  it("refuses to reset a party where nobody has drawn", async function () {
    const ownerId = await createOwner();
    const partyId = await call("parties.create", ownerId, ["Tree"]);
    await call("parties.addParticipant", ownerId, [partyId, "Ada"]);
    assert.strictEqual(
      await errorCode(() => call("parties.resetAllDraws", ownerId, [partyId])),
      "not-drawn",
    );
  });

  it("accepts a short code in another case and rejects a different one", async function () {
    const ownerId = await createOwner();
    const partyId = await call("parties.create", ownerId, ["Tree"]);
    const added = await call("parties.addParticipant", ownerId, [partyId, "Ada"]);
    assert.match(added.accessToken, /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/);
    const party = await Parties.findOneAsync(partyId);
    const loose = `${added.accessToken.slice(0, 3).toLowerCase()}-${added.accessToken.slice(3).toLowerCase()}`;
    assert.deepStrictEqual(
      await call("participants.unlock", null, [party.shareToken, added.participantId, loose]),
      { hasDrawn: false },
    );
    const wrong = `${added.accessToken[0] === "K" ? "M" : "K"}${added.accessToken.slice(1)}`;
    assert.strictEqual(
      await errorCode(() =>
        call("participants.unlock", null, [party.shareToken, added.participantId, wrong]),
      ),
      "invalid-token",
    );

    const rotated = await call("parties.rotateAccessCode", ownerId, [partyId, added.participantId]);
    assert.match(rotated.accessToken, /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/);
    assert.notStrictEqual(rotated.accessToken, added.accessToken);
    assert.deepStrictEqual(
      await call("participants.unlock", null, [
        party.shareToken,
        added.participantId,
        rotated.accessToken.toLowerCase(),
      ]),
      { hasDrawn: false },
    );
    assert.strictEqual(
      await errorCode(() =>
        call("participants.unlock", null, [
          party.shareToken,
          added.participantId,
          added.accessToken,
        ]),
      ),
      "invalid-token",
    );
  });

  it("saves a joined party on the account and refuses a second seat", async function () {
    const ownerId = await createOwner();
    const memberId = await createOwner();
    const thiefId = await createOwner();
    const partyId = await call("parties.create", ownerId, ["Tree"]);
    const party = await Parties.findOneAsync(partyId);
    const added = await call("parties.addParticipant", ownerId, [partyId, "Cam"]);
    assert.strictEqual((await Participants.findOneAsync(added.participantId)).userId, undefined);

    const joined = await call("participants.join", memberId, [party.shareToken, "Ada"]);
    const seat = await Participants.findOneAsync(joined.participantId);
    assert.strictEqual(seat.userId, memberId);
    assert.notStrictEqual(seat.accessTokenHash, joined.accessToken);

    assert.strictEqual(
      await errorCode(() => call("participants.join", memberId, [party.shareToken, "Ann"])),
      "already-member",
    );
    await call("participants.unlock", thiefId, [
      party.shareToken,
      joined.participantId,
      joined.accessToken,
    ]);
    assert.strictEqual((await Participants.findOneAsync(joined.participantId)).userId, memberId);
    assert.strictEqual(
      await errorCode(() =>
        call("participants.unlock", memberId, [
          party.shareToken,
          added.participantId,
          added.accessToken,
        ]),
      ),
      "already-member",
    );
    assert.strictEqual((await Participants.findOneAsync(added.participantId)).userId, undefined);

    const unlocked = await call("participants.unlock", thiefId, [
      party.shareToken,
      added.participantId,
      added.accessToken,
    ]);
    assert.deepStrictEqual(unlocked, { hasDrawn: false });
    assert.strictEqual((await Participants.findOneAsync(added.participantId)).userId, thiefId);

    const member = owners.get(memberId);
    const connection = await login(member.email, member.password);
    const docs = await track(connection, [
      "parties",
      "participants",
      "wishlistItems",
      "assignments",
    ]);
    await subscribe(connection, "parties.joined");
    await settled();
    assert.strictEqual(docs.parties.get(partyId)?.name, "Tree");
    assert.strictEqual(docs.participants.get(joined.participantId)?.userId, memberId);
    assert.strictEqual(docs.participants.get(joined.participantId)?.accessTokenHash, undefined);
    assert.strictEqual(docs.wishlistItems.size, 0);
    assert.strictEqual(docs.assignments.size, 0);

    const publicConnection = openConnection();
    const published = await track(publicConnection, [
      "parties",
      "participants",
      "wishlistItems",
      "assignments",
    ]);
    await subscribe(publicConnection, "party.byToken", party.shareToken);
    await settled();
    const people = [...published.participants.values()];
    assert.ok(people.some((person) => person.name === "Ada"));
    for (const person of people) {
      assert.strictEqual(person.userId, undefined);
      assert.strictEqual(person.accessTokenHash, undefined);
    }
    assert.strictEqual(published.wishlistItems.size, 0);
    assert.strictEqual(published.assignments.size, 0);
  });

  it("shows the giftee wishlist only to the person who drew them", async function () {
    const ownerId = await createOwner();
    const adaId = await createOwner();
    const beaId = await createOwner();
    const strangerId = await createOwner();
    const partyId = await call("parties.create", ownerId, ["Tree"]);
    const party = await Parties.findOneAsync(partyId);
    const ada = await call("participants.join", adaId, [party.shareToken, "Ada"]);
    const bea = await call("participants.join", beaId, [party.shareToken, "Bea"]);

    assert.strictEqual(
      await errorCode(() => call("wishlists.add", null, ["Scarf", "", "", null])),
      "not-authorized",
    );
    assert.strictEqual(
      await errorCode(() => call("wishlists.add", beaId, ["  ", "", "", null])),
      "title-required",
    );
    assert.strictEqual(
      await errorCode(() => call("wishlists.add", beaId, ["Scarf", "x".repeat(501), "", null])),
      "invalid-description",
    );
    assert.strictEqual(
      await errorCode(() =>
        call("wishlists.add", beaId, ["Scarf", "", "javascript:alert(1)", null]),
      ),
      "invalid-url",
    );
    assert.strictEqual(
      await errorCode(() => call("wishlists.add", beaId, ["Scarf", "", "", -1])),
      "invalid-price",
    );

    const itemId = await call("wishlists.add", beaId, [
      " Scarf ",
      " Wool ",
      "https://shop.example/scarf",
      20,
    ]);
    const stored = await WishlistItems.findOneAsync(itemId);
    assert.strictEqual(stored.title, "Scarf");
    assert.strictEqual(stored.description, "Wool");
    assert.strictEqual(stored.price, 20);
    assert.strictEqual(stored.userId, beaId);

    assert.strictEqual(
      await errorCode(() => call("wishlists.update", adaId, [itemId, "Hat", "", "", null])),
      "item-not-found",
    );
    await call("wishlists.update", beaId, [
      itemId,
      "Wool scarf",
      "Soft",
      "https://shop.example/scarf",
      null,
    ]);
    assert.strictEqual((await WishlistItems.findOneAsync(itemId)).price, undefined);

    assert.strictEqual(
      await errorCode(() =>
        call("wishlists.ofGiftee", ownerId, [party.shareToken, ada.participantId, ""]),
      ),
      "invalid-token",
    );
    assert.strictEqual(
      await errorCode(() =>
        call("wishlists.ofGiftee", strangerId, [party.shareToken, ada.participantId, ""]),
      ),
      "invalid-token",
    );
    assert.strictEqual(
      await errorCode(() =>
        call("wishlists.ofGiftee", adaId, [party.shareToken, ada.participantId, ""]),
      ),
      "not-drawn",
    );
    assert.strictEqual(
      await errorCode(() =>
        call("wishlists.ofGiftee", beaId, [party.shareToken, bea.participantId, ""]),
      ),
      "not-drawn",
    );
    assert.strictEqual(
      await errorCode(() =>
        call("participants.draw", strangerId, [party.shareToken, ada.participantId, ""]),
      ),
      "invalid-token",
    );

    const drawn = await call("participants.draw", adaId, [party.shareToken, ada.participantId, ""]);
    assert.strictEqual(drawn.gifteeName, "Bea");
    const revealed = await call("participants.reveal", adaId, [
      party.shareToken,
      ada.participantId,
      "",
    ]);
    assert.deepStrictEqual(revealed, { gifteeName: "Bea" });

    const wishlist = await call("wishlists.ofGiftee", adaId, [
      party.shareToken,
      ada.participantId,
      "",
    ]);
    assert.strictEqual(wishlist.hasAccount, true);
    assert.strictEqual(wishlist.budget, null);
    assert.strictEqual(wishlist.items.length, 1);
    assert.strictEqual(wishlist.items[0].title, "Wool scarf");
    assert.strictEqual(wishlist.items[0].description, "Soft");
    assert.strictEqual(wishlist.items[0].userId, undefined);
    assert.strictEqual(wishlist.items[0].price, undefined);

    assert.strictEqual(
      await call("wishlists.setBudget", adaId, [party.shareToken, ada.participantId, "", 15.5]),
      15.5,
    );
    assert.strictEqual(
      (await call("wishlists.ofGiftee", adaId, [party.shareToken, ada.participantId, ""])).budget,
      15.5,
    );
    assert.strictEqual(
      (await Assignments.findOneAsync({ partyId, participantId: ada.participantId })).budget,
      15.5,
    );
    assert.strictEqual(
      await call("wishlists.setBudget", adaId, [party.shareToken, ada.participantId, "", null]),
      null,
    );
    assert.strictEqual(
      (await Assignments.findOneAsync({ partyId, participantId: ada.participantId })).budget,
      undefined,
    );
    assert.strictEqual(
      await errorCode(() =>
        call("wishlists.setBudget", adaId, [party.shareToken, ada.participantId, "", 1.234]),
      ),
      "invalid-price",
    );
    assert.strictEqual(
      await errorCode(() =>
        call("wishlists.setBudget", beaId, [party.shareToken, bea.participantId, "", 10]),
      ),
      "not-drawn",
    );

    await call("wishlists.remove", beaId, [itemId]);
    assert.strictEqual(await WishlistItems.findOneAsync(itemId), undefined);
    assert.strictEqual(
      await errorCode(() => call("wishlists.remove", beaId, [itemId])),
      "item-not-found",
    );
  });

  it("returns no wishlist when the giftee has no account", async function () {
    const ownerId = await createOwner();
    const adaId = await createOwner();
    const partyId = await call("parties.create", ownerId, ["Tree"]);
    const party = await Parties.findOneAsync(partyId);
    const ada = await call("participants.join", adaId, [party.shareToken, "Ada"]);
    await call("parties.addParticipant", ownerId, [partyId, "Cam"]);
    const drawn = await call("participants.draw", adaId, [party.shareToken, ada.participantId, ""]);
    assert.strictEqual(drawn.gifteeName, "Cam");
    assert.deepStrictEqual(
      await call("wishlists.ofGiftee", adaId, [party.shareToken, ada.participantId, ""]),
      {
        hasAccount: false,
        items: [],
        budget: null,
      },
    );
  });

  it("shows a wishlist from the same name in another event of the host", async function () {
    const ownerId = await createOwner();
    const beaId = await createOwner({ firstName: "Bea", lastName: "Stone" });
    const adaId = await createOwner();
    const firstId = await call("parties.create", ownerId, ["Tree"]);
    await call("parties.addParticipant", ownerId, [firstId, "Bea Stone", beaId]);
    await call("wishlists.add", beaId, ["Wool scarf", "Soft", "", null]);

    const secondId = await call("parties.create", ownerId, ["Dinner"]);
    const second = await Parties.findOneAsync(secondId);
    const bea = await call("parties.addParticipant", ownerId, [secondId, "Bea Stone"]);
    const ada = await call("participants.join", adaId, [second.shareToken, "Ada"]);
    const drawn = await call("participants.draw", adaId, [
      second.shareToken,
      ada.participantId,
      "",
    ]);
    assert.strictEqual(drawn.gifteeName, "Bea Stone");

    const wishlist = await call("wishlists.ofGiftee", adaId, [
      second.shareToken,
      ada.participantId,
      "",
    ]);
    assert.strictEqual(wishlist.hasAccount, true);
    assert.strictEqual(wishlist.budget, null);
    assert.strictEqual(wishlist.items.length, 1);
    assert.strictEqual(wishlist.items[0].title, "Wool scarf");
    assert.strictEqual(wishlist.items[0].description, "Soft");
    assert.strictEqual(wishlist.items[0].userId, undefined);
    assert.strictEqual((await Participants.findOneAsync(bea.participantId)).userId, undefined);
  });

  it("does not show a wishlist from another host's event", async function () {
    const ownerId = await createOwner();
    const otherOwnerId = await createOwner();
    const beaId = await createOwner({ firstName: "Bea", lastName: "Stone" });
    const adaId = await createOwner();
    const otherPartyId = await call("parties.create", otherOwnerId, ["Other"]);
    await call("parties.addParticipant", otherOwnerId, [otherPartyId, "Bea Stone", beaId]);
    await call("wishlists.add", beaId, ["Wool scarf", "", "", null]);

    const partyId = await call("parties.create", ownerId, ["Tree"]);
    const party = await Parties.findOneAsync(partyId);
    await call("parties.addParticipant", ownerId, [partyId, "Bea Stone"]);
    const ada = await call("participants.join", adaId, [party.shareToken, "Ada"]);
    const drawn = await call("participants.draw", adaId, [party.shareToken, ada.participantId, ""]);
    assert.strictEqual(drawn.gifteeName, "Bea Stone");
    assert.deepStrictEqual(
      await call("wishlists.ofGiftee", adaId, [party.shareToken, ada.participantId, ""]),
      {
        hasAccount: false,
        items: [],
        budget: null,
      },
    );
  });

  it("does not guess a wishlist when two accounts share the name", async function () {
    const ownerId = await createOwner();
    const beaId = await createOwner({ firstName: "Bea", lastName: "Stone" });
    const otherBeaId = await createOwner({ firstName: "Bea", lastName: "Stone" });
    const adaId = await createOwner();
    const camId = await createOwner();

    const firstId = await call("parties.create", ownerId, ["Tree"]);
    const first = await Parties.findOneAsync(firstId);
    await call("parties.addParticipant", ownerId, [firstId, "Bea Stone", beaId]);
    const ada = await call("participants.join", adaId, [first.shareToken, "Ada"]);
    await call("wishlists.add", beaId, ["Wool scarf", "", "", null]);

    const secondId = await call("parties.create", ownerId, ["Dinner"]);
    await call("parties.addParticipant", ownerId, [secondId, "Bea Stone", otherBeaId]);
    await call("wishlists.add", otherBeaId, ["Hat", "", "", null]);

    const thirdId = await call("parties.create", ownerId, ["Eve"]);
    const third = await Parties.findOneAsync(thirdId);
    await call("parties.addParticipant", ownerId, [thirdId, "Bea Stone"]);
    const cam = await call("participants.join", camId, [third.shareToken, "Cam"]);
    const drawn = await call("participants.draw", camId, [
      third.shareToken,
      cam.participantId,
      "",
    ]);
    assert.strictEqual(drawn.gifteeName, "Bea Stone");
    assert.deepStrictEqual(
      await call("wishlists.ofGiftee", camId, [third.shareToken, cam.participantId, ""]),
      {
        hasAccount: false,
        items: [],
        budget: null,
      },
    );

    const linked = await call("participants.draw", adaId, [
      first.shareToken,
      ada.participantId,
      "",
    ]);
    assert.strictEqual(linked.gifteeName, "Bea Stone");
    const own = await call("wishlists.ofGiftee", adaId, [
      first.shareToken,
      ada.participantId,
      "",
    ]);
    assert.strictEqual(own.hasAccount, true);
    assert.strictEqual(own.items.length, 1);
    assert.strictEqual(own.items[0].title, "Wool scarf");
    assert.strictEqual(own.items[0].userId, undefined);
  });

  it("shows the giftee wishlist to a guest with their code", async function () {
    const ownerId = await createOwner();
    const beaId = await createOwner();
    const strangerId = await createOwner();
    const partyId = await call("parties.create", ownerId, ["Tree"]);
    const party = await Parties.findOneAsync(partyId);
    const otherPartyId = await call("parties.create", ownerId, ["Other"]);
    const cam = await call("parties.addParticipant", ownerId, [otherPartyId, "Cam"]);
    const ada = await call("participants.join", null, [party.shareToken, "Ada"]);
    await call("participants.join", beaId, [party.shareToken, "Bea"]);
    await call("wishlists.add", beaId, ["Scarf", "Wool", "https://shop.example/scarf", 20]);

    assert.strictEqual(
      await errorCode(() =>
        call("wishlists.ofGiftee", null, [party.shareToken, ada.participantId, ada.accessToken]),
      ),
      "not-drawn",
    );
    assert.strictEqual(
      await errorCode(() =>
        call("wishlists.ofGiftee", null, [party.shareToken, ada.participantId, ""]),
      ),
      "invalid-token",
    );
    assert.strictEqual(
      await errorCode(() =>
        call("wishlists.ofGiftee", null, [party.shareToken, ada.participantId, cam.accessToken]),
      ),
      "invalid-token",
    );
    assert.strictEqual(
      await errorCode(() =>
        call("wishlists.ofGiftee", strangerId, [party.shareToken, ada.participantId, ""]),
      ),
      "invalid-token",
    );

    const drawn = await call("participants.draw", null, [
      party.shareToken,
      ada.participantId,
      ada.accessToken,
    ]);
    assert.strictEqual(drawn.gifteeName, "Bea");

    const wishlist = await call("wishlists.ofGiftee", null, [
      party.shareToken,
      ada.participantId,
      ada.accessToken,
    ]);
    assert.strictEqual(wishlist.hasAccount, true);
    assert.strictEqual(wishlist.budget, null);
    assert.strictEqual(wishlist.items.length, 1);
    assert.strictEqual(wishlist.items[0].title, "Scarf");
    assert.strictEqual(wishlist.items[0].description, "Wool");
    assert.strictEqual(wishlist.items[0].url, "https://shop.example/scarf");
    assert.strictEqual(wishlist.items[0].price, 20);
    assert.strictEqual(wishlist.items[0].userId, undefined);

    assert.strictEqual(
      await call("wishlists.setBudget", null, [
        party.shareToken,
        ada.participantId,
        ada.accessToken,
        15.5,
      ]),
      15.5,
    );
    assert.strictEqual(
      (
        await call("wishlists.ofGiftee", null, [
          party.shareToken,
          ada.participantId,
          ada.accessToken,
        ])
      ).budget,
      15.5,
    );
    assert.strictEqual(
      await call("wishlists.setBudget", null, [
        party.shareToken,
        ada.participantId,
        ada.accessToken,
        null,
      ]),
      null,
    );
    assert.strictEqual(
      (await Assignments.findOneAsync({ partyId, participantId: ada.participantId })).budget,
      undefined,
    );
    assert.strictEqual(
      await errorCode(() =>
        call("wishlists.ofGiftee", null, [party.shareToken, ada.participantId, ""]),
      ),
      "invalid-token",
    );
    assert.strictEqual(
      await errorCode(() =>
        call("wishlists.setBudget", null, [
          party.shareToken,
          ada.participantId,
          cam.accessToken,
          10,
        ]),
      ),
      "invalid-token",
    );
  });

  it("finds accounts from the second character and hides everything else", async function () {
    const yvesId = await createOwner({ firstName: "Yves", lastName: "Hulet" });
    await createOwner({ firstName: "Bea", lastName: "Stone" });
    assert.strictEqual(
      await errorCode(() => call("users.search", null, ["Yves"])),
      "not-authorized",
    );
    assert.strictEqual(
      await errorCode(() => call("users.search", yvesId, ["Y"])),
      "query-too-short",
    );
    const matches = await call("users.search", yvesId, ["Yves Hu"]);
    assert.strictEqual(matches.length, 1);
    assert.deepStrictEqual(Object.keys(matches[0]).sort(), [
      "email",
      "firstName",
      "lastName",
      "userId",
    ]);
    assert.strictEqual(matches[0].userId, yvesId);
    assert.strictEqual(matches[0].firstName, "Yves");
    assert.strictEqual(matches[0].lastName, "Hulet");
    assert.deepStrictEqual(await call("users.search", yvesId, [".*"]), []);
  });

  it("emails a linked account the party link and code, and still adds a free-text name", async function () {
    const sent = [];
    const previous = Email.customTransport;
    Email.customTransport = async (options) => {
      sent.push(options);
    };
    try {
      const ownerId = await createOwner();
      const email = `${Random.id()}@pairnoel.test`;
      const memberId = await Accounts.createUserAsync({
        email,
        password: "password1",
        language: "en",
        profile: { firstName: "Yves", lastName: "Hulet" },
      });
      userIds.push(memberId);
      owners.set(memberId, { email, password: "password1" });
      sent.length = 0;

      const partyId = await call("parties.create", ownerId, ["Tree"]);
      assert.strictEqual(
        await errorCode(() =>
          call("parties.addParticipant", ownerId, [partyId, "Ada", Random.id()]),
        ),
        "user-not-found",
      );

      const added = await call("parties.addParticipant", ownerId, [partyId, "Nope", memberId]);
      const stored = await Participants.findOneAsync(added.participantId);
      assert.strictEqual(stored.userId, memberId);
      assert.strictEqual(stored.name, "Yves Hulet");
      assert.strictEqual(stored.accessToken, undefined);
      assert.strictEqual(sent.length, 1);
      assert.strictEqual(sent[0].to, email);
      assert.match(sent[0].text, new RegExp(added.accessToken));
      assert.match(sent[0].text, /Yves Hulet/);
      const party = await Parties.findOneAsync(partyId);
      assert.match(sent[0].text, new RegExp(party.shareToken));

      const publicConnection = openConnection();
      const published = await track(publicConnection, ["participants"]);
      await subscribe(publicConnection, "party.byToken", party.shareToken);
      await settled();
      const people = [...published.participants.values()];
      assert.ok(people.some((person) => person.name === "Yves Hulet"));
      for (const person of people) {
        assert.strictEqual(person.userId, undefined);
        assert.strictEqual(person.accessTokenHash, undefined);
      }

      sent.length = 0;
      const plain = await call("parties.addParticipant", ownerId, [partyId, "Cam"]);
      assert.strictEqual((await Participants.findOneAsync(plain.participantId)).userId, undefined);
      assert.deepStrictEqual(sent, []);
      assert.strictEqual(
        await errorCode(() => call("parties.addParticipant", ownerId, [partyId, "Yves", memberId])),
        "already-member",
      );
    } finally {
      Email.customTransport = previous;
      await Meteor.users.removeAsync({ "emails.address": /@pairnoel\.test$/i });
    }
  });
});

describe("account mail", function () {
  let transport;

  beforeEach(function () {
    transport = Email.customTransport;
  });

  afterEach(function () {
    Email.customTransport = transport;
  });

  after(async function () {
    await Meteor.users.removeAsync({ "emails.address": /@pairnoel\.test$/i });
  });

  it("sends a Dutch welcome and a notice when an account is created", async function () {
    const sent = [];
    Email.customTransport = async (options) => {
      sent.push(options);
    };
    const email = `${Random.id()}@pairnoel.test`;
    const userId = await Accounts.createUserAsync({
      email,
      password: "password1",
      language: "nl",
      profile: { firstName: "Ada", lastName: "Lovelace" },
    });
    try {
      assert.strictEqual(sent.length, 2);
      assert.strictEqual(sent[0].to, email);
      assert.match(sent[0].subject, /Pairnoel-account/);
      assert.match(sent[0].text, /vertrouwen/);
      assert.match(sent[0].text, /Ada Lovelace/);
      assert.strictEqual(sent[1].to, "gizmo410@gmail.com");
      assert.match(sent[1].text, new RegExp(email));
      assert.match(sent[1].text, /Ada Lovelace/);
      assert.match(sent[1].html, /Ada Lovelace/);
      const user = await Meteor.users.findOneAsync(userId);
      assert.ok(user);
      assert.strictEqual(user.language, "nl");
      assert.strictEqual(user.profile.firstName, "Ada");
      assert.strictEqual(user.profile.lastName, "Lovelace");
    } finally {
      await Meteor.users.removeAsync(userId);
    }
  });

  it("keeps the account when the first mail fails and still sends the notice", async function () {
    let calls = 0;
    Email.customTransport = async () => {
      calls += 1;
      if (calls === 1) throw new Error("brevo down");
    };
    const email = `${Random.id()}@pairnoel.test`;
    const userId = await Accounts.createUserAsync({
      email,
      password: "password1",
      language: "en",
      profile: { firstName: "Ada", lastName: "Lovelace" },
    });
    try {
      assert.strictEqual(calls, 2);
      assert.ok(await Meteor.users.findOneAsync(userId));
    } finally {
      await Meteor.users.removeAsync(userId);
    }
  });

  it("refuses an account without a first or last name", async function () {
    const email = `${Random.id()}@pairnoel.test`;
    assert.strictEqual(
      await errorCode(() => Accounts.createUserAsync({ email, password: "password1" })),
      "first-name-required",
    );
    assert.strictEqual(
      await errorCode(() =>
        Accounts.createUserAsync({
          email,
          password: "password1",
          profile: { firstName: "Ada", lastName: " " },
        }),
      ),
      "last-name-required",
    );
    assert.strictEqual(await Meteor.users.findOneAsync({ "emails.address": email }), undefined);
  });

  it("sends nothing for a giftmas.test account", async function () {
    const sent = [];
    Email.customTransport = async (options) => {
      sent.push(options);
    };
    const email = `${Random.id()}@giftmas.test`;
    const userId = await Accounts.createUserAsync({
      email,
      password: "password1",
      profile: { firstName: "Ada", lastName: "Lovelace" },
    });
    try {
      assert.deepStrictEqual(sent, []);
    } finally {
      await Meteor.users.removeAsync(userId);
    }
  });
});
