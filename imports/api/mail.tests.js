import assert from "assert";
import {
  ACCOUNT_NOTICE_TO,
  BREVO_URL,
  MAIL_FROM,
  accountCreationMails,
  brevoApiKey,
  buildBrevoMessage,
  deliverAccountMails,
  partyInviteMail,
  sendBrevoMessage,
  welcomeMessage,
} from "./mail";

function fakeFetch(status, body) {
  const calls = [];
  return {
    calls,
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return {
        status,
        json: async () => body,
      };
    },
  };
}

describe("buildBrevoMessage", function () {
  it("sends from Pairnoel and keeps the recipient, subject, and body", function () {
    const message = buildBrevoMessage({
      from: "intruder@example.com",
      to: "Ada <ada@pairnoel.test>",
      cc: "bea@pairnoel.test",
      bcc: ["cam@pairnoel.test"],
      replyTo: "reply@pairnoel.test",
      subject: "Hello",
      text: "Plain",
      html: "<p>Rich</p>",
    });
    assert.deepStrictEqual(message.sender, { email: MAIL_FROM, name: "Pairnoel" });
    assert.deepStrictEqual(message.to, [{ email: "ada@pairnoel.test", name: "Ada" }]);
    assert.deepStrictEqual(message.cc, [{ email: "bea@pairnoel.test" }]);
    assert.deepStrictEqual(message.bcc, [{ email: "cam@pairnoel.test" }]);
    assert.deepStrictEqual(message.replyTo, { email: "reply@pairnoel.test" });
    assert.strictEqual(message.subject, "Hello");
    assert.strictEqual(message.textContent, "Plain");
    assert.strictEqual(message.htmlContent, "<p>Rich</p>");
  });
});

describe("brevoApiKey", function () {
  it("uses the environment value when it is set", function () {
    const key = brevoApiKey({
      envValue: "heroku-key",
      fileContents: "BREVO_API_KEY=file-key\n",
    });
    assert.strictEqual(key, "heroku-key");
  });

  it("reads a quoted key from brevo.env when the environment is empty", function () {
    const key = brevoApiKey({
      envValue: "  ",
      fileContents: "# local only\nexport BREVO_API_KEY='file-key'\n",
    });
    assert.strictEqual(key, "file-key");
  });

  it("returns nothing when the file has no key", function () {
    assert.strictEqual(brevoApiKey({ envValue: "", fileContents: "OTHER=1\n" }), "");
    assert.strictEqual(brevoApiKey({ envValue: undefined, fileContents: "" }), "");
  });
});

describe("sendBrevoMessage", function () {
  it("posts the message with the API key", async function () {
    const message = buildBrevoMessage({
      to: "ada@pairnoel.test",
      subject: "Hello",
      text: "Plain",
    });
    const { calls, fetchImpl } = fakeFetch(201, { messageId: "<one@brevo>" });
    const result = await sendBrevoMessage({ apiKey: "secret-key", fetchImpl, message });
    assert.deepStrictEqual(result, { messageId: "<one@brevo>" });
    assert.strictEqual(calls.length, 1);
    assert.strictEqual(calls[0].url, BREVO_URL);
    assert.strictEqual(calls[0].init.method, "POST");
    assert.strictEqual(calls[0].init.headers["api-key"], "secret-key");
    assert.deepStrictEqual(JSON.parse(calls[0].init.body).sender.email, MAIL_FROM);
  });

  it("refuses to send without an API key", async function () {
    let called = false;
    const fetchImpl = async () => {
      called = true;
      return { status: 201, json: async () => ({}) };
    };
    await assert.rejects(
      () => sendBrevoMessage({ apiKey: "", fetchImpl, message: { to: [] } }),
      /BREVO_API_KEY is not set/,
    );
    assert.strictEqual(called, false);
  });

  it("throws when Brevo rejects the message", async function () {
    const { fetchImpl } = fakeFetch(400, { code: "invalid_parameter" });
    await assert.rejects(
      () =>
        sendBrevoMessage({
          apiKey: "secret-key",
          fetchImpl,
          message: buildBrevoMessage({ to: "ada@pairnoel.test", subject: "Hi", text: "Hi" }),
        }),
      /Brevo rejected the message \(400\)/,
    );
  });
});

describe("welcomeMessage", function () {
  it("uses French and Dutch for those languages and greets the person", function () {
    assert.match(welcomeMessage("fr", "Ada", "Lovelace").text, /confiance/);
    assert.match(welcomeMessage("fr", "Ada", "Lovelace").text, /Ada Lovelace/);
    assert.match(welcomeMessage("nl", "Ada", "Lovelace").subject, /Pairnoel-account/);
    assert.match(welcomeMessage("nl", "Ada", "Lovelace").text, /vertrouwen/);
    assert.match(welcomeMessage("en", "Ada", "Lovelace").html, /Hello Ada Lovelace/);
  });

  it("uses English for an unknown language and escapes the name", function () {
    assert.strictEqual(
      welcomeMessage("de", "Ada", "Lovelace").subject,
      welcomeMessage("en", "Ada", "Lovelace").subject,
    );
    assert.match(welcomeMessage("", "Ada", "Lovelace").text, /trusting Pairnoel/);
    assert.match(welcomeMessage("en", "A<da", "L&ove").html, /A&lt;da L&amp;ove/);
    assert.doesNotMatch(welcomeMessage("en", "A<da", "L&ove").html, /A<da/);
  });
});

describe("accountCreationMails", function () {
  it("welcomes the new account and notifies the organiser inbox", function () {
    const mails = accountCreationMails("ada@pairnoel.test", "fr", "Ada", "Lovelace");
    assert.strictEqual(mails.length, 2);
    assert.strictEqual(mails[0].to, "ada@pairnoel.test");
    assert.match(mails[0].text, /confiance/);
    assert.match(mails[0].text, /Ada Lovelace/);
    assert.strictEqual(mails[1].to, ACCOUNT_NOTICE_TO);
    assert.strictEqual(mails[1].subject, "New Pairnoel account");
    assert.match(mails[1].text, /ada@pairnoel\.test/);
    assert.match(mails[1].text, /Ada Lovelace/);
    assert.match(mails[1].html, /ada@pairnoel\.test/);
    assert.match(mails[1].html, /Ada Lovelace/);
    const escaped = accountCreationMails('a<b>&"@pairnoel.test', "en", "A<da", "L&ove");
    assert.match(escaped[0].html, /A&lt;da L&amp;ove/);
    assert.match(escaped[1].html, /a&lt;b&gt;&amp;&quot;@pairnoel\.test/);
    assert.match(escaped[1].html, /A&lt;da L&amp;ove/);
  });

  it("stays quiet for test accounts", function () {
    assert.deepStrictEqual(accountCreationMails("ada@giftmas.test", "fr", "Ada", "Lovelace"), []);
    assert.deepStrictEqual(accountCreationMails("Ada@Example.com", "en", "Ada", "Lovelace"), []);
    assert.deepStrictEqual(accountCreationMails("", "en", "Ada", "Lovelace"), []);
  });

  it("still sends the notice when the welcome fails", async function () {
    const sent = [];
    const errors = [];
    let attempts = 0;
    const original = console.error;
    console.error = (...args) => errors.push(args);
    try {
      await deliverAccountMails(
        accountCreationMails("ada@pairnoel.test", "en", "Ada", "Lovelace"),
        async (mail) => {
          attempts += 1;
          if (attempts === 1) throw new Error("brevo down");
          sent.push(mail.to);
        },
      );
    } finally {
      console.error = original;
    }
    assert.deepStrictEqual(sent, [ACCOUNT_NOTICE_TO]);
    assert.deepStrictEqual(errors, [["account-mail-failed", "brevo down"]]);
  });
});

describe("partyInviteMail", function () {
  it("includes the party link and the private code", function () {
    const mail = partyInviteMail(
      { email: "ada@pairnoel.test", firstName: "Ada", lastName: "Lovelace", language: "en" },
      { partyName: "Tree", url: "https://pairnoel.test/p/abc", code: "K7M3NP" },
    );
    assert.strictEqual(mail.to, "ada@pairnoel.test");
    assert.match(mail.text, /Ada Lovelace/);
    assert.match(mail.text, /https:\/\/pairnoel\.test\/p\/abc/);
    assert.match(mail.text, /K7M3NP/);
    assert.match(mail.html, /K7M3NP/);
  });

  it("stays quiet without a real address or a code, and escapes the party name", function () {
    const details = { partyName: "<Tree>", url: "https://pairnoel.test/p/abc", code: "K7M3NP" };
    assert.strictEqual(
      partyInviteMail(
        { email: "ada@giftmas.test", firstName: "Ada", lastName: "Lovelace" },
        details,
      ),
      null,
    );
    assert.strictEqual(
      partyInviteMail(
        { email: "ada@pairnoel.test", firstName: "Ada", lastName: "Lovelace" },
        { ...details, code: "" },
      ),
      null,
    );
    const mail = partyInviteMail(
      { email: "ada@pairnoel.test", firstName: "Ada", lastName: "Lovelace", language: "fr" },
      details,
    );
    assert.match(mail.html, /&lt;Tree&gt;/);
    assert.doesNotMatch(mail.html, /<Tree>/);
  });
});
