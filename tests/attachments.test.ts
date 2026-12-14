import assert from "node:assert/strict";
import { access, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { type Attachment, checkDraft } from "@northstar/protocol";
import { render } from "../mcp/src/render.js";
import { CommentStore } from "../mcp/src/store.js";
import { draft } from "./helpers.js";

const PNG_B64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const JPEG_B64 = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
  0x00, 0x01, 0x00, 0x00, 0xff, 0xd9,
]).toString("base64");
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4" onload="alert(1)"><script>alert(2)</script><rect width="4" height="4" fill="red"/></svg>`;

const png = (name = "shot.png"): Attachment => ({
  name,
  dataUrl: `data:image/png;base64,${PNG_B64}`,
});
const svg = (markup = SVG): Attachment => ({
  name: "icon.svg",
  dataUrl: `data:image/svg+xml;base64,${Buffer.from(markup).toString("base64")}`,
});

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "northstar-attach-"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

test("a png and a scrubbed svg are stored under names built from the comment id", async () => {
  const store = new CommentStore(root);
  const added = await store.add(draft({ attachments: [png("../../evil.png"), svg()] }));

  assert.equal(added.attachments?.length, 2);
  const [first, second] = added.attachments ?? [];
  assert.equal(first?.name, "../../evil.png");
  assert.match(
    first?.path ?? "",
    new RegExp(`^\\.northstar/design-attachments/${added.id}-1\\.png$`),
  );
  assert.match(
    second?.path ?? "",
    new RegExp(`^\\.northstar/design-attachments/${added.id}-2\\.svg$`),
  );

  assert.deepEqual(await readFile(join(root, first?.path ?? "")), Buffer.from(PNG_B64, "base64"));
  const stored = await readFile(join(root, second?.path ?? ""), "utf8");
  assert.match(stored, /<rect/);
  for (const banned of ["<script", "onload", "alert"]) assert.ok(!stored.includes(banned), banned);
  assert.deepEqual(await readdir(join(root, ".northstar", "design-attachments")), [
    `${added.id}-1.png`,
    `${added.id}-2.svg`,
  ]);
});

test("a file whose bytes do not match its declared type is rejected without storing anything", async () => {
  const store = new CommentStore(root);
  const disguised: Attachment = {
    name: "fake.jpg",
    dataUrl: `data:image/jpeg;base64,${PNG_B64}`,
  };
  const text: Attachment = {
    name: "notes.png",
    dataUrl: `data:image/png;base64,${Buffer.from("hello, not an image").toString("base64")}`,
  };
  const good = draft({ attachments: [png()] });
  const outcomes = await store.ingestMany([
    draft({ attachments: [disguised] }),
    draft({ attachments: [text] }),
    good,
  ]);

  assert.equal(outcomes[0]?.ok, false);
  assert.equal(outcomes[1]?.ok, false);
  assert.equal(outcomes[2]?.ok, true);
  const refusal = outcomes[0];
  if (refusal?.ok === false) {
    assert.equal(refusal.rejection.field, "attachments");
    assert.match(refusal.rejection.error, /not really a JPEG/);
  }
  assert.equal((await store.list()).length, 1);
  assert.equal((await readdir(join(root, ".northstar", "design-attachments"))).length, 1);
});

test("a valid jpeg is accepted and an svg pointing at an outside resource is rejected", async () => {
  const store = new CommentStore(root);
  const jpeg: Attachment = { name: "p.jpg", dataUrl: `data:image/jpeg;base64,${JPEG_B64}` };
  const outside = svg(
    `<svg xmlns="http://www.w3.org/2000/svg"><rect width="4" height="4" fill="url(https://evil.example/p)"/></svg>`,
  );
  const [ok, refused] = await store.ingestMany([
    draft({ attachments: [jpeg] }),
    draft({ attachments: [outside] }),
  ]);
  assert.equal(ok?.ok, true);
  assert.equal(refused?.ok, false);
});

test("clearing comments removes their attachment files", async () => {
  const store = new CommentStore(root);
  const added = await store.add(draft({ attachments: [png()] }));
  const file = join(root, added.attachments?.[0]?.path ?? "");
  await access(file);
  await store.clear();
  await assert.rejects(access(file));
});

test("get_comment output lists each attachment path with its name as data", async () => {
  const store = new CommentStore(root);
  const added = await store.add(draft({ attachments: [png("hero.png")] }));
  const text = render(added);
  assert.ok(text.includes(`attachment: ${added.attachments?.[0]?.path} ("hero.png")`));
});

test("the wire schema refuses a fifth file, an unknown type and a script data url", () => {
  const base = draft();
  const wire = (attachments: unknown) =>
    checkDraft({ ...base, attachments }, 0).rejection?.field ?? null;
  assert.equal(wire([png()]), null);
  assert.equal(wire([png(), png(), png(), png(), png()]), "attachments");
  assert.equal(
    wire([{ name: "x.html", dataUrl: "data:text/html;base64,PGI+" }]),
    "attachments.0.dataUrl",
  );
  assert.equal(wire([{ name: "", dataUrl: png().dataUrl }]), "attachments.0.name");
});
