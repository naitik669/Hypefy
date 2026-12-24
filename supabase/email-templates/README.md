# Supabase email templates

Paste these into **Authentication → Emails → Templates** in the Supabase
dashboard. They are kept here because a dashboard textarea is not
version-controlled, and a template regression is invisible until someone
cannot sign in.

| File | Dashboard template | Used by |
| --- | --- | --- |
| `magic-link.html` | **Magic Link** | two-step verification, and "Email me a code instead" |
| `confirm-signup.html` | **Confirm signup** | a new account, and "Send again" on the check-email screen |
| `reset-password.html` | **Reset Password** | "Forgot password" |
| `change-email.html` | **Change Email Address** | Settings → Account → change email |

## The look

Dark and quiet, picked by Naitik on 23 Dec 2026: the photo strip stays on the
two code emails, and the only lime is the dot in the name. The code and the
buttons used to sit on solid lime. That was loud, and Gmail's dark mode turned
their black text white, so the code was white on lime. Keep text light on dark
grey: dark mode leaves that alone.

The code is one piece of text in one box. For a day it was a tile for each
digit, and a press and hold in Gmail then copied one digit. "Copy code" opens
`public/copy-code.html` on the website, because an email cannot copy anything
itself. The preview line at the top has the code whole too, for phones that
offer to fill a code in.

## The header image

`confirm-signup.html` and `magic-link.html` load `https://app.hypefy.chat/email/header.jpg`, which is
`public/email/header.jpg`. Mail apps fetch it with no session, and the invite
gate in `src/proxy.ts` lets image paths through. Do not rename or delete it:
emails already sent keep pointing at it. The name is also written as text
(`alt`), so an inbox that blocks images still says who the email is from.

## Why Magic Link needs changing

Both code flows call `signInWithOtp({ shouldCreateUser: false })`, and
Supabase sends the **Magic Link** template for an existing user.

The stock template contains only `{{ .ConfirmationURL }}` — a link. It never
prints `{{ .Token }}`, the code. Supabase generates the code either
way, so the email arrives with no code in it and `/verify-2step` asks for
something that was never sent.

Adding `{{ .Token }}` is the whole fix.

## Codes vs links

**Magic Link** and **Confirm signup** print `{{ .Token }}`. All but Magic
Link must keep `{{ .ConfirmationURL }}`:

- **Reset Password** — the link carries the recovery code to
  `/auth/callback?next=/reset-password`, the only route to the
  set-a-new-password screen. A code cannot reach it, so swapping one in
  would break recovery outright.
- **Confirm signup** — `signUp()` passes
  `emailRedirectTo = <origin>/auth/callback`, so the button still works. Since
  23 Dec 2026 `/check-email` also takes the code, so the template prints both.
  Until this version is pasted into the dashboard the email has only the
  button, which is why that page mentions it.

**Change Email Address** is sent TWICE with Secure email change on — once
to the old address, once to the new — and the change lands only when both
links are followed. That is why its copy names both addresses: the same
words arrive in two inboxes and the reader has to tell which is which.

The two remaining stock templates (Invite, Reauthentication) are not
reachable from anything the app calls today.

## Before any real volume

These go out on Supabase's built-in sender, which is rate-limited to a
handful of emails an hour and is documented as not for production. Sign-up,
password reset and two-step codes all depend on it, so **custom SMTP has to
be configured before launch** — Authentication → Emails → SMTP Settings.
Until then, a busy hour silently stops people signing in.

## Worth checking while you're in there

- **Authentication → Providers → Email → Email OTP Expiration: 3600s.** Leave
  it: password-reset links run out on the same setting, and their page says an
  hour.
- **Email OTP Length: 6** (asked for by Naitik on 24 Dec 2026; it was 8). Every
  code screen stops at six digits, so a longer code can't be typed: don't raise
  this without raising `CODE_LENGTH` in `packages/core/src/signup-flow.ts`, and
  shipping that to the website and the phones, first.
