import {
  ATTACHMENT_LIMITS,
  type Attachment,
  AttachmentRejected,
  type AttachmentType,
  sanitizeSvg,
} from "@northstar/protocol";
import { fileTypeFromBuffer } from "file-type";

export interface CleanAttachment {
  name: string;
  bytes: Buffer;
  extension: "png" | "jpg" | "svg";
}

const EXTENSIONS: Record<AttachmentType, CleanAttachment["extension"]> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/svg+xml": "svg",
};
const DATA_URL = /^data:(image\/png|image\/jpeg|image\/svg\+xml);base64,(.*)$/s;

type Purify = Parameters<typeof sanitizeSvg>[1];

let purifier: Purify | undefined;

async function svgPurifier(): Promise<Purify> {
  if (purifier) return purifier;
  const [{ JSDOM }, { default: createDOMPurify }] = await Promise.all([
    import("jsdom"),
    import("dompurify"),
  ]);
  const instance = createDOMPurify(new JSDOM("").window as unknown as Window & typeof globalThis);
  purifier = (dirty, config) => instance.sanitize(dirty, config);
  return purifier;
}

async function cleanAttachment(attachment: Attachment): Promise<CleanAttachment> {
  const match = DATA_URL.exec(attachment.dataUrl);
  if (!match) {
    throw new AttachmentRejected(
      `${attachment.name} is not a png, jpeg or svg file.`,
      "Attach a PNG, JPG or SVG file.",
    );
  }
  const type = match[1] as AttachmentType;
  const bytes = Buffer.from(match[2] as string, "base64");
  if (bytes.length === 0 || bytes.length > ATTACHMENT_LIMITS.bytes) {
    throw new AttachmentRejected(
      `${attachment.name} is empty or over 1 MB.`,
      "Attach a smaller file.",
    );
  }
  if (type === "image/svg+xml") {
    const clean = sanitizeSvg(bytes.toString("utf8"), await svgPurifier());
    return { name: attachment.name, bytes: Buffer.from(clean, "utf8"), extension: "svg" };
  }
  const detected = await fileTypeFromBuffer(bytes);
  if (detected?.mime !== type) {
    throw new AttachmentRejected(
      `${attachment.name} is not really ${type === "image/png" ? "a PNG" : "a JPEG"}.`,
      "Attach the original image file.",
    );
  }
  return { name: attachment.name, bytes, extension: EXTENSIONS[type] };
}

export async function cleanAttachments(list: Attachment[]): Promise<CleanAttachment[]> {
  const out: CleanAttachment[] = [];
  for (const attachment of list) out.push(await cleanAttachment(attachment));
  return out;
}
