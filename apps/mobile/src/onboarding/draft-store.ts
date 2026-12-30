import * as SecureStore from "expo-secure-store";

/** "Make your profile" while it is not saved yet: see @hypefy/core/profile-draft. On the phone, so it outlives the app being closed. */
const DRAFT_KEY = "hypefy.profile.draft";
export async function keepProfileDraft(draft: string): Promise<void> {
  await SecureStore.setItemAsync(DRAFT_KEY, draft).catch(() => null);
}
export async function readProfileDraft(): Promise<string | null> {
  return SecureStore.getItemAsync(DRAFT_KEY).catch(() => null);
}
export async function dropProfileDraft(): Promise<void> {
  await SecureStore.deleteItemAsync(DRAFT_KEY).catch(() => null);
}
