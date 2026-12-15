import { browser } from "./lib/browser.js";
import { closeHelper, whenIdle } from "./lib/native.js";

export async function applyUpdate(): Promise<void> {
  await whenIdle();
  closeHelper();
  browser.runtime.reload();
}
