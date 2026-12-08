import { Meteor } from "meteor/meteor";
import { useFind, useSubscribe, useTracker } from "meteor/react-meteor-data";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { WishlistItems } from "/imports/api/wishlists";
import { errorCode, messageFor } from "./errors";
import { Field, useShownIssue } from "./Field";
import {
  priceIssue,
  wishlistDescriptionIssue,
  wishlistFields,
  wishlistTitleIssue,
  wishlistUrlIssue,
} from "./formIssues";
import { formatPrice } from "./priceFormat";

const emptyForm = {
  title: "",
  description: "",
  url: "",
  price: "",
};

export const WishlistPage = () => {
  const { t } = useTranslation();
  const userId = useTracker(() => Meteor.userId());
  const loggingIn = useTracker(() => Meteor.loggingIn());
  const isLoading = useSubscribe(userId ? "wishlists.mine" : undefined);
  const items = useFind(
    () => (userId ? WishlistItems.find({ userId }, { sort: { createdAt: 1 } }) : null),
    [userId],
  );

  useEffect(() => {
    const previous = document.title;
    document.title = `${t("wishlist.title")} · ${t("app.title")}`;
    return () => {
      document.title = previous;
    };
  }, [t]);

  if (loggingIn || (userId && isLoading())) {
    return <p className="status">{t("common.loading")}</p>;
  }
  if (!userId) {
    return (
      <section className="card empty-card">
        <p>{t("wishlist.needLogin")}</p>
        <Link className="button" to="/">
          {t("wishlist.loginLink")}
        </Link>
      </section>
    );
  }

  return <WishlistEditor items={items || []} />;
};

const WishlistEditor = ({ items }) => {
  const { t, i18n } = useTranslation();
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [error, setError] = useState(null);
  const [pending, setPending] = useState(false);
  const titleCheck = useShownIssue(form.title, wishlistTitleIssue(form.title));
  const descriptionCheck = useShownIssue(
    form.description,
    wishlistDescriptionIssue(form.description),
  );
  const urlCheck = useShownIssue(form.url, wishlistUrlIssue(form.url));
  const priceCheck = useShownIssue(form.price, priceIssue(form.price));
  const formBlocking =
    titleCheck.blocking || descriptionCheck.blocking || urlCheck.blocking || priceCheck.blocking;

  function setField(key, value) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function resetChecks() {
    titleCheck.reset();
    descriptionCheck.reset();
    urlCheck.reset();
    priceCheck.reset();
  }

  function resetForm() {
    setForm(emptyForm);
    setEditingId(null);
    setError(null);
    resetChecks();
  }

  async function onSubmit(event) {
    event.preventDefault();
    setError(null);
    if (formBlocking) {
      titleCheck.touch();
      descriptionCheck.touch();
      urlCheck.touch();
      priceCheck.touch();
      return;
    }
    const fields = wishlistFields(form);
    setPending(true);
    try {
      const args = [fields.title, fields.description, fields.url, fields.price];
      if (editingId) {
        await Meteor.callAsync("wishlists.update", editingId, ...args);
      } else {
        await Meteor.callAsync("wishlists.add", ...args);
      }
      resetForm();
    } catch (caught) {
      const code = errorCode(caught);
      if (code === "title-required") titleCheck.reject(code);
      else if (code === "invalid-description") descriptionCheck.reject(code);
      else if (code === "invalid-url") urlCheck.reject(code);
      else if (code === "invalid-price") priceCheck.reject(code);
      else setError(caught);
    } finally {
      setPending(false);
    }
  }

  async function remove(item) {
    if (!window.confirm(t("wishlist.removeConfirm", { title: item.title }))) return;
    setError(null);
    setPending(true);
    try {
      await Meteor.callAsync("wishlists.remove", item._id);
      if (editingId === item._id) resetForm();
    } catch (caught) {
      setError(caught);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="join-wrap stack">
      <p className="eyebrow">{t("app.tagline")}</p>
      <h1>{editingId ? t("wishlist.editTitle") : t("wishlist.title")}</h1>
      <p className="lede">{t("wishlist.intro")}</p>
      <form className="card form-card stack" onSubmit={onSubmit} noValidate>
        <Field label={t("wishlist.itemTitle")} required issue={titleCheck.shown}>
          {({ invalid, describedBy }) => (
            <input
              value={form.title}
              onChange={(event) => setField("title", event.target.value)}
              onBlur={titleCheck.touch}
              maxLength={80}
              required
              aria-invalid={invalid || undefined}
              aria-describedby={describedBy}
            />
          )}
        </Field>
        <Field label={t("wishlist.description")} issue={descriptionCheck.shown}>
          {({ invalid, describedBy }) => (
            <textarea
              value={form.description}
              onChange={(event) => setField("description", event.target.value)}
              onBlur={descriptionCheck.touch}
              maxLength={500}
              aria-invalid={invalid || undefined}
              aria-describedby={describedBy}
            />
          )}
        </Field>
        <Field label={t("wishlist.url")} issue={urlCheck.shown}>
          {({ invalid, describedBy }) => (
            <input
              type="url"
              inputMode="url"
              value={form.url}
              onChange={(event) => setField("url", event.target.value)}
              onBlur={urlCheck.touch}
              maxLength={500}
              placeholder="https://"
              aria-invalid={invalid || undefined}
              aria-describedby={describedBy}
            />
          )}
        </Field>
        <Field label={t("wishlist.price")} issue={priceCheck.shown}>
          {({ invalid, describedBy }) => (
            <input
              type="number"
              inputMode="decimal"
              min="0"
              max="1000000"
              step="0.01"
              value={form.price}
              onChange={(event) => setField("price", event.target.value)}
              onBlur={priceCheck.touch}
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
        <button className="button" type="submit" disabled={formBlocking || pending}>
          {pending ? t("wishlist.saving") : editingId ? t("wishlist.save") : t("wishlist.add")}
        </button>
        {editingId ? (
          <button className="text-button" type="button" onClick={resetForm}>
            {t("wishlist.cancel")}
          </button>
        ) : null}
      </form>
      {items.length === 0 ? <p className="hint">{t("wishlist.empty")}</p> : null}
      {items.length > 0 ? (
        <ul className="wishlist-list">
          {items.map((item) => (
            <li key={item._id} className="card wishlist-item">
              <strong>{item.title}</strong>
              {item.description ? <p>{item.description}</p> : null}
              {item.url ? (
                <a href={item.url} target="_blank" rel="noreferrer">
                  {item.url}
                </a>
              ) : null}
              {item.price !== null && item.price !== undefined ? (
                <p className="hint">{formatPrice(i18n.language, item.price)}</p>
              ) : null}
              <div className="wishlist-actions">
                <button
                  type="button"
                  className="text-button"
                  onClick={() => {
                    setEditingId(item._id);
                    setForm({
                      title: item.title,
                      description: item.description || "",
                      url: item.url || "",
                      price:
                        item.price === null || item.price === undefined ? "" : String(item.price),
                    });
                    setError(null);
                    resetChecks();
                  }}
                >
                  {t("wishlist.edit")}
                </button>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => {
                    void remove(item);
                  }}
                  disabled={pending}
                >
                  {t("wishlist.remove")}
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
};
