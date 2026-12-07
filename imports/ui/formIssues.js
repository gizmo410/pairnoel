import {
  cleanEmail,
  cleanGivenName,
  cleanPartyName,
  cleanPersonName,
  cleanPrice,
  cleanWishlistDescription,
  cleanWishlistTitle,
  cleanWishlistUrl,
  isEmail,
} from "../api/validate";

const PLAIN_PRICE = /^\d+(?:[.,]\d{1,2})?$/;

export function parsePriceText(value) {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (!PLAIN_PRICE.test(trimmed)) return undefined;
  return cleanPrice(Number(trimmed.replace(",", ".")));
}

export function partyNameIssue(value) {
  return cleanPartyName(value) ? null : "party-name-required";
}

export function personNameIssue(value) {
  return cleanPersonName(value) ? null : "name-required";
}

export function firstNameIssue(value) {
  return cleanGivenName(value) ? null : "first-name-required";
}

export function lastNameIssue(value) {
  return cleanGivenName(value) ? null : "last-name-required";
}

export function emailIssue(value) {
  return isEmail(cleanEmail(value)) ? null : "invalid-email";
}

export function passwordIssue(value, mode) {
  if (typeof value !== "string" || value.length === 0) return "password-required";
  if (mode === "register" && value.length < 8) return "weak-password";
  return null;
}

export function accessCodeIssue(value) {
  if (typeof value !== "string" || value.trim().length === 0) return "code-required";
  return null;
}

export function wishlistTitleIssue(value) {
  return cleanWishlistTitle(value) ? null : "title-required";
}

export function wishlistDescriptionIssue(value) {
  return cleanWishlistDescription(value) === null ? "invalid-description" : null;
}

export function wishlistUrlIssue(value) {
  return cleanWishlistUrl(value) === null ? "invalid-url" : null;
}

export function priceIssue(value) {
  return parsePriceText(value) === undefined ? "invalid-price" : null;
}

export function wishlistFields(form) {
  const title = cleanWishlistTitle(form.title);
  const description = cleanWishlistDescription(form.description);
  const url = cleanWishlistUrl(form.url);
  const price = parsePriceText(form.price);
  const issues = {
    title: title ? null : "title-required",
    description: description === null ? "invalid-description" : null,
    url: url === null ? "invalid-url" : null,
    price: price === undefined ? "invalid-price" : null,
  };
  if (issues.title || issues.description || issues.url || issues.price) return { issues };
  return { issues, title, description, url, price };
}
