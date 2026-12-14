import { MIN_AGE, ageFromDob } from "@hypefy/core/signup-check";

/**
 * The age prompt's one write, without React. set_date_of_birth (0053) is
 * write-once and refuses under-13 in the database; this refuses it before
 * asking, as the web's form does, and passes the database's own words
 * through when it says no.
 */
export async function submitDob(
  supabase: { rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ error: { message?: string } | null }> },
  dob: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const age = ageFromDob(dob);
  if (age === null) return { ok: false, error: "Enter your date of birth." };
  if (age < MIN_AGE) return { ok: false, error: `You must be at least ${MIN_AGE} years old to use Hypefy.` };
  const { error } = await supabase.rpc("set_date_of_birth", { p_dob: dob });
  if (error) return { ok: false, error: error.message || "Couldn't save that. Try again." };
  return { ok: true };
}
