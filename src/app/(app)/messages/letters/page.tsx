import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { LetterInbox } from "@/components/letters/LetterInbox";
import { readLetterRows } from "@hypefy/core/dm-letter";

/**
 * The letter Inbox, reached from the envelope in the Messages header.
 *
 * Only envelopes come down: `my_letters` is forbidden the words, so a list
 * of letters cannot show what a seal is still holding. Breaking it is the
 * reader's own tap, which goes to `open_letter`.
 */
export default async function LettersPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/signin");

  const [me, inbox, outbox] = await Promise.all([
    supabase.from("profiles").select("username").eq("id", user.id).maybeSingle(),
    supabase.rpc("my_letters", { p_box: "in" }),
    supabase.rpc("my_letters", { p_box: "out" }),
  ]);

  return (
    <LetterInbox
      received={readLetterRows(inbox.data)}
      sent={readLetterRows(outbox.data)}
      myUsername={me.data?.username ?? null}
    />
  );
}
