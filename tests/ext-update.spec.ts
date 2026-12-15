import { beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeHost } from "./ext-native-host.js";

const runtime = (globalThis as unknown as { chrome: { runtime: Record<string, unknown> } }).chrome
  .runtime;

beforeEach(() => {
  vi.resetModules();
  runtime.reload = vi.fn();
});

describe("applying a store update", () => {
  it("reloads at once when the helper is idle and closes its port first", async () => {
    const fake = installFakeHost(() => "ok");
    const { request } = await import("../extensions/core/src/lib/native.js");
    await request("system.info");
    const { applyUpdate } = await import("../extensions/core/src/update.js");
    await applyUpdate();
    expect(runtime.reload).toHaveBeenCalledOnce();
    expect(fake.connections).toBe(1);
  });

  it("does not reload while a request is still in flight", async () => {
    installFakeHost(() => "ok");
    const { request } = await import("../extensions/core/src/lib/native.js");
    const { applyUpdate } = await import("../extensions/core/src/update.js");
    const answer = request("system.info");
    const update = applyUpdate();
    expect(runtime.reload).not.toHaveBeenCalled();
    await answer;
    await update;
    expect(runtime.reload).toHaveBeenCalledOnce();
  });
});
