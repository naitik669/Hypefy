import { Inbox } from "../(tabs)/messages";

/**
 * The Vault: hidden chats, which appear nowhere else. Nothing links here but
 * pulling Messages down and holding, or its PIN typed into search.
 * The web's /messages/vault: the inbox's own list at this level, or the door.
 */
export default function Vault() {
  return <Inbox level="hidden" />;
}
