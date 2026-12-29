import type { Point, WhiteboardElement } from "@shared/types";
import { uploadImage } from "./api";
import { newId } from "./id";

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

function readDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read the image."));
    reader.readAsDataURL(file);
  });
}

/** Uploads an image and returns an element for it, in the image's own proportions, centered on a point. */
export async function createImageElement(file: File, center: Point): Promise<WhiteboardElement> {
  if (file.size > MAX_IMAGE_BYTES) throw new Error("Choose an image smaller than 8 MB.");
  const dataUrl = await readDataUrl(file);

  const image = new Image();
  image.src = dataUrl;
  try {
    await image.decode();
  } catch {
    throw new Error("Could not open this image. Choose a PNG, JPEG, WebP, GIF, or SVG file.");
  }

  let imageUrl = dataUrl;
  try {
    imageUrl = (await uploadImage(dataUrl)).url;
  } catch (error) {
    const status = (error as { status?: number })?.status;
    // Keep the image on the canvas if offline. Autosave uploads it after reconnect.
    if (status && status < 500) throw error instanceof Error ? error : new Error("Could not upload the image.");
  }

  // An SVG without a size reports 0.
  const naturalWidth = image.naturalWidth || 300;
  const naturalHeight = image.naturalHeight || 300;
  const scale = Math.min(1, 400 / naturalWidth, 400 / naturalHeight);
  const width = Math.max(16, naturalWidth * scale);
  const height = Math.max(16, naturalHeight * scale);
  return {
    id: newId(),
    type: "image",
    x: center.x - width / 2,
    y: center.y - height / 2,
    width,
    height,
    strokeColor: "#ffffff",
    strokeWidth: 1,
    imageUrl,
    points: []
  };
}
