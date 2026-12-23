import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import type { Render, RenderWide } from "@/profile/avatar-upload";

/** A photo rendered square at `edge` px, as JPEG bytes. */
export const render: Render = async (uri, edge) => renderSized(uri, edge, edge, 0.85);

/** A banner rendered at the web's 1080 × 360, as JPEG bytes (the web's cropper writes 0.9). */
export const renderWide: RenderWide = async (uri, width, height) => renderSized(uri, width, height, 0.9);

async function renderSized(uri: string, width: number, height: number, compress: number): Promise<ArrayBuffer> {
  const context = ImageManipulator.manipulate(uri);
  context.resize({ width, height });
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress });
  const res = await fetch(saved.uri);
  return res.arrayBuffer();
}
