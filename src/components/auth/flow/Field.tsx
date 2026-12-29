"use client";

import { useId, useState } from "react";
import { Check, Eye, EyeOff, X } from "lucide-react";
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
  /** The quiet line is a rule that has now been met: lime, with a tick. */
  met?: boolean;
};

type FieldProps = Common &
  Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "placeholder" | "id"> & {
    /** Typed in front of the value and not part of it, like the @ of a username. */
    prefix?: string;
  };

function Note({ id, error, note, met }: { id: string; error?: string | null; note?: string | null; met?: boolean }) {
  if (error) return <p id={id} role="alert" className="flow-note">{error}</p>;
  if (note) return <p id={id} className={`flow-note ${met ? "flow-met" : ""}`}>{met && <Check size={16} strokeWidth={3} aria-hidden />}{note}</p>;
  return null;
}

/** One text field. A password gets a button that shows it. */
export function Field({ label, value, onChange, placeholder, error, note, ok, met, prefix = "", type = "text", ...input }: FieldProps) {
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
        {error && value && !secret && (
          <span className="flow-cross">
            <X size={22} strokeWidth={3} aria-hidden />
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
      <Note id={`${id}-note`} error={error} note={note} met={met} />
    </div>
  );
}

/** A few lines of text, with how many characters are left. */
export function LongField({ label, value, onChange, placeholder, max, autoFocus }: Common & { max: number; autoFocus?: boolean }) {
  const id = useId();
  return (
    <div className="flow-field flow-long">
      <div className="flow-box">
        <div className="flow-text">
          <textarea
            id={id}
            rows={2}
            autoFocus={autoFocus}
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
