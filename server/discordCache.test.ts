import { afterEach, expect, it, vi } from "vitest";
import { discordFetch } from "./_core/discordCache";

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it("reuses answers and survives a Discord 429", async () => {
  vi.useFakeTimers();
  const answers = [Response.json([1]), new Response("", { status: 429 })];
  const spy = vi.fn(async () => answers.shift()!);
  vi.stubGlobal("fetch", spy);
  const get = () => discordFetch("https://discord.com/x", { headers: { Authorization: "a" } }, true).then((r) => r.json());
  expect(await Promise.all([get(), get()])).toEqual([[1], [1]]);
  expect(await get()).toEqual([1]);
  expect(spy).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(120_000);
  expect(await get()).toEqual([1]);
  expect(spy).toHaveBeenCalledTimes(2);
});
