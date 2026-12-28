/** Square 256px JPEG data URL, small enough for the API. */
export async function square(file: File) {
  const bitmap = await createImageBitmap(file), side = Math.min(bitmap.width, bitmap.height);
  const canvas = Object.assign(document.createElement("canvas"), { width: 256, height: 256 });
  canvas.getContext("2d")!.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 256, 256);
  return canvas.toDataURL("image/jpeg", 0.85);
}

/** 680×240 JPEG data URL, cover-cropped, for the bot banner. */
export async function bannerImage(file: File) {
  const bitmap = await createImageBitmap(file), w = 680, h = 240;
  const scale = Math.max(w / bitmap.width, h / bitmap.height);
  const canvas = Object.assign(document.createElement("canvas"), { width: w, height: h });
  canvas.getContext("2d")!.drawImage(bitmap, (w - bitmap.width * scale) / 2, (h - bitmap.height * scale) / 2, bitmap.width * scale, bitmap.height * scale);
  return canvas.toDataURL("image/jpeg", 0.85);
}
