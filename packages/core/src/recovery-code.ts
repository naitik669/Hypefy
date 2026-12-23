/**
 * A two-factor recovery code as the database stores it: ten lower-case hex
 * characters, five and five around a hyphen.
 *
 * Whether someone typed the hyphen should not decide whether they get back
 * into their account, and the database compares exactly what it is sent, so
 * the shape is put back here. Anything that is not ten hex characters goes on
 * as typed, for the database to refuse.
 */
export function tidyRecoveryCode(typed: string): string {
  const bare = typed.toLowerCase().replace(/[^a-z0-9]/g, "");
  return /^[0-9a-f]{10}$/.test(bare) ? `${bare.slice(0, 5)}-${bare.slice(5)}` : typed.trim();
}
