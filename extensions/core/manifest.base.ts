export const version = "2.8.2";

const PAGE_HOSTS = [
  "http://localhost/*",
  "http://127.0.0.1/*",
  "http://*.localhost/*",
  "file:///*",
];

export const icons = {
  "16": "icon-16.png",
  "32": "icon-32.png",
  "48": "icon-48.png",
  "128": "icon-128.png",
};

export const base = {
  manifest_version: 3,
  name: "Northstar",
  version,
  description:
    "Leave real-time comments on any interface and route them to your local AI coding assistant.",
  homepage_url: "https://github.com/pallandir/northstar",
  // Remote pages come solely from activeTab, granted per tab when the user clicks the toolbar
  // action and gone on navigation. file:/// is declared because Chrome only offers the Allow
  // access to file URLs switch to extensions that ask for it. scripting lets the worker inject the overlay into that one tab,
  // and inject the main-world targeting probe alongside it.
  permissions: [
    "activeTab",
    "scripting",
    "storage",
    "unlimitedStorage",
    "nativeMessaging",
    "contextMenus",
  ],
  host_permissions: PAGE_HOSTS,
  icons,
  // Declared as a service worker for both targets so CRXJS emits its loader chunk. Firefox MV3
  // has no extension service worker, so the Gecko build rewrites this to an event page.
  background: { service_worker: "src/background.ts", type: "module" },
  action: {
    default_title: "Northstar",
    default_icon: icons,
  },
  commands: {
    "send-to-ai": {
      suggested_key: { default: "Alt+Shift+A", mac: "Alt+Shift+A" },
      description: "Send the selection or your comments to your AI agent",
    },
    "toggle-picking": {
      suggested_key: { default: "Alt+Shift+C", mac: "Alt+Shift+C" },
      description: "Turn element picking on or off",
    },
  },
  options_ui: { page: "src/options/options.html", open_in_tab: true },
};
