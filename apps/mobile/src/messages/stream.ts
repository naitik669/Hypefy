/**
 * New messages, told to the inbox and the unread badge: the web's
 * MessageStream.
 *
 * One channel for both. "Messages in chats I am in" is not something a
 * channel can filter on, so every open one is a question asked about every
 * message anyone sends, and two would ask it twice. An open chat keeps its
 * own channel, which is filtered.
 *
 * It says only that something changed, and at most once in NEWS_MS: a busy
 * group must not reload the list for each message. Who hears it asks the
 * server again, which is what leaves locked chats out.
 *
 * Reactions are not in it, unlike the web's: the phone's inbox does not
 * preview them.
 */
export const NEWS_MS = 800;

/** `chats`: one of your own chat rows changed (read, muted, pinned, locked), here or on another device. */
export type ChatNews = { chats: boolean };

type Channel = {
  on(type: "postgres_changes", filter: Record<string, string>, fn: () => void): Channel;
  subscribe(fn: (status: string) => void): Channel;
};
type Client = { channel(name: string): unknown; removeChannel(channel: never): unknown };

export function createChatStream() {
  const listeners = new Set<(news: ChatNews) => void>();
  let opened = 0;

  return {
    on(fn: (news: ChatNews) => void): () => void {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    start(client: Client, userId: string) {
      let owed: ChatNews | null = null;
      let timer: ReturnType<typeof setTimeout> | null = null;
      let joined = false;
      const tell = (chats: boolean) => {
        owed = { chats: chats || !!owed?.chats };
        timer ??= setTimeout(() => {
          const news = owed!;
          owed = null;
          timer = null;
          for (const fn of [...listeners]) fn(news);
        }, NEWS_MS);
      };
      // A name of its own each time: signing back in to the same account can
      // come before the last channel has finished closing.
      const channel = (client.channel(`app-stream:${userId}:${++opened}`) as Channel)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, () => tell(false))
        .on(
          "postgres_changes",
          { event: "UPDATE", schema: "public", table: "conversation_members", filter: `user_id=eq.${userId}` },
          () => tell(true),
        )
        .subscribe((status) => {
          if (status !== "SUBSCRIBED") return;
          // Joined again after a gap: what came in between was missed.
          if (joined) tell(true);
          joined = true;
        });
      return {
        /** Back in the app: the phone may have slept through some. */
        wake: () => tell(true),
        stop() {
          if (timer) clearTimeout(timer);
          timer = null;
          void client.removeChannel(channel as never);
        },
      };
    },
  };
}

export const chatStream = createChatStream();

type Auth = {
  onAuthStateChange(fn: (event: string, session: { user: { id: string } } | null) => void): {
    data: { subscription: { unsubscribe(): void } };
  };
};
type OnWake = (fn: () => void) => () => void;

/** Keeps one channel open for whoever is signed in, for as long as the app runs. */
export function keepChatStream(client: Client & { auth: Auth }, onWake: OnWake, stream: ReturnType<typeof createChatStream>): () => void {
  let user: string | null = null;
  let open: ReturnType<typeof stream.start> | null = null;
  let done = false;
  const go = (next: string | null) => {
    if (done || next === user) return;
    open?.stop();
    user = next;
    open = next ? stream.start(client, next) : null;
  };
  const watch = client.auth.onAuthStateChange((_event, session) => {
    // After the callback returns: supabase-js holds its lock during it, and
    // joining a channel needs the session that lock guards.
    setTimeout(() => go(session?.user.id ?? null), 0);
  });
  const offWake = onWake(() => open?.wake());
  return () => {
    done = true;
    open?.stop();
    watch.data.subscription.unsubscribe();
    offWake();
  };
}
