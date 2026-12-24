import { Inbox } from "../(tabs)/messages";

/**
 * Locked chats: the ones taken out of Messages and put behind the PIN.
 * The web's /messages/locked: the inbox's own list at this level, or the door.
 */
export default function LockedChats() {
  return <Inbox level="locked" />;
}
