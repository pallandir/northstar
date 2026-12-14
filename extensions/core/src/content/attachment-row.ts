import { ATTACHMENT_LIMITS, type Attachment } from "@northstar/protocol";
import { ACCEPT, prepareAttachments } from "../lib/attachments.js";
import { ICON_ATTACH, ICON_CLOSE, icon } from "./icons.js";

export interface AreaControl {
  initial: boolean;
  onChange: (attached: boolean) => void;
}

export interface AttachmentRow {
  el: HTMLElement;
  pending: () => boolean;
  collect: () => { attachments: Attachment[]; removedAttachments: number[] };
}

interface Chip {
  name: string;
  existing: number | null;
  data: Attachment | null;
}

export function buildAttachmentRow(
  existing: string[],
  onProblem: (message: string) => void,
  area?: AreaControl,
): AttachmentRow {
  const chips: Chip[] = existing.map((name, index) => ({ name, existing: index, data: null }));
  let preparing = 0;
  let areaAttached = area?.initial ?? false;

  const el = document.createElement("div");
  el.className = "ns-attach";

  const input = document.createElement("input");
  input.type = "file";
  input.multiple = true;
  input.accept = ACCEPT;
  input.hidden = true;

  const add = document.createElement("button");
  add.type = "button";
  add.className = "ns-btn ns-attach-add";
  add.append(icon(ICON_ATTACH, "ns-action-glyph"), "Add reference");
  add.addEventListener("click", () => input.click());

  const areaButton = document.createElement("button");
  areaButton.type = "button";
  areaButton.className = "ns-btn ns-attach-add";
  areaButton.textContent = "Attach selected area";
  areaButton.addEventListener("click", () => {
    areaAttached = true;
    area?.onChange(true);
    render();
  });

  const list = document.createElement("ul");
  list.className = "ns-attach-list";
  list.setAttribute("aria-label", "Attached files");

  const buildChip = (name: string, onRemove: () => void) => {
    const item = document.createElement("li");
    item.className = "ns-chip";
    const label = document.createElement("span");
    label.className = "ns-chip-name";
    label.textContent = name;
    label.title = name;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "ns-chip-remove";
    remove.setAttribute("aria-label", `Remove ${name}`);
    remove.append(icon(ICON_CLOSE, "ns-chip-glyph"));
    remove.addEventListener("click", onRemove);
    item.append(label, remove);
    return item;
  };

  const render = () => {
    const items = chips.map((chip) =>
      buildChip(chip.name, () => {
        chips.splice(chips.indexOf(chip), 1);
        render();
      }),
    );
    if (areaAttached) {
      items.unshift(
        buildChip("Selected area", () => {
          areaAttached = false;
          area?.onChange(false);
          render();
        }),
      );
    }
    list.replaceChildren(...items);
    areaButton.hidden = areaAttached;
    add.disabled = preparing > 0 || chips.length >= ATTACHMENT_LIMITS.count;
  };

  input.addEventListener("change", async () => {
    const files = Array.from(input.files ?? []);
    input.value = "";
    if (files.length === 0) return;
    preparing += 1;
    render();
    try {
      const batch = await prepareAttachments(files, ATTACHMENT_LIMITS.count - chips.length);
      for (const data of batch.accepted) chips.push({ name: data.name, existing: null, data });
      if (batch.problem) onProblem(batch.problem);
    } catch (err) {
      console.error("[northstar] attachment failed", err);
      onProblem("Northstar could not read that file. Try another one.");
    } finally {
      preparing -= 1;
      render();
    }
  });

  const buttons = document.createElement("div");
  buttons.className = "ns-attach-buttons";
  buttons.append(add, ...(area ? [areaButton] : []));
  el.append(buttons, input, list);
  render();

  return {
    el,
    pending: () => preparing > 0,
    collect: () => {
      const kept = new Set(chips.map((chip) => chip.existing).filter((n) => n !== null));
      return {
        attachments: chips.flatMap((chip) => (chip.data ? [chip.data] : [])),
        removedAttachments: existing.map((_, i) => i).filter((i) => !kept.has(i)),
      };
    },
  };
}
