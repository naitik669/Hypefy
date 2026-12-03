/**
 * The drawn part of an on/off switch: lime with the knob right when on.
 *
 * The same look as SettingToggle, for rows that are their own button and
 * carry role="switch" themselves (comments on a new post or Shot). Purely
 * visual, so it is hidden from screen readers; the row says on or off.
 */
export function SwitchTrack({ on, small = false }: { on: boolean; small?: boolean }) {
  return (
    <span
      aria-hidden
      className={`relative shrink-0 rounded-full transition-colors ${small ? "h-5 w-9" : "h-6 w-11"} ${
        on ? "bg-accent" : "bg-surface ring-1 ring-border"
      }`}
    >
      <span
        className={`absolute top-0.5 rounded-full bg-white shadow transition-all ${small ? "h-4 w-4" : "h-5 w-5"} ${
          on ? (small ? "left-[18px]" : "left-[22px]") : "left-0.5"
        }`}
      />
    </span>
  );
}
