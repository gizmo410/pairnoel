export function formatPrice(language, amount) {
  if (typeof amount !== "number" || !Number.isFinite(amount)) return "";
  return new Intl.NumberFormat(language, {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 2,
  }).format(amount);
}
