// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import {
  type Rasterizer,
  displayName,
  prepareAttachment,
  prepareAttachments,
} from "../extensions/core/src/lib/attachments.js";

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

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const rasterizer: Rasterizer = {
  encode: async (_file, type) => new Blob([PNG_BYTES], { type }),
};

function file(content: string | Uint8Array<ArrayBuffer>, name: string, type = ""): File {
  return new File([content], name, { type });
}

async function decode(dataUrl: string): Promise<string> {
  const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  return atob(base64);
}

describe("SVG attachments", () => {
  const hostile = `<?xml version="1.0"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" onload="alert(1)">
  <script>alert(2)</script>
  <foreignObject><iframe src="https://evil.example"></iframe></foreignObject>
  <a href="javascript:alert(3)"><rect width="5" height="5" onclick="alert(4)"/></a>
  <circle cx="5" cy="5" r="3" fill="red"/>
</svg>`;

  it("keeps the drawing and removes script, handlers, links and embedded documents", async () => {
    const out = await prepareAttachment(file(hostile, "icon.svg", "image/svg+xml"));
    expect(out.name).toBe("icon.svg");
    expect(out.dataUrl.startsWith("data:image/svg+xml;base64,")).toBe(true);
    const svg = await decode(out.dataUrl);
    expect(svg).toMatch(/<circle/);
    for (const banned of [
      "<script",
      "onload",
      "onclick",
      "foreignObject",
      "iframe",
      "javascript:",
    ]) {
      expect(svg).not.toContain(banned);
    }
  });

  it("refuses an SVG that points at an external resource", async () => {
    const external = `<svg xmlns="http://www.w3.org/2000/svg"><rect width="4" height="4" fill="url(https://evil.example/p)"/></svg>`;
    await expect(prepareAttachment(file(external, "x.svg", "image/svg+xml"))).rejects.toThrow(
      /external resource/,
    );
  });

  it("refuses an escaped url() and style attributes that hide an external resource", async () => {
    const escaped = `<svg xmlns="http://www.w3.org/2000/svg"><rect width="4" height="4" fill="u\\72l(https://evil.example/p)"/></svg>`;
    await expect(prepareAttachment(file(escaped, "x.svg", "image/svg+xml"))).rejects.toThrow(
      /external resource/,
    );
    const styled = `<svg xmlns="http://www.w3.org/2000/svg"><rect width="4" height="4" style="fill:url(https://evil.example/p)"/></svg>`;
    const kept = await prepareAttachment(file(styled, "y.svg", "image/svg+xml"));
    expect(atob(kept.dataUrl.split(",")[1] ?? "")).not.toMatch(/style|evil/);
  });

  it("refuses a file that is not an SVG even with an svg name", async () => {
    await expect(prepareAttachment(file("just some text", "notes.svg"))).rejects.toThrow(
      /not a usable SVG/,
    );
  });

  it("refuses an SVG over the size limit", async () => {
    const big = `<svg xmlns="http://www.w3.org/2000/svg">${"<g/>".repeat(300_000)}</svg>`;
    await expect(prepareAttachment(file(big, "big.svg", "image/svg+xml"))).rejects.toThrow(
      /too large/,
    );
  });
});

describe("raster attachments", () => {
  it("re-encodes through the rasterizer and returns a data url of the chosen type", async () => {
    const out = await prepareAttachment(file(PNG_BYTES, "shot.png", "image/png"), rasterizer);
    expect(out.dataUrl.startsWith("data:image/png;base64,")).toBe(true);
    const jpeg = await prepareAttachment(file(PNG_BYTES, "photo.jpeg", ""), rasterizer);
    expect(jpeg.dataUrl.startsWith("data:image/jpeg;base64,")).toBe(true);
  });

  it("never returns the original bytes", async () => {
    const original = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 9, 9, 9, 9, 9, 9, 9]);
    const out = await prepareAttachment(file(original, "a.png", "image/png"), rasterizer);
    expect(await decode(out.dataUrl)).not.toContain("\u0009\u0009");
  });

  it("refuses a file type that is not png, jpg or svg", async () => {
    await expect(
      prepareAttachment(file("x", "doc.pdf", "application/pdf"), rasterizer),
    ).rejects.toThrow(/not a PNG, JPG or SVG/);
  });
});

describe("names and batches", () => {
  it("strips paths, control and bidirectional override characters, and caps the length", () => {
    expect(displayName("C:\\Users\\me\\evil\u202Egnp.exe")).toBe("evilgnp.exe");
    expect(displayName("../../etc/passwd")).toBe("passwd");
    expect(displayName("\u0000\u0007")).toBe("attachment");
    expect(displayName("a".repeat(300)).length).toBe(120);
  });

  it("keeps good files, reports the first problem, and stops at the room left", async () => {
    const files = [
      file(PNG_BYTES, "one.png", "image/png"),
      file("x", "bad.pdf", "application/pdf"),
      file(PNG_BYTES, "two.png", "image/png"),
    ];
    const batch = await prepareAttachments(files, 3, rasterizer);
    expect(batch.accepted.map((a) => a.name)).toEqual(["one.png", "two.png"]);
    expect(batch.problem).toMatch(/not a PNG, JPG or SVG/);

    const limited = await prepareAttachments(
      [file(PNG_BYTES, "a.png", "image/png"), file(PNG_BYTES, "b.png", "image/png")],
      1,
      rasterizer,
    );
    expect(limited.accepted).toHaveLength(1);
    expect(limited.problem).toMatch(/At most 4 files/);
  });
});
