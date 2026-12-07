// Sequential Secret Santa: a person may only draw someone else, and only when
// the people still waiting can still all be matched afterwards. Owner exclusions
// always stay in force. A giftee from an earlier party is skipped when that
// still leaves a matching.

function isBlocked(blocked, giver, giftee) {
  const giftees = blocked.get(giver);
  return giftees ? giftees.has(giftee) : false;
}

function hasPerfectMatching(givers, giftees, blocked = new Map()) {
  if (givers.length !== giftees.length) return false;
  if (givers.length === 0) return true;

  const gifteeIndex = new Map(giftees.map((id, index) => [id, index]));
  const adjacency = givers.map((giver) =>
    giftees.filter((giftee) => giftee !== giver && !isBlocked(blocked, giver, giftee)),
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

function blockMap(pairs, giverIds, gifteeIds) {
  const blocked = new Map();
  for (const pair of pairs) {
    if (!giverIds.has(pair.giverId) || !gifteeIds.has(pair.gifteeId)) continue;
    if (pair.giverId === pair.gifteeId) continue;
    let giftees = blocked.get(pair.giverId);
    if (!giftees) {
      giftees = new Set();
      blocked.set(pair.giverId, giftees);
    }
    giftees.add(pair.gifteeId);
  }
  return blocked;
}

function mergeBlocks(left, right) {
  const merged = new Map();
  for (const source of [left, right]) {
    for (const [giver, giftees] of source) {
      let set = merged.get(giver);
      if (!set) {
        set = new Set();
        merged.set(giver, set);
      }
      for (const giftee of giftees) set.add(giftee);
    }
  }
  return merged;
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

export function exclusionPairsFrom(participants) {
  const ids = new Set(participants.map((person) => person._id));
  const pairs = [];
  const seen = new Set();
  for (const person of participants) {
    const excluded = Array.isArray(person.excludedIds) ? person.excludedIds : [];
    for (const gifteeId of excluded) {
      if (!ids.has(gifteeId) || gifteeId === person._id) continue;
      const key = `${person._id}\0${gifteeId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      pairs.push({ giverId: person._id, gifteeId });
    }
  }
  return pairs;
}

function openDraw(participantIds, assignments) {
  const ids = [...new Set(participantIds)];
  const known = new Set(ids);
  const assignmentList = assignments.filter(
    (assignment) => known.has(assignment.participantId) && known.has(assignment.gifteeId),
  );
  const takenGiftees = new Set(assignmentList.map((assignment) => assignment.gifteeId));
  const drawnGivers = new Set(assignmentList.map((assignment) => assignment.participantId));
  const waitingGivers = ids.filter((id) => !drawnGivers.has(id));
  const availableGiftees = ids.filter((id) => !takenGiftees.has(id));
  return { ids, assignmentList, waitingGivers, availableGiftees };
}

export function canCompleteDraw({ participantIds, assignments = [], exclusionPairs = [] }) {
  const { waitingGivers, availableGiftees } = openDraw(participantIds, assignments);
  const blocked = blockMap(exclusionPairs, new Set(waitingGivers), new Set(availableGiftees));
  return hasPerfectMatching(waitingGivers, availableGiftees, blocked);
}

export function pickGiftee({
  participantIds,
  assignments = [],
  drawerId,
  random = Math.random,
  avoidPairs = [],
  exclusionPairs = [],
}) {
  const { ids, assignmentList, waitingGivers, availableGiftees } = openDraw(
    participantIds,
    assignments,
  );
  if (!ids.includes(drawerId)) return null;
  if (assignmentList.some((assignment) => assignment.participantId === drawerId)) return null;

  const others = waitingGivers.filter((id) => id !== drawerId);
  const giverIds = new Set(waitingGivers);
  const gifteeIds = new Set(availableGiftees);
  const hard = blockMap(exclusionPairs, giverIds, gifteeIds);
  const soft = blockMap(avoidPairs, giverIds, gifteeIds);
  const combined = mergeBlocks(hard, soft);
  const useAvoidance =
    soft.size > 0 && hasPerfectMatching(waitingGivers, availableGiftees, combined);
  const blocked = useAvoidance ? combined : hard;

  const candidates = availableGiftees
    .filter((gifteeId) => gifteeId !== drawerId)
    .filter((gifteeId) => !isBlocked(blocked, drawerId, gifteeId))
    .filter((gifteeId) =>
      hasPerfectMatching(
        others,
        availableGiftees.filter((id) => id !== gifteeId),
        blocked,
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
