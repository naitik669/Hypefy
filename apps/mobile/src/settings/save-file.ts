import { Platform, Share } from "react-native";
import * as FileSystem from "expo-file-system/legacy";

/**
 * Save a JSON file where the person chooses.
 *
 * The web drops it in the browser's downloads. A phone app has no such
 * folder it may write to unasked, so Android opens the system's folder
 * picker and writes there, and iOS opens the share sheet, which has "Save to
 * Files". Android's own share sheet is no use here: React Native can only
 * hand it text, and a whole account does not fit in one.
 */
export async function saveJsonFile(name: string, contents: string): Promise<boolean> {
  if (Platform.OS === "android") {
    const saf = FileSystem.StorageAccessFramework;
    const folder = await saf.requestDirectoryPermissionsAsync();
    if (!folder.granted) return false;
    // Android adds the extension itself, from the type.
    const uri = await saf.createFileAsync(folder.directoryUri, name.replace(/\.json$/, ""), "application/json");
    await saf.writeAsStringAsync(uri, contents);
    return true;
  }
  const uri = `${FileSystem.cacheDirectory}${name}`;
  await FileSystem.writeAsStringAsync(uri, contents);
  try {
    const { action } = await Share.share({ url: uri });
    return action !== Share.dismissedAction;
  } finally {
    // A copy of someone's whole account does not stay behind in the cache.
    await FileSystem.deleteAsync(uri, { idempotent: true });
  }
}
