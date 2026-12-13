/**
 * Photos and videos that arrive in a chat by paste or by drag and drop,
 * rather than through the attach button.
 *
 * Both hand their files to the same place the attach button's "Photo or
 * video" does (MediaPicker.addFiles, then the picker opens with them
 * picked), so the type and size checks, the caption, the upload and the
 * measured width and height on the bubble (PR 200) are all the ones that
 * path already has. Nothing here sends anything.
 *
 * Parity note: this is a web-only path. The Expo app has no drag and drop
 * and React Native's TextInput has no paste event carrying files, so the
 * phone app attaches only through its picker. That is the platform, not a
 * choice, and it is why this lives in the web client rather than in
 * packages/core.
 */

/** The slice of a DataTransfer this reads, so a test can hand it a plain
 *  object instead of a browser one. */
export type TransferLike = {
  files?: ArrayLike<File> | null;
  items?: ArrayLike<{ kind: string; type: string; getAsFile: () => File | null }> | null;
  types?: ArrayLike<string> | null;
};

const isMedia = (f: File) => f.type.startsWith("image/") || f.type.startsWith("video/");

/**
 * The photos and videos carried by a paste or a drop, in order, with
 * anything else left out. A paste that also carries text (copying an image
 * from a web page gives both) still yields the image.
 *
 * `items` is read first because a screenshot on the clipboard shows up
 * there in every browser; `files` is the fallback for a drop, where some
 * browsers fill only that. Never both, or one file is counted twice.
 */
export function mediaFilesFrom(dt: TransferLike | null | undefined): File[] {
  if (!dt) return [];
  const fromItems: File[] = [];
  for (const item of Array.from(dt.items ?? [])) {
    if (item.kind !== "file") continue;
    const f = item.getAsFile();
    if (f && isMedia(f)) fromItems.push(f);
  }
  if (fromItems.length) return fromItems;
  return Array.from(dt.files ?? []).filter(isMedia);
}

/**
 * Whether a drag is carrying files at all. While dragging, browsers hide
 * the files themselves and expose only the list of types, so this is all
 * there is to decide on before the drop. Text or a link dragged across the
 * chat is not a file and must not light up the drop box.
 */
export function dragHasFiles(dt: Pick<TransferLike, "types"> | null | undefined): boolean {
  return Array.from(dt?.types ?? []).includes("Files");
}

/**
 * Whether a dragleave really left the area. Moving between two children
 * fires dragleave on the one left, with relatedTarget the one entered, so
 * the box would flicker off and on; it has left only when what it moved to
 * is outside (or nothing, which is the window edge).
 */
export function dragLeftArea(area: Node, to: Node | null): boolean {
  return !to || !area.contains(to);
}
