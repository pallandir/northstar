import { beforeEach, describe, expect, it, vi } from "vitest";

const bound = vi.hoisted(() => ({ origin: null as string | null }));

vi.mock("../extensions/core/src/activation.js", () => ({
  boundOrigin: async () => bound.origin,
  isOn: async () => bound.origin !== null,
  logFailure: () => undefined,
  refreshTitle: async () => undefined,
  turnOff: async () => undefined,
}));
vi.mock("../extensions/core/src/lib/browser.js", () => ({ browser: {} }));

const { handle } = await import("../extensions/core/src/handlers.js");

const SELF = "northstar-id";

function from(url: string): chrome.runtime.MessageSender {
  return {
    id: SELF,
    tab: { id: 7, url, active: true, windowId: 1 },
  } as chrome.runtime.MessageSender;
}

describe("local file binding", () => {
  beforeEach(() => {
    bound.origin = null;
  });

  it("refuses a file tab that was never turned on", async () => {
    const res = await handle({ type: "clear-all" }, from("file:///site/a.html"), SELF);
    expect(res).toMatchObject({ ok: false, error: "Northstar is not turned on for this file." });
  });

  it("refuses a different file than the one that was turned on", async () => {
    bound.origin = "file:///site/a.html";
    const res = await handle({ type: "clear-all" }, from("file:///site/b.html"), SELF);
    expect(res).toMatchObject({ ok: false, error: "Northstar is not turned on for this file." });
  });

  it("refuses a file that is not an html document even if bound", async () => {
    bound.origin = "file:///site/notes.txt";
    const res = await handle({ type: "clear-all" }, from("file:///site/notes.txt"), SELF);
    expect(res).toMatchObject({ ok: false, error: "Northstar is not turned on for this file." });
  });

  it("still lets the page ask whether it is on", async () => {
    const res = await handle({ type: "sync-active" }, from("file:///site/a.html"), SELF);
    expect(res).toEqual({ ok: true, active: false });
  });
});
