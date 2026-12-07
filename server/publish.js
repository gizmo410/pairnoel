import { check } from "meteor/check";
import { Meteor } from "meteor/meteor";
import { Parties } from "/imports/api/parties";
import { Participants } from "/imports/api/participants";
import { isShareToken } from "/imports/api/validate";
import { WishlistItems } from "/imports/api/wishlists";

export const partyFields = { name: 1, shareToken: 1, createdAt: 1 };
export const participantFields = { partyId: 1, name: 1, hasDrawn: 1, createdAt: 1 };
export const ownerParticipantFields = { ...participantFields, excludedIds: 1 };
const membershipFields = { ...participantFields, userId: 1 };

// Assignments, access-code hashes, and other people's wishlists stay on the
// server. A giftee name leaves the server only through participants.reveal
// and participants.draw. A giftee wishlist leaves only through wishlists.ofGiftee.
Meteor.publish("parties.mine", function () {
  if (!this.userId) return this.ready();
  return [
    Parties.find({ ownerId: this.userId }, { fields: { ...partyFields, ownerId: 1 } }),
    Participants.find({ ownerId: this.userId }, { fields: ownerParticipantFields }),
  ];
});

Meteor.publish("parties.joined", async function () {
  if (!this.userId) return this.ready();
  const memberships = await Participants.find(
    { userId: this.userId },
    { fields: { partyId: 1 } },
  ).fetchAsync();
  const partyIds = [...new Set(memberships.map((member) => member.partyId))];
  return [
    Parties.find({ _id: { $in: partyIds } }, { fields: partyFields }),
    Participants.find({ userId: this.userId }, { fields: membershipFields }),
  ];
});

Meteor.publish("party.byToken", function (shareToken) {
  check(shareToken, String);
  if (!isShareToken(shareToken)) return this.ready();
  return [
    Parties.find({ shareToken }, { fields: partyFields }),
    Participants.find({ shareToken }, { fields: participantFields }),
  ];
});

Meteor.publish("wishlists.mine", function () {
  if (!this.userId) return this.ready();
  return WishlistItems.find({ userId: this.userId });
});
