/**
 * A typed address as the web stores it: "example.com" becomes
 * "https://example.com/", anything already carrying a scheme is kept, and
 * the scheme and host are lower-cased with a "/" for a bare host — what
 * the web's `new URL(candidate).toString()` hands the insert.
 *
 * Written out rather than calling URL because React Native's URL is a
 * partial polyfill: on Hermes its getters are not all implemented, so the
 * web's `parsed.protocol` check cannot be relied on there. The tests hold
 * this to Node's URL for the addresses people type.
 */
export function normaliseLink(raw: string): string | null {
  const trimmed = raw.trim();
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const m = /^(https?):\/\/([^\s/?#@]+)([/?#][^\s]*)?$/i.exec(candidate);
  if (!m) return null;
  const scheme = m[1].toLowerCase();
  let host = m[2].toLowerCase();
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.?(:\d{1,5})?$/.test(host)) return null;
  // URL drops the scheme's own port.
  if ((scheme === "https" && host.endsWith(":443")) || (scheme === "http" && host.endsWith(":80"))) {
    host = host.replace(/:\d+$/, "");
  }
  const rest = m[3] ?? "/";
  return `${scheme}://${host}${rest.startsWith("/") ? rest : `/${rest}`}`;
}
