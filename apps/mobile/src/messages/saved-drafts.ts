import { deviceFiles } from "../spotlight/files";
import { createDrafts } from "./drafts";

/** The running app's chat drafts. app/_layout.tsx keeps them to their rules. */
export const drafts = createDrafts(deviceFiles);
