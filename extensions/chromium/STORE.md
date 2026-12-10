# Chrome Web Store listing

Reference copy for submitting Northstar to the Chrome Web Store. Build the upload
artifact with `npm run package:chromium`, which produces
`extensions/chromium/northstar-chrome.zip` with the manifest at the zip root.

## Single purpose

Northstar lets a developer leave real-time, element-anchored comments on a running
frontend and delivers them to an AI coding assistant on the same machine so it can
act on the real source files. The extension does one thing: it annotates a web UI
for that local assistant.

## Short description (132 chars max)

Point at anything on your frontend, leave a comment, and let your local AI coding
assistant fix it in the real source.

## Detailed description

Northstar turns the frontend you are building into something you can talk to
directly. Instead of writing tickets, taking screenshots, and describing what you
want changed, you click the element on the page and leave a comment right where the
problem is. That comment travels straight to your AI coding assistant, which then
works on the real source files in your project.

It feels like leaving notes in Figma, except the canvas is your actual running app
and the notes turn into code.

How it works

Click the Northstar icon to bring up a lightweight toolbar over the current tab.
From there you can point at any element and open one popover: leave a comment,
recolor its text, background or border live to try out an idea, or edit its copy
inline to see how new wording reads. Every note is pinned to the element it
belongs to, with a stable reference and, only if you ask for one, a screenshot.

Northstar also reads the page itself to identify the component and route an
element belongs to, wherever the framework exposes that (React, Vue, Svelte,
Angular), so your assistant lands on the right code immediately instead of
guessing or searching for it. Nothing to install for this.

Your comments are delivered to a small companion server that runs on your own
machine. Any assistant that speaks the Model Context Protocol can read them and act.
It has been tested with Claude Code, and other MCP compatible tools should work as
well.

Built for how developers actually work

Northstar stays out of the way until you ask for it. It does not run on any website
by default and has no standing access to the pages you visit. The moment you click
its icon, it works only on that one tab. On a local dev server it comes back after
a reload on its own, and on a remote page it waits for you to click again.

It works on localhost and on remote preview URLs alike. On localhost your comments
flow straight to your project. On a remote page they are kept safely on your device
so you can export them later, and nothing is ever sent to a remote server.

Privacy first, by design

Everything Northstar captures stays on your computer. There is no analytics, no
tracking, and no third party service involved. It makes no network connection at
all. It talks to a small helper program on your own machine through the browser's
native messaging, and that helper only answers this extension. Your comments,
screenshots, and source references never leave your device, even when the page you
are commenting on is hosted elsewhere.

Who it is for

Northstar is for developers, designers, and product teams who want to close the gap
between spotting something on screen and getting it fixed in code. If you have ever
wished you could just point at a button and say "make this the brand color" and have
it happen in the codebase, this is that.

## Permission justifications

- **activeTab**: grants access to the current tab only when the user clicks the
  toolbar button, so Northstar can read the element being commented on and capture a
  cropped screenshot of it. The extension has no access to any page before that
  click, and on remote pages the access ends when the tab navigates or reloads.
- **scripting**: injects the commenting toolbar into that one active tab on demand,
  in place of a declared content script, so the extension does not run on pages
  automatically. Also injects a small read-only script into the page's own main
  world, the only place a framework's component and route state is visible, to
  resolve precise targeting; that script writes nothing back to the page and has
  no extension API access from that world.
- **Host access (`http://localhost/*`, `http://127.0.0.1/*`, `http://*.localhost/*`,
  `file:///*`)**: used only so the overlay can run again on a local dev server or on an
  HTML file the user opened from disk, after a reload. For files, Chrome also requires
  the user to turn on Allow access to file URLs. The extension makes no network request
  with it, and it does not let the extension contact any other site.
- **nativeMessaging**: the only way the extension reaches Northstar. It connects to a
  helper program that the user installed with `northstar install`, which answers only
  this extension and accepts a fixed list of actions. There is no web server and no
  network request.
- **contextMenus**: adds "Send selection to AI" to the right click menu and offers the
  keyboard shortcut. They run under `activeTab` on the page the user used them on.
- **storage / unlimitedStorage**: queues comments (which may include a screenshot
  when you ask for one) locally so commenting works even when the assistant's
  helper is not running. The queue is sent only when the user presses Send to AI,
  never automatically. A rejected comment stays queued with the reason shown.

## Data use disclosures

- Does not collect or transmit user data off the device.
- No analytics, tracking, or third-party services.
- All captured data (comment text, selector, target details, screenshot only when
  requested, URL, source location) stays on the user's machine and is sent only to
  the local helper on the user's own machine.

## Privacy policy URL

https://github.com/pallandir/northstar/blob/main/PRIVACY.md
