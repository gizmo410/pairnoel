export const MAIL_FROM = "pairnoel@craffft-it.com";
export const MAIL_FROM_NAME = "Pairnoel";
export const ACCOUNT_NOTICE_TO = "gizmo410@gmail.com";
export const BREVO_URL = "https://api.brevo.com/v3/smtp/email";

const QUIET_ADDRESS = /@(giftmas\.test|example\.com)$/i;
const LANGUAGES = ["en", "fr", "nl"];

const WELCOME = {
  en: {
    subject: "Your Pairnoel account is ready",
    text: (name) =>
      `Hello ${name}. Your account is created. Thank you for trusting Pairnoel with your Christmas. You can sign in and start a party whenever you like.`,
    html: (name) =>
      `<p>Hello ${escapeHtml(name)}.</p><p>Your account is created.</p><p>Thank you for trusting Pairnoel with your Christmas. You can sign in and start a party whenever you like.</p>`,
  },
  fr: {
    subject: "Votre compte Pairnoel est prêt",
    text: (name) =>
      `Bonjour ${name}. Votre compte est créé. Merci de faire confiance à Pairnoel pour votre Noël. Vous pouvez vous connecter et créer une fête quand vous voulez.`,
    html: (name) =>
      `<p>Bonjour ${escapeHtml(name)}.</p><p>Votre compte est créé.</p><p>Merci de faire confiance à Pairnoel pour votre Noël. Vous pouvez vous connecter et créer une fête quand vous voulez.</p>`,
  },
  nl: {
    subject: "Je Pairnoel-account is klaar",
    text: (name) =>
      `Hallo ${name}. Je account is aangemaakt. Bedankt voor je vertrouwen in Pairnoel voor je kerst. Je kunt inloggen en een feest starten wanneer je wilt.`,
    html: (name) =>
      `<p>Hallo ${escapeHtml(name)}.</p><p>Je account is aangemaakt.</p><p>Bedankt voor je vertrouwen in Pairnoel voor je kerst. Je kunt inloggen en een feest starten wanneer je wilt.</p>`,
  },
};

const INVITE = {
  en: {
    subject: (partyName) => `You have been added to ${partyName}`,
    text: (details) =>
      `Hello ${details.name}. You have been added to ${details.partyName}. Open ${details.url} and use your private code ${details.code}. Keep this code private. The link alone cannot draw a name.`,
    html: (details) =>
      `<p>Hello ${escapeHtml(details.name)}.</p><p>You have been added to ${escapeHtml(details.partyName)}. Open <a href="${escapeHtml(details.url)}">${escapeHtml(details.url)}</a> and use your private code ${escapeHtml(details.code)}. Keep this code private. The link alone cannot draw a name.</p>`,
  },
  fr: {
    subject: (partyName) => `Vous avez été ajouté à ${partyName}`,
    text: (details) =>
      `Bonjour ${details.name}. Vous avez été ajouté à ${details.partyName}. Ouvrez ${details.url} et utilisez votre code privé ${details.code}. Gardez ce code pour vous. Le lien seul ne permet pas de tirer un nom.`,
    html: (details) =>
      `<p>Bonjour ${escapeHtml(details.name)}.</p><p>Vous avez été ajouté à ${escapeHtml(details.partyName)}. Ouvrez <a href="${escapeHtml(details.url)}">${escapeHtml(details.url)}</a> et utilisez votre code privé ${escapeHtml(details.code)}. Gardez ce code pour vous. Le lien seul ne permet pas de tirer un nom.</p>`,
  },
  nl: {
    subject: (partyName) => `Je bent toegevoegd aan ${partyName}`,
    text: (details) =>
      `Hallo ${details.name}. Je bent toegevoegd aan ${details.partyName}. Open ${details.url} en gebruik je privécode ${details.code}. Houd deze code voor jezelf. Met alleen de link kan niemand een naam trekken.`,
    html: (details) =>
      `<p>Hallo ${escapeHtml(details.name)}.</p><p>Je bent toegevoegd aan ${escapeHtml(details.partyName)}. Open <a href="${escapeHtml(details.url)}">${escapeHtml(details.url)}</a> en gebruik je privécode ${escapeHtml(details.code)}. Houd deze code voor jezelf. Met alleen de link kan niemand een naam trekken.</p>`,
  },
};

export function mailLanguage(value) {
  const code = String(value || "")
    .trim()
    .slice(0, 2)
    .toLowerCase();
  return LANGUAGES.includes(code) ? code : "en";
}

export function isQuietAddress(email) {
  return QUIET_ADDRESS.test(String(email || "").trim());
}

export function welcomeMessage(language, firstName, lastName) {
  const copy = WELCOME[mailLanguage(language)];
  const name = personName(firstName, lastName);
  return {
    subject: copy.subject,
    text: copy.text(name),
    html: copy.html(name),
  };
}

export function accountNoticeMessage(accountEmail, firstName, lastName) {
  const email = String(accountEmail || "").trim();
  const name = personName(firstName, lastName);
  const text = `A new Pairnoel account was created for ${name} (${email}).`;
  return {
    to: ACCOUNT_NOTICE_TO,
    subject: "New Pairnoel account",
    text,
    html: `<p>A new Pairnoel account was created for ${escapeHtml(name)} (${escapeHtml(email)}).</p>`,
  };
}

export function accountCreationMails(accountEmail, language, firstName, lastName) {
  const email = String(accountEmail || "").trim();
  if (!email || isQuietAddress(email)) return [];
  const welcome = welcomeMessage(language, firstName, lastName);
  return [{ to: email, ...welcome }, accountNoticeMessage(email, firstName, lastName)];
}

export function partyInviteMessage({ language, firstName, lastName, partyName, url, code }) {
  const copy = INVITE[mailLanguage(language)];
  const details = {
    name: personName(firstName, lastName),
    partyName: String(partyName || "").trim(),
    url: String(url || "").trim(),
    code: String(code || "").trim(),
  };
  return {
    subject: copy.subject(details.partyName),
    text: copy.text(details),
    html: copy.html(details),
  };
}

export function partyInviteMail(account, { partyName, url, code }) {
  const email = String(account?.email || "").trim();
  const link = String(url || "").trim();
  const accessCode = String(code || "").trim();
  if (!email || isQuietAddress(email) || !link || !accessCode) return null;
  return {
    to: email,
    ...partyInviteMessage({
      language: account?.language,
      firstName: account?.firstName,
      lastName: account?.lastName,
      partyName,
      url: link,
      code: accessCode,
    }),
  };
}

export async function deliverAccountMails(mails, send, logLabel = "account-mail-failed") {
  for (const mail of mails) {
    try {
      await send(mail);
    } catch (error) {
      const detail = error instanceof Error ? error.message : "unknown";
      console.error(logLabel, detail);
    }
  }
}

export function buildBrevoMessage(options) {
  const message = {
    sender: { email: MAIL_FROM, name: MAIL_FROM_NAME },
    to: addressList(options.to),
    subject: typeof options.subject === "string" ? options.subject : "",
  };
  const cc = addressList(options.cc);
  const bcc = addressList(options.bcc);
  const replyTo = addressList(options.replyTo);
  if (cc.length > 0) message.cc = cc;
  if (bcc.length > 0) message.bcc = bcc;
  if (replyTo.length > 0) message.replyTo = replyTo[0];
  if (typeof options.html === "string" && options.html) message.htmlContent = options.html;
  if (typeof options.text === "string" && options.text) message.textContent = options.text;
  return message;
}

export function brevoApiKey({ envValue, fileContents }) {
  const fromEnv = typeof envValue === "string" ? envValue.trim() : "";
  if (fromEnv) return fromEnv;
  if (typeof fileContents !== "string") return "";
  for (const line of fileContents.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const match = trimmed.match(/^(?:export\s+)?BREVO_API_KEY\s*=\s*(.*)$/);
    if (!match) continue;
    return unquote(match[1].trim());
  }
  return "";
}

export async function sendBrevoMessage({ apiKey, fetchImpl = globalThis.fetch, message }) {
  if (typeof apiKey !== "string" || apiKey.trim() === "") {
    throw new Error("BREVO_API_KEY is not set");
  }
  const response = await fetchImpl(BREVO_URL, {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      "api-key": apiKey.trim(),
    },
    body: JSON.stringify(message),
  });
  if (response.status !== 201) {
    throw new Error(`Brevo rejected the message (${response.status})`);
  }
  if (typeof response.json !== "function") return null;
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function personName(firstName, lastName) {
  return `${String(firstName || "").trim()} ${String(lastName || "").trim()}`
    .replace(/\s+/g, " ")
    .trim();
}

function unquote(value) {
  const quoted =
    (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
    (value.startsWith("'") && value.endsWith("'") && value.length >= 2);
  return quoted ? value.slice(1, -1) : value;
}

function escapeHtml(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function addressList(value) {
  if (Array.isArray(value)) return value.flatMap((item) => addressList(item));
  if (typeof value !== "string") return [];
  return splitAddresses(value).map(parseAddress).filter(Boolean);
}

function splitAddresses(value) {
  const parts = [];
  let current = "";
  let depth = 0;
  for (const char of value) {
    if (char === "<") depth += 1;
    else if (char === ">") depth = Math.max(0, depth - 1);
    if (char === "," && depth === 0) {
      parts.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  parts.push(current);
  return parts;
}

function parseAddress(value) {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const named = trimmed.match(/^(.*)<([^<>]+)>$/);
  if (!named) return { email: trimmed };
  const email = named[2].trim();
  if (!email) return null;
  const name = named[1]
    .trim()
    .replace(/^"(.*)"$/, "$1")
    .trim();
  return name ? { email, name } : { email };
}
