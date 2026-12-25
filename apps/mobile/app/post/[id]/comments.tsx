import { useLocalSearchParams } from "expo-router";
import { CommentsView } from "@/comments/CommentsView";

/** The comments as a screen of their own. What is on it is src/comments/CommentsView. */
export default function Comments() {
  const { id, owner, kind } = useLocalSearchParams<{ id: string; owner?: string; kind?: string }>();
  return <CommentsView id={id} owner={owner} target={kind === "shot" ? "shot" : "post"} />;
}
