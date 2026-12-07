import { readFileSync } from "node:fs";
import { Accounts } from "meteor/accounts-base";
import { Email } from "meteor/email";
import { Meteor } from "meteor/meteor";
import {
  MAIL_FROM,
  MAIL_FROM_NAME,
  accountCreationMails,
  brevoApiKey,
  buildBrevoMessage,
  deliverAccountMails,
  mailLanguage,
  sendBrevoMessage,
} from "/imports/api/mail";
import { cleanGivenName } from "/imports/api/validate";

const pendingLanguage = new Map();

Accounts.emailTemplates.from = `${MAIL_FROM_NAME} <${MAIL_FROM}>`;

function currentBrevoApiKey() {
  let fileContents = "";
  try {
    fileContents = readFileSync("brevo.env", "utf8");
  } catch (error) {
    if (error?.code !== "ENOENT") console.error("brevo-env-unreadable");
  }
  return brevoApiKey({ envValue: process.env.BREVO_API_KEY, fileContents });
}

Email.customTransport = (options) =>
  sendBrevoMessage({
    apiKey: currentBrevoApiKey(),
    message: buildBrevoMessage(options),
  });

// onCreateUser runs before the account is stored. Record the language here,
// then send once insertAsync has kept the account.
Accounts.onCreateUser((options, user) => {
  const firstName = cleanGivenName(options.profile?.firstName);
  const lastName = cleanGivenName(options.profile?.lastName);
  if (!firstName) throw new Meteor.Error("first-name-required");
  if (!lastName) throw new Meteor.Error("last-name-required");
  const language = mailLanguage(options.language);
  user.profile = { firstName, lastName };
  user.language = language;
  pendingLanguage.set(user._id, language);
  return user;
});

const insertUser = Meteor.users.insertAsync.bind(Meteor.users);

Meteor.users.insertAsync = async function (doc, ...args) {
  let userId;
  try {
    userId = await insertUser(doc, ...args);
  } catch (error) {
    pendingLanguage.delete(doc?._id);
    throw error;
  }
  const language = pendingLanguage.get(doc?._id);
  pendingLanguage.delete(doc?._id);
  const email = doc?.emails?.[0]?.address;
  const profile = doc?.profile || {};
  await deliverAccountMails(
    accountCreationMails(email, language, profile.firstName, profile.lastName),
    (mail) =>
      Email.sendAsync({
        from: Accounts.emailTemplates.from,
        to: mail.to,
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
      }),
  );
  return userId;
};
