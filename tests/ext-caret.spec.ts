import { afterEach, describe, expect, it } from "vitest";
import { clickedText } from "../extensions/core/src/content/caret.js";

afterEach(() => {
  document.body.replaceChildren();
  Reflect.deleteProperty(document, "caretPositionFromPoint");
});

function stubCaret(node: Node): void {
  Object.defineProperty(document, "caretPositionFromPoint", {
    configurable: true,
    value: () => ({ offsetNode: node, offset: 0 }),
  });
}

function heading(): HTMLElement {
  const el = document.createElement("h1");
  el.innerHTML = "<strong>Title</strong><br> Subtitle text ";
  document.body.append(el);
  return el;
}

describe("clickedText", () => {
  it("returns the text run under the click when the element holds more than that run", () => {
    const el = heading();
    stubCaret(el.lastChild as Node);
    expect(clickedText(el, { x: 1, y: 1 })).toBe("Subtitle text");
  });

  it("returns null when the run is the whole text of the element", () => {
    const el = document.createElement("p");
    el.textContent = "Only text";
    document.body.append(el);
    stubCaret(el.firstChild as Node);
    expect(clickedText(el, { x: 1, y: 1 })).toBeNull();
  });

  it("returns null when the caret is outside the element", () => {
    const el = heading();
    const other = document.createElement("p");
    other.textContent = "elsewhere";
    document.body.append(other);
    stubCaret(other.firstChild as Node);
    expect(clickedText(el, { x: 1, y: 1 })).toBeNull();
  });
});
