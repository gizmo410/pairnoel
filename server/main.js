import { Meteor } from "meteor/meteor";
import { Accounts } from "meteor/accounts-base";
import { Parties } from "/imports/api/parties";
import { Participants } from "/imports/api/participants";
import { WishlistItems } from "/imports/api/wishlists";
import { Assignments } from "./assignments";
import "./methods";
import "./publish";
import "./rateLimit";
import "./mail";

Accounts.config({
  sendVerificationEmail: false,
  ambiguousErrorMessages: false,
});

Meteor.startup(async () => {
  await Parties.createIndexAsync({ shareToken: 1 }, { unique: true });
  await Parties.createIndexAsync({ ownerId: 1 });
  await Participants.createIndexAsync({ partyId: 1, nameKey: 1 }, { unique: true });
  const participantIndexes = await Participants.rawCollection().indexes();
  const membershipIndex = participantIndexes.find((index) => index.name === "partyId_1_userId_1");
  if (membershipIndex && !membershipIndex.partialFilterExpression) {
    await Participants.rawCollection().dropIndex("partyId_1_userId_1");
  }
  await Participants.createIndexAsync(
    { partyId: 1, userId: 1 },
    {
      name: "partyId_1_userId_1",
      unique: true,
      partialFilterExpression: { userId: { $exists: true } },
    },
  );
  await Participants.createIndexAsync({ ownerId: 1 });
  await Participants.createIndexAsync({ shareToken: 1 });
  await Assignments.createIndexAsync({ partyId: 1, participantId: 1 }, { unique: true });
  await Assignments.createIndexAsync({ partyId: 1, gifteeId: 1 }, { unique: true });
  await WishlistItems.createIndexAsync({ userId: 1 });
});
