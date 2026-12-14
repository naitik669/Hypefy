/**
 * The GIFs tab, as one rule for both clients: the categories its chips
 * search. Platform-free; the asking is done by each client's own transport.
 */

export type GifCategory = { id: string; emoji: null; label: string; query: string | null };

export const GIF_CATEGORIES: GifCategory[] = [
  { id: "faves",     emoji: null, label: "Faves",     query: null },
  { id: "trending",  emoji: null, label: "Trending",  query: null },
  { id: "reactions", emoji: null, label: "Reactions", query: "reaction" },
  { id: "emotions",  emoji: null, label: "Emotions",  query: "emotion" },
  { id: "memes",     emoji: null, label: "Memes",     query: "meme" },
  { id: "cute",      emoji: null, label: "Cute",      query: "cute" },
  { id: "sports",    emoji: null, label: "Sports",    query: "sports" },
  { id: "movies",    emoji: null, label: "Movies",    query: "movie" },
];
