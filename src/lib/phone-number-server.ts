import { createHmac, randomInt } from "node:crypto";
import { maskPhone, PHONE_PROBLEM, readPhone } from "@hypefy/core/phone-number";
import { CODE_LENGTH, RESEND_SECONDS } from "@hypefy/core/signup-flow";

/**
 * /api/account/phone, without the server around it so a test can drive it.
 *
 * A number will be able to reset a password, so putting one on an account is
 * worth as much as the password: it takes a session that has given its second
 * step AND confirmed who it is in the last ten minutes. The dialog that asks
 * is only the client's; this is the check.
 *
 * Each code costs money and lands on somebody's phone, so sends are counted
 * per account, per number, per address and in all.
 */

/** Longer than the five minutes a client lets one "Confirm it's you" cover. */
export const CONFIRMED_WITHIN_SECONDS = 600;

export const SEND_LIMITS = {
  /** Just under what the button counts down, so an honest second press is never refused. */
  gap: { limit: 1, seconds: RESEND_SECONDS - 5 },
  account: { limit: 5, seconds: 3600 },
  number: { limit: 5, seconds: 3600 },
  address: { limit: 20, seconds: 3600 },
  everyone: { limit: 500, seconds: 86_400 },
} as const;
export type SendLimit = keyof typeof SEND_LIMITS;

/**
 * Who has it: nobody unless PHONE_NUMBERS says "everyone" or lists the
 * account's id, and nobody while a code could not be sent.
 */
export function phoneOpenTo(userId: string, env: Record<string, string | undefined>): boolean {
  if (!env.WHATSAPP_TOKEN || !env.WHATSAPP_PHONE_ID || !env.WHATSAPP_TEMPLATE || !env.SUPABASE_SERVICE_ROLE_KEY) return false;
  const who = (env.PHONE_NUMBERS ?? "").split(",").map((s) => s.trim());
  return who.includes("everyone") || who.includes(userId);
}

export const newCode = () => String(randomInt(10 ** CODE_LENGTH)).padStart(CODE_LENGTH, "0");

/**
 * Six digits, or a phone number, can be guessed back out of a plain hash in
 * seconds. Keyed with a secret the database does not hold, they can't.
 */
export function keyed(secret: string, ...parts: string[]): string {
  return createHmac("sha256", secret).update(["phone", ...parts].join("\n")).digest("hex");
}

export type Finish = "ok" | "wrong" | "expired" | "spent" | "full";

export type PhoneDeps = {
  secret: string;
  /** Rejects when it could not be asked. */
  confirmedRecently(): Promise<boolean>;
  /** `subject` is what is counted, except for "address", which is the caller's own. */
  allowed(limit: SendLimit, subject: string): Promise<boolean>;
  makeCode(): string;
  /** These three reject when the database refuses. */
  keepCode(hash: string): Promise<void>;
  finish(phone: string, hash: string): Promise<Finish>;
  remove(): Promise<void>;
  /** Whether WhatsApp took the message. */
  send(phone: string, code: string): Promise<boolean>;
};

export type PhoneAnswer = { status: number; body: Record<string, unknown> };

const no = (status: number, error: string): PhoneAnswer => ({ status, body: { error } });
const field = (input: unknown, name: string): string => {
  const value = input && typeof input === "object" ? (input as Record<string, unknown>)[name] : null;
  return typeof value === "string" ? value : "";
};

export async function sendCode(userId: string, input: unknown, deps: PhoneDeps): Promise<PhoneAnswer> {
  const phone = readPhone(field(input, "phone"));
  if (!phone) return no(400, PHONE_PROBLEM);
  if (!(await deps.confirmedRecently())) return no(403, "confirm_required");

  if (!(await deps.allowed("gap", userId))) return no(429, "Wait a moment before asking for another code.");
  const counted: [SendLimit, string][] = [
    ["address", ""],
    ["account", userId],
    // The limiter keeps an unkeyed hash of what it is given.
    ["number", keyed(deps.secret, phone)],
  ];
  for (const [limit, subject] of counted) {
    if (!(await deps.allowed(limit, subject))) return no(429, "Too many codes. Try again in an hour.");
  }
  if (!(await deps.allowed("everyone", "all"))) return no(503, "Codes aren't going out right now. Try again tomorrow.");

  const code = deps.makeCode();
  // Kept before it is sent, so a code can never arrive ahead of its record.
  await deps.keepCode(keyed(deps.secret, userId, phone, code));
  if (!(await deps.send(phone, code))) return no(502, "Couldn't send the code. Try again in a minute.");
  return { status: 200, body: { ok: true } };
}

const REFUSED: Record<Exclude<Finish, "ok">, PhoneAnswer> = {
  wrong: no(400, "That code didn't match."),
  expired: no(400, "That code has run out. Send a new one."),
  spent: no(400, "Too many wrong tries. Send a new code."),
  full: no(409, "This number is already on five accounts, which is the most it can hold."),
};

export async function checkCode(userId: string, input: unknown, deps: PhoneDeps): Promise<PhoneAnswer> {
  const phone = readPhone(field(input, "phone"));
  const code = field(input, "code").replace(/\D/g, "");
  if (!phone) return no(400, PHONE_PROBLEM);
  if (code.length !== CODE_LENGTH) return no(400, "Enter the 6-digit code.");
  const result = await deps.finish(phone, keyed(deps.secret, userId, phone, code));
  return result === "ok" ? { status: 200, body: { phone: maskPhone(phone) } } : REFUSED[result];
}

export async function removeNumber(deps: PhoneDeps): Promise<PhoneAnswer> {
  if (!(await deps.confirmedRecently())) return no(403, "confirm_required");
  await deps.remove();
  return { status: 200, body: { ok: true } };
}
