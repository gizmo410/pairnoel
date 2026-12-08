import { Meteor } from "meteor/meteor";
import { useFind, useSubscribe, useTracker } from "meteor/react-meteor-data";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { Participants } from "/imports/api/participants";
import { Parties } from "/imports/api/parties";
import { filterByBudget } from "/imports/api/wishlist";
import { readAccess, readLast, writeAccess, writeLast } from "./claimStorage";
import { copyText } from "./copyText";
import { DrawCelebration } from "./DrawCelebration";
import { errorCode, messageFor } from "./errors";
import { Field, useShownIssue } from "./Field";
import { accessCodeIssue, parsePriceText, personNameIssue, priceIssue } from "./formIssues";
import { formatPrice } from "./priceFormat";

export const JoinPage = () => {
  const { t } = useTranslation();
  const { shareToken } = useParams();
  const userId = useTracker(() => Meteor.userId());
  const isLoading = useSubscribe("party.byToken", shareToken);
  const joinedLoading = useSubscribe(userId ? "parties.joined" : undefined);
  const parties = useFind(() => Parties.find({ shareToken }), [shareToken]);
  const party = parties?.[0];
  const participantCursor = useFind(
    () =>
      party ? Participants.find({ partyId: party._id }, { sort: { createdAt: 1, name: 1 } }) : null,
    [party?._id],
  );
  const participants = participantCursor || [];
  const loading = isLoading();

  useEffect(() => {
    if (!party?.name) return undefined;
    const previous = document.title;
    document.title = `${party.name} · ${t("app.title")}`;
    return () => {
      document.title = previous;
    };
  }, [party?.name, t]);

  if (loading) return <p className="status">{t("join.loading")}</p>;
  if (!party) {
    return (
      <section className="card empty-card">
        <p>{t("join.notFound")}</p>
      </section>
    );
  }

  return (
    <DrawRoom
      membershipReady={!userId || !joinedLoading()}
      party={party}
      participants={participants}
      shareToken={shareToken}
      userId={userId}
    />
  );
};

const DrawRoom = ({ membershipReady, party, participants, shareToken, userId }) => {
  const { t } = useTranslation();
  const [selectedId, setSelectedId] = useState(null);
  const [gifteeName, setGifteeName] = useState(null);
  const [accessToken, setAccessToken] = useState("");
  const [unlocked, setUnlocked] = useState(false);
  const [freshCode, setFreshCode] = useState("");
  const [codeInput, setCodeInput] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState(null);
  const [pending, setPending] = useState(false);
  const nameCheck = useShownIssue(name, personNameIssue(name));
  const codeCheck = useShownIssue(codeInput, accessCodeIssue(codeInput));
  const rejectCode = useRef(codeCheck.reject);
  rejectCode.current = codeCheck.reject;
  const [copied, setCopied] = useState(false);
  const [celebration, setCelebration] = useState(null);
  const autoSelected = useRef(false);
  const previousSelection = useRef({ id: null, drawn: false });
  const [drawReset, setDrawReset] = useState(false);
  const panelRef = useRef(null);
  const selected = participants.find((person) => person._id === selectedId) || null;
  const selectedIdNow = selected?._id ?? null;
  const selectedDrawn = Boolean(selected?.hasDrawn);
  const previous = previousSelection.current;
  if (previous.id !== selectedIdNow || previous.drawn !== selectedDrawn) {
    previousSelection.current = { id: selectedIdNow, drawn: selectedDrawn };
    if (previous.id === selectedIdNow && previous.drawn && !selectedDrawn) {
      setGifteeName(null);
      setCelebration(null);
      setDrawReset(true);
    } else if (previous.id !== selectedIdNow) {
      setDrawReset(false);
    }
  }

  const verify = useCallback(
    async (participantId, token) => {
      setPending(true);
      setError(null);
      try {
        const result = await Meteor.callAsync(
          "participants.unlock",
          shareToken,
          participantId,
          token,
        );
        writeAccess(participantId, token);
        writeLast(shareToken, participantId);
        setAccessToken(token);
        setUnlocked(true);
        if (!result.hasDrawn) return;
        const revealed = await Meteor.callAsync(
          "participants.reveal",
          shareToken,
          participantId,
          token,
        );
        setGifteeName(revealed.gifteeName);
      } catch (caught) {
        setUnlocked(false);
        setAccessToken("");
        setGifteeName(null);
        setCelebration(null);
        if (errorCode(caught) === "invalid-token") rejectCode.current("invalid-token");
        else setError(caught);
      } finally {
        setPending(false);
      }
    },
    [shareToken],
  );

  useEffect(() => {
    if (autoSelected.current || participants.length === 0) return;
    if (userId && !membershipReady) return;
    const mine = userId ? participants.find((person) => person.userId === userId) : null;
    if (mine) {
      autoSelected.current = true;
      setSelectedId(mine._id);
      setAccessToken("");
      setUnlocked(true);
      if (!mine.hasDrawn) return;
      setPending(true);
      setError(null);
      Meteor.callAsync("participants.reveal", shareToken, mine._id, "")
        .then((revealed) => setGifteeName(revealed.gifteeName))
        .catch((caught) => {
          setUnlocked(false);
          setError(caught);
        })
        .finally(() => setPending(false));
      return;
    }
    autoSelected.current = true;
    const last = readLast(shareToken);
    if (!last || !participants.some((person) => person._id === last)) return;
    const stored = readAccess(last);
    setSelectedId(last);
    if (!stored) return;
    setAccessToken(stored);
    verify(last, stored);
  }, [membershipReady, participants, shareToken, userId, verify]);

  function choose(person) {
    autoSelected.current = true;
    setSelectedId(person._id);
    setError(null);
    setCodeInput("");
    codeCheck.clearRejection();
    setCopied(false);
    setGifteeName(null);
    setCelebration(null);
    setFreshCode("");
    setUnlocked(false);
    setDrawReset(false);
    const stored = readAccess(person._id);
    setAccessToken(stored);
    if (stored) verify(person._id, stored);
  }

  function clearSelection() {
    setSelectedId(null);
    setGifteeName(null);
    setCelebration(null);
    setAccessToken("");
    setUnlocked(false);
    setFreshCode("");
    setDrawReset(false);
    setError(null);
  }

  async function addSelf(event) {
    event.preventDefault();
    setError(null);
    if (nameCheck.blocking) {
      nameCheck.touch();
      return;
    }
    setPending(true);
    try {
      const result = await Meteor.callAsync("participants.join", shareToken, name);
      writeAccess(result.participantId, result.accessToken);
      writeLast(shareToken, result.participantId);
      setName("");
      nameCheck.reset();
      setSelectedId(result.participantId);
      setGifteeName(null);
      setCelebration(null);
      setAccessToken(result.accessToken);
      setUnlocked(true);
      setFreshCode(result.accessToken);
    } catch (caught) {
      const code = errorCode(caught);
      if (code === "name-required" || code === "name-taken") nameCheck.reject(code);
      else setError(caught);
    } finally {
      setPending(false);
    }
  }

  async function unlock(event) {
    event.preventDefault();
    if (!selected) return;
    if (codeCheck.blocking) {
      codeCheck.touch();
      return;
    }
    await verify(selected._id, codeInput.trim());
  }

  async function draw() {
    const member = Boolean(userId && selected?.userId === userId);
    if (!selected || (!accessToken && !member)) return;
    setError(null);
    setPending(true);
    try {
      const result = await Meteor.callAsync(
        "participants.draw",
        shareToken,
        selected._id,
        accessToken,
      );
      setGifteeName(result.gifteeName);
      setDrawReset(false);
      setCelebration(result.gifteeName);
    } catch (caught) {
      setError(caught);
    } finally {
      setPending(false);
    }
  }

  async function onCopy() {
    if (!freshCode) return;
    const ok = await copyText(freshCode);
    if (!ok) return;
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="join-wrap stack">
      <p className="eyebrow">{t("app.tagline")}</p>
      <h1>{party.name}</h1>
      <p className="lede">{t("join.intro")}</p>
      <p className="hint">{t("join.pickPrompt")}</p>
      <ul className="name-list">
        {participants.map((person) => (
          <li key={person._id}>
            <button
              type="button"
              className="name-button"
              aria-pressed={person._id === selectedId}
              onClick={() => choose(person)}
            >
              <span>{person.name}</span>
              <span className={person.hasDrawn ? "badge badge-drawn" : "badge"}>
                {person.hasDrawn ? t("join.drawnBadge") : t("join.waitingBadge")}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {freshCode ? (
        <section className="card form-card code-block">
          <p className="code-title">{t("join.codeTitle")}</p>
          <p className="code-box">{freshCode}</p>
          <p>{t("join.codeHelp")}</p>
          <button className="button button-small" type="button" onClick={onCopy}>
            {copied ? t("party.copied") : t("join.copyCode")}
          </button>
        </section>
      ) : null}
      {selected ? (
        <section ref={panelRef} className="card draw-panel stack" tabIndex={-1}>
          <h2>{t("join.youAre", { name: selected.name })}</h2>
          {userId && selected.userId === userId ? (
            <p className="hint">{t("join.savedOnHome")}</p>
          ) : null}
          {drawReset && !gifteeName ? <p className="hint">{t("join.drawReset")}</p> : null}
          {gifteeName ? (
            <div className="result-card reveal" role="status">
              <p className="result-kicker">{t("join.resultTitle")}</p>
              <p>{t("join.resultText")}</p>
              <p className="giftee">{gifteeName}</p>
              <p>{t("join.keepSecret")}</p>
            </div>
          ) : null}
          {gifteeName ? (
            <GifteeWishlist
              gifteeName={gifteeName}
              shareToken={shareToken}
              participantId={selected._id}
              accessToken={accessToken}
            />
          ) : null}
          {!gifteeName && ((pending && !unlocked) || (unlocked && selected.hasDrawn)) ? (
            <p className="status">{t("common.loading")}</p>
          ) : null}
          {!gifteeName && !pending && !unlocked ? (
            <form className="stack" onSubmit={unlock} noValidate>
              <p>
                {selected.hasDrawn
                  ? t("join.alreadyDrawn", { name: selected.name })
                  : t("join.needCode")}
              </p>
              <Field label={t("join.enterCode")} required issue={codeCheck.shown}>
                {({ invalid, describedBy }) => (
                  <input
                    value={codeInput}
                    onChange={(event) => setCodeInput(event.target.value)}
                    onBlur={codeCheck.touch}
                    autoComplete="off"
                    autoCapitalize="characters"
                    autoCorrect="off"
                    spellCheck={false}
                    required
                    aria-invalid={invalid || undefined}
                    aria-describedby={describedBy}
                  />
                )}
              </Field>
              <button
                className="button button-pine"
                type="submit"
                disabled={codeCheck.blocking || pending}
              >
                {pending
                  ? t("common.loading")
                  : selected.hasDrawn
                    ? t("join.showResult")
                    : t("join.continue")}
              </button>
            </form>
          ) : null}
          {!gifteeName && unlocked && !selected.hasDrawn ? (
            <button className="button button-draw" type="button" onClick={draw} disabled={pending}>
              {pending ? t("join.drawing") : t("join.draw")}
            </button>
          ) : null}
          <button type="button" className="text-button" onClick={clearSelection}>
            {t("join.change")}
          </button>
        </section>
      ) : selectedId ? (
        <p className="status">{t("common.loading")}</p>
      ) : (
        <form className="card form-card stack" onSubmit={addSelf} noValidate>
          <h2>{t("join.addSelf")}</h2>
          <Field label={t("join.yourName")} required issue={nameCheck.shown}>
            {({ invalid, describedBy }) => (
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                onBlur={nameCheck.touch}
                maxLength={40}
                autoComplete="name"
                required
                aria-invalid={invalid || undefined}
                aria-describedby={describedBy}
              />
            )}
          </Field>
          <button
            className="button button-pine"
            type="submit"
            disabled={nameCheck.blocking || pending}
          >
            {pending ? t("home.working") : t("join.join")}
          </button>
        </form>
      )}
      {celebration ? (
        <DrawCelebration
          name={celebration}
          onClose={() => setCelebration(null)}
          returnFocusRef={panelRef}
        />
      ) : null}
      {error ? (
        <p className="form-error" role="alert">
          {messageFor(error, t)}
        </p>
      ) : null}
    </div>
  );
};

const GifteeWishlist = ({ gifteeName, shareToken, participantId, accessToken }) => {
  const { t, i18n } = useTranslation();
  const [items, setItems] = useState([]);
  const [hasAccount, setHasAccount] = useState(null);
  const [budget, setBudget] = useState("");
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const savedBudget = useRef(null);
  const budgetCheck = useShownIssue(budget, priceIssue(budget));
  const rejectBudget = useRef(budgetCheck.reject);
  rejectBudget.current = budgetCheck.reject;
  const parsed = parsePriceText(budget);
  const visible = filterByBudget(items, parsed === undefined ? savedBudget.current : parsed);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setReady(false);
    Meteor.callAsync("wishlists.ofGiftee", shareToken, participantId, accessToken)
      .then((result) => {
        if (cancelled) return;
        const amount = result.budget ?? null;
        savedBudget.current = amount;
        setHasAccount(result.hasAccount);
        setItems(result.items || []);
        setBudget(amount === null || amount === undefined ? "" : String(amount));
        setReady(true);
      })
      .catch((caught) => {
        if (!cancelled) setError(caught);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [accessToken, participantId, shareToken]);

  useEffect(() => {
    if (!ready) return undefined;
    if (parsed === undefined || parsed === savedBudget.current) return undefined;
    const submitted = budget;
    const handle = window.setTimeout(() => {
      Meteor.callAsync("wishlists.setBudget", shareToken, participantId, accessToken, parsed)
        .then((stored) => {
          savedBudget.current = stored;
        })
        .catch((caught) => {
          if (errorCode(caught) === "invalid-price") {
            rejectBudget.current("invalid-price", submitted);
          } else setError(caught);
        });
    }, 400);
    return () => window.clearTimeout(handle);
  }, [accessToken, budget, parsed, participantId, ready, shareToken]);

  if (loading) return <p className="status">{t("common.loading")}</p>;
  if (!hasAccount) return <p className="hint">{t("join.noWishlist", { name: gifteeName })}</p>;

  return (
    <section className="stack">
      <h3>{t("join.wishlistTitle")}</h3>
      <Field label={t("join.budget")} issue={budgetCheck.shown}>
        {({ invalid, describedBy }) => (
          <input
            type="text"
            inputMode="decimal"
            value={budget}
            onChange={(event) => setBudget(event.target.value)}
            onBlur={budgetCheck.touch}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
          />
        )}
      </Field>
      <p className="hint">{t("join.budgetHint")}</p>
      {error ? (
        <p className="form-error" role="alert">
          {messageFor(error, t)}
        </p>
      ) : null}
      {visible.length === 0 ? <p className="hint">{t("join.noMatches")}</p> : null}
      {visible.length > 0 ? (
        <ul className="wishlist-list">
          {visible.map((item) => (
            <li key={item._id} className="card wishlist-item">
              <strong>{item.title}</strong>
              {item.description ? <p>{item.description}</p> : null}
              {item.url ? (
                <a href={item.url} target="_blank" rel="noreferrer">
                  {t("join.openLink")}
                </a>
              ) : null}
              {item.price !== null && item.price !== undefined ? (
                <p className="hint">{formatPrice(i18n.language, item.price)}</p>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
};
