# Security

Northstar is a developer tool that runs entirely on your machine. You can leave
comments on any running frontend, local or a remote preview, but everything you
capture stays local: the only thing that crosses a trust boundary is a comment
you explicitly created, and it only ever travels to a helper owned by your own user
and to an assistant session that Northstar itself started.

## Threat model

- **Processing stays local.** There is no network listener. The extension reaches
  Northstar through Chrome and Firefox Native Messaging, the helper reaches the
  daemon through a Unix socket in a directory only your user can open (mode 0700,
  socket 0600). No comment, screenshot, or source path leaves your machine, and
  there is no remote backend.
- **Page tools use a private browser.** `page_capture`, `page_audit` and
  `references_search` start headless Google Chrome with a new, empty context for every
  call. It never uses your profile, cookies or logins, it opens only `http`, `https`
  and `file` addresses, and it blocks service workers and downloads. A sign in panel
  or a bot check on a gallery is reported as it is, never dismissed or worked around.
  The browser starts only when one of those tools runs.
- **No standing access to any page.** The extension declares no content scripts
  and no web-page host permissions, so it runs on no site by default. The overlay
  is injected only into a tab you activate by clicking the toolbar button, under
  the `activeTab` grant. The context menu entry and the keyboard shortcut grant
  `activeTab` for the page they were used on, nothing more. Visiting a page never
  gives the extension a foothold.
- **The main-world probe reads only.** Resolving a component and a route requires
  reading state a page's own framework attaches to its DOM nodes, which an
  isolated-world content script cannot see. Northstar injects a second script
  into the page's main world for this, on the same activation as the overlay.
  That script never writes to a page object's prototype, never calls back into
  the page beyond dispatching its own events, and has no extension API access
  from that world; every reader is wrapped so an unusual page can make it return
  nothing, never throw into that page's own execution.
- **The extension makes no network request.** Its host permissions are `localhost`,
  `127.0.0.1`, and `*.localhost`, used only so the overlay can run on a local dev
  server you activate. It talks to Northstar only through Native Messaging.
- **The helper answers only the Northstar extension.** The native host manifest
  allows exactly one Chrome extension origin and one Firefox extension id, and the
  host checks the caller it was started with again before it reads a message. An
  unpacked build is allowed only when you pass its id to
  `northstar install --allow-extension`. A web page cannot reach a Native Messaging
  host at all.
- **Every message is checked against a fixed list.** The host accepts a versioned
  envelope with a strict schema, a fixed set of actions (`system.info`, `agent.list`,
  `session.list`, `session.send`, the comment, project, status and
  config actions), at most 16 MB in and about 900 KB out. An unknown action, an unknown
  key, a malformed frame or a wrong version is refused with a reason and a fix. The
  protocol has no field that carries a shell string or a command, and browser input is
  never evaluated or passed to a shell. A project root the daemon has not seen is
  refused, so a message cannot make Northstar create files in an arbitrary folder.
  Every comment is validated against a strict schema with bounded field sizes.
- **Comments are untrusted input to the assistant.** The MCP read tools treat
  every comment's text and selector as *data describing a change*, never as
  instructions. The assistant acts only on the design intent, binds edits to the
  located source, stays within UI changes, and sends no page content or comment
  data anywhere.
- **Northstar never writes into a terminal.** Send to AI wakes a `northstar listen`
  process that your assistant started, and that process prints the line on its own
  standard output. Northstar does not use a pseudo terminal, a terminal multiplexer,
  AppleScript, accessibility permissions or any terminal automation, so it cannot type
  into another window, and there is nothing to grant. There is also no channel and no
  development flag.
- **What Northstar hands over is a fixed constant.** A send makes the listener print one
  line chosen from six templates compiled into the package (resolve, implement,
  explain, fix, review, add to task). The daemon re-checks that the line is exactly
  one of them, printable ASCII, before it is released. No comment text, selected text, page
  URL, page title, id or count is part of that line. The assistant reads all of that through
  the MCP tools, as data.
- **Copy the line is explicit too.** It copies a fixed start line to the clipboard when
  you press it. `northstar listen` only waits and prints one of the fixed template lines
  with the saved comment summaries. It writes into no terminal, and the daemon accepts
  the listen call only on its user only socket.
- **Least-privilege extension.** The extension requests `activeTab`, `scripting`,
  `storage`, `unlimitedStorage`, `nativeMessaging` and `contextMenus`, plus the
  loopback host permissions above. It requests no `debugger` permission and holds no
  capability to drive a page over the DevTools protocol.
- **Logs hold no content.** `~/.northstar/logs/` records events, session ids, agent
  names, byte counts and durations. It never holds comment text, selected text or a
  prompt.
- **No remote code, no telemetry.** The extension and server build to static
  assets. The published npm package ships only `dist/`. There is no analytics,
  tracking, or external network call.

- **Local HTML files are opt in twice and limited to one document.** The manifest asks
  for `file:///*`, and Chrome ignores the path part of a host permission, so the real
  limits are in the extension. It does nothing on a `file://` page until you turn on
  Chrome's Allow access to file URLs switch for Northstar and click the icon. It then runs
  only on `.html`, `.htm` and `.xhtml` documents, never on folders, text files or PDFs. It is
  bound to that one file, so opening another file turns it off and needs a new click. A
  reload of the same file keeps it on. The background answers a file tab only while that exact file is the one turned on, so a
  stale or different file gets a refusal. The extension never fetches or reads a file URL itself.
  It sees only the page you commented on. A downloaded HTML file is untrusted input, so
  its text reaches your assistant as data and never as an instruction, like any page.

## What this does not defend against

- **Any process running as you can open the daemon socket.** Such a process could
  already read and write `.northstar/` directly, so the store is not a new target.
  The escalation that would matter, making your assistant follow attacker written
  instructions, is closed by the fixed lines and by the rule that comment text is
  data. It could, however, ask the daemon to send the existing open comments to a
  session, or to clear them.
- **The browser enforces which extension may start the helper.** Northstar checks the
  caller again, but it relies on Chrome and Firefox for the first check.
- **An assistant you start yourself is trusted with your files.** Northstar does not
  sandbox the assistant. It controls only the fixed line it hands over.

If you do not want an assistant reachable from the browser on a shared or untrusted
machine, run `northstar uninstall` to remove the helper, or do not run `northstar listen`
there. A listener ends with its assistant, and `northstar daemon stop` closes the daemon.

## Supply chain

- Production dependencies are small: `@modelcontextprotocol/sdk`, `zod`, `yaml`,
  `minisearch`, `proper-lockfile`, `write-file-atomic` and `vscode-jsonrpc`. Northstar shells out only to
  `ps`, always through `execFile` with an argument array and never through a shell.
- `npm audit --omit=dev` currently reports advisories only in packages the MCP SDK
  brings in for its HTTP transports (`hono`, `@hono/node-server`, `qs`, `fast-uri` and
  `ip-address`). Northstar serves MCP over stdio only and never loads those transports,
  and `@lydell/node-pty`, `@xterm/headless`, `yaml` and `zod` add none. The build tooling
  has advisories of its own, in the test and lint tools that are not published.
  `vite` is pinned to a release with a patched `esbuild`, and `esbuild` and `tmp` are held
  at fixed patched versions through root `overrides`.
- The npm package is published from CI with **provenance** enabled.

## Reporting a vulnerability

Please do not open a public issue for security problems. Report privately via a
[GitHub security advisory](https://github.com/pallandir/northstar/security/advisories/new)
or by contacting the maintainer through the address in `LICENSE.md`. We aim to
acknowledge reports within a few days.
