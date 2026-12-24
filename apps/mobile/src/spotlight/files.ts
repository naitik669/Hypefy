import * as FileSystem from "expo-file-system/legacy";
import type { SeenFs } from "@/spotlight/load";

/** The app's document folder, for the seen-pages file (load.ts says why a file). */
export const deviceFiles: SeenFs = {
  async read(name) {
    const path = `${FileSystem.documentDirectory}${name}`;
    const info = await FileSystem.getInfoAsync(path);
    return info.exists ? FileSystem.readAsStringAsync(path) : null;
  },
  async write(name, text) {
    await FileSystem.writeAsStringAsync(`${FileSystem.documentDirectory}${name}`, text);
  },
};
