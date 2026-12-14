import {
  ATTACHMENT_LIMITS,
  type Attachment,
  AttachmentRejected,
  type AttachmentType,
  sanitizeSvg,
} from "@northstar/protocol";
import DOMPurify from "dompurify";
import { UserError } from "./errors.js";

const MAX_EDGE = 2048;
const SHRINK = 0.7;
const SHRINK_ATTEMPTS = 4;
const JPEG_QUALITY = 0.85;
const EXTENSION_TYPES: Record<string, AttachmentType> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  svg: "image/svg+xml",
};

export const ACCEPT = "image/png,image/jpeg,image/svg+xml,.png,.jpg,.jpeg,.svg";

export interface Rasterizer {
  encode(file: Blob, type: "image/png" | "image/jpeg"): Promise<Blob>;
}

const canvasRasterizer: Rasterizer = {
  async encode(file, type) {
    let bitmap: ImageBitmap;
    try {
      bitmap = await createImageBitmap(file);
    } catch {
      throw new UserError(
        "This file is not a readable image.",
        "Attach a valid PNG or JPG.",
        "input",
      );
    }
    try {
      let scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
      for (let attempt = 0; attempt < SHRINK_ATTEMPTS; attempt++) {
        const canvas = new OffscreenCanvas(
          Math.max(1, Math.round(bitmap.width * scale)),
          Math.max(1, Math.round(bitmap.height * scale)),
        );
        const context = canvas.getContext("2d");
        if (!context) {
          throw new UserError("The browser cannot process images.", "Reload the page.", "input");
        }
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const blob = await canvas.convertToBlob({ type, quality: JPEG_QUALITY });
        if (blob.size <= ATTACHMENT_LIMITS.bytes) return blob;
        scale *= SHRINK;
      }
    } finally {
      bitmap.close();
    }
    throw new UserError("This image is too large.", "Use an image under 1 MB.", "input");
  },
};

function typeOf(file: File): AttachmentType {
  const byType = (Object.values(EXTENSION_TYPES) as string[]).includes(file.type);
  if (byType) return file.type as AttachmentType;
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  const byName = EXTENSION_TYPES[extension];
  if (byName) return byName;
  throw new UserError(
    `${displayName(file.name)} is not a PNG, JPG or SVG file.`,
    "Attach a PNG, JPG or SVG file.",
    "input",
  );
}

export function displayName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? "";
  const clean = base.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "").trim();
  return (clean || "attachment").slice(0, ATTACHMENT_LIMITS.name);
}

function readDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("The file could not be read."));
    reader.readAsDataURL(blob);
  });
}

export async function prepareAttachment(
  file: File,
  rasterizer: Rasterizer = canvasRasterizer,
): Promise<Attachment> {
  const type = typeOf(file);
  const name = displayName(file.name);
  if (type === "image/svg+xml") {
    if (file.size > ATTACHMENT_LIMITS.bytes) {
      throw new UserError(`${name} is too large.`, "Use an SVG under 1 MB.", "input");
    }
    try {
      const clean = sanitizeSvg(await file.text(), (dirty, config) =>
        DOMPurify.sanitize(dirty, config),
      );
      const blob = new Blob([clean], { type });
      return { name, dataUrl: await readDataUrl(blob) };
    } catch (err) {
      if (err instanceof AttachmentRejected) throw new UserError(err.message, err.fix, "input");
      throw err;
    }
  }
  const blob = await rasterizer.encode(file, type);
  return { name, dataUrl: await readDataUrl(blob) };
}

export interface PreparedBatch {
  accepted: Attachment[];
  problem: string | null;
}

export async function prepareAttachments(
  files: File[],
  room: number,
  rasterizer: Rasterizer = canvasRasterizer,
): Promise<PreparedBatch> {
  const accepted: Attachment[] = [];
  let problem: string | null = null;
  for (const file of files) {
    if (accepted.length >= room) {
      problem = `At most ${ATTACHMENT_LIMITS.count} files fit on one comment.`;
      break;
    }
    try {
      accepted.push(await prepareAttachment(file, rasterizer));
    } catch (err) {
      if (!(err instanceof UserError)) throw err;
      problem ??= `${err.message} ${err.fix}`;
    }
  }
  return { accepted, problem };
}
