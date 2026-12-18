/**
 * The support inbox, and the email a problem report opens. Moved here from
 * the web's ReportProblem so the phone's Help screen opens the same email.
 */
export const SUPPORT_EMAIL = "support@hypefy.chat";

/**
 * The email a problem report opens: a subject, room to write, and the three
 * facts support always has to ask for (which build, app or web, what
 * device), already filled in below a line.
 */
export function problemMailto(build: string, native: boolean, userAgent: string): string {
  const body = [
    "What happened:",
    "",
    "",
    "What you expected:",
    "",
    "",
    "----",
    "Please leave this in. It tells us which version you have.",
    `Build: ${build}`,
    `Where: ${native ? "Android app" : "Web"}`,
    `Device: ${userAgent}`,
  ].join("\n");
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("Problem with Hypefy")}&body=${encodeURIComponent(body)}`;
}
