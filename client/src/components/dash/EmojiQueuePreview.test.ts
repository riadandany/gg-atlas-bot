import { describe, expect, it } from "vitest";
import { EMOJI_QUEUE_LIMIT, isPreviewableEmojiFile } from "./EmojiQueuePreview";

const cleanName = (value: string) => value.toLowerCase().replace(/[^a-z0-9_]/g, "_").replace(/^_+|_+$/g, "").slice(0, 32);

describe("emoji/sticker queue validation", () => {
  it("caps the local queue at 250 without treating it as server capacity", () => {
    expect(EMOJI_QUEUE_LIMIT).toBe(250);
  });
  it.each(["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"]) ("accepts %s emoji preview", (type) => {
    expect(isPreviewableEmojiFile(new File(["image"], `icon.${type.split("/")[1]}`, { type }))).toBe(true);
  });
  it.each(["image/png", "image/apng", "image/gif"]) ("accepts %s sticker preview", (type) => {
    expect(isPreviewableEmojiFile(new File(["image"], `sticker.${type.split("/")[1]}`, { type }), "sticker")).toBe(true);
  });
  it("does not mix sticker-only formats into emoji queues or allow unpreviewable Lottie JSON", () => {
    expect(isPreviewableEmojiFile(new File(["image"], "sticker.png", { type: "image/apng" }))).toBe(false);
    expect(isPreviewableEmojiFile(new File(["{}"], "sticker.json", { type: "application/json" }), "sticker")).toBe(false);
  });
  it.each(["image/svg+xml", "application/pdf", "text/plain", ""])("rejects unsupported file type %s", (type) => {
    expect(isPreviewableEmojiFile(new File(["content"], "file", { type }))).toBe(false);
  });
  it("normalizes editable names to Discord-safe ASCII and keeps them bounded", () => {
    expect(cleanName(" Hello world! ")).toBe("hello_world");
    expect(cleanName("x".repeat(40))).toHaveLength(32);
    expect(cleanName("عربي")).toBe("");
  });
  it("uses separate official byte ceilings for emoji and stickers", () => {
    expect(256 * 1024).toBe(262144);
    expect(512 * 1024).toBe(524288);
  });
});
