import type { Metadata, Viewport } from "next";
import {
  Plus_Jakarta_Sans,
  Pacifico,
  Bungee,
  Righteous,
  Permanent_Marker,
  Silkscreen,
  Playfair_Display,
  Caveat,
  Special_Elite,
} from "next/font/google";
import { UpdateGate } from "@/components/native/UpdateGate";
import { RegisterSW } from "@/components/pwa/RegisterSW";
import { ReferralTracker } from "@/components/growth/ReferralTracker";
import { ClientErrorReporter } from "@/components/pwa/ClientErrorReporter";
import { NativeAuthLink } from "@/components/native/NativeAuthLink";
import "./globals.css";
import { Analytics } from "@vercel/analytics/next";
import { headers } from "next/headers";
import { GoogleAnalytics } from "@/components/analytics/GoogleAnalytics";
import { InstallKv } from "@/components/providers/InstallKv";
import { ConsentBanner } from "@/components/consent/ConsentBanner";
import { PostAuthTasks } from "@/components/auth/PostAuthTasks";
import { SavedAccountSync } from "@/components/auth/SavedAccountSync";

/**
 * Kept to things the app actually does. A splash is the first thing a new
 * account reads and a bad place to promise behaviour that does not exist.
 */
const SPLASH_FACTS = [
  "Shows disappear after a day. Your posts stay put.",
  "Hold the profile tab to switch accounts.",
  "Every profile carries a QR code. Scan to connect.",
  "Your profile is a canvas, not a template.",
  "Hype is applause you can actually see.",
];

/**
 * Decides the splash before anything is painted.
 *
 * Inline and blocking on purpose: any deferred check would land after first
 * paint, which is the single moment that matters. Route changes inside the
 * app do not re-render this layout, so a full document load is already a
 * decent proxy for "the app opened" — the session flag exists to catch
 * reloads and the hard navigation an account switch performs.
 */
const SPLASH_BOOT = `(function(){try{
if(/^\\/(privacy|terms|guidelines|cookies|delete-account|child-safety|gate)(\\/|$)/.test(location.pathname)
   || sessionStorage.getItem('hypefy_splash')==='1'){
  document.documentElement.dataset.splash='off';return;
}
sessionStorage.setItem('hypefy_splash','1');
}catch(e){}})();`;

const jakarta = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
  // No weight list. Plus Jakarta Sans is a variable font, and naming five
  // static weights made next/font fetch five separate files where one
  // covers the whole 200–800 axis. Every weight the app uses still
  // resolves, and font-black (900) clamps to 800 exactly as it did before.
  display: "swap",
  // Render immediately with a system stack if the web font is slow/unavailable.
  fallback: [
    "system-ui",
    "-apple-system",
    "Segoe UI",
    "Roboto",
    "Helvetica Neue",
    "Arial",
    "sans-serif",
  ],
});

// Premium name fonts (src/lib/cosmetics.ts refers to these variables).
// preload: false — the @font-face rules ship, but a face downloads only when
// a name on screen uses it. Most names use none.
const nameScript = Pacifico({ variable: "--font-name-script", weight: "400", subsets: ["latin"], preload: false, display: "swap" });
const nameBlock = Bungee({ variable: "--font-name-block", weight: "400", subsets: ["latin"], preload: false, display: "swap" });
const nameRetro = Righteous({ variable: "--font-name-retro", weight: "400", subsets: ["latin"], preload: false, display: "swap" });
const nameMarker = Permanent_Marker({ variable: "--font-name-marker", weight: "400", subsets: ["latin"], preload: false, display: "swap" });
const namePixel = Silkscreen({ variable: "--font-name-pixel", weight: "700", subsets: ["latin"], preload: false, display: "swap" });
const nameClassic = Playfair_Display({ variable: "--font-name-classic", weight: "800", style: "italic", subsets: ["latin"], preload: false, display: "swap" });
// A letter is written by hand or typed on something old, so the two fonts
// a letter can be written in load with the name fonts: not on the first
// paint of anything, only where a letter is drawn.
const letterHand = Caveat({ variable: "--font-caveat", weight: ["400", "700"], subsets: ["latin"], preload: false, display: "swap" });
const letterType = Special_Elite({ variable: "--font-elite", weight: "400", subsets: ["latin"], preload: false, display: "swap" });

const NAME_FONT_VARIABLES = [nameScript, nameBlock, nameRetro, nameMarker, namePixel, nameClassic, letterHand, letterType]
  .map((f) => f.variable)
  .join(" ");

export const metadata: Metadata = {
  metadataBase: new URL("https://app.hypefy.chat"),
  title: {
    default: "Hypefy",
    template: "%s · Hypefy",
  },
  description: "Where your personality lives.",
  applicationName: "Hypefy",
  // Declaring `icons` at all switches off Next's file-convention
  // auto-linking, so src/app/icon.png would be served at /icon.png and
  // never referenced. Both entries have to be spelled out.
  icons: {
    icon: [
      { url: "/icon.png", type: "image/png", sizes: "256x256" },
      { url: "/favicon.ico", sizes: "any" },
    ],
    // A square, opaque 180: iOS cuts its own squircle and paints any
    // transparency black, so the rounded tab icons can't double as this.
    apple: { url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
  },
  appleWebApp: {
    capable: true,
    title: "Hypefy",
    statusBarStyle: "black-translucent",
  },
  openGraph: {
    siteName: "Hypefy",
    type: "website",
    title: "Hypefy",
    description: "Where your personality lives.",
    images: [{ url: "/og-default.png", width: 1200, height: 630 }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Hypefy",
    description: "Where your personality lives.",
    images: ["/og-default.png"],
  },
  other: {
    /**
     * AdSense site verification.
     *
     * The meta tag rather than the <script> Google hands you, which is the
     * Auto ads tag and does three things we specifically do not want. It
     * would inject anchor bars and full-screen vignettes over the feed the
     * moment Auto ads is switched on, undoing the card we built to sit
     * inside it. It would load inside the Android WebView, which is the
     * AdSense policy line the whole gate in src/lib/ads.ts exists to stay
     * behind. And it would set cookies for every EEA visitor, who have no
     * consent flow to say yes with.
     *
     * This proves ownership and does nothing else: no script, no cookies,
     * no request. The actual ad script is still loaded by AdSenseUnit, once,
     * and only for a reader the gate allows.
     */
    "google-adsense-account": "ca-pub-8956774728473034",
  },
};

/**
 * Supabase's origin, for a connection opened while the page is still parsing.
 *
 * The first thing the app does once it runs is talk to Supabase — the session,
 * then the realtime socket — and on a cold app launch that means paying for
 * DNS, TCP and TLS at the exact moment the reader is waiting for the screen.
 * Starting the handshake early costs nothing and takes it off that path.
 */
const SUPABASE_ORIGIN = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").origin;
  } catch {
    return null;
  }
})();

export const viewport: Viewport = {
  themeColor: "#0a0a0a",
  width: "device-width",
  initialScale: 1,
  // No maximumScale. Capping it at 1 disables pinch zoom entirely, which is
  // the only way a low-vision reader can enlarge anything here — and an app
  // whose smallest type is 10px cannot take that away. WCAG 1.4.4.
  //
  // The known cost: iOS Safari zooms in when a field whose text is under 16px
  // takes focus, and `.input` is 14px. That is a nuisance, but a recoverable
  // one — the reader can now pinch back out, which is exactly what the cap
  // used to prevent. Raising form text to 16px would remove it as well.
  viewportFit: "cover",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Resolved here rather than in the browser: a reader's country decides
  // whether analytics may run at all, and the edge knows it while the page
  // does not. An absent header stays null and is read as "consent required".
  const country = (await headers()).get("x-vercel-ip-country");

  return (
    <html lang="en" className={`${jakarta.variable} ${NAME_FONT_VARIABLES} h-full antialiased`}>
      {SUPABASE_ORIGIN && (
        <head>
          <link rel="preconnect" href={SUPABASE_ORIGIN} crossOrigin="" />
        </head>
      )}
      <body className="min-h-full flex flex-col bg-background text-foreground">
        {/* The opening splash is removed for now, at request. Everything it
            needed is still here and unreferenced — SPLASH_BOOT, SPLASH_FACTS,
            AppSplash and the #hypefy-splash rules in globals.css — so putting
            it back is re-adding two lines rather than rebuilding it. */}
        {/* Page views + custom events. Renders nothing and no-ops off
            Vercel, so local dev and the Android build are unaffected.
            The native shell loads app.hypefy.chat, so app traffic is measured
            here too rather than needing a separate mobile SDK. */}
        {/* Hands @hypefy/core the web key-value store before anything
            reads from it. Renders nothing; see InstallKv for why it is a
            component rather than a bare import. */}
        <InstallKv />
        <Analytics />
        {/* Google Analytics 4. Separate from Vercel's above, which is
            server-side and cookieless and measures delivery rather than
            behaviour — neither replaces the other. */}
        <GoogleAnalytics country={country} />
        {/* Every page, the Android app included: Analytics runs there too,
            and a reader there is owed the same choice. */}
        <ConsentBanner country={country} />
        <RegisterSW />
        {/* An install too old for the site says so, signed in or not. */}
        <UpdateGate />
        <ReferralTracker />
        <ClientErrorReporter />
        {/* The return leg of native Google sign-in. It belongs here and
            not in NativeShell: that only renders for a signed-in user,
            so on /signin nothing was listening for the deep link and
            the sign-in could never finish. */}
        <NativeAuthLink />
        {/* Finishes a Google sign-in that a full-page redirect cut short:
            the age gate for new accounts, and the session snapshot when
            adding one. Inert unless there is parked work. */}
        <PostAuthTasks />
        {/* Refresh-token rotation makes a stored account snapshot go stale
            the moment it is used; this keeps the switcher in step. */}
        <SavedAccountSync />
        {children}
      </body>
    </html>
  );
}
