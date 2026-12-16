export interface ClientPoint {
  x: number;
  y: number;
}

const collapse = (text: string): string => text.replace(/\s+/g, " ").trim();

function caretNode(at: ClientPoint): Node | null {
  if (typeof document.caretPositionFromPoint === "function") {
    return document.caretPositionFromPoint(at.x, at.y)?.offsetNode ?? null;
  }
  return document.caretRangeFromPoint(at.x, at.y)?.startContainer ?? null;
}

export function clickedText(el: Element, at: ClientPoint): string | null {
  const node = caretNode(at);
  if (!(node instanceof Text) || !el.contains(node)) return null;
  const text = collapse(node.data);
  return text === "" || text === collapse(el.textContent ?? "") ? null : text;
}
