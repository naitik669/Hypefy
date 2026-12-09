import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { headers } from "next/headers";
import { ImageResponse } from "next/og";
import { attemptAllowed } from "@/lib/api-guard";
import { formatInviteCode } from "@/lib/invite-link";
import { inviteHeadline, invitePreview, type InvitePreview } from "@/lib/invite-preview";
import { photoData } from "@/lib/profile-share";

/**
 * The picture an invite link unfurls into on WhatsApp, iMessage and the
 * rest: the boarding pass from design A (9 Dec 2026), landscape. The main
 * part says who saved you a spot and shows the code; the stub carries their
 * photo and "Admit 1". A code that doesn't work draws the plain Hypefy card,
 * saying nothing about whose it was.
 */
export const alt = "An invite to Hypefy";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const BG = "#0a0a0a";
const SURF = "#141414";
const LINE = "#2f2f2f";
const ACCENT = "#a3e635";
const STUB_W = 300;

const fonts = () =>
  Promise.all([
    readFile(join(process.cwd(), "src/assets/fonts/PlusJakartaSans-ExtraBold.ttf")),
    readFile(join(process.cwd(), "src/assets/fonts/PlusJakartaSans-Medium.ttf")),
  ]);

export default async function Image({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  // Same per-address limit as the page: this picture also says whose a code is.
  const req = new Request("https://app.hypefy.chat/i", { headers: await headers() });
  const allowed = await attemptAllowed(req, "invite-og", 60, 15 * 60);
  const p = allowed ? await invitePreview(code) : null;
  const [[extraBold, medium], photo] = await Promise.all([
    fonts(),
    p?.open && p.kind === "member" ? photoData(p.avatarUrl) : Promise.resolve(null),
  ]);

  return new ImageResponse(<Pass p={p?.open ? p : null} photo={photo} />, {
    ...size,
    fonts: [
      { name: "Jakarta", data: extraBold, weight: 800, style: "normal" },
      { name: "Jakarta", data: medium, weight: 500, style: "normal" },
    ],
  });
}

function Pass({ p, photo }: { p: InvitePreview | null; photo: string | null }) {
  const headline = inviteHeadline(p);
  // Word by word, so a wrapped line starts flush; "Hypefy" at the end of a
  // member headline takes the lime.
  const words = headline.split(" ");
  const limeLast = p?.kind === "member" && words[words.length - 1] === "Hypefy";
  const initial = (p?.name ?? "H").trim()[0]?.toUpperCase() ?? "H";

  return (
    <div style={{ display: "flex", width: "100%", height: "100%", background: BG, padding: 48, fontFamily: "Jakarta", color: "#fff" }}>
      <div style={{ display: "flex", flex: 1, background: SURF, border: `2px solid ${LINE}`, borderRadius: 40, overflow: "hidden", position: "relative" }}>
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", flex: 1, padding: "52px 56px" }}>
          <div style={{ display: "flex", fontSize: 34, fontWeight: 800, letterSpacing: -0.5 }}>
            Hypefy<span style={{ color: ACCENT }}>.</span>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", fontSize: headline.length > 26 ? 64 : 72, fontWeight: 800, letterSpacing: -2, lineHeight: 1.06 }}>
            {words.map((w, i) => (
              <span key={i} style={{ marginRight: 18, color: limeLast && i === words.length - 1 ? ACCENT : "#fff" }}>
                {w}
              </span>
            ))}
          </div>
          <div style={{ display: "flex", fontSize: 30, fontWeight: 500, color: "#9a9a9a" }}>
            {p ? `Code ${formatInviteCode(p.code)}` : "Invite only for now"}
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", width: STUB_W, borderLeft: `4px dashed ${LINE}` }}>
          {photo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photo} alt="" width={132} height={132} style={{ width: 132, height: 132, borderRadius: 40, objectFit: "cover" }} />
          ) : (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: 132,
                height: 132,
                borderRadius: 40,
                fontSize: 64,
                fontWeight: 800,
                background: p?.kind === "member"
                  ? `linear-gradient(135deg, hsl(${p.hue} 75% 55%), hsl(${(p.hue + 36) % 360} 75% 55%))`
                  : "#1e1e1e",
              }}
            >
              {p?.kind === "member" ? initial : "H"}
            </div>
          )}
          <div style={{ display: "flex", marginTop: 22, fontSize: 28, fontWeight: 500, color: "#9a9a9a" }}>Admit 1</div>
        </div>

        {/* The notches where the stub tears off. */}
        <div style={{ position: "absolute", top: -22, right: STUB_W - 22, width: 44, height: 44, borderRadius: 22, background: BG, display: "flex" }} />
        <div style={{ position: "absolute", bottom: -22, right: STUB_W - 22, width: 44, height: 44, borderRadius: 22, background: BG, display: "flex" }} />
      </div>
    </div>
  );
}
