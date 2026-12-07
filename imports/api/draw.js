// Sequential Secret Santa: a person may only draw someone else, and only when
// the people still waiting can still all be matched afterwards. A giftee from
// an earlier party is skipped when that still leaves a matching.

function hasPerfectMatching(givers, giftees, blocked = new Map()) {
  if (givers.length !== giftees.length) return false;
  if (givers.length === 0) return true;

  const gifteeIndex = new Map(giftees.map((id, index) => [id, index]));
  const adjacency = givers.map((giver) =>
    giftees.filter((giftee) => giftee !== giver && blocked.get(giver) !== giftee),
  );
  const matchToGiver = new Array(giftees.length).fill(-1);

  function visit(giverIndex, seen) {
    for (const gifteeId of adjacency[giverIndex]) {
      const gifteeAt = gifteeIndex.get(gifteeId);
      if (seen[gifteeAt]) continue;
      seen[gifteeAt] = true;
      const matchedGiver = matchToGiver[gifteeAt];
      if (matchedGiver === -1 || visit(matchedGiver, seen)) {
        matchToGiver[gifteeAt] = giverIndex;
        return true;
      }
    }
    return false;
  }

  for (let giverIndex = 0; giverIndex < givers.length; giverIndex += 1) {
    if (!visit(giverIndex, new Array(giftees.length).fill(false))) {
      return false;
    }
  }
  return true;
}

function blockMap(avoidPairs, giverIds, gifteeIds) {
  const blocked = new Map();
  for (const pair of avoidPairs) {
    if (!giverIds.has(pair.giverId) || !gifteeIds.has(pair.gifteeId)) continue;
    if (pair.giverId === pair.gifteeId) continue;
    blocked.set(pair.giverId, pair.gifteeId);
  }
  return blocked;
}

function lastGifteeNameKey(giverNameKey, previousParties) {
  for (const party of previousParties) {
    const assignment = party.assignments.find((item) => item.giverNameKey === giverNameKey);
    if (!assignment) continue;
    return assignment.gifteeNameKey || null;
  }
  return null;
}

export function previousAvoidPairs({ participants, previousParties = [] }) {
  const idByName = new Map(participants.map((person) => [person.nameKey, person._id]));
  const pairs = [];
  for (const person of participants) {
    const gifteeNameKey = lastGifteeNameKey(person.nameKey, previousParties);
    if (!gifteeNameKey) continue;
    const gifteeId = idByName.get(gifteeNameKey);
    if (!gifteeId || gifteeId === person._id) continue;
    pairs.push({ giverId: person._id, gifteeId });
  }
  return pairs;
}

export function pickGiftee({
  participantIds,
  assignments = [],
  drawerId,
  random = Math.random,
  avoidPairs = [],
}) {
  const ids = [...new Set(participantIds)];
  if (!ids.includes(drawerId)) return null;

  const known = new Set(ids);
  const assignmentList = assignments.filter(
    (assignment) => known.has(assignment.participantId) && known.has(assignment.gifteeId),
  );
  if (assignmentList.some((assignment) => assignment.participantId === drawerId)) {
    return null;
  }

  const takenGiftees = new Set(assignmentList.map((assignment) => assignment.gifteeId));
  const drawnGivers = new Set(assignmentList.map((assignment) => assignment.participantId));
  const others = ids.filter((id) => id !== drawerId && !drawnGivers.has(id));
  const availableGiftees = ids.filter((id) => !takenGiftees.has(id));
  const waitingGivers = [drawerId, ...others];
  const blocked = blockMap(avoidPairs, new Set(waitingGivers), new Set(availableGiftees));
  const useAvoidance =
    blocked.size > 0 && hasPerfectMatching(waitingGivers, availableGiftees, blocked);

  const candidates = availableGiftees
    .filter((gifteeId) => gifteeId !== drawerId)
    .filter((gifteeId) => !useAvoidance || blocked.get(drawerId) !== gifteeId)
    .filter((gifteeId) =>
      hasPerfectMatching(
        others,
        availableGiftees.filter((id) => id !== gifteeId),
        useAvoidance ? blocked : undefined,
      ),
    )
    .sort();

  if (candidates.length === 0) return null;

  const roll = random();
  const scaled = Number.isFinite(roll) ? roll : 0;
  const index = Math.min(
    candidates.length - 1,
    Math.max(0, Math.floor(scaled * candidates.length)),
  );
  return candidates[index];
}
