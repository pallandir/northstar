import type { Attachment } from "@northstar/protocol";
import { Editor } from "@tiptap/core";
import Bold from "@tiptap/extension-bold";
import Document from "@tiptap/extension-document";
import HardBreak from "@tiptap/extension-hard-break";
import Italic from "@tiptap/extension-italic";
import Paragraph from "@tiptap/extension-paragraph";
import Strike from "@tiptap/extension-strike";
import Text from "@tiptap/extension-text";
import { FontSize, TextStyle } from "@tiptap/extension-text-style";
import Underline from "@tiptap/extension-underline";
import { UndoRedo } from "@tiptap/extensions";
import { formatColor, sameColor, samplePageColors, toHex } from "../lib/color.js";
import type { Operation } from "../types.js";
import { buildAttachmentRow } from "./attachment-row.js";
import { buildColorPicker } from "./color-picker.js";
import { ICON_CHEVRON, icon } from "./icons.js";
import { PreservedNode, createPreservation, restoreKept } from "./preserve.js";

type InspectorTabId = "comment" | "text" | "color" | "remove";

export interface InspectorSubmission {
  comment: string;
  operation: Operation;
  planFirst: boolean;
  attachScreenshot: boolean;
  attachments: Attachment[];
  removedAttachments: number[];
  restore?: () => void;
}

export interface InspectorOptions {
  editOnly?: boolean;
  initialText?: string;
  initialPlanFirst?: boolean;
  initialAttachScreenshot?: boolean;
  initialAttachmentNames?: string[];
  focusText?: string | null;
  onDelete?: () => void;
}

export interface InspectorHandle {
  panel: HTMLElement;
  focus: () => void;
  cancel: () => void;
}

interface TabController {
  id: InspectorTabId;
  label: string;
  body: HTMLElement;
  activate: () => void;
  deactivate: () => void;
  hasContent: () => boolean;
  collect: () => { comment: string; operation: Operation; restore?: () => void } | null;
  hint?: string;
  destroy?: () => void;
}

const COMMENT_MAX_LENGTH = 4000;
const FORMATS = [
  { key: "bold", label: "B", name: "Bold" },
  { key: "italic", label: "I", name: "Italic" },
  { key: "underline", label: "U", name: "Underline" },
  { key: "strike", label: "S", name: "Strikethrough" },
] as const;

const SIZE_UNITS = ["px", "rem"] as const;
type SizeUnit = (typeof SIZE_UNITS)[number];

const SIZE_PRESETS: Record<SizeUnit, number[]> = {
  px: [12, 14, 16, 18, 20, 24, 28, 32, 40, 48, 64, 80],
  rem: [0.75, 0.875, 1, 1.125, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5],
};

interface NativeFormat {
  tag: string;
  word: string;
  style: "fontWeight" | "fontStyle" | "textDecorationLine";
  neutral: string;
  present: (cs: CSSStyleDeclaration) => boolean;
}

const NATIVE_FORMATS: NativeFormat[] = [
  {
    tag: "strong",
    word: "bold",
    style: "fontWeight",
    neutral: "normal",
    present: (cs) => cs.fontWeight === "bold" || Number(cs.fontWeight) >= 600,
  },
  {
    tag: "em",
    word: "italic",
    style: "fontStyle",
    neutral: "normal",
    present: (cs) => cs.fontStyle === "italic" || cs.fontStyle === "oblique",
  },
  {
    tag: "u",
    word: "underlined",
    style: "textDecorationLine",
    neutral: "none",
    present: (cs) => cs.textDecorationLine.includes("underline"),
  },
  {
    tag: "s",
    word: "struck through",
    style: "textDecorationLine",
    neutral: "none",
    present: (cs) => cs.textDecorationLine.includes("line-through"),
  },
];

const LineBreak = HardBreak.extend({
  addKeyboardShortcuts() {
    return { Enter: () => this.editor.commands.setHardBreak() };
  },
});

const EditorDocument = Document.extend({ content: "paragraph" });
const { PreservedInline, protectChildren } = createPreservation([
  EditorDocument,
  Paragraph,
  Text,
  Bold,
  Italic,
  Underline,
  Strike,
  LineBreak,
]);

const REMOVE_PROMPT =
  "Remove this element from the page, along with any code, styles or assets only it uses.";
const DEFAULT_HINT = "Enter saves, Esc cancels";

const COLOR_PROPERTIES = [
  { key: "color", label: "Text" },
  { key: "background-color", label: "Background" },
  { key: "border-color", label: "Border" },
] as const;

export function buildInspector(
  el: HTMLElement,
  onSubmit: (result: InspectorSubmission) => void | Promise<void>,
  onCancel: () => void,
  opts: InspectorOptions = {},
): InspectorHandle {
  let planFirst = opts.initialPlanFirst ?? false;
  let attachScreenshot = opts.initialAttachScreenshot ?? false;

  const panel = document.createElement("div");
  panel.className = "ns-panel ns-inspector ns-enter";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", opts.editOnly ? "Edit comment" : "Comment on this element");
  panel.addEventListener("animationend", (event) => {
    if (event.target === panel) panel.classList.remove("ns-enter");
  });

  const bodyHost = document.createElement("div");
  bodyHost.className = "ns-inspector-body";

  const commentTab = buildCommentTab(opts.initialText);
  const textTab = buildTextTab(el, opts.focusText ?? null);
  const colorTab = buildColorTab(el);
  const removeTab = buildRemoveTab();
  const tabs: TabController[] = opts.editOnly
    ? [commentTab]
    : [commentTab, textTab, colorTab, removeTab];

  let active: TabController = tabs[0];

  const tabStrip = document.createElement("div");
  tabStrip.className = "ns-tabs ns-inspector-tabs";
  tabStrip.setAttribute("role", "tablist");
  const tabButtons = new Map<InspectorTabId, HTMLButtonElement>();

  function selectTab(next: TabController): void {
    if (next !== active) active.deactivate();
    active = next;
    for (const [id, btn] of tabButtons) {
      const isActive = id === next.id;
      btn.classList.toggle("ns-tab--active", isActive);
      btn.setAttribute("aria-selected", String(isActive));
    }
    bodyHost.replaceChildren(next.body);
    next.activate();
    resetHint();
  }

  if (!opts.editOnly) {
    for (const tab of tabs) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ns-tab ns-inspector-tab";
      btn.setAttribute("role", "tab");
      btn.textContent = tab.label;
      btn.addEventListener("click", () => selectTab(tab));
      tabButtons.set(tab.id, btn);
      tabStrip.append(btn);
    }
    tabStrip.addEventListener("keydown", (event) => {
      const idx = tabs.indexOf(active);
      if (event.key === "ArrowRight") selectTab(tabs[(idx + 1) % tabs.length]);
      else if (event.key === "ArrowLeft") selectTab(tabs[(idx - 1 + tabs.length) % tabs.length]);
    });
    panel.append(tabStrip);
  }

  panel.append(bodyHost);

  const footer = document.createElement("div");
  footer.className = "ns-inspector-footer";

  const attachments = buildAttachmentRow(
    opts.initialAttachmentNames ?? [],
    (message) => showHint(message),
    {
      initial: attachScreenshot,
      onChange: (value) => {
        attachScreenshot = value;
      },
    },
  );
  footer.append(attachments.el);

  const toggleRow = document.createElement("div");
  toggleRow.className = "ns-toggle-row";
  if (!opts.editOnly) {
    const planToggle = buildToggle("Plan as a separate task", planFirst, (value) => {
      planFirst = value;
    });
    toggleRow.append(planToggle);
  }

  const actions = document.createElement("div");
  actions.className = "ns-actions";
  const hint = document.createElement("div");
  hint.className = "ns-hint";
  hint.setAttribute("role", "status");
  hint.title = "Shift+Enter adds a new line";
  const resetHint = () => {
    hint.textContent = active.hint ?? DEFAULT_HINT;
    hint.classList.remove("ns-hint--error");
  };
  const showHint = (message: string) => {
    hint.textContent = message;
    hint.classList.add("ns-hint--error");
  };
  resetHint();
  selectTab(active);
  panel.addEventListener("input", () => {
    if (!busy) resetHint();
  });
  actions.append(hint);

  let cancelled = false;
  let busy = false;
  const cancel = () => {
    if (cancelled || busy) return;
    cancelled = true;
    for (const tab of tabs) {
      tab.deactivate();
      tab.destroy?.();
    }
    onCancel();
  };

  if (opts.onDelete) {
    const del = document.createElement("button");
    del.type = "button";
    del.className = "ns-btn ns-btn--ghost";
    del.textContent = "Delete";
    del.addEventListener("click", () => {
      cancelled = true;
      for (const tab of tabs) {
        tab.deactivate();
        tab.destroy?.();
      }
      opts.onDelete?.();
    });
    actions.append(del);
  }

  const cancelBtn = document.createElement("button");
  cancelBtn.type = "button";
  cancelBtn.className = "ns-btn";
  cancelBtn.textContent = "Cancel";
  cancelBtn.addEventListener("click", cancel);

  const saveBtn = document.createElement("button");
  saveBtn.type = "button";
  saveBtn.className = "ns-btn ns-btn--primary";
  saveBtn.textContent = "Save";
  const submit = async () => {
    if (busy || cancelled) return;
    if (attachments.pending()) {
      showHint("Wait for the files to finish loading.");
      return;
    }
    const target = active.hasContent() ? active : singleTabWithContent();
    if (target === null) {
      showHint(emptyHint(tabs, active));
      return;
    }
    if (target !== active) selectTab(target);
    const collected = target.collect();
    if (!collected) {
      showHint(emptyHint(tabs, active));
      return;
    }
    busy = true;
    saveBtn.disabled = true;
    try {
      await onSubmit({ ...collected, planFirst, attachScreenshot, ...attachments.collect() });
      cancelled = true;
      for (const tab of tabs) tab.destroy?.();
    } catch (err) {
      showHint(failureMessage(err));
      busy = false;
      saveBtn.disabled = false;
    }
  };
  const singleTabWithContent = (): TabController | null => {
    const withContent = tabs.filter((tab) => tab.hasContent());
    return withContent.length === 1 ? withContent[0] : null;
  };
  saveBtn.addEventListener("click", () => void submit());

  actions.append(cancelBtn, saveBtn);
  footer.append(toggleRow, actions);
  panel.append(footer);

  panel.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      cancel();
      return;
    }
    if (event.key !== "Enter" || event.isComposing || !savesOnEnter(event)) return;
    event.preventDefault();
    void submit();
  });

  return {
    panel,
    focus: () => active.activate(),
    cancel,
  };
}

function savesOnEnter(event: KeyboardEvent): boolean {
  if (event.metaKey || event.ctrlKey) return true;
  if (event.shiftKey || event.altKey) return false;
  const target = event.target;
  if (target instanceof HTMLTextAreaElement) return true;
  return target instanceof HTMLInputElement && ["text", "number", "search"].includes(target.type);
}

function buildCommentTab(initialText?: string): TabController {
  const body = document.createElement("div");
  body.className = "ns-inspector-tab-body";
  const textarea = document.createElement("textarea");
  textarea.className = "ns-field";
  textarea.maxLength = COMMENT_MAX_LENGTH;
  textarea.placeholder = "What should your AI assistant change here?";
  textarea.value = initialText ?? "";
  body.append(textarea);

  return {
    id: "comment",
    label: "Comment",
    body,
    activate: () => textarea.focus(),
    deactivate: () => {},
    hasContent: () => textarea.value.trim().length > 0,
    collect: () => {
      const value = textarea.value.trim();
      if (!value) return null;
      return {
        comment: value,
        operation: { type: "comment", property: null, from: null, to: null },
      };
    },
  };
}

const htmlParser = new DOMParser();

function inlineNodes(html: string): Node[] {
  const paragraph = htmlParser.parseFromString(html, "text/html").body.firstElementChild;
  return paragraph ? Array.from(paragraph.childNodes) : [];
}

function renderInline(editor: Editor, kept: Element[]): HTMLElement {
  const holder = document.createElement("div");
  holder.append(...inlineNodes(editor.getHTML()).map((node) => document.importNode(node, true)));
  restoreKept(holder, kept);
  return holder;
}

function buildTextTab(el: HTMLElement, focusText: string | null): TabController {
  const body = document.createElement("div");
  body.className = "ns-inspector-tab-body";

  const originalNodes = Array.from(el.childNodes);
  const { html: protectedHtml, kept } = protectChildren(el);
  const from = (el.textContent ?? "").trim();

  const bar = document.createElement("div");
  bar.className = "ns-format-bar";
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", "Format the selected text");

  const host = document.createElement("div");
  host.className = "ns-editor";

  const computed = getComputedStyle(el);
  const natives = NATIVE_FORMATS.filter((format) => format.present(computed));
  const opening = natives.map((format) => `<${format.tag}>`).join("");
  const closing = [...natives]
    .reverse()
    .map((format) => `</${format.tag}>`)
    .join("");
  const originalStyles = new Map(natives.map((format) => [format.style, el.style[format.style]]));

  const editor = new Editor({
    element: host,
    injectCSS: false,
    content: `<p>${opening}${protectedHtml}${closing}</p>`,
    extensions: [
      EditorDocument,
      Paragraph,
      Text,
      Bold,
      Italic,
      Underline,
      Strike,
      TextStyle,
      FontSize,
      PreservedInline,
      PreservedNode,
      LineBreak,
      UndoRedo,
    ],
  });
  const initial = renderInline(editor, kept).innerHTML;

  let pendingFocus = focusText;
  const selectFocusText = () => {
    const wanted = pendingFocus;
    if (wanted === null) return false;
    pendingFocus = null;
    let range: { from: number; to: number } | null = null;
    editor.state.doc.descendants((node, pos) => {
      if (range || !node.isText) return;
      const at = (node.text ?? "").indexOf(wanted);
      if (at >= 0) range = { from: pos + at, to: pos + at + wanted.length };
    });
    if (!range) return false;
    editor.chain().focus().setTextSelection(range).run();
    return true;
  };

  const onSelection = () => {
    const chain = editor.chain().focus();
    if (editor.state.selection.empty) chain.selectAll();
    return chain;
  };

  let unit: SizeUnit = "px";
  let currentSize = "";

  const sizeWrap = document.createElement("div");
  sizeWrap.className = "ns-size";
  const sizeTrigger = document.createElement("button");
  sizeTrigger.type = "button";
  sizeTrigger.className = "ns-btn ns-size-trigger";
  sizeTrigger.setAttribute("aria-haspopup", "listbox");
  sizeTrigger.setAttribute("aria-expanded", "false");
  sizeTrigger.setAttribute("aria-label", "Text size");
  const sizeLabel = document.createElement("span");
  sizeTrigger.append(sizeLabel, icon(ICON_CHEVRON, "ns-size-chevron"));

  const sizeMenu = document.createElement("div");
  sizeMenu.className = "ns-size-menu";
  sizeMenu.hidden = true;
  const unitTabs = document.createElement("div");
  unitTabs.className = "ns-tabs ns-size-units";
  unitTabs.setAttribute("role", "tablist");
  const sizeList = document.createElement("div");
  sizeList.className = "ns-size-list";
  sizeList.setAttribute("role", "listbox");
  sizeList.setAttribute("aria-label", "Text size");
  sizeMenu.append(unitTabs, sizeList);
  sizeWrap.append(sizeTrigger, sizeMenu);

  const closeOnPanelPointer = (event: Event) => {
    if (!event.composedPath().includes(sizeWrap)) closeSizeMenu();
  };
  const closeSizeMenu = () => {
    sizeMenu.hidden = true;
    sizeTrigger.setAttribute("aria-expanded", "false");
    sizeWrap.getRootNode().removeEventListener("pointerdown", closeOnPanelPointer);
  };

  const chooseSize = (value: string) => {
    const chain = onSelection();
    if (value === "") chain.unsetFontSize().run();
    else chain.setFontSize(value).run();
    closeSizeMenu();
  };

  const renderSizes = () => {
    sizeLabel.textContent = currentSize === "" ? "Size" : currentSize;
    for (const tab of unitTabs.children) {
      const active = tab.getAttribute("data-unit") === unit;
      tab.classList.toggle("ns-tab--active", active);
      tab.setAttribute("aria-selected", String(active));
    }
    const choices = ["", ...SIZE_PRESETS[unit].map((n) => `${n}${unit}`)];
    sizeList.replaceChildren(
      ...choices.map((value) => {
        const item = document.createElement("button");
        item.type = "button";
        item.className = "ns-size-option";
        item.setAttribute("role", "option");
        item.setAttribute("aria-selected", String(value === currentSize));
        item.textContent = value === "" ? "Default size" : value;
        item.addEventListener("click", () => chooseSize(value));
        return item;
      }),
    );
  };

  for (const name of SIZE_UNITS) {
    const tab = document.createElement("button");
    tab.type = "button";
    tab.className = "ns-tab";
    tab.setAttribute("role", "tab");
    tab.setAttribute("data-unit", name);
    tab.textContent = name;
    tab.addEventListener("click", () => {
      unit = name;
      renderSizes();
    });
    unitTabs.append(tab);
  }

  sizeTrigger.addEventListener("click", () => {
    if (!sizeMenu.hidden) {
      closeSizeMenu();
      return;
    }
    sizeMenu.hidden = false;
    sizeTrigger.setAttribute("aria-expanded", "true");
    sizeWrap.getRootNode().addEventListener("pointerdown", closeOnPanelPointer);
  });
  sizeWrap.addEventListener("mousedown", (event) => event.preventDefault());
  sizeWrap.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || sizeMenu.hidden) return;
    event.preventDefault();
    event.stopPropagation();
    closeSizeMenu();
  });
  const closeOnPagePointer = (event: Event) => {
    const root = sizeWrap.getRootNode();
    const host = root instanceof ShadowRoot ? root.host : null;
    if (event.composedPath()[0] !== host) closeSizeMenu();
  };
  document.addEventListener("pointerdown", closeOnPagePointer, true);

  const buttons = FORMATS.map(({ key, label, name }) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `ns-btn ns-format ns-format--${key}`;
    btn.textContent = label;
    btn.title = name;
    btn.setAttribute("aria-label", name);
    btn.addEventListener("mousedown", (event) => event.preventDefault());
    btn.addEventListener("click", () => {
      const chain = onSelection();
      if (key === "bold") chain.toggleBold().run();
      else if (key === "italic") chain.toggleItalic().run();
      else if (key === "underline") chain.toggleUnderline().run();
      else chain.toggleStrike().run();
    });
    bar.append(btn);
    return { key, btn };
  });

  let applied = false;
  const syncSize = () => {
    const current: unknown = editor.getAttributes("textStyle").fontSize;
    currentSize = typeof current === "string" ? current : "";
    if (currentSize !== "") unit = currentSize.endsWith("rem") ? "rem" : "px";
    renderSizes();
  };
  const syncButtons = () => {
    syncSize();
    for (const { key, btn } of buttons)
      btn.setAttribute("aria-pressed", String(editor.isActive(key)));
  };
  const apply = () => {
    if (editor.getText().trim() === "") {
      revert();
      return;
    }
    for (const format of natives) el.style[format.style] = format.neutral;
    el.replaceChildren(...renderInline(editor, kept).childNodes);
    applied = true;
  };
  editor.on("update", apply);
  editor.on("transaction", syncButtons);
  syncButtons();

  bar.append(sizeWrap);
  body.append(bar, host);

  const revert = () => {
    if (!applied) return;
    el.replaceChildren(...originalNodes);
    for (const [style, value] of originalStyles) el.style[style] = value;
    applied = false;
  };

  const changedHtml = () => {
    const to = renderInline(editor, kept).innerHTML;
    return to !== initial && editor.getText({ blockSeparator: "\n" }).trim() !== "" ? to : null;
  };

  return {
    id: "text",
    label: "Text",
    body,
    hint: "Enter adds a line, Cmd or Ctrl+Enter saves",
    activate: () => {
      if (changedHtml() !== null && !applied) apply();
      if (!selectFocusText()) editor.commands.focus("end");
    },
    deactivate: revert,
    hasContent: () => changedHtml() !== null,
    collect: () => {
      const to = changedHtml();
      if (to === null) {
        revert();
        return null;
      }
      const plain = !to.includes("<") && natives.length === 0;
      const target = plain ? `"${to}"` : `this HTML: ${to}`;
      const defaults = natives
        .map((format) => ` Text outside <${format.tag}> must not be ${format.word}.`)
        .join("");
      return {
        comment: `${from ? `Change text from "${from}" to ${target}` : `Set text to ${target}`}${defaults && `.${defaults}`}`,
        operation: { type: "text", property: plain ? null : "html", from, to },
        restore: revert,
      };
    },
    destroy: () => {
      document.removeEventListener("pointerdown", closeOnPagePointer, true);
      editor.destroy();
    },
  };
}

function buildRemoveTab(): TabController {
  const body = document.createElement("div");
  body.className = "ns-inspector-tab-body";
  const note = document.createElement("p");
  note.className = "ns-note";
  note.textContent = "Save to ask your AI assistant to remove this element.";
  body.append(note);

  let selected = false;
  return {
    id: "remove",
    label: "Remove",
    body,
    activate: () => {
      selected = true;
    },
    deactivate: () => {
      selected = false;
    },
    hasContent: () => selected,
    collect: () => ({
      comment: REMOVE_PROMPT,
      operation: { type: "remove", property: null, from: null, to: null },
    }),
  };
}

function buildColorTab(el: HTMLElement): TabController {
  const body = document.createElement("div");
  body.className = "ns-inspector-tab-body";

  const computed = getComputedStyle(el);
  const originals: Record<string, string> = {
    color: el.style.color,
    "background-color": el.style.backgroundColor,
    "border-color": el.style.borderColor,
  };
  const from: Record<string, string> = {
    color: computed.color,
    "background-color": computed.backgroundColor,
    "border-color": computed.borderTopColor,
  };
  const changed: Record<string, string> = {};

  let property: (typeof COLOR_PROPERTIES)[number]["key"] = "color";

  const propertyRow = document.createElement("div");
  propertyRow.className = "ns-inspector-property-row";
  const propertyButtons = new Map<string, HTMLButtonElement>();
  for (const p of COLOR_PROPERTIES) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "ns-inspector-property";
    btn.textContent = p.label;
    btn.addEventListener("click", () => {
      property = p.key;
      syncControls();
    });
    propertyButtons.set(p.key, btn);
    propertyRow.append(btn);
  }

  const swatchRow = document.createElement("div");
  swatchRow.className = "ns-inspector-swatches";
  for (const hex of samplePageColors(el)) {
    const swatch = document.createElement("button");
    swatch.type = "button";
    swatch.className = "ns-inspector-swatch";
    swatch.style.background = hex;
    swatch.title = hex;
    swatch.addEventListener("click", () => applyColor(hex));
    swatchRow.append(swatch);
  }

  const controlsRow = document.createElement("div");
  controlsRow.className = "ns-inspector-color-controls";
  const preview = document.createElement("div");
  preview.className = "ns-inspector-color-preview";
  const hexInput = document.createElement("input");
  hexInput.type = "text";
  hexInput.className = "ns-field ns-inspector-hex";
  hexInput.maxLength = 7;
  hexInput.spellcheck = false;
  controlsRow.append(preview, hexInput);

  const picker = buildColorPicker(toHex(from.color), (hex) => applyColor(hex, true));

  function syncControls(fromPicker = false): void {
    for (const [key, btn] of propertyButtons) {
      btn.classList.toggle("ns-inspector-property--active", key === property);
    }
    const value = toHex(changed[property] ?? from[property]);
    preview.style.backgroundColor = value;
    if (hexInput.value.toLowerCase() !== value) hexInput.value = value;
    if (!fromPicker) picker.set(value);
  }

  function applyColor(hex: string, fromPicker = false): void {
    changed[property] = hex;
    (el.style as unknown as Record<string, string>)[toCamel(property)] = hex;
    syncControls(fromPicker);
  }

  hexInput.addEventListener("input", () => {
    if (/^#[0-9a-fA-F]{6}$/.test(hexInput.value)) applyColor(hexInput.value.toLowerCase());
  });
  hexInput.addEventListener("change", () => {
    if (/^#[0-9a-fA-F]{6}$/.test(hexInput.value)) applyColor(hexInput.value.toLowerCase());
    else syncControls();
  });

  syncControls();
  body.append(propertyRow, swatchRow, picker.el, controlsRow);

  const revert = () => {
    for (const [key, value] of Object.entries(originals)) {
      (el.style as unknown as Record<string, string>)[toCamel(key)] = value;
    }
  };

  const touchedKeys = () =>
    Object.keys(changed).filter((key) => !sameColor(changed[key], from[key]));

  return {
    id: "color",
    label: "Colour",
    body,
    activate: () => {
      for (const [key, value] of Object.entries(changed)) {
        (el.style as unknown as Record<string, string>)[toCamel(key)] = value;
      }
    },
    deactivate: revert,
    hasContent: () => touchedKeys().length > 0,
    collect: () => {
      const touched = touchedKeys();
      if (touched.length === 0) {
        revert();
        return null;
      }
      const summary = touched
        .map(
          (key) =>
            `${propertyName(key)} from ${formatColor(from[key])} to ${formatColor(changed[key])}`,
        )
        .join(" and ");
      const primary = touched[touched.length - 1];
      return {
        comment: `Change ${summary}`,
        operation: {
          type: "style",
          property: primary,
          from: formatColor(from[primary]),
          to: formatColor(changed[primary]),
        },
      };
    },
  };
}

function emptyHint(tabs: TabController[], active: TabController): string {
  if (tabs.filter((tab) => tab.hasContent()).length > 1) {
    return "More than one tab has changes. Open the one you want to save.";
  }
  if (active.id === "text") return "Type the new text first.";
  if (active.id === "color") return "Pick a colour first.";
  return "Write a comment first.";
}

function failureMessage(err: unknown): string {
  if (err instanceof Error) {
    const fix = (err as { fix?: unknown }).fix;
    return typeof fix === "string" ? `${err.message} ${fix}` : err.message;
  }
  return "Saving failed. Try again.";
}

function propertyName(key: string): string {
  const found = COLOR_PROPERTIES.find((p) => p.key === key);
  return found ? found.label.toLowerCase() : key;
}

function toCamel(cssProperty: string): string {
  return cssProperty.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
}

function buildToggle(
  label: string,
  initial: boolean,
  onChange: (value: boolean) => void,
): HTMLElement {
  let value = initial;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "ns-switch-row ns-toggle";
  btn.setAttribute("role", "switch");
  btn.setAttribute("aria-checked", String(value));
  const labelEl = document.createElement("span");
  labelEl.className = "ns-toggle-label";
  labelEl.textContent = label;
  const track = document.createElement("span");
  track.className = "ns-switch";
  btn.append(labelEl, track);
  btn.addEventListener("click", () => {
    value = !value;
    btn.setAttribute("aria-checked", String(value));
    onChange(value);
  });
  return btn;
}
