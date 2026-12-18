import { Accounts } from "meteor/accounts-base";
import { check, Match } from "meteor/check";
import { Email } from "meteor/email";
import { Meteor } from "meteor/meteor";
import { Random } from "meteor/random";
import { deliverAccountMails, partyInviteMail } from "/imports/api/mail";
import {
  canCompleteDraw,
  exclusionPairsFrom,
  pickGiftee,
  previousAvoidPairs,
} from "/imports/api/draw";
import { Parties } from "/imports/api/parties";
import { Participants } from "/imports/api/participants";
import { accessTokenMatches, createAccessCode, hashToken } from "/imports/api/tokens";
import { userSearchSelector } from "/imports/api/userSearch";
import {
  cleanPartyName,
  cleanPersonName,
  cleanPrice,
  cleanWishlistDescription,
  cleanWishlistTitle,
  cleanWishlistUrl,
  isShareToken,
  nameKey,
  participantNameFromAccount,
} from "/imports/api/validate";
import { WishlistItems } from "/imports/api/wishlists";
import { Assignments } from "./assignments";

function isDuplicateKey(error) {
  if (!error) return false;
  if (error.code === 11000 || error.cause?.code === 11000) return true;
  const message = `${error.errmsg || ""} ${error.message || ""} ${error.cause?.message || ""}`;
  return message.includes("E11000");
}

async function requireOwnedParty(userId, partyId) {
  if (!userId) throw new Meteor.Error("not-authorized");
  const party = await Parties.findOneAsync({ _id: partyId });
  if (!party) throw new Meteor.Error("party-not-found");
  if (party.ownerId !== userId) throw new Meteor.Error("not-authorized");
  return party;
}

async function partyByToken(shareToken) {
  if (!isShareToken(shareToken)) throw new Meteor.Error("party-not-found");
  const party = await Parties.findOneAsync({ shareToken });
  if (!party) throw new Meteor.Error("party-not-found");
  return party;
}

async function requireAccess(party, participantId, accessToken, userId) {
  const participant = await Participants.findOneAsync({
    _id: participantId,
    partyId: party._id,
  });
  if (!participant) throw new Meteor.Error("participant-not-found");
  if (userId && participant.userId === userId) return participant;
  if (!accessTokenMatches(accessToken, participant.accessTokenHash)) {
    throw new Meteor.Error("invalid-token");
  }
  return participant;
}

async function issueAccessCode(partyId) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const accessToken = createAccessCode();
    const accessTokenHash = hashToken(accessToken);
    const clash = await Participants.findOneAsync({ partyId, accessTokenHash });
    if (!clash) return { accessToken, accessTokenHash };
  }
  throw new Meteor.Error("code-unavailable");
}

async function insertParticipant(party, name, userId) {
  const cleaned = cleanPersonName(name);
  if (!cleaned) throw new Meteor.Error("name-required");
  const { accessToken, accessTokenHash } = await issueAccessCode(party._id);
  const doc = {
    partyId: party._id,
    ownerId: party.ownerId,
    shareToken: party.shareToken,
    name: cleaned,
    nameKey: nameKey(cleaned),
    accessTokenHash,
    hasDrawn: false,
    createdAt: new Date(),
  };
  if (userId) doc.userId = userId;
  try {
    const participantId = await Participants.insertAsync(doc);
    if (userId) await emailLinkedMember(userId, party, accessToken);
    return { participantId, accessToken };
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
    if (userId) {
      const seat = await Participants.findOneAsync({ partyId: party._id, userId });
      if (seat) throw new Meteor.Error("already-member");
    }
    throw new Meteor.Error("name-taken");
  }
}

async function emailLinkedMember(userId, party, accessToken) {
  const account = await Meteor.users.findOneAsync(userId, {
    fields: {
      language: 1,
      "profile.firstName": 1,
      "profile.lastName": 1,
      "emails.address": 1,
    },
  });
  if (!account) return;
  const mail = partyInviteMail(
    {
      email: account.emails?.[0]?.address,
      language: account.language,
      firstName: account.profile?.firstName,
      lastName: account.profile?.lastName,
    },
    {
      partyName: party.name,
      url: Meteor.absoluteUrl(`p/${party.shareToken}`),
      code: accessToken,
    },
  );
  if (!mail) return;
  await deliverAccountMails(
    [mail],
    (message) =>
      Email.sendAsync({
        from: Accounts.emailTemplates.from,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
      }),
    "party-mail-failed",
  );
}

async function claimParticipant(participant, userId) {
  if (!userId || participant.userId) return;
  const seat = await Participants.findOneAsync({ partyId: participant.partyId, userId });
  if (seat) throw new Meteor.Error("already-member");
  try {
    await Participants.updateAsync(
      { _id: participant._id, userId: { $exists: false } },
      { $set: { userId } },
    );
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
    const current = await Participants.findOneAsync(participant._id);
    if (current?.userId === userId) return;
    const ownSeat = await Participants.findOneAsync({ partyId: participant.partyId, userId });
    if (ownSeat) throw new Meteor.Error("already-member");
  }
}

function wishlistFields(title, description, url, price) {
  const cleanedTitle = cleanWishlistTitle(title);
  if (!cleanedTitle) throw new Meteor.Error("title-required");
  const cleanedDescription = cleanWishlistDescription(description);
  if (cleanedDescription === null) throw new Meteor.Error("invalid-description");
  const cleanedUrl = cleanWishlistUrl(url);
  if (cleanedUrl === null) throw new Meteor.Error("invalid-url");
  const cleanedPrice = cleanPrice(price);
  if (cleanedPrice === undefined) throw new Meteor.Error("invalid-price");
  return {
    title: cleanedTitle,
    description: cleanedDescription,
    url: cleanedUrl,
    price: cleanedPrice,
  };
}

function publicWishlistItem(item) {
  const copy = {
    _id: item._id,
    title: item.title,
    description: item.description || "",
    url: item.url || "",
    createdAt: item.createdAt,
  };
  if (item.price !== null && item.price !== undefined) copy.price = item.price;
  return copy;
}

async function requireDrawnGiver(shareToken, participantId, accessToken, userId) {
  const party = await partyByToken(shareToken);
  const participant = await requireAccess(party, participantId, accessToken, userId);
  const assignment = await Assignments.findOneAsync({
    partyId: party._id,
    participantId: participant._id,
  });
  if (!assignment) throw new Meteor.Error("not-drawn");
  return { party, participant, assignment };
}

async function accountIdForGiftee(party, giftee) {
  if (giftee.userId) return giftee.userId;
  const rows = await Participants.find(
    { ownerId: party.ownerId, nameKey: giftee.nameKey, userId: { $exists: true } },
    { fields: { userId: 1 } },
  ).fetchAsync();
  const ids = new Set(rows.map((row) => row.userId));
  if (ids.size !== 1) return null;
  return [...ids][0];
}

async function avoidPairsFor(party, participants) {
  const earlier = await Parties.find(
    { ownerId: party.ownerId, createdAt: { $lt: party.createdAt } },
    { sort: { createdAt: -1 }, fields: { _id: 1 } },
  ).fetchAsync();
  if (earlier.length === 0) return [];

  const partyIds = earlier.map((item) => item._id);
  const pastPeople = await Participants.find(
    { partyId: { $in: partyIds } },
    { fields: { _id: 1, partyId: 1, nameKey: 1 } },
  ).fetchAsync();
  const pastById = new Map(pastPeople.map((person) => [person._id, person]));
  const pastAssignments = await Assignments.find(
    { partyId: { $in: partyIds } },
    { fields: { partyId: 1, participantId: 1, gifteeId: 1 } },
  ).fetchAsync();

  const assignmentsByParty = new Map(partyIds.map((id) => [id, []]));
  for (const assignment of pastAssignments) {
    const giver = pastById.get(assignment.participantId);
    const giftee = pastById.get(assignment.gifteeId);
    const list = giver && assignmentsByParty.get(assignment.partyId);
    if (!list) continue;
    list.push({
      giverNameKey: giver.nameKey,
      gifteeNameKey: giftee ? giftee.nameKey : null,
    });
  }

  return previousAvoidPairs({
    participants: participants.map((person) => ({ _id: person._id, nameKey: person.nameKey })),
    previousParties: earlier.map((item) => ({
      assignments: assignmentsByParty.get(item._id) || [],
    })),
  });
}

async function drawOnce(party, participantId) {
  const existing = await Assignments.findOneAsync({
    partyId: party._id,
    participantId,
  });
  if (existing) throw new Meteor.Error("already-drawn");

  const participants = await Participants.find({ partyId: party._id }).fetchAsync();
  const participant = participants.find((person) => person._id === participantId);
  if (!participant) throw new Meteor.Error("participant-not-found");

  const assignments = await Assignments.find({ partyId: party._id }).fetchAsync();
  const gifteeId = pickGiftee({
    participantIds: participants.map((person) => person._id),
    assignments: assignments.map((assignment) => ({
      participantId: assignment.participantId,
      gifteeId: assignment.gifteeId,
    })),
    drawerId: participantId,
    avoidPairs: await avoidPairsFor(party, participants),
    exclusionPairs: exclusionPairsFrom(participants),
  });
  if (!gifteeId) throw new Meteor.Error("draw-blocked");

  const claimed = await Participants.updateAsync(
    { _id: participantId, hasDrawn: false },
    { $set: { hasDrawn: true } },
  );
  if (!claimed) throw new Meteor.Error("already-drawn");

  try {
    await Assignments.insertAsync({
      partyId: party._id,
      participantId,
      gifteeId,
      drawnAt: new Date(),
    });
  } catch (error) {
    await Participants.updateAsync({ _id: participantId }, { $set: { hasDrawn: false } });
    throw error;
  }

  const giftee = participants.find((person) => person._id === gifteeId);
  return { gifteeName: giftee.name };
}

Meteor.methods({
  async "parties.create"(name) {
    check(name, String);
    if (!this.userId) throw new Meteor.Error("not-authorized");
    const cleaned = cleanPartyName(name);
    if (!cleaned) throw new Meteor.Error("party-name-required");
    return Parties.insertAsync({
      name: cleaned,
      ownerId: this.userId,
      shareToken: Random.secret(24),
      createdAt: new Date(),
    });
  },

  async "parties.addParticipant"(partyId, name, linkedUserId) {
    check(partyId, String);
    check(name, String);
    check(linkedUserId, Match.Maybe(String));
    const party = await requireOwnedParty(this.userId, partyId);
    if (!linkedUserId) return insertParticipant(party, name);
    const account = await Meteor.users.findOneAsync(linkedUserId, {
      fields: { "profile.firstName": 1, "profile.lastName": 1 },
    });
    if (!account) throw new Meteor.Error("user-not-found");
    return insertParticipant(party, participantNameFromAccount(account, name), linkedUserId);
  },

  async "users.search"(query) {
    check(query, String);
    if (!this.userId) throw new Meteor.Error("not-authorized");
    const selector = userSearchSelector(query);
    if (!selector) throw new Meteor.Error("query-too-short");
    const users = await Meteor.users
      .find(selector, {
        fields: {
          "profile.firstName": 1,
          "profile.lastName": 1,
          "emails.address": 1,
        },
        sort: { "profile.lastName": 1, "profile.firstName": 1 },
        limit: 8,
      })
      .fetchAsync();
    return users.map((user) => ({
      userId: user._id,
      firstName: user.profile?.firstName || "",
      lastName: user.profile?.lastName || "",
      email: user.emails?.[0]?.address || "",
    }));
  },

  async "parties.removeParticipant"(partyId, participantId) {
    check(partyId, String);
    check(participantId, String);
    await requireOwnedParty(this.userId, partyId);
    const participant = await Participants.findOneAsync({ _id: participantId, partyId });
    if (!participant) throw new Meteor.Error("participant-not-found");
    const involved = await Assignments.findOneAsync({
      partyId,
      $or: [{ participantId }, { gifteeId: participantId }],
    });
    if (participant.hasDrawn || involved) throw new Meteor.Error("in-draw");
    await Participants.removeAsync({ _id: participantId, partyId });
    await Participants.updateAsync(
      { partyId },
      { $pull: { excludedIds: participantId } },
      { multi: true },
    );
    await Participants.updateAsync(
      { partyId, excludedIds: { $size: 0 } },
      { $unset: { excludedIds: "" } },
      { multi: true },
    );
  },

  async "parties.setExclusions"(partyId, participantId, excludedIds) {
    check(partyId, String);
    check(participantId, String);
    check(excludedIds, [String]);
    await requireOwnedParty(this.userId, partyId);
    const participants = await Participants.find({ partyId }).fetchAsync();
    const participant = participants.find((person) => person._id === participantId);
    if (!participant) throw new Meteor.Error("participant-not-found");
    const assignment = await Assignments.findOneAsync({ partyId, participantId });
    if (participant.hasDrawn || assignment) throw new Meteor.Error("already-drawn");

    const memberIds = new Set(participants.map((person) => person._id));
    const cleaned = [];
    const seen = new Set();
    for (const gifteeId of excludedIds) {
      if (gifteeId === participantId || !memberIds.has(gifteeId)) {
        throw new Meteor.Error("participant-not-found");
      }
      if (seen.has(gifteeId)) continue;
      seen.add(gifteeId);
      cleaned.push(gifteeId);
    }

    const previous = new Set(Array.isArray(participant.excludedIds) ? participant.excludedIds : []);
    const adding = cleaned.some((gifteeId) => !previous.has(gifteeId));
    if (adding) {
      const nextParticipants = participants.map((person) =>
        person._id === participantId ? { ...person, excludedIds: cleaned } : person,
      );
      const assignments = await Assignments.find(
        { partyId },
        { fields: { participantId: 1, gifteeId: 1 } },
      ).fetchAsync();
      const possible = canCompleteDraw({
        participantIds: participants.map((person) => person._id),
        assignments: assignments.map((item) => ({
          participantId: item.participantId,
          gifteeId: item.gifteeId,
        })),
        exclusionPairs: exclusionPairsFrom(nextParticipants),
      });
      if (!possible) throw new Meteor.Error("exclusions-impossible");
    }

    if (cleaned.length === 0) {
      await Participants.updateAsync(
        { _id: participantId, partyId },
        { $unset: { excludedIds: "" } },
      );
      return;
    }
    await Participants.updateAsync(
      { _id: participantId, partyId },
      { $set: { excludedIds: cleaned } },
    );
  },

  async "parties.resetDraw"(partyId, participantId) {
    check(partyId, String);
    check(participantId, String);
    await requireOwnedParty(this.userId, partyId);
    const participant = await Participants.findOneAsync({ _id: participantId, partyId });
    if (!participant) throw new Meteor.Error("participant-not-found");
    const assignment = await Assignments.findOneAsync({ partyId, participantId });
    if (!assignment && !participant.hasDrawn) throw new Meteor.Error("not-drawn");
    if (assignment) await Assignments.removeAsync({ _id: assignment._id });
    await Participants.updateAsync({ _id: participantId }, { $set: { hasDrawn: false } });
  },

  async "parties.resetAllDraws"(partyId) {
    check(partyId, String);
    await requireOwnedParty(this.userId, partyId);
    const drawn = await Participants.find({ partyId, hasDrawn: true }).countAsync();
    const assignments = await Assignments.find({ partyId }).countAsync();
    if (!drawn && !assignments) throw new Meteor.Error("not-drawn");
    await Assignments.removeAsync({ partyId });
    await Participants.updateAsync(
      { partyId, hasDrawn: true },
      { $set: { hasDrawn: false } },
      { multi: true },
    );
  },

  async "parties.rotateAccessCode"(partyId, participantId) {
    check(partyId, String);
    check(participantId, String);
    await requireOwnedParty(this.userId, partyId);
    const participant = await Participants.findOneAsync({ _id: participantId, partyId });
    if (!participant) throw new Meteor.Error("participant-not-found");
    const { accessToken, accessTokenHash } = await issueAccessCode(partyId);
    await Participants.updateAsync({ _id: participantId, partyId }, { $set: { accessTokenHash } });
    return { accessToken };
  },

  async "parties.delete"(partyId) {
    check(partyId, String);
    await requireOwnedParty(this.userId, partyId);
    await Assignments.removeAsync({ partyId });
    await Participants.removeAsync({ partyId });
    await Parties.removeAsync({ _id: partyId });
  },

  async "participants.join"(shareToken, name) {
    check(shareToken, String);
    check(name, String);
    const party = await partyByToken(shareToken);
    if (this.userId) {
      const seat = await Participants.findOneAsync({ partyId: party._id, userId: this.userId });
      if (seat) throw new Meteor.Error("already-member");
    }
    return insertParticipant(party, name, this.userId || undefined);
  },

  async "participants.unlock"(shareToken, participantId, accessToken) {
    check(shareToken, String);
    check(participantId, String);
    check(accessToken, String);
    const party = await partyByToken(shareToken);
    const participant = await requireAccess(party, participantId, accessToken, this.userId);
    await claimParticipant(participant, this.userId);
    return { hasDrawn: Boolean(participant.hasDrawn) };
  },

  async "participants.draw"(shareToken, participantId, accessToken) {
    check(shareToken, String);
    check(participantId, String);
    check(accessToken, String);
    const party = await partyByToken(shareToken);
    await requireAccess(party, participantId, accessToken, this.userId);
    let lastError = null;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        return await drawOnce(party, participantId);
      } catch (error) {
        if (!isDuplicateKey(error)) throw error;
        lastError = error;
      }
    }
    if (isDuplicateKey(lastError)) throw new Meteor.Error("draw-blocked");
    throw lastError;
  },

  async "participants.reveal"(shareToken, participantId, accessToken) {
    check(shareToken, String);
    check(participantId, String);
    check(accessToken, String);
    const party = await partyByToken(shareToken);
    await requireAccess(party, participantId, accessToken, this.userId);
    const assignment = await Assignments.findOneAsync({
      partyId: party._id,
      participantId,
    });
    if (!assignment) throw new Meteor.Error("not-drawn");
    const giftee = await Participants.findOneAsync({
      _id: assignment.gifteeId,
      partyId: party._id,
    });
    if (!giftee) throw new Meteor.Error("participant-not-found");
    return { gifteeName: giftee.name };
  },

  async "wishlists.add"(title, description, url, price) {
    check(title, String);
    check(description, String);
    check(url, String);
    check(price, Match.OneOf(Number, null));
    if (!this.userId) throw new Meteor.Error("not-authorized");
    const fields = wishlistFields(title, description, url, price);
    const doc = {
      userId: this.userId,
      title: fields.title,
      description: fields.description,
      url: fields.url,
      createdAt: new Date(),
    };
    if (fields.price !== null && fields.price !== undefined) doc.price = fields.price;
    return WishlistItems.insertAsync(doc);
  },

  async "wishlists.update"(itemId, title, description, url, price) {
    check(itemId, String);
    check(title, String);
    check(description, String);
    check(url, String);
    check(price, Match.OneOf(Number, null));
    if (!this.userId) throw new Meteor.Error("not-authorized");
    const fields = wishlistFields(title, description, url, price);
    const modifier = {
      $set: {
        title: fields.title,
        description: fields.description,
        url: fields.url,
      },
    };
    if (fields.price === null || fields.price === undefined) modifier.$unset = { price: "" };
    else modifier.$set.price = fields.price;
    const updated = await WishlistItems.updateAsync({ _id: itemId, userId: this.userId }, modifier);
    if (!updated) throw new Meteor.Error("item-not-found");
  },

  async "wishlists.remove"(itemId) {
    check(itemId, String);
    if (!this.userId) throw new Meteor.Error("not-authorized");
    const removed = await WishlistItems.removeAsync({ _id: itemId, userId: this.userId });
    if (!removed) throw new Meteor.Error("item-not-found");
  },

  async "wishlists.ofGiftee"(shareToken, participantId, accessToken) {
    check(shareToken, String);
    check(participantId, String);
    check(accessToken, String);
    const { party, assignment } = await requireDrawnGiver(
      shareToken,
      participantId,
      accessToken,
      this.userId,
    );
    const giftee = await Participants.findOneAsync({
      _id: assignment.gifteeId,
      partyId: assignment.partyId,
    });
    if (!giftee) throw new Meteor.Error("participant-not-found");
    const budget = assignment.budget ?? null;
    const accountId = await accountIdForGiftee(party, giftee);
    if (!accountId) return { hasAccount: false, items: [], budget };
    const items = await WishlistItems.find(
      { userId: accountId },
      { sort: { createdAt: 1 } },
    ).fetchAsync();
    return { hasAccount: true, items: items.map(publicWishlistItem), budget };
  },

  async "wishlists.setBudget"(shareToken, participantId, accessToken, budget) {
    check(shareToken, String);
    check(participantId, String);
    check(accessToken, String);
    check(budget, Match.OneOf(Number, null));
    const { assignment } = await requireDrawnGiver(
      shareToken,
      participantId,
      accessToken,
      this.userId,
    );
    if (budget === null) {
      await Assignments.updateAsync({ _id: assignment._id }, { $unset: { budget: "" } });
      return null;
    }
    const cleaned = cleanPrice(budget);
    if (typeof cleaned !== "number") throw new Meteor.Error("invalid-price");
    await Assignments.updateAsync({ _id: assignment._id }, { $set: { budget: cleaned } });
    return cleaned;
  },
});
