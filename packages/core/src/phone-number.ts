import { RESEND_SECONDS } from "./signup-flow";

/**
 * The phone number on an account: reading what was typed, and the four
 * things a client asks the site for. Shared by both clients, driven by
 * tests/phone-number.test.ts. The rules that count are the server's
 * (src/lib/phone-number-server.ts).
 */

export const PHONE_PATH = "/api/account/phone";

/** Where codes can go. Countries open one at a time, India first. */
export const PHONE_PREFIX = "+91 ";
export const PHONE_PROBLEM = "Enter a 10-digit Indian mobile number.";

/** What was typed, as "+919876543210", or null when it is not an Indian mobile number. */
export function readPhone(typed: string): string | null {
  const text = typed.replace(/[\s().-]/g, "");
  const found = /^(?:\+91|0091|91|0)?([6-9]\d{9})$/.exec(text);
  return found ? `+91${found[1]}` : null;
}

/** "+91 98765 43210" */
export function showPhone(phone: string): string {
  const found = /^\+91(\d{5})(\d{5})$/.exec(phone);
  return found ? `+91 ${found[1]} ${found[2]}` : phone;
}

/** "+91 ••••• •••10": enough to know your own, no use to anyone reading over a shoulder. */
export function maskPhone(phone: string): string {
  const digits = showPhone(phone);
  const from = digits.indexOf(" ") + 1;
  return digits.slice(0, from) + digits.slice(from, -2).replace(/\d/g, "•") + digits.slice(-2);
}

/** Where the site is, and the token a phone sends in place of a cookie. */
export type PhoneCaller = {
  site: string;
  token?: string | null;
  transport: (
    url: string,
    init: { method: string; headers: Record<string, string>; body?: string },
  ) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
};

const OFFLINE = "Couldn't reach Hypefy. Check your connection and try again.";
const FAILED = "Something went wrong. Try again.";

/** The route's machine words, as sentences. Anything else it says is one already. */
function problem(status: number, body: Record<string, unknown>): string {
  if (status === 401) return "You've been signed out. Sign in again, then try again.";
  if (body.error === "mfa_required" || body.error === "confirm_required") return "Confirm it's you, then try again.";
  return typeof body.error === "string" && body.error ? body.error : FAILED;
}

type Answer = { ok: true; body: Record<string, unknown> } | { ok: false; error: string };

async function ask(who: PhoneCaller, method: string, sent?: Record<string, string>): Promise<Answer> {
  const headers: Record<string, string> = {};
  if (sent) headers["Content-Type"] = "application/json";
  if (who.token) headers.Authorization = `Bearer ${who.token}`;
  try {
    const res = await who.transport(`${who.site}${PHONE_PATH}`, { method, headers, body: sent && JSON.stringify(sent) });
    const got = await res.json().catch(() => null);
    const body = got && typeof got === "object" ? (got as Record<string, unknown>) : {};
    return res.ok ? { ok: true, body } : { ok: false, error: problem(res.status, body) };
  } catch {
    return { ok: false, error: OFFLINE };
  }
}

/**
 * "off" is a feature that is not open to this account, and draws nothing;
 * so does a number that could not be read, rather than "you have none".
 */
export type PhoneState = { stage: "off" } | { stage: "none" } | { stage: "on"; masked: string };

export async function loadPhone(who: PhoneCaller): Promise<PhoneState> {
  const got = await ask(who, "GET");
  if (!got.ok || got.body.available !== true) return { stage: "off" };
  return typeof got.body.phone === "string" ? { stage: "on", masked: got.body.phone } : { stage: "none" };
}

export type PhoneSent = { ok: true; phone: string; wait: number } | { ok: false; error: string };

export async function sendPhoneCode(who: PhoneCaller, typed: string): Promise<PhoneSent> {
  const phone = readPhone(typed);
  if (!phone) return { ok: false, error: PHONE_PROBLEM };
  const got = await ask(who, "POST", { phone });
  return got.ok ? { ok: true, phone, wait: RESEND_SECONDS } : got;
}

export type PhoneChecked = { ok: true; masked: string } | { ok: false; error: string };

export async function checkPhoneCode(who: PhoneCaller, phone: string, code: string): Promise<PhoneChecked> {
  const got = await ask(who, "PUT", { phone, code });
  return got.ok ? { ok: true, masked: maskPhone(phone) } : got;
}

/** The message to show, or null when it is gone. */
export async function removePhone(who: PhoneCaller): Promise<string | null> {
  const got = await ask(who, "DELETE");
  return got.ok ? null : got.error;
}
