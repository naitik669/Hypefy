# Google Play billing: setup and operation

Built 29 Dec 2026, switched off. No real purchase has been made with it. With
nothing below done, the app offers nothing to buy.

| File | What it does |
|---|---|
| `packages/core/src/billing/google-play.ts` | Product ids, and how Google's answer is read |
| `src/lib/billing/play-store.ts` | Asks Google, writes down the plan, confirms it |
| `src/app/api/billing/google/**` | The switch, the phone's purchases, Google's messages |
| `apps/mobile/src/billing/play.ts` | What the app decides |
| `apps/mobile/src/billing/store.ts` | Google Play itself, through `expo-iap` |

In order:

1. **Play Console** account, with a payments profile, and one build uploaded to
   internal testing. Products cannot be made before that.
2. **Subscriptions** (Monetise with Play). The ids can never be renamed:
   - `hypefy_verified`, base plan `monthly`, auto-renewing, monthly
   - `hypefy_premium`, base plan `monthly`, auto-renewing, monthly, plus an offer
     `free-trial` on it: 7 days free, for customers new to this subscription
3. **Google Cloud**: enable the Google Play Android Developer API, make a service
   account and a JSON key. In Play Console, invite its email with "View financial
   data" and "Manage orders and subscriptions".
4. **Vercel, Production**: `GOOGLE_PLAY_SERVICE_ACCOUNT` (the JSON on one line)
   and `GOOGLE_PLAY_NOTIFY_SECRET` (any long random string).
5. **Pub/Sub**: a topic, with `google-play-developer-notifications@system.gserviceaccount.com`
   as a publisher, and a push subscription to
   `https://app.hypefy.chat/api/billing/google/notify?key=<the secret>`. Put the
   topic's name in Play Console under Monetisation setup and send a test message.
6. **License testers** in Play Console, then `GOOGLE_PLAY_BILLING=on`. Testers are
   not charged, but **everyone** with the new app sees the plans, so do this while
   the app is only in internal testing.
7. On a phone: buy, buy with a trial, cancel in Google Play, restore after
   reinstalling, go from the badge to Premium, and a declined test card.

`GOOGLE_PLAY_BILLING` set to anything else stops new sales on every phone. Plans
already bought keep working and renewing.
