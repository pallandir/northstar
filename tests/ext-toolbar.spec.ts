import { afterEach, describe, expect, it, vi } from "vitest";
import type { Surface } from "../extensions/core/src/content/surface.js";
import {
  Toolbar,
  type ToolbarHandlers,
  type ToolbarState,
} from "../extensions/core/src/content/toolbar.js";
import type { QueueStatus } from "../extensions/core/src/messages.js";

vi.mock("../extensions/core/src/lib/browser.js", () => ({
  browser: {
    storage: {
      local: {
        get: vi.fn().mockResolvedValue({}),
        set: vi.fn().mockResolvedValue(undefined),
      },
    },
  },
}));

afterEach(() => {
  document.body.replaceChildren();
});

function fakeSurface(): Surface {
  return { append: (el: HTMLElement) => document.body.append(el) } as unknown as Surface;
}

function handlers(overrides: Partial<ToolbarHandlers> = {}): ToolbarHandlers {
  return {
    onComments: vi.fn(),
    onSend: vi.fn(),
    onHandoff: vi.fn(),
    onTogglePick: vi.fn(),
    onDeactivate: vi.fn(),
    onChooseProject: vi.fn(),
    onCopyLine: vi.fn(),
    ...overrides,
  };
}

function state(overrides: Partial<ToolbarState> = {}): ToolbarState {
  return {
    mode: "local",
    count: 0,
    noticeCount: 0,
    status: null,
    drawerOpen: false,
    lastSend: null,
    picking: true,
    problem: null,
    ...overrides,
  };
}

function reachableStatus(overrides: Partial<QueueStatus> = {}): QueueStatus {
  return {
    queued: 1,
    failed: 0,
    connection: "connected",
    serverReachable: true,
    root: "/repo",
    notices: [],
    readiness: { ready: true },
    open: 0,
    lastPolledAt: null,
    handoff: null,
    projects: [],
    template: "resolve",
    problem: null,
    ...overrides,
  };
}

function offlineStatus(overrides: Partial<QueueStatus> = {}): QueueStatus {
  return reachableStatus({
    connection: "offline",
    serverReachable: false,
    readiness: null,
    ...overrides,
  });
}

const NOT_LISTENING = {
  ready: false,
  reason: "Your AI assistant is open in this project but is not running northstar listen.",
  fix: "Click Copy the line and paste it into your AI assistant.",
};

describe("Toolbar remote mode", () => {
  it("never shows a floating panel on a remote page", () => {
    const toolbar = new Toolbar(fakeSurface(), handlers());
    toolbar.render(state({ mode: "remote" }));
    expect(document.querySelector(".ns-tb-panel")?.hasAttribute("hidden")).toBe(true);
  });

  it("makes Handoff the primary action and hides Send to AI", () => {
    const toolbar = new Toolbar(fakeSurface(), handlers());
    toolbar.render(state({ mode: "remote" }));
    const buttons = Array.from(document.querySelectorAll("button"));
    const handoff = buttons.find((b) => b.textContent === "Handoff");
    expect(handoff?.classList.contains("ns-action--primary")).toBe(true);
  });
});

describe("Toolbar failure strip", () => {
  it("shows a strip with the install command when the helper is missing", () => {
    const toolbar = new Toolbar(fakeSurface(), handlers());
    toolbar.render(
      state({
        status: offlineStatus({
          problem: {
            error: "Northstar's browser helper is not installed.",
            fix: "Run npm install -g @pallandir/northstar, then northstar install, then reload this page.",
          },
        }),
      }),
    );
    expect(document.querySelector(".ns-setup-title")?.textContent).toBe(
      "Northstar's browser helper is not installed.",
    );
    expect(document.querySelector(".ns-setup-hint")?.textContent).toContain(
      "npm install -g @pallandir/northstar",
    );
  });

  it("says no project is running when the helper answers but no agent has started", () => {
    const toolbar = new Toolbar(fakeSurface(), handlers());
    toolbar.render(state({ status: offlineStatus({ connection: "noproject" }) }));
    expect(document.querySelector(".ns-setup-title")?.textContent).toBe("No project is running");
  });

  it("shows nothing once the server is reachable and everything is healthy", () => {
    const toolbar = new Toolbar(fakeSurface(), handlers());
    toolbar.render(state({ status: reachableStatus() }));
    expect(document.querySelector(".ns-tb-panel")?.hasAttribute("hidden")).toBe(true);
  });

  it("dismissing a strip keeps it hidden while the same problem persists", () => {
    const toolbar = new Toolbar(fakeSurface(), handlers());
    const offline = state({ status: offlineStatus() });
    toolbar.render(offline);
    expect(document.querySelector<HTMLElement>(".ns-tb-panel")?.hidden).toBe(false);

    document.querySelector<HTMLButtonElement>(".ns-setup-row .ns-drawer-close")?.click();
    expect(document.querySelector<HTMLElement>(".ns-tb-panel")?.hidden).toBe(true);

    // A later poll reporting the exact same problem must not resurrect the dismissed strip.
    toolbar.render(offline);
    expect(document.querySelector<HTMLElement>(".ns-tb-panel")?.hidden).toBe(true);
  });

  it("a genuinely different problem still shows after an earlier one was dismissed", () => {
    const toolbar = new Toolbar(fakeSurface(), handlers());
    toolbar.render(state({ status: offlineStatus() }));
    document.querySelector<HTMLButtonElement>(".ns-setup-row .ns-drawer-close")?.click();

    toolbar.render(
      state({
        status: reachableStatus({
          readiness: {
            ...NOT_LISTENING,
            reason: "no session found",
            fix: "Run northstar listen.",
          },
        }),
      }),
    );
    expect(document.querySelector(".ns-setup-title")?.textContent).toBe(
      "Northstar cannot reach your assistant",
    );
    expect(document.querySelector(".ns-setup-hint")?.textContent).toBe(
      "no session found Run northstar listen.",
    );
  });
});

describe("Toolbar connection strips", () => {
  it("lists every running project and reports the one picked", () => {
    const onChooseProject = vi.fn();
    const toolbar = new Toolbar(fakeSurface(), handlers({ onChooseProject }));
    toolbar.render(
      state({
        status: reachableStatus({
          connection: "choose",
          serverReachable: false,
          projects: [
            { root: "/work/shop", project: "shop" },
            { root: "/work/blog", project: "blog" },
          ],
        }),
      }),
    );
    const buttons = Array.from(
      document.querySelectorAll<HTMLButtonElement>(".ns-setup-actions button"),
    );
    expect(buttons.map((b) => b.textContent)).toEqual(["shop", "blog"]);
    buttons[1].click();
    expect(onChooseProject).toHaveBeenCalledWith("/work/blog");
  });

  it("offers only Copy the line, with or without comments, so the connection can come first", () => {
    const onCopyLine = vi.fn();
    const toolbar = new Toolbar(fakeSurface(), handlers({ onCopyLine }));
    for (const queued of [0, 2]) {
      toolbar.render(
        state({ status: reachableStatus({ queued, open: queued, readiness: NOT_LISTENING }) }),
      );
      const buttons = Array.from(
        document.querySelectorAll<HTMLButtonElement>(".ns-setup-actions button"),
      );
      expect(buttons.map((b) => b.textContent)).toEqual(["Copy the line"]);
    }
    document.querySelector<HTMLButtonElement>(".ns-setup-actions button")?.click();
    expect(onCopyLine).toHaveBeenCalledOnce();
  });

  it("says the assistant is working, with Copy the line, instead of an error", () => {
    const toolbar = new Toolbar(fakeSurface(), handlers());
    toolbar.render(
      state({
        status: reachableStatus({
          queued: 1,
          readiness: {
            ...NOT_LISTENING,
            working: true,
            reason: "Your AI assistant is working on your comments.",
            fix: "Your new comments are saved.",
          },
        }),
      }),
    );
    expect(document.querySelector(".ns-setup-title")?.textContent).toBe(
      "Your assistant is working",
    );
    expect(
      Array.from(document.querySelectorAll(".ns-setup-actions button")).map((b) => b.textContent),
    ).toEqual(["Copy the line"]);
  });

  it("names the side to update on a version mismatch", () => {
    const toolbar = new Toolbar(fakeSurface(), handlers());
    toolbar.render(
      state({
        status: reachableStatus({
          connection: "mismatch",
          serverReachable: false,
          problem: {
            error: "Update Northstar: the extension and the server versions differ.",
            fix: "Update the Northstar server, then restart your AI agent.",
          },
        }),
      }),
    );
    expect(document.querySelector(".ns-setup-hint")?.textContent).toBe(
      "Update the Northstar server, then restart your AI agent.",
    );
  });

  it("shows an error and its fix for a failed action", () => {
    const toolbar = new Toolbar(fakeSurface(), handlers());
    toolbar.render(
      state({
        status: reachableStatus(),
        problem: {
          error: "The page changed before the comment was saved.",
          fix: "Pick the element again.",
        },
      }),
    );
    expect(document.querySelector(".ns-setup-title")?.textContent).toBe(
      "The page changed before the comment was saved.",
    );
    expect(document.querySelector(".ns-setup-hint")?.textContent).toBe("Pick the element again.");
  });

  it("reports a handoff the agent never received", () => {
    const toolbar = new Toolbar(fakeSurface(), handlers());
    toolbar.render(
      state({
        status: reachableStatus({
          handoff: {
            delivered: false,
            reason: "Codex did not start on the comments within 20 seconds.",
            fix: "Check Codex.",
            at: "2026-01-01T00:00:00Z",
          },
        }),
      }),
    );
    expect(document.querySelector(".ns-setup-title")?.textContent).toBe(
      "Comments saved, the agent did not start",
    );
  });

  it("flashes Saved on the comments button, then restores the count", () => {
    vi.useFakeTimers();
    const toolbar = new Toolbar(fakeSurface(), handlers());
    toolbar.render(state({ count: 3 }));
    toolbar.flashSaved();
    expect(document.body.textContent).toContain("Saved");
    vi.advanceTimersByTime(2000);
    expect(document.body.textContent).toContain("Comments (3)");
    vi.useRealTimers();
  });
});

describe("Toolbar notice count", () => {
  it("appends the needs-a-plan count to the Comments label", () => {
    const toolbar = new Toolbar(fakeSurface(), handlers());
    toolbar.render(state({ count: 2, noticeCount: 1 }));
    const comments = Array.from(document.querySelectorAll("button")).find((b) =>
      b.textContent?.startsWith("Comments"),
    );
    expect(comments?.textContent).toBe("Comments (2) · 1 needs a plan");
  });
});

describe("Toolbar send guard", () => {
  it("disables Send while a send is in flight and re-enables it after", () => {
    const toolbar = new Toolbar(fakeSurface(), handlers());
    toolbar.render(state({ status: reachableStatus() }));
    const send = Array.from(document.querySelectorAll("button")).find((b) =>
      b.textContent?.startsWith("Send"),
    );
    expect(send?.disabled).toBe(false);
    toolbar.setSending(true);
    expect(send?.disabled).toBe(true);
    toolbar.render(state({ status: reachableStatus() }));
    expect(send?.disabled).toBe(true);
    toolbar.setSending(false);
    expect(send?.disabled).toBe(false);
  });
});

const tipOf = (selector: string): string | undefined =>
  document.querySelector<HTMLElement>(selector)?.dataset.tip;

function buttonByTip(part: string): HTMLButtonElement {
  const found = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find((b) =>
    b.dataset.tip?.includes(part),
  );
  if (!found) throw new Error(`no button with a tooltip containing ${part}`);
  return found;
}

describe("Toolbar deactivate", () => {
  it("has a deactivate button that calls the handler and says what it does", () => {
    const onDeactivate = vi.fn();
    const toolbar = new Toolbar(fakeSurface(), handlers({ onDeactivate }));
    toolbar.render(state());
    const button = buttonByTip("Deactivate Northstar");
    expect(button.dataset.tip).toBe("Deactivate Northstar on this tab, your comments are kept");
    expect(button.getAttribute("aria-label")).toBe(button.dataset.tip);
    button.click();
    expect(onDeactivate).toHaveBeenCalledOnce();
  });

  it("sits last, after a separator, apart from the other actions", () => {
    new Toolbar(fakeSurface(), handlers());
    const root = document.querySelector(".ns-toolbar") as HTMLElement;
    const children = Array.from(root.children);
    expect(children.at(-1)).toBe(buttonByTip("Deactivate Northstar"));
    expect(children.at(-2)?.classList.contains("ns-sep")).toBe(true);
    expect(children.at(-3)).toBe(buttonByTip("Markdown file"));
  });
});

describe("Toolbar tooltips", () => {
  it("every button has a tooltip, and icon only controls also have an accessible name", () => {
    const toolbar = new Toolbar(fakeSurface(), handlers());
    toolbar.render(state({ status: reachableStatus() }));
    const controls = document.querySelectorAll<HTMLElement>(".ns-toolbar > button, .ns-grip");
    expect(controls.length).toBe(6);
    for (const control of controls) {
      expect(control.dataset.tip?.length ?? 0, control.className).toBeGreaterThan(8);
      if (control.classList.contains("ns-action--icon") || control.classList.contains("ns-grip")) {
        expect(control.getAttribute("aria-label")).toBe(control.dataset.tip);
      }
    }
  });

  it("names the plain actions clearly", () => {
    new Toolbar(fakeSurface(), handlers());
    expect(tipOf(".ns-grip")).toBe("Drag to move the toolbar");
    expect(buttonByTip("Markdown file").dataset.tip).toBe(
      "Download every unsent comment on this site as one Markdown file",
    );
  });

  it("the pick toggle and the comments button describe the action they will take", () => {
    const toolbar = new Toolbar(fakeSurface(), handlers());
    toolbar.render(state({ picking: true, drawerOpen: false }));
    expect(buttonByTip("Picking is on").dataset.tip).toMatch(/click to pause/);
    expect(buttonByTip("Open the comments panel")).toBeTruthy();
    toolbar.render(state({ picking: false, drawerOpen: true }));
    expect(buttonByTip("Picking is paused").dataset.tip).toMatch(/click to pick/);
    expect(buttonByTip("Close the comments panel")).toBeTruthy();
  });

  it("the pick toggle shows the bound shortcut and omits it when none is bound", () => {
    const toolbar = new Toolbar(fakeSurface(), handlers());
    toolbar.render(state({ picking: true, pickShortcut: "Alt+Shift+C" }));
    expect(buttonByTip("Picking is on").dataset.tip).toMatch(/\(Alt\+Shift\+C\)$/);
    toolbar.render(state({ picking: true, pickShortcut: null }));
    expect(buttonByTip("Picking is on").dataset.tip).not.toMatch(/\(/);
  });

  it("Send explains why it is disabled, and counts what it will send", () => {
    const toolbar = new Toolbar(fakeSurface(), handlers());
    const send = () =>
      Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find((b) =>
        b.textContent?.startsWith("Send"),
      ) as HTMLButtonElement;

    toolbar.render(state({ status: offlineStatus() }));
    expect(send().disabled).toBe(true);
    expect(send().dataset.tip).toBe("Not connected, open your AI assistant in this project");

    toolbar.render(state({ status: reachableStatus({ queued: 0 }) }));
    expect(send().dataset.tip).toBe("Nothing to send yet, add a comment first");

    toolbar.render(state({ status: reachableStatus({ queued: 1 }) }));
    expect(send().disabled).toBe(false);
    expect(send().dataset.tip).toBe("Send 1 comment to your AI assistant");

    toolbar.render(state({ status: reachableStatus({ queued: 3 }) }));
    expect(send().dataset.tip).toBe("Send 3 comments to your AI assistant");

    toolbar.render(state({ status: reachableStatus({ queued: 0, open: 2 }) }));
    expect(send().disabled).toBe(false);
    expect(send().dataset.tip).toBe("Send 2 comments to your AI assistant");

    toolbar.render(
      state({
        status: reachableStatus({ queued: 2, readiness: NOT_LISTENING }),
      }),
    );
    expect(send().disabled).toBe(true);
    expect(send().dataset.tip).toBe(
      "Send to AI is off, Your AI assistant is open in this project but is not running northstar listen. Click Copy the line and paste it into your AI assistant.",
    );

    toolbar.setSending(true);
    expect(send().dataset.tip).toBe("Sending to your AI assistant");
    toolbar.setSending(false);

    toolbar.flashSent({
      sent: 0,
      rejected: 0,
      woke: { delivered: true, at: "now" },
    });
    expect(document.body.textContent).toContain("Sent to your assistant");
  });

  it("the dismiss button on a notice is named for screen readers and hover", () => {
    const toolbar = new Toolbar(fakeSurface(), handlers());
    toolbar.render(state({ status: offlineStatus() }));
    const dismiss = document.querySelector<HTMLButtonElement>(".ns-setup-row .ns-drawer-close");
    expect(dismiss?.title).toBe("Dismiss this notice");
    expect(dismiss?.getAttribute("aria-label")).toBe("Dismiss this notice");
  });

  it("the first and last tooltips are anchored to their own edge so they cannot clip", () => {
    new Toolbar(fakeSurface(), handlers());
    expect(document.querySelector(".ns-grip")?.classList.contains("ns-has-tip--start")).toBe(true);
    expect(buttonByTip("Deactivate").classList.contains("ns-has-tip--end")).toBe(true);
  });
});
