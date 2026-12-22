import { describe, expect, it } from "vitest";
import { atlasGuildInviteUrl } from "./atlasAuth";

describe("atlasGuildInviteUrl", () => {
  it("targets only the selected guild using the ATLAS application", () => {
    const url = new URL(atlasGuildInviteUrl("1581042817529155594"));
    expect(url.origin + url.pathname).toBe("https://discord.com/oauth2/authorize");
    expect(url.searchParams.get("client_id")).toBe("1584606026991403131");
    expect(url.searchParams.get("guild_id")).toBe("1581042817529155594");
    expect(url.searchParams.get("disable_guild_select")).toBe("true");
    expect(url.searchParams.get("scope")).toBe("bot");
    expect(url.searchParams.get("permissions")).toBe("8");
    expect(url.searchParams.get("integration_type")).toBe("0");
  });
});
