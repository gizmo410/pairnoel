import { Meteor } from "meteor/meteor";
import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";

function accountTitle(row) {
  return `${row.firstName || ""} ${row.lastName || ""}`.trim();
}

export const MemberNameField = ({
  name,
  selectedUser,
  invalid,
  describedBy,
  labelledBy,
  onBlur,
  onNameChange,
  onSelect,
}) => {
  const { t } = useTranslation();
  const listId = useId();
  const [suggestions, setSuggestions] = useState([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  useEffect(() => {
    const query = name.trim().replace(/\s+/g, " ");
    if (selectedUser || query.length < 2) {
      setSuggestions([]);
      setOpen(false);
      return undefined;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      Meteor.callAsync("users.search", query)
        .then((rows) => {
          if (cancelled) return;
          const list = Array.isArray(rows) ? rows : [];
          setSuggestions(list);
          setOpen(list.length > 0);
          setActive(0);
        })
        .catch(() => {
          if (cancelled) return;
          setSuggestions([]);
          setOpen(false);
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [name, selectedUser]);

  function choose(row) {
    onSelect(row);
    setOpen(false);
  }

  function onKeyDown(event) {
    if (!open || suggestions.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((index) => (index + 1) % suggestions.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => (index - 1 + suggestions.length) % suggestions.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      choose(suggestions[active]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
    }
  }

  return (
    <div className="name-suggest">
      <input
        className={invalid ? "input-invalid" : undefined}
        value={name}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        autoComplete="off"
        onChange={(event) => onNameChange(event.target.value)}
        onBlur={() => {
          setOpen(false);
          onBlur();
        }}
        onKeyDown={onKeyDown}
        placeholder={t("party.namePlaceholder")}
        aria-labelledby={labelledBy}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        maxLength={40}
        required
      />
      {open ? (
        <ul className="suggest-list" id={listId} role="listbox" aria-label={t("party.suggestions")}>
          {suggestions.map((row, index) => {
            const title = accountTitle(row);
            return (
              <li key={row.userId} role="presentation">
                <button
                  type="button"
                  className="suggest-option"
                  role="option"
                  id={`${listId}-${index}`}
                  aria-selected={index === active}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => choose(row)}
                >
                  <span>{title || row.email}</span>
                  {title && row.email ? <span className="suggest-email">{row.email}</span> : null}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
};
