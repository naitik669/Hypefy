import { readAudience, type ShowAudience } from "@hypefy/core/show-audience";

/**
 * A Shot's audience for its row, or nothing when it is the column default.
 *
 * Everyone is what `shots.audience` defaults to, so leaving it out stores
 * exactly the same row. It is left out on purpose: until 0230 is applied,
 * `authenticated` holds no INSERT grant on that column (0150 moved shots to
 * a column list and 0210 never added it), and naming an ungranted column
 * makes Postgres refuse the whole row. So a Shot for everyone posts whether
 * or not 0230 has run; only a Hype-buddies Shot needs it.
 */
export function shotAudienceRow(audience: ShowAudience | null | undefined): { audience?: ShowAudience } {
  const a = readAudience(audience);
  return a === "everyone" ? {} : { audience: a };
}
