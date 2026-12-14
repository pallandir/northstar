// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { buildAttachmentRow } from "../extensions/core/src/content/attachment-row.js";

if (typeof Blob.prototype.text !== "function") {
  Blob.prototype.text = function text(this: Blob) {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(this);
    });
  };
}

const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><rect width="4" height="4"/></svg>';

function svg(name: string): File {
  return new File([SVG], name, { type: "image/svg+xml" });
}

async function choose(row: HTMLElement, files: File[]): Promise<void> {
  const input = row.querySelector("input") as HTMLInputElement;
  Object.defineProperty(input, "files", { value: files, configurable: true });
  input.dispatchEvent(new Event("change"));
  await vi.waitFor(() => expect(row.querySelector(".ns-attach-add")).not.toBeNull());
  await new Promise((resolve) => setTimeout(resolve, 30));
}

const names = (row: HTMLElement) =>
  Array.from(row.querySelectorAll(".ns-chip-name")).map((n) => n.textContent);

describe("attachment row", () => {
  it("adds a chip for a clean file, collects it, and removes it again", async () => {
    const onProblem = vi.fn();
    const row = buildAttachmentRow([], onProblem);
    await choose(row.el, [svg("logo.svg")]);
    expect(names(row.el)).toEqual(["logo.svg"]);
    expect(row.collect().attachments.map((a) => a.name)).toEqual(["logo.svg"]);
    expect(onProblem).not.toHaveBeenCalled();

    (row.el.querySelector(".ns-chip-remove") as HTMLButtonElement).click();
    expect(names(row.el)).toEqual([]);
    expect(row.collect().attachments).toEqual([]);
  });

  it("starts with the existing files and reports which ones were removed", () => {
    const row = buildAttachmentRow(["a.png", "b.png", "c.svg"], vi.fn());
    expect(names(row.el)).toEqual(["a.png", "b.png", "c.svg"]);
    expect(row.collect().removedAttachments).toEqual([]);
    const buttons = row.el.querySelectorAll<HTMLButtonElement>(".ns-chip-remove");
    buttons[1]?.click();
    expect(row.collect().removedAttachments).toEqual([1]);
    expect(row.collect().attachments).toEqual([]);
  });

  it("says why a file was refused and keeps the good ones", async () => {
    const onProblem = vi.fn();
    const row = buildAttachmentRow([], onProblem);
    await choose(row.el, [
      new File(["x"], "notes.pdf", { type: "application/pdf" }),
      svg("ok.svg"),
    ]);
    expect(names(row.el)).toEqual(["ok.svg"]);
    expect(onProblem).toHaveBeenCalledWith(expect.stringMatching(/not a PNG, JPG or SVG/));
  });

  it("disables adding once four files are attached", async () => {
    const row = buildAttachmentRow(["1.png", "2.png", "3.png"], vi.fn());
    await choose(row.el, [svg("4.svg")]);
    expect(names(row.el)).toHaveLength(4);
    expect((row.el.querySelector(".ns-attach-add") as HTMLButtonElement).disabled).toBe(true);
  });
});
