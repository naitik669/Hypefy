"use client";

import { useId, useState } from "react";
import { Check, Eye, EyeOff } from "lucide-react";
import "./flow.css";

type Common = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Shown only while the field is empty and in use: the label stands in for it before that. */
  placeholder?: string;
  /** What is wrong, in words. Turns the field red. */
  error?: string | null;
  /** A quiet line under the field when nothing is wrong. */
  note?: string | null;
  /** The value is good: a lime tick. */
  ok?: boolean;
};

type FieldProps = Common &
  Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "placeholder" | "id"> & {
    /** Typed in front of the value and not part of it, like the @ of a username. */
    prefix?: string;
  };

function Note({ id, error, note }: { id: string; error?: string | null; note?: string | null }) {
  if (error) return <p id={id} role="alert" className="flow-note">{error}</p>;
  if (note) return <p id={id} className="flow-note">{note}</p>;
  return null;
}

/** One text field. A password gets a button that shows it. */
export function Field({ label, value, onChange, placeholder, error, note, ok, prefix = "", type = "text", ...input }: FieldProps) {
  const id = useId();
  const [shown, setShown] = useState(false);
  const secret = type === "password";
  return (
    <div className={`flow-field ${error ? "flow-bad" : ""}`}>
      <div className="flow-box">
        <div className="flow-text">
          <input
            {...input}
            id={id}
            type={secret && shown ? "text" : type}
            // Never "": the label's place depends on :placeholder-shown.
            placeholder={placeholder || " "}
            value={value ? prefix + value : ""}
            onChange={(e) => onChange(e.target.value.startsWith(prefix) ? e.target.value.slice(prefix.length) : e.target.value)}
            aria-invalid={!!error}
            aria-describedby={error || note ? `${id}-note` : undefined}
          />
          <label htmlFor={id}>{label}</label>
        </div>
        {ok && !error && (
          <span className="flow-tick">
            <Check size={22} strokeWidth={3} aria-label="Looks good" />
          </span>
        )}
        {secret && (
          <button
            type="button"
            onClick={() => setShown((v) => !v)}
            aria-label={shown ? "Hide password" : "Show password"}
            aria-pressed={shown}
            className="flow-eye"
          >
            {shown ? <EyeOff size={20} /> : <Eye size={20} />}
          </button>
        )}
      </div>
      <Note id={`${id}-note`} error={error} note={note} />
    </div>
  );
}

/** A few lines of text, with how many characters are left. */
export function LongField({ label, value, onChange, placeholder, max }: Common & { max: number }) {
  const id = useId();
  return (
    <div className="flow-field flow-long">
      <div className="flow-box">
        <div className="flow-text">
          <textarea
            id={id}
            rows={2}
            maxLength={max}
            placeholder={placeholder || " "}
            value={value}
            onChange={(e) => onChange(e.target.value.slice(0, max))}
          />
          <label htmlFor={id}>{label}</label>
          <span className="flow-count">{max - value.length} left</span>
        </div>
      </div>
    </div>
  );
}

/** A short fixed list, using the device's own picker. */
export function SelectField({ label, value, onChange, options }: Pick<Common, "label" | "value" | "onChange"> & { options: { value: string; label: string }[] }) {
  const id = useId();
  return (
    <div className="flow-field">
      <div className="flow-box">
        <div className="flow-text">
          <select id={id} value={value} data-empty={value ? undefined : ""} onChange={(e) => onChange(e.target.value)}>
            <option value="" disabled />
            {options.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
          <label htmlFor={id}>{label}</label>
        </div>
      </div>
    </div>
  );
}
