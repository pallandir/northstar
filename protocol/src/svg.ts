import { ATTACHMENT_LIMITS } from "./comment.js";

export const SVG_PURIFY_CONFIG = {
  USE_PROFILES: { svg: true, svgFilters: true },
  FORBID_TAGS: ["use", "image", "a", "style", "foreignObject"],
  FORBID_ATTR: ["style"],
};

type Purify = (dirty: string, config: typeof SVG_PURIFY_CONFIG) => string;

const EXTERNAL_URL = /url\(\s*["']?\s*(?!#)[^)\s"']/i;
const CSS_TRICKS = /\\|image-set\(|image\(/i;
const EXTERNAL_HREF = /\b(?:xlink:)?href\s*=\s*["']\s*(?!#)/i;

export class AttachmentRejected extends Error {
  constructor(
    message: string,
    readonly fix: string,
  ) {
    super(message);
    this.name = "AttachmentRejected";
  }
}

export function sanitizeSvg(markup: string, purify: Purify): string {
  if (markup.length > ATTACHMENT_LIMITS.bytes) {
    throw new AttachmentRejected("The SVG file is too large.", "Use an SVG under 1 MB.");
  }
  const clean = purify(markup, SVG_PURIFY_CONFIG).trim();
  if (!/^<svg[\s>]/i.test(clean)) {
    throw new AttachmentRejected("This file is not a usable SVG.", "Attach a valid SVG file.");
  }
  if (EXTERNAL_URL.test(clean) || EXTERNAL_HREF.test(clean) || CSS_TRICKS.test(clean)) {
    throw new AttachmentRejected(
      "The SVG points at an external resource.",
      "Inline the resource in the SVG, or attach a PNG instead.",
    );
  }
  if (clean.length > ATTACHMENT_LIMITS.bytes) {
    throw new AttachmentRejected("The SVG file is too large.", "Use an SVG under 1 MB.");
  }
  return clean;
}
