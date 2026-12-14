import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import type { Render } from "./photo-prep";

/**
 * Redraw a picked photo at a size, as bytes, with expo-image-manipulator.
 *
 * The same steps as the renderers in app/create.tsx, create-shot.tsx and
 * create-show.tsx, here so new callers (chat photos) share one. Bytes,
 * not a file object: supabase-js uploads zero bytes from a React Native
 * file object and reports success.
 */
export const renderWithManipulator: Render = async (uri, size, format, quality) => {
  const context = ImageManipulator.manipulate(uri);
  context.resize(size);
  const image = await context.renderAsync();
  const saved = await image.saveAsync({
    format: format === "png" ? SaveFormat.PNG : SaveFormat.JPEG,
    compress: quality,
  });
  const res = await fetch(saved.uri);
  return res.arrayBuffer();
};

/**
 * A picked photo cut to a rectangle, saved as a new full-quality JPEG the
 * rest of the flow treats as the photo (it is fitted and re-encoded again
 * by preparePhoto when posted).
 */
export async function cropWithManipulator(
  photo: { uri: string },
  rect: { originX: number; originY: number; width: number; height: number },
): Promise<{ uri: string; width: number; height: number }> {
  const context = ImageManipulator.manipulate(photo.uri);
  context.crop(rect);
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 1 });
  return { uri: saved.uri, width: saved.width, height: saved.height };
}
