"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { createClient } from "@/lib/supabase/client";
import { Avatar } from "@/components/ui/Avatar";

import {
  PEOPLE_COLUMNS,
  PEOPLE_LIMIT,
  TAG_COLUMNS,
  TAG_SAMPLE,
  peopleFilter,
  rankPeople,
  tallyTags,
  type Suggestion,
} from "@hypefy/core/mention-suggest";

// The columns, filter and ranking moved to core (17 Dec 2026) so the
// phone's Show tag writer asks the same question; the asking stays here.
export type { Suggestion };

type Trigger = { type: "hashtag" | "mention"; query: string; startIndex: number };

function detectTrigger(value: string, cursor: number): Trigger | null {
  const before = value.slice(0, cursor);
  // Walk back from cursor to find the trigger character
  const hashMatch = before.match(/#(\w*)$/);
  const mentionMatch = before.match(/@(\w*)$/);
  if (hashMatch && hashMatch.index !== undefined) {
    return { type: "hashtag", query: hashMatch[1], startIndex: hashMatch.index };
  }
  if (mentionMatch && mentionMatch.index !== undefined) {
    return { type: "mention", query: mentionMatch[1], startIndex: mentionMatch.index };
  }
  return null;
}

/**
 * Apply a suggestion to the current text value, replacing the trigger word.
 * Returns the new value string.
 */
export function applySuggestion(
  value: string,
  cursor: number,
  suggestion: Suggestion,
): { newValue: string; newCursor: number } {
  const trigger = detectTrigger(value, cursor);
  if (!trigger) return { newValue: value, newCursor: cursor };

  const insert =
    suggestion.kind === "hashtag"
      ? `#${suggestion.tag} `
      : `@${suggestion.username} `;

  const before = value.slice(0, trigger.startIndex);
  const after = value.slice(cursor);
  const newValue = before + insert + after;
  return { newValue, newCursor: trigger.startIndex + insert.length };
}

/**
 * Hook: watch a text value + cursor position, detect # or @ triggers,
 * fetch suggestions, and return them. Call reset() to close.
 */
export function useMentionHashtag(value: string, cursorPos: number) {
  const supabase = createClient();
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [trigger, setTrigger] = useState<Trigger | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const reset = useCallback(() => {
    setSuggestions([]);
    setTrigger(null);
  }, []);

  useEffect(() => {
    const t = detectTrigger(value, cursorPos);
    setTrigger(t);
    if (!t) { setSuggestions([]); return; }

    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      if (t.type === "hashtag") {
        const { data } = await supabase
          .from("posts")
          .select(TAG_COLUMNS)
          .order("created_at", { ascending: false })
          .limit(TAG_SAMPLE);
        setSuggestions(tallyTags(data, t.query));
      } else {
        const q = t.query.toLowerCase();
        if (!q) { setSuggestions([]); return; }
        const { data } = await supabase
          .from("profiles")
          .select(PEOPLE_COLUMNS)
          .eq("profile_completed", true)
          .or(peopleFilter(q))
          .limit(PEOPLE_LIMIT);
        setSuggestions(rankPeople(data, q));
      }
    }, 180);

    return () => { if (debounceRef.current) clearTimeout(debounceRef.current); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, cursorPos]);

  return { suggestions, trigger, reset };
}

/**
 * Floating suggestion dropdown — renders below/above the input.
 * Parent controls open state by passing non-empty suggestions.
 */
export function SuggestionDropdown({
  suggestions,
  onSelect,
}: {
  suggestions: Suggestion[];
  onSelect: (s: Suggestion) => void;
}) {
  if (!suggestions.length) return null;

  return (
    <div className="absolute bottom-full left-0 right-0 z-50 mb-1 max-h-52 overflow-y-auto rounded-2xl border border-border bg-elevated shadow-2xl [scrollbar-width:none]">
      {suggestions.map((s, i) =>
        s.kind === "hashtag" ? (
          <button
            key={i}
            type="button"
            onMouseDown={(e) => { e.preventDefault(); onSelect(s); }}
            className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-white/5"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface text-sm font-bold text-accent">#</span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">#{s.tag}</p>
              {s.count > 0 && <p className="text-xs text-muted">{s.count} post{s.count !== 1 ? "s" : ""}</p>}
            </div>
          </button>
        ) : (
          <button
            key={s.id}
            type="button"
            onMouseDown={(e) => { e.preventDefault(); onSelect(s); }}
            className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-white/5"
          >
            <Avatar name={s.display_name ?? s.username} hue={s.avatar_hue ?? 280} size={32} src={s.avatar_url ?? undefined} />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{s.display_name ?? s.username}</p>
              {s.username && <p className="truncate text-xs text-muted">@{s.username}</p>}
            </div>
          </button>
        ),
      )}
    </div>
  );
}
