import { Accounts } from "meteor/accounts-base";
import { Meteor } from "meteor/meteor";
import { useFind, useSubscribe, useTracker } from "meteor/react-meteor-data";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Participants } from "/imports/api/participants";
import { Parties } from "/imports/api/parties";
import { cleanEmail } from "/imports/api/validate";
import { authModeFromSearch } from "./authMode";
import { errorCode, isAccountExists, messageFor } from "./errors";
import { Field, useShownIssue } from "./Field";
import {
  emailIssue,
  firstNameIssue,
  lastNameIssue,
  partyNameIssue,
  passwordIssue,
} from "./formIssues";

export const HomePage = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const userId = useTracker(() => Meteor.userId());
  const email = useTracker(() => Meteor.user()?.emails?.[0]?.address || "");
  const loggingIn = useTracker(() => Meteor.loggingIn());
  const mineLoading = useSubscribe(userId ? "parties.mine" : undefined);
  const joinedLoading = useSubscribe(userId ? "parties.joined" : undefined);
  const parties = useFind(() => Parties.find({}, { sort: { createdAt: -1 } }));
  const participants = useFind(() => Participants.find({}));
  const keptAuth = useRef(false);
  if (!userId && !loggingIn) keptAuth.current = true;

  if (loggingIn && !keptAuth.current) {
    return <p className="status">{t("home.loggingIn")}</p>;
  }

  return (
    <div className="stack">
      <section className="hero">
        <p className="eyebrow">{t("app.tagline")}</p>
        <h1>{t("home.heroTitle")}</h1>
        {userId ? null : <p className="lede">{t("home.heroText")}</p>}
        {userId ? null : <p className="hint">{t("home.participantHint")}</p>}
      </section>
      {userId ? (
        <PartyManager
          email={email}
          loading={Boolean((mineLoading && mineLoading()) || (joinedLoading && joinedLoading()))}
          navigate={navigate}
          participants={participants}
          parties={parties}
          userId={userId}
        />
      ) : (
        <AuthCard />
      )}
      <img
        className="hero-boy"
        src="/christmas-party-boy.png"
        alt={t("home.heroImageAlt")}
        width={864}
        height={1152}
      />
    </div>
  );
};

const PartyManager = ({ email, loading, navigate, participants, parties, userId }) => {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [error, setError] = useState(null);
  const [pending, setPending] = useState(false);
  const nameCheck = useShownIssue(name, partyNameIssue(name));

  async function onCreate(event) {
    event.preventDefault();
    setError(null);
    if (nameCheck.blocking) {
      nameCheck.touch();
      return;
    }
    setPending(true);
    try {
      const partyId = await Meteor.callAsync("parties.create", name);
      setName("");
      nameCheck.reset();
      navigate(`/party/${partyId}`);
    } catch (caught) {
      if (errorCode(caught) === "party-name-required") nameCheck.reject("party-name-required");
      else setError(caught);
    } finally {
      setPending(false);
    }
  }

  const owned = parties.filter((party) => party.ownerId === userId);
  const joined = participants
    .filter((person) => person.userId === userId)
    .flatMap((member) => {
      const party = parties.find((item) => item._id === member.partyId);
      return party ? [{ member, party }] : [];
    })
    .sort((left, right) => new Date(right.party.createdAt) - new Date(left.party.createdAt));

  return (
    <section className="stack">
      {email ? <p className="hint">{t("nav.loggedIn", { email })}</p> : null}
      <h2>{t("home.createTitle")}</h2>
      <form className="card form-card stack" onSubmit={onCreate} noValidate>
        <Field label={t("home.partyName")} required issue={nameCheck.shown}>
          {({ invalid, describedBy }) => (
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              onBlur={nameCheck.touch}
              placeholder={t("home.partyNamePlaceholder")}
              maxLength={60}
              required
              aria-invalid={invalid || undefined}
              aria-describedby={describedBy}
            />
          )}
        </Field>
        {error ? (
          <p className="form-error" role="alert">
            {messageFor(error, t)}
          </p>
        ) : null}
        <button className="button" type="submit" disabled={nameCheck.blocking || pending}>
          {pending ? t("home.creating") : t("home.createParty")}
        </button>
      </form>
      {loading ? <p className="status">{t("common.loading")}</p> : null}
      {!loading && owned.length === 0 ? <p className="hint">{t("home.noParties")}</p> : null}
      {owned.length > 0 ? (
        <ul className="party-list">
          {owned.map((party) => {
            const people = participants.filter((person) => person.partyId === party._id);
            const drawn = people.filter((person) => person.hasDrawn).length;
            return (
              <li key={party._id}>
                <Link className="party-card" to={`/party/${party._id}`}>
                  <span className="party-card-name">{party.name}</span>
                  <span className="party-card-meta">
                    {t("home.summary", { drawn, total: people.length })}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : null}
      <h2>{t("home.joinedTitle")}</h2>
      {!loading && joined.length === 0 ? <p className="hint">{t("home.noJoined")}</p> : null}
      {joined.length > 0 ? (
        <ul className="party-list">
          {joined.map(({ member, party }) => (
            <li key={party._id}>
              <Link className="party-card" to={`/p/${party.shareToken}`}>
                <span className="party-card-name">{party.name}</span>
                <span className="party-card-meta">
                  {t("home.joinedMeta", {
                    name: member.name,
                    status: member.hasDrawn ? t("join.drawnBadge") : t("join.waitingBadge"),
                  })}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
};

const AuthCard = () => {
  const { t, i18n } = useTranslation();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const cardRef = useRef(null);
  const modeFromSearch = authModeFromSearch(searchParams.toString());
  const [mode, setMode] = useState(modeFromSearch);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(null);
  const [pending, setPending] = useState(false);
  const isRegister = mode === "register";
  const firstCheck = useShownIssue(firstName, isRegister ? firstNameIssue(firstName) : null);
  const lastCheck = useShownIssue(lastName, isRegister ? lastNameIssue(lastName) : null);
  const emailCheck = useShownIssue(email, emailIssue(email));
  const passwordCheck = useShownIssue(password, passwordIssue(password, mode));
  const registerBlocked = isRegister && (firstCheck.blocking || lastCheck.blocking);

  useEffect(() => {
    setMode(modeFromSearch);
    if (!location.search && !location.state?.loginRequest) return;
    cardRef.current?.scrollIntoView({ block: "nearest" });
  }, [modeFromSearch, location.key, location.search, location.state]);

  async function onSubmit(event) {
    event.preventDefault();
    setError(null);
    if (emailCheck.blocking || passwordCheck.blocking || registerBlocked) {
      emailCheck.touch();
      passwordCheck.touch();
      if (isRegister) {
        firstCheck.touch();
        lastCheck.touch();
      }
      return;
    }
    const cleaned = cleanEmail(email);
    setPending(true);
    try {
      if (isRegister) {
        await Accounts.createUserAsync({
          email: cleaned,
          password,
          language: (i18n.resolvedLanguage || "en").slice(0, 2),
          profile: { firstName, lastName },
        });
      } else {
        await Meteor.loginWithPasswordAsync(cleaned, password);
      }
    } catch (caught) {
      const code = errorCode(caught);
      if (isRegister && code === "first-name-required") firstCheck.reject(code);
      else if (isRegister && code === "last-name-required") lastCheck.reject(code);
      else if (isRegister && isAccountExists(caught)) emailCheck.reject("account-exists");
      else setError(caught);
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="card form-card auth-card" ref={cardRef} id="organiser-login">
      <h2>{isRegister ? t("home.registerTitle") : t("home.loginTitle")}</h2>
      <form className="stack" onSubmit={onSubmit} noValidate>
        {isRegister ? (
          <>
            <Field label={t("home.firstName")} required issue={firstCheck.shown}>
              {({ invalid, describedBy }) => (
                <input
                  autoComplete="given-name"
                  value={firstName}
                  onChange={(event) => setFirstName(event.target.value)}
                  onBlur={firstCheck.touch}
                  required
                  maxLength={40}
                  aria-invalid={invalid || undefined}
                  aria-describedby={describedBy}
                />
              )}
            </Field>
            <Field label={t("home.lastName")} required issue={lastCheck.shown}>
              {({ invalid, describedBy }) => (
                <input
                  autoComplete="family-name"
                  value={lastName}
                  onChange={(event) => setLastName(event.target.value)}
                  onBlur={lastCheck.touch}
                  required
                  maxLength={40}
                  aria-invalid={invalid || undefined}
                  aria-describedby={describedBy}
                />
              )}
            </Field>
          </>
        ) : null}
        <Field label={t("home.email")} required issue={emailCheck.shown}>
          {({ invalid, describedBy }) => (
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              onBlur={emailCheck.touch}
              required
              aria-invalid={invalid || undefined}
              aria-describedby={describedBy}
            />
          )}
        </Field>
        <Field label={t("home.password")} required issue={passwordCheck.shown}>
          {({ invalid, describedBy }) => (
            <input
              type="password"
              autoComplete={isRegister ? "new-password" : "current-password"}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              onBlur={passwordCheck.touch}
              required
              aria-invalid={invalid || undefined}
              aria-describedby={describedBy}
            />
          )}
        </Field>
        {error ? (
          <p className="form-error" role="alert">
            {messageFor(error, t)}
          </p>
        ) : null}
        <button
          className="button"
          type="submit"
          disabled={emailCheck.blocking || passwordCheck.blocking || registerBlocked || pending}
        >
          {pending ? t("home.working") : isRegister ? t("home.register") : t("home.login")}
        </button>
      </form>
      <button
        type="button"
        className="text-button"
        onClick={() => {
          setMode(isRegister ? "login" : "register");
          setError(null);
          emailCheck.clearRejection();
        }}
      >
        {isRegister ? t("home.showLogin") : t("home.showRegister")}
      </button>
    </section>
  );
};
