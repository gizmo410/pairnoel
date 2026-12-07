const CODES = new Set([
  "not-authorized",
  "party-not-found",
  "name-required",
  "first-name-required",
  "last-name-required",
  "name-taken",
  "party-name-required",
  "participant-not-found",
  "already-drawn",
  "not-drawn",
  "draw-blocked",
  "exclusions-impossible",
  "invalid-token",
  "code-required",
  "in-draw",
  "code-unavailable",
  "invalid-login",
  "account-exists",
  "weak-password",
  "password-required",
  "invalid-email",
  "already-member",
  "user-not-found",
  "query-too-short",
  "title-required",
  "invalid-description",
  "invalid-url",
  "invalid-price",
  "item-not-found",
]);

export function errorCode(error) {
  return typeof error?.error === "string" ? error.error : "";
}

function reasonText(error) {
  return `${error?.reason || ""} ${error?.message || ""}`;
}

export function isAccountExists(error) {
  if (errorCode(error) === "account-exists") return true;
  return /email already exists/i.test(reasonText(error));
}

export function messageFor(error, t) {
  if (!error) return "";
  const code = errorCode(error);
  if (CODES.has(code)) return t(`errors.${code}`);

  const reason = reasonText(error);
  if (/email already exists/i.test(reason)) return t("errors.account-exists");
  if (/user not found|incorrect password/i.test(reason)) return t("errors.invalid-login");
  if (/need to set a username or email|invalid email/i.test(reason)) {
    return t("errors.invalid-email");
  }
  return t("errors.generic");
}
