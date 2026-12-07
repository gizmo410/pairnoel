import { DDPRateLimiter } from "meteor/ddp-rate-limiter";

const anonymousMethods = new Set([
  "participants.join",
  "participants.unlock",
  "participants.draw",
  "participants.reveal",
  "wishlists.ofGiftee",
  "wishlists.setBudget",
]);

// Each connection gets its own bucket. Direct handler calls in tests skip DDP.
DDPRateLimiter.addRule(
  {
    type: "method",
    name(name) {
      return name === "users.search";
    },
    connectionId() {
      return true;
    },
  },
  30,
  10000,
);

DDPRateLimiter.addRule(
  {
    type: "method",
    name(name) {
      return anonymousMethods.has(name);
    },
    connectionId() {
      return true;
    },
  },
  10,
  10000,
);
