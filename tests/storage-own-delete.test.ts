import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";

/**
 * A bucket you can delete from must also let you see what you delete.
 *
 * The defect (found 1 Dec 2026): shot-media, post-images, show-media,
 * page-media and comment-images had an own-folder DELETE policy and no
 * SELECT policy. storage-api deletes with `delete … where name = any(…)`
 * as the signed-in user, and Postgres applies SELECT policies to the rows
 * a DELETE has to read, so every row was invisible and nothing was
 * deleted, with no error. Every clean-up the client does in those buckets
 * (deleting a Shot, discarding a failed upload, replacing a Show) did
 * nothing. 24 Shot videos, 189 MB, were stranded that way.
 *
 * Proven on Postgres 16 with the live policies copied verbatim: the
 * owner's delete returned 0 rows and the object stayed; adding an
 * own-folder select policy, the same delete removed it. That needs a
 * database, so this reads the migrations: every bucket with an own-folder
 * DELETE policy must end up with an own-folder SELECT policy too.
 */

const DIR = "supabase/migrations";
const OWN_FOLDER = /\(storage\.foldername\(name\)\)\[1\]\s*=\s*\(?(select\s+)?auth\.uid\(\)\)?::text|\(?(select\s+)?auth\.uid\(\)\)?::text\s*=\s*\(storage\.foldername\(name\)\)\[1\]/i;

type Policy = { name: string; cmd: string; bucket: string; ownFolder: boolean };

/** Every storage.objects policy still standing after all migrations, in order. Comments stripped first. */
function storagePolicies(): Policy[] {
  const live = new Map<string, Policy>();
  for (const f of readdirSync(DIR).filter((x) => x.endsWith(".sql")).sort()) {
    const sql = readFileSync(`${DIR}/${f}`, "utf8")
      .replace(/\r\n/g, "\n")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/--.*$/gm, "");
    for (const st of sql.split(";")) {
      const drop = /drop\s+policy\s+(?:if\s+exists\s+)?("[^"]+"|[\w-]+)\s+on\s+storage\.objects/i.exec(st);
      if (drop) live.delete(drop[1].replace(/"/g, ""));
      const make = /create\s+policy\s+("[^"]+"|[\w-]+)\s+on\s+storage\.objects\s+(?:as\s+\w+\s+)?for\s+(\w+)/i.exec(st);
      if (!make) continue;
      const bucket = /bucket_id\s*=\s*'([^']+)'/i.exec(st);
      if (!bucket) continue;
      const name = make[1].replace(/"/g, "");
      live.set(name, { name, cmd: make[2].toLowerCase(), bucket: bucket[1], ownFolder: OWN_FOLDER.test(st) });
    }
  }
  return [...live.values()];
}

describe("storage clean-up can actually delete", () => {
  const policies = storagePolicies();
  const ownDelete = [...new Set(policies.filter((p) => p.cmd === "delete" && p.ownFolder).map((p) => p.bucket))].sort();
  const ownSelect = new Set(policies.filter((p) => p.cmd === "select" && p.ownFolder).map((p) => p.bucket));

  it("finds the buckets people delete their own files from", () => {
    // Proof the parse finds policies at all. Five of these had no select
    // policy on 1 Dec; avatars, banners and stickers already did.
    for (const b of ["avatars", "banners", "shot-media", "post-images", "show-media", "page-media", "comment-images", "stickers"]) {
      expect(ownDelete, b).toContain(b);
    }
  });

  /**
   * Buckets whose select policy is not written as an own-folder check but
   * still covers the owner, each read and reasoned about by hand.
   */
  const REVIEWED: Record<string, string> = {
    // chat_media_select calls can_read_chat_media(name), whose first test is
    // (storage.foldername(p_path))[1] = auth.uid()::text. Read live 1 Dec.
    "chat-media": "can_read_chat_media",
  };

  it("every one of them lets the owner see their own files, so the delete finds them", () => {
    expect(ownDelete.filter((b) => !ownSelect.has(b) && !(b in REVIEWED))).toEqual([]);
  });

  it("and a hand-reviewed bucket still has the select policy it was reviewed for", () => {
    for (const [bucket, fn] of Object.entries(REVIEWED)) {
      const select = storagePolicies().filter((p) => p.cmd === "select" && p.bucket === bucket);
      expect(select.length, bucket).toBeGreaterThan(0);
      const all = readdirSync(DIR)
        .filter((x) => x.endsWith(".sql"))
        .map((f) => readFileSync(`${DIR}/${f}`, "utf8"))
        .join("\n");
      expect(all).toMatch(new RegExp(`function public\\.${fn}[\\s\\S]*?foldername\\(p_path\\)\\)\\[1\\] = auth\\.uid\\(\\)::text`));
    }
  });
});
