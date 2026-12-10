export const LOOPBACK_MATCHES = [
  "http://localhost/*",
  "http://127.0.0.1/*",
  "http://*.localhost/*",
];

export function isLocalUrl(url: string): boolean {
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    return false;
  }
  return (
    host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host.endsWith(".localhost")
  );
}

const HTML_DOCUMENT = /\.(?:html?|xhtml)$/i;

export function isLocalFile(url: string): boolean {
  try {
    return new URL(url).protocol === "file:";
  } catch {
    return false;
  }
}

export function isLocalHtmlFile(url: string): boolean {
  return isLocalFile(url) && HTML_DOCUMENT.test(new URL(url).pathname);
}

export function originOf(url: string): string {
  const parsed = new URL(url);
  if (parsed.protocol === "file:") return `file://${parsed.host}${parsed.pathname}`;
  return `${parsed.protocol}//${parsed.host}`;
}
