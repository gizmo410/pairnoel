import { Meteor } from "meteor/meteor";
import { useFind, useSubscribe, useTracker } from "meteor/react-meteor-data";
import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Participants } from "/imports/api/participants";
import { Parties } from "/imports/api/parties";
import { cleanPersonName, participantNameFromAccount } from "/imports/api/validate";
import { copyText } from "./copyText";
import { errorCode, messageFor } from "./errors";
import { RequiredMark, useShownIssue } from "./Field";
import { personNameIssue } from "./formIssues";
import { MemberNameField } from "./MemberNameField";
import { partyPath, partyUrl } from "./partyLink";

export const PartyPage = () => {
  const { t } = useTranslation();
  const { partyId } = useParams();
  const navigate = useNavigate();
  const userId = useTracker(() => Meteor.userId());
  const loggingIn = useTracker(() => Meteor.loggingIn());
  const isLoading = useSubscribe(userId ? "parties.mine" : undefined);
  const parties = useFind(() => Parties.find({ _id: partyId }), [partyId]);
  const participants = useFind(
    () => Participants.find({ partyId }, { sort: { createdAt: 1, name: 1 } }),
    [partyId],
  );
  const party = parties[0];

  useEffect(() => {
    if (!party?.name) return undefined;
    const previous = document.title;
    document.title = `${party.name} · ${t("app.title")}`;
    return () => {
      document.title = previous;
    };
  }, [party?.name, t]);

  if (loggingIn || (userId && isLoading())) {
    return <p className="status">{t("common.loading")}</p>;
  }
  if (!userId) {
    return (
      <section className="card empty-card">
        <p>{t("party.needLogin")}</p>
        <Link className="button" to="/?login">
          {t("party.loginLink")}
        </Link>
      </section>
    );
  }
  if (!party) {
    return (
      <section className="card empty-card">
        <p>{t("party.notFound")}</p>
        <Link className="text-button" to="/">
          {t("party.back")}
        </Link>
      </section>
    );
  }

  return <PartyEditor party={party} participants={participants} onDeleted={() => navigate("/")} />;
};

const PartyEditor = ({ party, participants, onDeleted }) => {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [selectedUser, setSelectedUser] = useState(null);
  const [error, setError] = useState(null);
  const [pending, setPending] = useState(false);
  const nameErrorId = useId();
  const nameCheck = useShownIssue(name, personNameIssue(name));
  const [copied, setCopied] = useState("");
  const [issued, setIssued] = useState(null);
  const link = partyUrl(party.shareToken);

  async function addPerson(event) {
    event.preventDefault();
    setError(null);
    if (nameCheck.blocking) {
      nameCheck.touch();
      return;
    }
    setPending(true);
    try {
      const result = await Meteor.callAsync(
        "parties.addParticipant",
        party._id,
        name,
        selectedUser?.userId,
      );
      const issuedName = selectedUser
        ? participantNameFromAccount(selectedUser, name)
        : cleanPersonName(name);
      setIssued({ name: issuedName, accessToken: result.accessToken });
      setName("");
      setSelectedUser(null);
      nameCheck.reset();
      setCopied("");
    } catch (caught) {
      const code = errorCode(caught);
      if (code === "name-required" || code === "name-taken") nameCheck.reject(code);
      else setError(caught);
    } finally {
      setPending(false);
    }
  }

  async function removePerson(person) {
    if (!window.confirm(t("party.removeConfirm", { name: person.name }))) return;
    setError(null);
    try {
      await Meteor.callAsync("parties.removeParticipant", party._id, person._id);
    } catch (caught) {
      setError(caught);
    }
  }

  async function resetDraw(person) {
    if (!window.confirm(t("party.resetConfirm", { name: person.name }))) return;
    setError(null);
    try {
      await Meteor.callAsync("parties.resetDraw", party._id, person._id);
    } catch (caught) {
      setError(caught);
    }
  }

  async function resetAllDraws() {
    if (!window.confirm(t("party.resetAllConfirm"))) return;
    setError(null);
    try {
      await Meteor.callAsync("parties.resetAllDraws", party._id);
    } catch (caught) {
      setError(caught);
    }
  }

  async function rotateCode(person) {
    if (!window.confirm(t("party.rotateConfirm", { name: person.name }))) return;
    setError(null);
    try {
      const result = await Meteor.callAsync("parties.rotateAccessCode", party._id, person._id);
      setIssued({ name: person.name, accessToken: result.accessToken });
      setCopied("");
    } catch (caught) {
      setError(caught);
    }
  }

  async function deleteParty() {
    if (!window.confirm(t("party.deleteConfirm"))) return;
    setError(null);
    try {
      await Meteor.callAsync("parties.delete", party._id);
      onDeleted();
    } catch (caught) {
      setError(caught);
    }
  }

  async function onCopy(target, value) {
    const ok = await copyText(value);
    if (!ok) return;
    setCopied(target);
    window.setTimeout(() => setCopied(""), 2000);
  }

  return (
    <div className="party-wrap stack">
      <Link className="text-button" to="/">
        {t("party.back")}
      </Link>
      <h1>{party.name}</h1>
      <section className="card form-card stack">
        <h2>{t("party.shareTitle")}</h2>
        <p className="hint">{t("party.shareHelp")}</p>
        <div className="inline-form">
          <input
            readOnly
            value={link}
            onFocus={(event) => event.target.select()}
            aria-label={t("party.shareTitle")}
          />
          <button className="button button-pine" type="button" onClick={() => onCopy("link", link)}>
            {copied === "link" ? t("party.copied") : t("party.copy")}
          </button>
        </div>
        <Link className="text-button" to={partyPath(party.shareToken)}>
          {t("party.openDraw")}
        </Link>
      </section>
      {issued ? (
        <section className="card form-card stack">
          <h2>{t("party.codeTitle", { name: issued.name })}</h2>
          <p className="hint">{t("party.codeHelp", { name: issued.name })}</p>
          <p className="code-box">{issued.accessToken}</p>
          <div className="inline-form">
            <button
              className="button button-pine"
              type="button"
              onClick={() => onCopy("code", issued.accessToken)}
            >
              {copied === "code" ? t("party.copied") : t("party.copyCode")}
            </button>
            <button className="button button-small" type="button" onClick={() => setIssued(null)}>
              {t("party.dismissCode")}
            </button>
          </div>
        </section>
      ) : null}
      <form className="card form-card stack" onSubmit={addPerson} noValidate>
        <h2 id={`${nameErrorId}-label`}>
          {t("party.addPerson")}
          <RequiredMark />
        </h2>
        <p className="hint">{t("party.accountHint")}</p>
        <div className="inline-form">
          <MemberNameField
            name={name}
            selectedUser={selectedUser}
            invalid={Boolean(nameCheck.shown)}
            describedBy={nameCheck.shown ? nameErrorId : undefined}
            labelledBy={`${nameErrorId}-label`}
            onBlur={nameCheck.touch}
            onNameChange={(value) => {
              setName(value);
              if (selectedUser && value !== selectedUser.label) setSelectedUser(null);
            }}
            onSelect={(account) => {
              const label = participantNameFromAccount(account, name);
              setSelectedUser(label ? { ...account, label } : null);
              if (label) setName(label);
            }}
          />
          <button className="button" type="submit" disabled={nameCheck.blocking || pending}>
            {t("party.add")}
          </button>
        </div>
        {nameCheck.shown ? (
          <p className="field-error" id={nameErrorId} role="alert">
            {t(`errors.${nameCheck.shown}`)}
          </p>
        ) : null}
      </form>
      {error ? (
        <p className="form-error" role="alert">
          {messageFor(error, t)}
        </p>
      ) : null}
      <section className="stack">
        <div className="section-head">
          <h2>{t("party.people")}</h2>
          {participants.some((person) => person.hasDrawn) ? (
            <button className="button button-small" type="button" onClick={resetAllDraws}>
              {t("party.resetAll")}
            </button>
          ) : null}
        </div>
        {participants.length === 0 ? <p className="hint">{t("party.nobody")}</p> : null}
        <ul className="person-list">
          {participants.map((person) => (
            <li className="person-row card" key={person._id}>
              <div className="person-main">
                <div>
                  <p className="person-name">{person.name}</p>
                  <p className="hint">{person.hasDrawn ? t("party.drawn") : t("party.waiting")}</p>
                </div>
                <div className="person-actions">
                  <button
                    className="button button-small"
                    type="button"
                    onClick={() => rotateCode(person)}
                  >
                    {t("party.newCode")}
                  </button>
                  {person.hasDrawn ? (
                    <button
                      className="button button-small"
                      type="button"
                      onClick={() => resetDraw(person)}
                    >
                      {t("party.reset")}
                    </button>
                  ) : (
                    <button
                      className="button button-small"
                      type="button"
                      onClick={() => removePerson(person)}
                    >
                      {t("party.remove")}
                    </button>
                  )}
                </div>
              </div>
              <ExclusionList
                partyId={party._id}
                person={person}
                participants={participants}
                onError={setError}
              />
            </li>
          ))}
        </ul>
      </section>
      <button className="button button-danger" type="button" onClick={deleteParty}>
        {t("party.deleteParty")}
      </button>
    </div>
  );
};

const ExclusionList = ({ partyId, person, participants, onError }) => {
  const { t } = useTranslation();
  const [pending, setPending] = useState(false);
  const [blockedName, setBlockedName] = useState("");
  const others = participants.filter((other) => other._id !== person._id);
  const excluded = new Set(person.excludedIds || []);
  const excludedNames = others
    .filter((other) => excluded.has(other._id))
    .map((other) => other.name);

  if (others.length === 0) return null;

  async function toggle(other) {
    if (pending || person.hasDrawn) return;
    setBlockedName("");
    const next = new Set(excluded);
    if (next.has(other._id)) next.delete(other._id);
    else next.add(other._id);
    setPending(true);
    try {
      await Meteor.callAsync("parties.setExclusions", partyId, person._id, [...next]);
    } catch (caught) {
      if (errorCode(caught) === "exclusions-impossible") setBlockedName(other.name);
      else onError(caught);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="exclusions-block">
      <fieldset className="exclusions" disabled={person.hasDrawn || pending}>
        <legend>{t("party.exclusionsTitle", { name: person.name })}</legend>
        <p className="hint">{t("party.exclusionsHelp", { name: person.name })}</p>
        {person.hasDrawn ? (
          <p className="hint">{t("party.exclusionsLocked", { name: person.name })}</p>
        ) : null}
        <ul className="exclusion-list">
          {others.map((other) => (
            <li key={other._id}>
              <label className="exclusion-option">
                <input
                  type="checkbox"
                  checked={excluded.has(other._id)}
                  onChange={() => toggle(other)}
                />
                <span>{other.name}</span>
              </label>
            </li>
          ))}
        </ul>
        <p className="hint">
          {excludedNames.length === 0
            ? t("party.exclusionsNone", { name: person.name })
            : t("party.exclusionsSummary", { names: excludedNames.join(", ") })}
        </p>
      </fieldset>
      {blockedName ? (
        <p className="field-error" role="alert">
          {t("party.exclusionsBlocked", { name: person.name, other: blockedName })}
        </p>
      ) : null}
    </div>
  );
};
