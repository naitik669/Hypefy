import { PIN_LENGTH, padFor } from "@hypefy/core/chat-lock";

/**
 * What a press does to the PIN, and when it is sent: the web PinPad's rules
 * without React. The last digit sends a PIN of known length; one of unknown
 * length (`length` null, an older PIN) waits for Enter.
 */
export function pressDigit(pin: string, digit: string, length: number | null): { pin: string; send: boolean } {
  const { places } = padFor(length);
  const next = (pin + digit).slice(0, places);
  return { pin: next, send: next.length === places };
}

/** May Enter be pressed? Only on the pad that has one, from four digits up. */
export function canEnter(pin: string, length: number | null): boolean {
  return padFor(length).enter && pin.length >= PIN_LENGTH;
}

/**
 * Choosing a PIN: once, then again to be sure. `send` is the PIN to set,
 * once both match.
 */
export function chooseStep(first: string | null, entered: string): { first: string | null; error: string | null; send: string | null } {
  if (first === null) return { first: entered, error: null, send: null };
  if (entered !== first) return { first: null, error: "Those didn't match. Start again.", send: null };
  return { first, error: null, send: entered };
}
