import { Photo } from "@/components/onboarding/LandingMocks";

type Tile = [src: string, h: number, pos?: string];

/** The leaning wall of photos behind Welcome and the first steps. No cats: his call, 23 Dec. Maya is on the card in front of it. */
const COLUMNS: { drop: number; tiles: Tile[] }[] = [
  { drop: 0, tiles: [["jay-post.jpg", 150], ["jay-pfp.webp", 220, "50% 25%"], ["disc5.webp", 170], ["disc3.webp", 160]] },
  { drop: -50, tiles: [["nia-post.jpg", 190], ["disc7.webp", 230], ["leo-post.jpg", 170], ["disc3.webp", 160]] },
  { drop: 20, tiles: [["disc9.webp", 160], ["post-sample.jpg", 170], ["ada-pfp.webp", 220, "50% 30%"], ["disc5.webp", 190]] },
];

/** `scale` is 1 on a phone; the desktop's panel draws the same wall larger. */
export function PhotoWall({ scale = 1, className = "" }: { scale?: number; className?: string }) {
  return (
    <div aria-hidden className={`pointer-events-none absolute flex -rotate-[7deg] gap-2.5 ${className}`}>
      {COLUMNS.map((c, i) => (
        <div key={i} className="flex flex-1 flex-col gap-2.5" style={{ marginTop: c.drop }}>
          {c.tiles.map(([src, h, pos]) => (
            <div key={src} className="overflow-hidden rounded-[20px]" style={{ height: h * scale }}>
              <Photo src={src} pos={pos ?? "50% 40%"} eager />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
