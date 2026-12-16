import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type InspectorSubmission,
  buildInspector,
} from "../extensions/core/src/content/inspector.js";

const teardowns: Array<() => void> = [];
afterEach(async () => {
  await new Promise((resolve) => requestAnimationFrame(resolve));
  for (const fn of teardowns.splice(0)) fn();
});

function mount<T extends Element>(el: T): T {
  document.body.appendChild(el);
  teardowns.push(() => document.body.contains(el) && document.body.removeChild(el));
  return el;
}

function must<T>(value: T | null | undefined): T {
  if (value == null) throw new Error("expected a value");
  return value;
}

function tabButton(panel: HTMLElement, label: string): HTMLButtonElement {
  const btn = Array.from(panel.querySelectorAll<HTMLButtonElement>(".ns-inspector-tab")).find(
    (b) => b.textContent === label,
  );
  if (!btn) throw new Error(`no tab button labelled ${label}`);
  return btn;
}

function typeInEditor(panel: HTMLElement, html: string): void {
  const dom = must(panel.querySelector<HTMLElement>(".ProseMirror")) as unknown as {
    editor: { commands: { setContent: (content: string) => boolean } };
  };
  dom.editor.commands.setContent(`<p>${html}</p>`);
}

function saveButton(panel: HTMLElement): HTMLButtonElement {
  return must(panel.querySelector<HTMLButtonElement>(".ns-btn--primary"));
}

describe("buildInspector", () => {
  it("shows four tabs by default: Comment, Text, Colour, Remove", () => {
    const el = mount(document.createElement("div"));
    const { panel } = buildInspector(el, vi.fn(), vi.fn());
    const labels = Array.from(panel.querySelectorAll(".ns-inspector-tab")).map(
      (b) => b.textContent,
    );
    expect(labels).toEqual(["Comment", "Text", "Colour", "Remove"]);
  });

  it("saves a remove request with a fixed prompt and no typing", async () => {
    const el = mount(document.createElement("div"));
    const onSubmit = vi.fn<(result: InspectorSubmission) => void>();
    const { panel } = buildInspector(el, onSubmit, vi.fn());
    tabButton(panel, "Remove").click();
    saveButton(panel).click();
    await Promise.resolve();
    expect(onSubmit).toHaveBeenCalledTimes(1);
    const [submission] = onSubmit.mock.calls[0];
    expect(submission.operation).toEqual({ type: "remove", property: null, from: null, to: null });
    expect(submission.comment).toMatch(/^Remove this element/);
  });

  it("hides the tab strip in editOnly mode", () => {
    const el = mount(document.createElement("div"));
    const { panel } = buildInspector(el, vi.fn(), vi.fn(), { editOnly: true });
    expect(panel.querySelector(".ns-inspector-tabs")).toBeNull();
  });

  it("renders no target header and keeps component and source details out of the panel", () => {
    const el = mount(document.createElement("div"));
    const { panel } = buildInspector(el, vi.fn(), vi.fn());
    expect(panel.querySelector(".ns-inspector-target")).toBeNull();
    expect(panel.querySelector(".ns-inspector-target-name")).toBeNull();
  });

  it("caps the comment at 4000 characters", () => {
    const el = mount(document.createElement("div"));
    const { panel } = buildInspector(el, vi.fn(), vi.fn());
    expect(must(panel.querySelector("textarea")).maxLength).toBe(4000);
  });

  it("closes from Escape without needing focus on a control", () => {
    const el = mount(document.createElement("div"));
    const onCancel = vi.fn();
    const { panel } = buildInspector(el, vi.fn(), onCancel);
    panel.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(onCancel).toHaveBeenCalledOnce();
  });

  describe("comment tab", () => {
    it("does not submit an empty comment and says what to do", () => {
      const el = mount(document.createElement("div"));
      const onSubmit = vi.fn();
      const onCancel = vi.fn();
      const { panel } = buildInspector(el, onSubmit, onCancel);
      saveButton(panel).click();
      expect(onSubmit).not.toHaveBeenCalled();
      expect(onCancel).not.toHaveBeenCalled();
      expect(must(panel.querySelector(".ns-hint")).textContent).toBe("Write a comment first.");
    });

    it("submits the trimmed comment as a comment operation", () => {
      const el = mount(document.createElement("div"));
      const onSubmit = vi.fn<(r: InspectorSubmission) => void>();
      const { panel } = buildInspector(el, onSubmit, vi.fn());
      const textarea = must(panel.querySelector("textarea"));
      textarea.value = "  Make this a table  ";
      saveButton(panel).click();
      expect(onSubmit).toHaveBeenCalledWith({
        comment: "Make this a table",
        operation: { type: "comment", property: null, from: null, to: null },
        planFirst: false,
        attachScreenshot: false,
        attachments: [],
        removedAttachments: [],
      });
    });

    it("carries the initial planFirst/attachScreenshot toggles through to the payload", () => {
      const el = mount(document.createElement("div"));
      const onSubmit = vi.fn<(r: InspectorSubmission) => void>();
      const { panel } = buildInspector(el, onSubmit, vi.fn(), {
        initialPlanFirst: true,
        initialAttachScreenshot: true,
      });
      must(panel.querySelector("textarea")).value = "hi";
      saveButton(panel).click();
      const result = onSubmit.mock.calls[0][0];
      expect(result.planFirst).toBe(true);
      expect(result.attachScreenshot).toBe(true);
    });
  });

  it("attaches the selected area as a chip and lets you remove it", async () => {
    const el = mount(document.createElement("div"));
    const onSubmit = vi.fn<(r: InspectorSubmission) => void>();
    const { panel } = buildInspector(el, onSubmit, vi.fn());
    const labels = Array.from(panel.querySelectorAll(".ns-attach-add")).map((b) => b.textContent);
    expect(labels).toEqual(["Add reference", "Attach selected area"]);
    const area = must(panel.querySelectorAll<HTMLButtonElement>(".ns-attach-add")[1]);
    area.click();
    expect(panel.querySelector(".ns-chip-name")?.textContent).toBe("Selected area");
    expect(area.hidden).toBe(true);
    must(panel.querySelector<HTMLButtonElement>(".ns-chip-remove")).click();
    expect(panel.querySelector(".ns-chip")).toBeNull();
    area.click();
    must(panel.querySelector("textarea")).value = "Tighten the spacing";
    saveButton(panel).click();
    await Promise.resolve();
    expect(onSubmit.mock.calls[0]?.[0].attachScreenshot).toBe(true);
  });

  describe("saving with the keyboard", () => {
    function press(target: Element, init: KeyboardEventInit): KeyboardEvent {
      const event = new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
        ...init,
      });
      target.dispatchEvent(event);
      return event;
    }

    it("saves the comment on a plain Enter in the comment box", () => {
      const el = mount(document.createElement("div"));
      const onSubmit = vi.fn<(r: InspectorSubmission) => void>();
      const { panel } = buildInspector(el, onSubmit, vi.fn());
      const textarea = must(panel.querySelector("textarea"));
      textarea.value = "Make this calmer";
      const event = press(textarea, {});
      expect(onSubmit).toHaveBeenCalledOnce();
      expect(onSubmit.mock.calls[0][0].comment).toBe("Make this calmer");
      expect(event.defaultPrevented).toBe(true);
    });

    it("keeps Shift+Enter for a new line and does not save", () => {
      const el = mount(document.createElement("div"));
      const onSubmit = vi.fn();
      const { panel } = buildInspector(el, onSubmit, vi.fn());
      const textarea = must(panel.querySelector("textarea"));
      textarea.value = "line one";
      const event = press(textarea, { shiftKey: true });
      expect(onSubmit).not.toHaveBeenCalled();
      expect(event.defaultPrevented).toBe(false);
    });

    it("still saves on Cmd+Enter and Ctrl+Enter", () => {
      for (const init of [{ metaKey: true }, { ctrlKey: true }]) {
        const el = mount(document.createElement("div"));
        const onSubmit = vi.fn();
        const { panel } = buildInspector(el, onSubmit, vi.fn());
        const textarea = must(panel.querySelector("textarea"));
        textarea.value = "hi";
        press(textarea, init);
        expect(onSubmit).toHaveBeenCalledOnce();
      }
    });

    it("does not save while an input method is composing", () => {
      const el = mount(document.createElement("div"));
      const onSubmit = vi.fn();
      const { panel } = buildInspector(el, onSubmit, vi.fn());
      const textarea = must(panel.querySelector("textarea"));
      textarea.value = "ni";
      press(textarea, { isComposing: true });
      expect(onSubmit).not.toHaveBeenCalled();
    });

    it("leaves an empty comment open instead of closing the popover", () => {
      const el = mount(document.createElement("div"));
      const onSubmit = vi.fn();
      const onCancel = vi.fn();
      const { panel } = buildInspector(el, onSubmit, onCancel);
      press(must(panel.querySelector("textarea")), {});
      expect(onSubmit).not.toHaveBeenCalled();
      expect(onCancel).not.toHaveBeenCalled();
    });

    it("does not hijack Enter on a button, so Cancel and the toggles keep working", () => {
      const el = mount(document.createElement("div"));
      const onSubmit = vi.fn();
      const { panel } = buildInspector(el, onSubmit, vi.fn());
      must(panel.querySelector("textarea")).value = "hi";
      const event = press(saveButton(panel), {});
      expect(onSubmit).not.toHaveBeenCalled();
      expect(event.defaultPrevented).toBe(false);
    });

    it("saves a text change from the text editor on Cmd+Enter and keeps plain Enter for a new line", () => {
      const el = mount(document.createElement("button"));
      el.textContent = "New report";
      const onSubmit = vi.fn<(r: InspectorSubmission) => void>();
      const { panel } = buildInspector(el, onSubmit, vi.fn());
      tabButton(panel, "Text").click();
      typeInEditor(panel, "Create report");
      const editorDom = must(panel.querySelector<HTMLElement>(".ProseMirror"));
      press(editorDom, {});
      expect(onSubmit).not.toHaveBeenCalled();
      press(editorDom, { metaKey: true });
      expect(onSubmit).toHaveBeenCalledOnce();
      expect(onSubmit.mock.calls[0][0].operation.type).toBe("text");
    });

    it("tells the user how to save", () => {
      const el = mount(document.createElement("div"));
      const { panel } = buildInspector(el, vi.fn(), vi.fn());
      expect(must(panel.querySelector(".ns-hint")).textContent).toBe("Enter saves, Esc cancels");
    });
  });

  describe("text tab", () => {
    const type = typeInEditor;

    it("live-applies to a leaf element as you type", () => {
      const el = mount(document.createElement("span"));
      el.textContent = "Submit";
      const { panel } = buildInspector(el, vi.fn(), vi.fn());
      tabButton(panel, "Text").click();
      type(panel, "Save changes");
      expect(el.textContent).toBe("Save changes");
    });

    it("keeps the original text on the page while the editor is empty", () => {
      const el = mount(document.createElement("span"));
      el.textContent = "Submit";
      const { panel } = buildInspector(el, vi.fn(), vi.fn());
      tabButton(panel, "Text").click();
      type(panel, "Save changes");
      type(panel, "");
      expect(el.textContent).toBe("Submit");
      type(panel, "Send");
      expect(el.textContent).toBe("Send");
    });

    it("previews bold and a new line on the page", () => {
      const el = mount(document.createElement("p"));
      el.textContent = "Welcome";
      const { panel } = buildInspector(el, vi.fn(), vi.fn());
      tabButton(panel, "Text").click();
      type(panel, "<strong>Welcome</strong><br>back");
      expect(el.innerHTML).toBe("<strong>Welcome</strong><br>back");
    });

    it("reverts the live preview on cancel", () => {
      const el = mount(document.createElement("span"));
      el.textContent = "Submit";
      const onCancel = vi.fn();
      const { panel } = buildInspector(el, vi.fn(), onCancel);
      tabButton(panel, "Text").click();
      type(panel, "Save changes");
      panel.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      expect(el.textContent).toBe("Submit");
      expect(onCancel).toHaveBeenCalledOnce();
    });

    it("formats the whole text when nothing is selected", () => {
      const el = mount(document.createElement("h1"));
      el.textContent = "Create the life you love";
      const { panel } = buildInspector(el, vi.fn(), vi.fn());
      tabButton(panel, "Text").click();
      must(panel.querySelector<HTMLButtonElement>(".ns-format--bold")).click();
      expect(el.innerHTML).toBe("<strong>Create the life you love</strong>");
    });

    it("starts bold when the page makes the element bold, and a second click removes it", async () => {
      const el = mount(document.createElement("h1"));
      el.style.fontWeight = "800";
      el.textContent = "Create the life you love";
      const onSubmit = vi.fn<(r: InspectorSubmission) => void>();
      const { panel } = buildInspector(el, onSubmit, vi.fn());
      tabButton(panel, "Text").click();
      const bold = must(panel.querySelector<HTMLButtonElement>(".ns-format--bold"));
      expect(bold.getAttribute("aria-pressed")).toBe("true");
      bold.click();
      expect(bold.getAttribute("aria-pressed")).toBe("false");
      expect(el.style.fontWeight).toBe("normal");
      expect(el.innerHTML).toBe("Create the life you love");
      saveButton(panel).click();
      await Promise.resolve();
      const [submission] = onSubmit.mock.calls[0];
      expect(submission.comment).toBe(
        'Change text from "Create the life you love" to this HTML: Create the life you love. Text outside <strong> must not be bold.',
      );
    });

    it("puts the page's own bold back when the edit is cancelled", () => {
      const el = mount(document.createElement("h1"));
      el.style.fontWeight = "800";
      el.textContent = "Create the life you love";
      const { panel } = buildInspector(el, vi.fn(), vi.fn());
      tabButton(panel, "Text").click();
      must(panel.querySelector<HTMLButtonElement>(".ns-format--bold")).click();
      expect(el.style.fontWeight).toBe("normal");
      panel.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      expect(el.style.fontWeight).toBe("800");
      expect(el.innerHTML).toBe("Create the life you love");
    });

    it("sets the text size from one dropdown with a px and rem switch", async () => {
      const el = mount(document.createElement("p"));
      el.textContent = "Welcome";
      const onSubmit = vi.fn<(r: InspectorSubmission) => void>();
      const { panel } = buildInspector(el, onSubmit, vi.fn());
      tabButton(panel, "Text").click();
      const trigger = must(panel.querySelector<HTMLButtonElement>(".ns-size-trigger"));
      const menu = must(panel.querySelector<HTMLElement>(".ns-size-menu"));
      const option = (label: string) =>
        must(
          Array.from(panel.querySelectorAll<HTMLButtonElement>(".ns-size-option")).find(
            (b) => b.textContent === label,
          ),
        );
      expect(menu.hidden).toBe(true);
      trigger.click();
      expect(menu.hidden).toBe(false);
      option("24px").click();
      expect(menu.hidden).toBe(true);
      expect(el.querySelector("span")?.style.fontSize).toBe("24px");
      expect(trigger.textContent).toContain("24px");

      trigger.click();
      const remTab = must(
        panel.querySelector<HTMLButtonElement>('.ns-size-units [data-unit="rem"]'),
      );
      remTab.click();
      option("2rem").click();
      expect(el.querySelector("span")?.style.fontSize).toBe("2rem");

      saveButton(panel).click();
      await Promise.resolve();
      expect(onSubmit.mock.calls[0][0].comment).toContain("font-size: 2rem");
    });

    it("closes the size menu on Escape without cancelling the inspector", () => {
      const el = mount(document.createElement("p"));
      el.textContent = "Welcome";
      const onCancel = vi.fn();
      const { panel } = buildInspector(el, vi.fn(), onCancel);
      tabButton(panel, "Text").click();
      must(panel.querySelector<HTMLButtonElement>(".ns-size-trigger")).click();
      const menu = must(panel.querySelector<HTMLElement>(".ns-size-menu"));
      menu.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      expect(menu.hidden).toBe(true);
      expect(onCancel).not.toHaveBeenCalled();
    });

    describe("elements with children", () => {
      const editHtml = (panel: HTMLElement, change: (html: string) => string) => {
        const dom = must(panel.querySelector<HTMLElement>(".ProseMirror")) as unknown as {
          editor: { getHTML: () => string; commands: { setContent: (c: string) => boolean } };
        };
        dom.editor.commands.setContent(change(dom.editor.getHTML()));
      };

      it("edits the subtitle of a heading and keeps the bold title and the line break", () => {
        const el = mount(document.createElement("h1"));
        el.innerHTML = "<strong>Title</strong><br>Subtitle";
        const { panel } = buildInspector(el, vi.fn(), vi.fn());
        tabButton(panel, "Text").click();
        expect(must(panel.querySelector(".ProseMirror")).getAttribute("contenteditable")).toBe(
          "true",
        );
        expect(must(panel.querySelector<HTMLButtonElement>(".ns-format--bold")).disabled).toBe(
          false,
        );
        editHtml(panel, (html) => html.replace("Subtitle", "A new subtitle"));
        expect(el.innerHTML).toBe("<strong>Title</strong><br>A new subtitle");
      });

      it("keeps a child span with its class", () => {
        const el = mount(document.createElement("p"));
        el.innerHTML = '<span class="sub">Sub</span> tail';
        const { panel } = buildInspector(el, vi.fn(), vi.fn());
        tabButton(panel, "Text").click();
        editHtml(panel, (html) => html.replace("tail", "end"));
        expect(el.innerHTML).toBe('<span class="sub">Sub</span> end');
      });

      it("keeps a child svg on the page and puts the original node back on cancel", () => {
        const el = mount(document.createElement("button"));
        el.innerHTML = '<svg id="icon"></svg>Save';
        const icon = must(el.querySelector("svg"));
        const { panel } = buildInspector(el, vi.fn(), vi.fn());
        tabButton(panel, "Text").click();
        expect(panel.querySelector("ns-keep")?.getAttribute("data-label")).toBe("svg");
        editHtml(panel, (html) => html.replace("Save", "Send"));
        expect(el.textContent).toBe("Send");
        expect(el.querySelector("svg#icon")).not.toBeNull();
        panel.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        expect(el.querySelector("svg")).toBe(icon);
        expect(el.textContent).toBe("Save");
      });

      it("opens with the clicked subtitle selected so formatting only touches it", () => {
        const el = mount(document.createElement("h1"));
        el.innerHTML = "<strong>Title</strong><br>Subtitle";
        const { panel } = buildInspector(el, vi.fn(), vi.fn(), { focusText: "Subtitle" });
        tabButton(panel, "Text").click();
        must(panel.querySelector<HTMLButtonElement>(".ns-format--italic")).click();
        expect(el.innerHTML).toBe("<strong>Title</strong><br><em>Subtitle</em>");
      });

      it("hands back a restore that puts the original children back after saving", async () => {
        const el = mount(document.createElement("h1"));
        el.innerHTML = "<strong>Title</strong><br>Subtitle";
        const onSubmit = vi.fn<(r: InspectorSubmission) => void>();
        const { panel } = buildInspector(el, onSubmit, vi.fn());
        tabButton(panel, "Text").click();
        editHtml(panel, (html) => html.replace("Subtitle", "Changed"));
        saveButton(panel).click();
        await Promise.resolve();
        expect(el.innerHTML).toBe("<strong>Title</strong><br>Changed");
        onSubmit.mock.calls[0][0].restore?.();
        expect(el.innerHTML).toBe("<strong>Title</strong><br>Subtitle");
      });

      it("keeps the colour of a styled child when the size changes", () => {
        const el = mount(document.createElement("p"));
        el.innerHTML = '<span style="color: red; display: inline">Hi</span>';
        const { panel } = buildInspector(el, vi.fn(), vi.fn());
        tabButton(panel, "Text").click();
        must(panel.querySelector<HTMLButtonElement>(".ns-size-trigger")).click();
        must(
          Array.from(panel.querySelectorAll<HTMLButtonElement>(".ns-size-option")).find(
            (b) => b.textContent === "24px",
          ),
        ).click();
        expect(el.innerHTML).toContain("color: red");
        expect(el.innerHTML).toContain("font-size: 24px");
      });
    });

    it("submits nothing when the text is unchanged", () => {
      const el = mount(document.createElement("span"));
      el.textContent = "Submit";
      const onSubmit = vi.fn();
      const onCancel = vi.fn();
      const { panel } = buildInspector(el, onSubmit, onCancel);
      tabButton(panel, "Text").click();
      saveButton(panel).click();
      expect(onSubmit).not.toHaveBeenCalled();
      expect(onCancel).not.toHaveBeenCalled();
      expect(must(panel.querySelector(".ns-hint")).textContent).toBe("Type the new text first.");
    });

    it("submits a text operation with from/to when changed", async () => {
      const el = mount(document.createElement("span"));
      el.textContent = "Submit";
      const onSubmit = vi.fn<(r: InspectorSubmission) => void>();
      const { panel } = buildInspector(el, onSubmit, vi.fn());
      tabButton(panel, "Text").click();
      type(panel, "Save changes");
      saveButton(panel).click();
      await Promise.resolve();
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({
          operation: { type: "text", property: null, from: "Submit", to: "Save changes" },
        }),
      );
    });

    it("sends formatted text and line breaks as HTML for the assistant", async () => {
      const el = mount(document.createElement("p"));
      el.textContent = "Welcome back";
      const onSubmit = vi.fn<(r: InspectorSubmission) => void>();
      const { panel } = buildInspector(el, onSubmit, vi.fn());
      tabButton(panel, "Text").click();
      type(panel, "<strong>Welcome</strong><br>back");
      saveButton(panel).click();
      await Promise.resolve();
      const [submission] = onSubmit.mock.calls[0];
      expect(submission.operation).toEqual({
        type: "text",
        property: "html",
        from: "Welcome back",
        to: "<strong>Welcome</strong><br>back",
      });
      expect(submission.comment).toBe(
        'Change text from "Welcome back" to this HTML: <strong>Welcome</strong><br>back',
      );
    });
  });

  describe("color tab", () => {
    it("live-applies the selected property as a swatch or hex value is chosen", () => {
      const el = mount(document.createElement("div"));
      const { panel } = buildInspector(el, vi.fn(), vi.fn());
      tabButton(panel, "Colour").click();
      const hexInput = must(panel.querySelector<HTMLInputElement>(".ns-inspector-hex"));
      hexInput.value = "#ff0000";
      hexInput.dispatchEvent(new Event("change"));
      // happy-dom does not normalize CSSOM color values the way a real browser does, so this
      // checks the value was actually written rather than asserting a specific serialization.
      expect(el.style.color).toBeTruthy();
      expect(el.style.color).not.toBe("");
    });

    it("reverts the live preview on cancel", () => {
      const el = mount(document.createElement("div"));
      el.style.color = "rgb(0, 0, 255)";
      const { panel } = buildInspector(el, vi.fn(), vi.fn());
      tabButton(panel, "Colour").click();
      const hexInput = must(panel.querySelector<HTMLInputElement>(".ns-inspector-hex"));
      hexInput.value = "#ff0000";
      hexInput.dispatchEvent(new Event("change"));
      panel.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      expect(el.style.color).toBe("rgb(0, 0, 255)");
    });

    it("submits nothing when no property was changed", () => {
      const el = mount(document.createElement("div"));
      const onSubmit = vi.fn();
      const onCancel = vi.fn();
      const { panel } = buildInspector(el, onSubmit, onCancel);
      tabButton(panel, "Colour").click();
      saveButton(panel).click();
      expect(onSubmit).not.toHaveBeenCalled();
      expect(onCancel).not.toHaveBeenCalled();
      expect(must(panel.querySelector(".ns-hint")).textContent).toBe("Pick a colour first.");
    });

    it("switching to the background property and changing it submits a background-color operation", () => {
      const el = mount(document.createElement("div"));
      const onSubmit = vi.fn<(r: InspectorSubmission) => void>();
      const { panel } = buildInspector(el, onSubmit, vi.fn());
      tabButton(panel, "Colour").click();
      const propButtons = Array.from(
        panel.querySelectorAll<HTMLButtonElement>(".ns-inspector-property"),
      );
      const bgButton = must(propButtons.find((b) => b.textContent === "Background"));
      bgButton.click();
      const hexInput = must(panel.querySelector<HTMLInputElement>(".ns-inspector-hex"));
      hexInput.value = "#00ff00";
      hexInput.dispatchEvent(new Event("change"));
      saveButton(panel).click();
      const result = onSubmit.mock.calls[0][0];
      expect(result.operation.type).toBe("style");
      expect(result.operation.property).toBe("background-color");
      expect(result.operation.to).toBe("#00ff00");
    });
  });

  describe("tab switching", () => {
    it("reverts a tab's live preview when switching away from it", () => {
      const el = mount(document.createElement("span"));
      el.textContent = "Submit";
      const { panel } = buildInspector(el, vi.fn(), vi.fn());
      tabButton(panel, "Text").click();
      typeInEditor(panel, "Changed");
      expect(el.textContent).toBe("Changed");
      tabButton(panel, "Comment").click();
      expect(el.textContent).toBe("Submit");
    });
  });

  describe("cancel and escape", () => {
    it("Escape cancels without submitting", () => {
      const el = mount(document.createElement("div"));
      const onSubmit = vi.fn();
      const onCancel = vi.fn();
      const { panel } = buildInspector(el, onSubmit, onCancel);
      must(panel.querySelector("textarea")).value = "hi";
      panel.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      expect(onSubmit).not.toHaveBeenCalled();
      expect(onCancel).toHaveBeenCalledOnce();
    });

    it("the Cancel button cancels without submitting", () => {
      const el = mount(document.createElement("div"));
      const onSubmit = vi.fn();
      const onCancel = vi.fn();
      const { panel } = buildInspector(el, onSubmit, onCancel);
      must(
        Array.from(panel.querySelectorAll<HTMLButtonElement>(".ns-btn")).find(
          (b) => b.textContent === "Cancel",
        ),
      ).click();
      expect(onSubmit).not.toHaveBeenCalled();
      expect(onCancel).toHaveBeenCalledOnce();
    });

    it("cancel is idempotent: calling handle.cancel() twice only fires onCancel once", () => {
      const el = mount(document.createElement("div"));
      const onCancel = vi.fn();
      const handle = buildInspector(el, vi.fn(), onCancel);
      handle.cancel();
      handle.cancel();
      expect(onCancel).toHaveBeenCalledOnce();
    });
  });

  describe("delete", () => {
    it("calls onDelete without also calling onCancel or onSubmit", () => {
      const el = mount(document.createElement("div"));
      const onSubmit = vi.fn();
      const onCancel = vi.fn();
      const onDelete = vi.fn();
      const { panel } = buildInspector(el, onSubmit, onCancel, { onDelete });
      const del = must(
        Array.from(panel.querySelectorAll("button")).find((b) => b.textContent === "Delete"),
      );
      del.click();
      expect(onDelete).toHaveBeenCalledOnce();
      expect(onSubmit).not.toHaveBeenCalled();
      expect(onCancel).not.toHaveBeenCalled();
    });
  });
});
