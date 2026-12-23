import { usernameIdeas } from "@hypefy/core/signup-flow";

export type NameAnswer = { status: "available" | "taken" | "offline"; ideas: string[] };

type NameClient = {
  from(table: string): {
    select(columns: string): { in(column: string, values: string[]): PromiseLike<{ data: unknown; error: unknown }> };
  };
};

/**
 * Whether a username is free, and up to three free ones near it: the web's
 * useUsernameCheck, without React. A check that could not be made is
 * "offline", which is not the same as free.
 */
export async function askAboutName(supabase: NameClient, name: string, userId: string | null): Promise<NameAnswer> {
  const nearby = usernameIdeas(name);
  const { data, error } = await supabase.from("profiles").select("id, username").in("username", [name, ...nearby]);
  if (error) return { status: "offline", ideas: [] };
  const rows = (data ?? []) as { id: string; username: string }[];
  return {
    status: rows.some((r) => r.username === name && r.id !== userId) ? "taken" : "available",
    ideas: nearby.filter((n) => !rows.some((r) => r.username === n)).slice(0, 3),
  };
}
