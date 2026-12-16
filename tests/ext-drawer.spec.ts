import { afterEach, describe, expect, it, vi } from "vitest";
import { Drawer, type DrawerHandlers } from "../extensions/core/src/content/drawer.js";
import type { Surface } from "../extensions/core/src/content/surface.js";
import type { DeferralNotice, PinModel } from "../extensions/core/src/messages.js";

afterEach(() => {
  document.body.replaceChildren();
});

function fakeSurface(): Surface {
  return { append: (el: HTMLElement) => document.body.append(el) } as unknown as Surface;
}

function handlers(overrides: Partial<DrawerHandlers> = {}): DrawerHandlers {
  return {
    onEdit: vi.fn(),
    onRemove: vi.fn(),
    onClose: vi.fn(),
    onRevert: vi.fn(),
    onHoverComment: vi.fn(),
    onDismissNotice: vi.fn(),
    onReset: vi.fn(),
    ...overrides,
  };
}

function notice(overrides: Partial<DeferralNotice> = {}): DeferralNotice {
  return {
    commentId: "c-1",
    page: "/dashboard",
    summary: "Rework the traffic sources chart",
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

describe("Drawer notices", () => {
  it("shows nothing when there are no notices", () => {
    const surface = fakeSurface();
    const drawer = new Drawer(surface, handlers());
    drawer.setOpen(
      true,
      [],
      { mode: "local", connected: true, page: "http://localhost:3000/" },
      [],
    );
    expect(document.querySelector(".ns-notices")).toBeNull();
  });

  it("renders a notice with its page and summary on the Comments tab", () => {
    const surface = fakeSurface();
    const drawer = new Drawer(surface, handlers());
    drawer.setOpen(true, [], { mode: "local", connected: true, page: "http://localhost:3000/" }, [
      notice(),
    ]);
    expect(document.querySelector(".ns-notices-title")?.textContent).toBe("1 comment needs a plan");
    expect(document.querySelector(".ns-notice-route")?.textContent).toBe("/dashboard");
    expect(document.querySelector(".ns-notice-summary")?.textContent).toBe(
      "Rework the traffic sources chart",
    );
  });

  it("calls onDismissNotice with the comment id when Dismiss is clicked", () => {
    const onDismissNotice = vi.fn();
    const surface = fakeSurface();
    const drawer = new Drawer(surface, handlers({ onDismissNotice }));
    drawer.setOpen(true, [], { mode: "local", connected: true, page: "http://localhost:3000/" }, [
      notice({ commentId: "c-42" }),
    ]);
    const dismiss = document.querySelector<HTMLButtonElement>(".ns-notice-dismiss");
    dismiss?.click();
    expect(onDismissNotice).toHaveBeenCalledWith("c-42");
  });

  it("keeps Delete all comments in the footer and calls onReset", () => {
    const onReset = vi.fn();
    const drawer = new Drawer(fakeSurface(), handlers({ onReset }));
    drawer.setOpen(true, [], { mode: "local", connected: true, page: "http://localhost:3000/" });
    const footer = document.querySelector<HTMLElement>(".ns-drawer-footer");
    const button = footer?.querySelector<HTMLButtonElement>("button");
    expect(button?.textContent).toBe("Delete all comments");
    expect(button?.disabled).toBe(false);
    button?.click();
    expect(onReset).toHaveBeenCalledOnce();
  });

  it("hides notices on the History tab", () => {
    const surface = fakeSurface();
    const drawer = new Drawer(surface, handlers());
    drawer.setOpen(true, [], { mode: "local", connected: true, page: "http://localhost:3000/" }, [
      notice(),
    ]);
    const historyTab = Array.from(
      document.querySelectorAll<HTMLButtonElement>(".ns-drawer-tab"),
    ).find((b) => b.textContent?.startsWith("History"));
    historyTab?.click();
    expect(document.querySelector(".ns-notices")).toBeNull();
  });

  it("a deferred (wontfix) pin still appears in the Comments list alongside its notice", () => {
    const surface = fakeSurface();
    const drawer = new Drawer(surface, handlers());
    const pin: PinModel = {
      key: "c-1",
      page: "http://localhost:3000/dashboard",
      operator: "/html/body/div[1]",
      text: "Rework the traffic sources chart",
      status: "wontfix",
      kind: "comment",
      removable: false,
      route: "/dashboard",
      target: "TrafficSources",
      planFirst: false,
      hasScreenshot: false,
    };
    drawer.setOpen(
      true,
      [pin],
      { mode: "local", connected: true, page: "http://localhost:3000/" },
      [notice()],
    );
    expect(document.querySelector(".ns-notices")).not.toBeNull();
    expect(document.querySelector(".ns-drawer-item")).not.toBeNull();
  });
});

describe("Drawer editing", () => {
  const pin: PinModel = {
    key: "q-1",
    page: "http://localhost:3000/",
    operator: "/html/body/div[1]",
    text: "Original",
    status: "pending",
    kind: "comment",
    removable: true,
    route: "/",
    target: "Card",
    planFirst: false,
    hasScreenshot: false,
  };

  it("keeps the row being edited, with its draft, across a re-render", () => {
    const drawer = new Drawer(fakeSurface(), handlers());
    const ctx = { mode: "local", connected: true, page: "http://localhost:3000/" } as const;
    drawer.setOpen(true, [pin], ctx, []);
    Array.from(document.querySelectorAll<HTMLButtonElement>(".ns-drawer-item button"))
      .find((b) => b.textContent === "Edit")
      ?.click();
    const field = document.querySelector<HTMLTextAreaElement>(".ns-drawer-edit");
    if (!field) throw new Error("expected an edit field");
    field.value = "Half typed";

    drawer.render([pin], ctx, []);

    const after = document.querySelector<HTMLTextAreaElement>(".ns-drawer-edit");
    expect(after?.value).toBe("Half typed");
  });

  it("drops the edit when the pin disappears", () => {
    const drawer = new Drawer(fakeSurface(), handlers());
    const ctx = { mode: "local", connected: true, page: "http://localhost:3000/" } as const;
    drawer.setOpen(true, [pin], ctx, []);
    Array.from(document.querySelectorAll<HTMLButtonElement>(".ns-drawer-item button"))
      .find((b) => b.textContent === "Edit")
      ?.click();
    drawer.render([], ctx, []);
    expect(document.querySelector(".ns-drawer-edit")).toBeNull();
  });
});

describe("Drawer pages", () => {
  const make = (key: string, page: string): PinModel => ({
    key,
    page,
    operator: "/html/body/div[1]",
    text: key,
    status: "pending",
    kind: "comment",
    removable: true,
    route: "/",
    target: "Card",
    planFirst: false,
    hasScreenshot: false,
  });
  const ctx = { mode: "local", connected: true, page: "http://localhost:3000/b" } as const;

  it("groups comments under one heading per page, the current page first", () => {
    const drawer = new Drawer(fakeSurface(), handlers());
    drawer.setOpen(
      true,
      [
        make("a1", "http://localhost:3000/a"),
        make("b1", "http://localhost:3000/b"),
        make("a2", "http://localhost:3000/a"),
      ],
      ctx,
      [],
    );
    const headings = Array.from(document.querySelectorAll(".ns-drawer-page")).map(
      (h) => h.textContent,
    );
    expect(headings).toEqual(["This page", "/a"]);
    expect(document.querySelectorAll(".ns-drawer-item")).toHaveLength(3);
  });

  it("disables the screenshot toggle for a comment from another page", () => {
    const drawer = new Drawer(fakeSurface(), handlers());
    drawer.setOpen(true, [make("a1", "http://localhost:3000/a")], ctx, []);
    Array.from(document.querySelectorAll<HTMLButtonElement>(".ns-drawer-item button"))
      .find((b) => b.textContent === "Edit")
      ?.click();
    const box = document.querySelector<HTMLInputElement>(".ns-drawer-edit-screenshot input");
    expect(box?.disabled).toBe(true);
  });
});
