const REGEX_META = /[.*+?^${}()|[\]\\]/g;

export function userSearchTokens(value) {
  if (typeof value !== "string") return null;
  const query = value.trim().replace(/\s+/g, " ");
  if (query.length < 2) return null;
  return query.split(" ");
}

function tokenClause(token) {
  const pattern = token.replace(REGEX_META, "\\$&");
  return {
    $or: [
      { "profile.firstName": { $regex: pattern, $options: "i" } },
      { "profile.lastName": { $regex: pattern, $options: "i" } },
      { "emails.address": { $regex: pattern, $options: "i" } },
    ],
  };
}

export function userSearchSelector(value) {
  const tokens = userSearchTokens(value);
  if (!tokens) return null;
  return { $and: tokens.map(tokenClause) };
}

function includesToken(value, token) {
  return String(value || "")
    .toLocaleLowerCase()
    .includes(token.toLocaleLowerCase());
}

export function userMatchesSearch(user, value) {
  const tokens = userSearchTokens(value);
  if (!tokens || !user) return false;
  const first = user.profile?.firstName;
  const last = user.profile?.lastName;
  const email = user.emails?.[0]?.address || user.email;
  return tokens.every(
    (token) =>
      includesToken(first, token) || includesToken(last, token) || includesToken(email, token),
  );
}
