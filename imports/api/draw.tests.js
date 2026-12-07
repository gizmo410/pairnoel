import assert from "assert";
import { pickGiftee, previousAvoidPairs } from "./draw";

function createRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function shuffle(values, random) {
  const copy = [...values];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [copy[index], copy[swapIndex]] = [copy[swapIndex], copy[index]];
  }
  return copy;
}

function drawEveryone(participantIds, random, avoidPairs = []) {
  const assignments = [];
  for (const drawerId of shuffle(participantIds, random)) {
    const gifteeId = pickGiftee({
      participantIds,
      assignments,
      drawerId,
      random,
      avoidPairs,
    });
    assert.ok(gifteeId, `${drawerId} should receive a giftee`);
    assert.notStrictEqual(gifteeId, drawerId);
    assert.ok(!assignments.some((assignment) => assignment.gifteeId === gifteeId));
    assignments.push({ participantId: drawerId, gifteeId });
  }
  assert.strictEqual(assignments.length, participantIds.length);
  assert.deepStrictEqual(
    assignments.map((assignment) => assignment.gifteeId).sort(),
    [...participantIds].sort(),
  );
  return assignments;
}

const participants = [
  { _id: "ada", nameKey: "ada" },
  { _id: "bea", nameKey: "bea" },
  { _id: "cam", nameKey: "cam" },
  { _id: "dee", nameKey: "dee" },
];

describe("pickGiftee", function () {
  it("returns null for a single person", function () {
    assert.strictEqual(pickGiftee({ participantIds: ["a"], assignments: [], drawerId: "a" }), null);
  });

  it("returns null when the drawer is unknown", function () {
    assert.strictEqual(
      pickGiftee({
        participantIds: ["a", "b"],
        assignments: [],
        drawerId: "c",
      }),
      null,
    );
  });

  it("assigns two people to each other", function () {
    const first = pickGiftee({
      participantIds: ["a", "b"],
      assignments: [],
      drawerId: "a",
      random: () => 0,
    });
    assert.strictEqual(first, "b");

    const second = pickGiftee({
      participantIds: ["a", "b"],
      assignments: [{ participantId: "a", gifteeId: "b" }],
      drawerId: "b",
      random: () => 0,
    });
    assert.strictEqual(second, "a");
  });

  it("never assigns a person to themselves across a full draw", function () {
    const participantIds = ["a", "b", "c", "d", "e"];
    for (let seed = 1; seed <= 12; seed += 1) {
      drawEveryone(participantIds, createRandom(seed));
    }
  });

  it("refuses a draw that would leave someone with only themselves", function () {
    assert.strictEqual(
      pickGiftee({
        participantIds: ["a", "b", "c"],
        assignments: [
          { participantId: "a", gifteeId: "b" },
          { participantId: "b", gifteeId: "a" },
        ],
        drawerId: "c",
        random: () => 0,
      }),
      null,
    );
  });

  it("does not offer a giftee that traps the remaining people", function () {
    assert.strictEqual(
      pickGiftee({
        participantIds: ["a", "b", "c"],
        assignments: [{ participantId: "a", gifteeId: "b" }],
        drawerId: "b",
        random: () => 0,
      }),
      "c",
    );
    assert.strictEqual(
      pickGiftee({
        participantIds: ["a", "b", "c"],
        assignments: [{ participantId: "a", gifteeId: "b" }],
        drawerId: "b",
        random: () => 0.99,
      }),
      "c",
    );
  });

  it("avoids last year's giftee when another fair match exists", function () {
    const avoidPairs = [
      { giverId: "a", gifteeId: "b" },
      { giverId: "b", gifteeId: "a" },
      { giverId: "c", gifteeId: "d" },
      { giverId: "d", gifteeId: "c" },
    ];
    const participantIds = ["a", "b", "c", "d"];
    for (let seed = 1; seed <= 12; seed += 1) {
      const assignments = drawEveryone(participantIds, createRandom(seed), avoidPairs);
      for (const pair of avoidPairs) {
        const assignment = assignments.find((item) => item.participantId === pair.giverId);
        assert.notStrictEqual(assignment.gifteeId, pair.gifteeId);
      }
    }
  });

  it("still assigns the only partner when that repeats last year", function () {
    assert.strictEqual(
      pickGiftee({
        participantIds: ["a", "b"],
        assignments: [],
        drawerId: "a",
        avoidPairs: [
          { giverId: "a", gifteeId: "b" },
          { giverId: "b", gifteeId: "a" },
        ],
        random: () => 0,
      }),
      "b",
    );
  });

  it("chooses among every fair giftee", function () {
    assert.strictEqual(
      pickGiftee({
        participantIds: ["a", "b", "c"],
        assignments: [],
        drawerId: "a",
        random: () => 0,
      }),
      "b",
    );
    assert.strictEqual(
      pickGiftee({
        participantIds: ["a", "b", "c"],
        assignments: [],
        drawerId: "a",
        random: () => 0.99,
      }),
      "c",
    );
  });
});

describe("previousAvoidPairs", function () {
  it("uses the newest party in which that person drew", function () {
    assert.deepStrictEqual(
      previousAvoidPairs({
        participants,
        previousParties: [
          { assignments: [{ giverNameKey: "bea", gifteeNameKey: "cam" }] },
          {
            assignments: [
              { giverNameKey: "ada", gifteeNameKey: "cam" },
              { giverNameKey: "bea", gifteeNameKey: "ada" },
            ],
          },
          { assignments: [{ giverNameKey: "ada", gifteeNameKey: "bea" }] },
        ],
      }),
      [
        { giverId: "ada", gifteeId: "cam" },
        { giverId: "bea", gifteeId: "cam" },
      ],
    );
  });

  it("adds no pair when the previous giftee is not in this party", function () {
    assert.deepStrictEqual(
      previousAvoidPairs({
        participants,
        previousParties: [
          { assignments: [{ giverNameKey: "ada", gifteeNameKey: "zoe" }] },
          { assignments: [{ giverNameKey: "ada", gifteeNameKey: "cam" }] },
        ],
      }),
      [],
    );
  });
});
