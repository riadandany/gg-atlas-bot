import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BOT_SETTINGS } from "../shared/botSettings";
import { cleanSettings } from "./_core/atlasBotSync";

const channels = new Set(["111111111111111111"]);
const roles = new Set(["222222222222222222"]);
const ok = (s: object) => cleanSettings(s, channels, roles, { voice: new Set(["333333333333333333"]), categories: new Set() }) !== null;

describe("dashboard settings", () => {
  it("site and bot share the same list", () => {
    expect(JSON.parse(readFileSync(new URL("../bot/settings_schema.json", import.meta.url), "utf8"))).toEqual(BOT_SETTINGS);
  });
  it("accepts valid values", () => {
    expect(ok({ anti_spam: true, spam_threshold: 6, log_channel: "111111111111111111", birthday_role: null, tempvoice_hub_id: "333333333333333333" })).toBe(true);
    expect(ok({ autoreplies: [{ trigger: "مرحبا", reply: "أهلاً", exact: false }], raid_mode: "notify", allowed_domains: ["example.com"] })).toBe(true);
    expect(ok({ assistant_request: "فعل التذاكر والسجلات", assistant_reply: "", do_tickets: true, azkar_enabled: true, azkar_channel: "111111111111111111", azkar_minutes: "30" })).toBe(true);
    expect(ok({ giveaway_start: { channel: "111111111111111111", prize: "Nitro", minutes: 60, winners: 1 } })).toBe(true);
    expect(ok({ giveaway_start: { channel: "111111111111111111", prize: "Nitro", description: "اشتراك شهر", image: "https://example.com/prize.png", action_id: "giveaway-action-1234567890", minutes: 60, winners: 1 } })).toBe(true);
    const controls = { claim: { label: "استلام", emoji: "🧑‍💻", color: "secondary" }, close: { label: "إغلاق", emoji: "🔒", color: "danger" } };
    expect(ok({ ticket_controls: controls })).toBe(true); // older dashboard payload
    expect(ok({ ticket_controls: { ...controls, allow_user_close: true } })).toBe(true);
    expect(ok({ ticket_controls: { ...controls, allow_user_close: false } })).toBe(true);
    expect(ok({ ticket_controls: { ...controls, allow_user_close: "false" } })).toBe(false);
  });
  it("rejects values outside the list or range", () => {
    for (const bad of [{ spam_threshold: 99 }, { log_channel: "999" }, { raid_mode: "ban" }, { emergency_active: true }, { tempvoice_hub_id: "111111111111111111" },
      { giveaway_start: { channel: "999", prize: "x", minutes: 1, winners: 1 } },
      { giveaway_start: { channel: "111111111111111111", prize: "Nitro", minutes: 1, winners: 1, action_id: "bad id" } },
      { giveaway_start: { channel: "111111111111111111", prize: "Nitro", minutes: 1, winners: 1, image: "http://example.com/prize.png" } },
      { send_message: { channel: "111111111111111111", title: "", text: "", color: "#000000", image: "" } },
      { azkar_minutes: "45" }, { do_tickets: "yes" }]) expect(ok(bad), JSON.stringify(bad)).toBe(false);
  });
});
