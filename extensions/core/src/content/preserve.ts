import { type Extensions, Mark, Node as TiptapNode, getSchema } from "@tiptap/core";
import { DOMParser as ProseMirrorParser } from "@tiptap/pm/model";

const MARKER = "ns-keep";

export const PreservedNode = TiptapNode.create({
  name: "preservedNode",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return { index: { default: 0 }, label: { default: "element" } };
  },
  parseHTML() {
    return [
      {
        tag: MARKER,
        getAttrs: (node: HTMLElement | string) => {
          const el = node as HTMLElement;
          return { index: Number(el.dataset.i), label: el.dataset.label ?? "element" };
        },
      },
    ];
  },
  renderHTML({ node }) {
    return [MARKER, { "data-i": String(node.attrs.index), "data-label": node.attrs.label }];
  },
});

export interface Preservation {
  PreservedInline: Mark;
  protectChildren: (el: Element) => { html: string; kept: Element[] };
}

export function createPreservation(claiming: Extensions): Preservation {
  const parser = ProseMirrorParser.fromSchema(getSchema(claiming));

  const claimed = (el: Element): boolean => {
    const probe = el.cloneNode(false) as Element;
    probe.textContent = "x";
    const holder = el.ownerDocument.createElement("p");
    holder.append(probe);
    let found = false;
    parser.parse(holder).descendants((node) => {
      if (node.marks.length > 0 || (!node.isText && !node.isTextblock)) found = true;
    });
    return found;
  };

  const PreservedInline = Mark.create({
    name: "preservedInline",
    priority: 102,
    excludes: "",
    inclusive: false,
    addAttributes() {
      return {
        tag: { default: "span", rendered: false },
        attrs: { default: {}, rendered: false },
      };
    },
    parseHTML() {
      return [
        {
          tag: "*",
          context: "paragraph/",
          getAttrs: (node: HTMLElement | string) => {
            const el = node as HTMLElement;
            if (el.localName === MARKER || claimed(el)) return false;
            const attrs = Object.fromEntries(
              Array.from(el.attributes).map((attr) => [attr.name, attr.value]),
            );
            return { tag: el.localName, attrs };
          },
        },
      ];
    },
    renderHTML({ mark }) {
      return [mark.attrs.tag as string, mark.attrs.attrs as Record<string, string>, 0];
    },
  });

  const isEditable = (el: Element): boolean =>
    el instanceof HTMLBRElement ||
    ((el.textContent ?? "").trim() !== "" && getComputedStyle(el).display.startsWith("inline"));

  const swap = (original: Element, clone: Element, kept: Element[]): void => {
    const clones = Array.from(clone.children);
    Array.from(original.children).forEach((child, i) => {
      if (isEditable(child)) {
        swap(child, clones[i], kept);
        return;
      }
      const marker = clone.ownerDocument.createElement(MARKER);
      marker.dataset.i = String(kept.push(child) - 1);
      marker.dataset.label = child.localName;
      clones[i].replaceWith(marker);
    });
  };

  const protectChildren = (el: Element) => {
    const clone = el.cloneNode(true) as Element;
    const kept: Element[] = [];
    swap(el, clone, kept);
    return { html: clone.innerHTML, kept };
  };

  return { PreservedInline, protectChildren };
}

export function restoreKept(holder: Element, kept: Element[]): void {
  for (const marker of Array.from(holder.querySelectorAll<HTMLElement>(MARKER))) {
    marker.replaceWith(kept[Number(marker.dataset.i)].cloneNode(true));
  }
}
