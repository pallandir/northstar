import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { removeLegacyShell } from "../install/legacy-shell.js";

export async function legacyRun(args: string[]): Promise<number> {
  const [agent, ...agentArgs] = args;
  if (!agent) {
    process.stderr.write("[northstar] run needs the assistant to start, for example: claude\n");
    return 2;
  }
  const removed = removeLegacyShell(homedir(), false);
  if (removed.length > 0) {
    process.stderr.write(
      "[northstar] removed the old shell wrapper that called `northstar run`. Open a new terminal to finish.\n",
    );
  }
  const child = spawnSync(agent, agentArgs, { stdio: "inherit" });
  if (child.error) {
    process.stderr.write(`[northstar] could not start ${agent}: ${child.error.message}\n`);
    return 127;
  }
  return child.status ?? 1;
}
