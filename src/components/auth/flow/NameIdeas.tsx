import type { useUsernameCheck } from "@/lib/useUsernameCheck";

/** Free names near the one typed, while that one can't be had. A tap takes it. */
export function NameIdeas({ name }: { name: ReturnType<typeof useUsernameCheck> }) {
  if (name.ready || !name.ideas.length) return null;
  return (
    <div data-ideas className="flex flex-wrap gap-2">
      {name.ideas.map((idea) => (
        <button key={idea} type="button" onClick={() => name.change(idea, 0)} className="h-11 rounded-[14px] bg-[#1e1e1e] px-3.5 text-sm font-bold">
          @{idea}
        </button>
      ))}
    </div>
  );
}
