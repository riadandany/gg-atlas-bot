import { getAtlasAuthClient } from "@/lib/atlasAuth";

/** Shrinks an image in the browser, then sends it straight to Supabase Storage. */
export type UploadAuth = { admin: true } | { account: true };

const MAX_SIDE = 1600;

async function compress(file: File): Promise<Blob> {
  // Animated GIFs would lose their animation on a canvas.
  if (!file.type.startsWith("image/") || file.type === "image/gif") return file;
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error("تعذرت قراءة الصورة. جرّب JPG أو PNG."); });
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = Object.assign(document.createElement("canvas"), { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const toBlob = (type: string) => new Promise<Blob | null>((done) => canvas.toBlob(done, type, 0.84));
  const preferredType = file.type === "image/jpeg" || file.type === "image/png" ? file.type : "image/webp";
  let blob = await toBlob(preferredType);
  // Older Safari may return PNG when WebP was requested.
  if (!blob || (preferredType === "image/webp" && blob.type !== "image/webp")) blob = await toBlob("image/png");
  if (!blob) throw new Error("تعذر ضغط الصورة.");
  return file.size <= blob.size && scale === 1 && ["image/jpeg", "image/png", "image/webp"].includes(file.type) ? file : blob;
}

export async function uploadFile(file: File, auth: UploadAuth, onProgress?: (percent: number) => void): Promise<string> {
  const body = await compress(file);
  const admin = "admin" in auth;
  let token = "";
  if (!admin) token = (await (await getAtlasAuthClient()).auth.getSession()).data.session?.access_token || "";
  const response = await fetch(admin ? "/api/atlas/admin/uploads" : "/api/atlas/dashboard/uploads", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(admin ? {} : { Authorization: `Bearer ${token}` }) },
    body: JSON.stringify({ type: body.type, size: body.size }),
  });
  const ticket = await response.json().catch(() => ({}));
  if (!response.ok || !ticket.uploadUrl) throw new Error(ticket.error || "تعذر بدء الرفع.");
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", ticket.uploadUrl);
    xhr.setRequestHeader("Content-Type", body.type);
    xhr.setRequestHeader("cache-control", "max-age=31536000");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => (xhr.status < 300 ? resolve() : reject(new Error(`فشل رفع الملف (HTTP ${xhr.status}).`)));
    xhr.onerror = () => reject(new Error("انقطع الاتصال أثناء الرفع."));
    xhr.send(body);
  });
  return ticket.publicUrl;
}
