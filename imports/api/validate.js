const PARTY_NAME_MAX = 60;
const PERSON_NAME_MAX = 40;
const SHARE_TOKEN_MAX = 128;
const WISHLIST_TITLE_MAX = 80;
const WISHLIST_DESCRIPTION_MAX = 500;
const WISHLIST_URL_MAX = 500;
const PRICE_MAX = 1000000;

export function cleanText(value, maxLength) {
  if (typeof value !== "string") return "";
  const cleaned = value.trim().replace(/\s+/g, " ");
  if (!cleaned || cleaned.length > maxLength) return "";
  return cleaned;
}

export function cleanPartyName(value) {
  return cleanText(value, PARTY_NAME_MAX);
}

export function cleanPersonName(value) {
  return cleanText(value, PERSON_NAME_MAX);
}

export function cleanGivenName(value) {
  return cleanText(value, PERSON_NAME_MAX);
}

export function participantNameFromAccount(account, typedName = "") {
  const source = account?.profile || account || {};
  const first = cleanGivenName(source.firstName);
  const last = cleanGivenName(source.lastName);
  if (first && last) {
    const full = cleanPersonName(`${first} ${last}`);
    if (full) return full;
  }
  if (first) return first;
  return cleanPersonName(typedName);
}

export function nameKey(name) {
  return name.toLocaleLowerCase();
}

export function cleanEmail(value) {
  if (typeof value !== "string") return "";
  return value.trim().toLowerCase();
}

export function isEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function isShareToken(value) {
  return typeof value === "string" && value.length > 0 && value.length <= SHARE_TOKEN_MAX;
}

export function cleanWishlistTitle(value) {
  return cleanText(value, WISHLIST_TITLE_MAX);
}

export function cleanWishlistDescription(value) {
  if (typeof value !== "string") return null;
  const cleaned = value.trim();
  if (cleaned.length > WISHLIST_DESCRIPTION_MAX) return null;
  return cleaned;
}

export function cleanWishlistUrl(value) {
  if (typeof value !== "string") return null;
  const cleaned = value.trim();
  if (!cleaned) return "";
  if (cleaned.length > WISHLIST_URL_MAX) return null;
  let url;
  try {
    url = new URL(cleaned);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  return url.href;
}

export function cleanPrice(value) {
  if (value === null || value === "") return null;
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  if (value < 0 || value > PRICE_MAX) return undefined;
  const scaled = value * 100;
  if (Math.abs(scaled - Math.round(scaled)) > 1e-6) return undefined;
  return Math.round(scaled) / 100;
}
