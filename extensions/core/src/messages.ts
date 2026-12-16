import {
  ATTACHMENT_LIMITS,
  type Attachment,
  type HandoffOutcome,
  type Readiness,
  type TemplateId,
  attachmentSchema,
} from "@northstar/protocol";
import { UserError } from "./lib/errors.js";
import type { Failure } from "./lib/errors.js";
import type { DraftRequest, OperationType, QueuedRequest, Rect, Rejection } from "./types.js";

export type PinStatus = "pending" | "processing" | "resolved" | "wontfix";

interface PinOperation {
  property: string | null;
  from: string | null;
  to: string | null;
}

export interface PinModel {
  key: string;
  page: string;
  operator: string;
  text: string;
  status: PinStatus;
  kind: OperationType;
  removable: boolean;
  route: string;
  target: string;
  planFirst: boolean;
  hasScreenshot: boolean;
  attachmentNames?: string[];
  operation?: PinOperation;
  sending?: boolean;
  rejection?: Rejection;
  missing?: boolean;
}

export interface DeferralNotice {
  commentId: string;
  page: string;
  summary: string;
  createdAt: string;
}

export interface SendOutcome {
  sent: number;
  rejected: number;
  reason?: string;
  woke: HandoffOutcome | null;
}

type Connection = "connected" | "offline" | "noproject" | "choose" | "mismatch";

export interface ProjectChoice {
  root: string;
  project: string;
}

export interface ProblemNote {
  error: string;
  fix: string;
}

export interface QueueStatus {
  queued: number;
  failed: number;
  connection: Connection;
  serverReachable: boolean;
  root: string | null;
  notices: DeferralNotice[];
  readiness: Readiness | null;
  open: number;
  lastPolledAt: string | null;
  handoff: HandoffOutcome | null;
  projects: ProjectChoice[];
  template: TemplateId;
  problem: ProblemNote | null;
}

export type Message =
  | { type: "set-active"; on: boolean }
  | { type: "refresh" }
  | { type: "toggle-picking" }
  | { type: "sync-active" }
  | { type: "get-shortcut" }
  | { type: "deactivate" }
  | { type: "choose-project"; root: string }
  | { type: "capture-region"; rect: Rect; dpr: number }
  | { type: "save-request"; draft: DraftRequest }
  | { type: "page-comments"; page: string }
  | { type: "get-comments" }
  | { type: "remove-comment"; cid: string }
  | { type: "clear-all" }
  | {
      type: "update-comment";
      cid: string;
      text: string;
      planFirst?: boolean;
      screenshotDataUrl?: string | null;
      addAttachments?: Attachment[];
      removeAttachments?: number[];
    }
  | { type: "flush" }
  | { type: "copy-line" }
  | { type: "report-sources"; paths: string[] }
  | { type: "dismiss-notice"; commentId: string }
  | { type: "queue-status" }
  | { type: "reopen-comment"; id: string; note?: string };

export type Response =
  | {
      ok: true;
      status?: QueueStatus;
      send?: SendOutcome;
      dataUrl?: string;
      cid?: string;
      pins?: PinModel[];
      page?: string;
      problem?: ProblemNote | null;
      comments?: QueuedRequest[];
      active?: boolean;
      shortcut?: string | null;
    }
  | Failure;

function invalid(detail: string): UserError {
  console.error(`[northstar] invalid message: ${detail}`);
  return new UserError(
    "Northstar received a message it does not understand.",
    "Reload the page and try again.",
    "input",
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function text(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (typeof value !== "string") throw invalid(`${key} must be a string`);
  return value;
}

function number(record: Record<string, unknown>, key: string): number {
  const value = record[key];
  if (typeof value !== "number" || !Number.isFinite(value))
    throw invalid(`${key} must be a number`);
  return value;
}

function optionalBoolean(record: Record<string, unknown>, key: string): boolean | undefined {
  const value = record[key];
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") throw invalid(`${key} must be a boolean`);
  return value;
}

function parseRect(value: unknown): Rect {
  if (!isRecord(value)) throw invalid("rect must be an object");
  return {
    x: number(value, "x"),
    y: number(value, "y"),
    w: number(value, "w"),
    h: number(value, "h"),
  };
}

function parseDraft(value: unknown): DraftRequest {
  if (!isRecord(value)) throw invalid("draft must be an object");
  text(value, "comment");
  text(value, "url");
  text(value, "operator");
  if (!isRecord(value.operation)) throw invalid("draft.operation must be an object");
  if (!isRecord(value.metadata)) throw invalid("draft.metadata must be an object");
  return value as unknown as DraftRequest;
}

function parseAttachments(value: unknown): Attachment[] | undefined {
  if (value === undefined) return undefined;
  const parsed = attachmentSchema.array().max(ATTACHMENT_LIMITS.count).safeParse(value);
  if (!parsed.success) throw invalid("addAttachments is not a list of attachments");
  return parsed.data;
}

function parseIndexes(value: unknown): number[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || !value.every((n) => Number.isInteger(n) && n >= 0)) {
    throw invalid("removeAttachments must be a list of indexes");
  }
  return value as number[];
}

export function parseMessage(raw: unknown): Message {
  if (!isRecord(raw)) throw invalid("message is not an object");
  switch (raw.type) {
    case "set-active":
      if (typeof raw.on !== "boolean") throw invalid("on must be a boolean");
      return { type: "set-active", on: raw.on };
    case "refresh":
    case "toggle-picking":
    case "sync-active":
    case "get-shortcut":
    case "deactivate":
    case "clear-all":
    case "queue-status":
    case "copy-line":
    case "flush":
      return { type: raw.type };
    case "report-sources": {
      const paths = raw.paths;
      if (!Array.isArray(paths) || !paths.every((p) => typeof p === "string")) {
        throw invalid("paths must be a list of strings");
      }
      return { type: "report-sources", paths };
    }
    case "choose-project":
      return { type: "choose-project", root: text(raw, "root") };
    case "capture-region":
      return { type: "capture-region", rect: parseRect(raw.rect), dpr: number(raw, "dpr") };
    case "save-request":
      return { type: "save-request", draft: parseDraft(raw.draft) };
    case "page-comments":
      return { type: "page-comments", page: text(raw, "page") };
    case "get-comments":
      return { type: "get-comments" };
    case "remove-comment":
      return { type: "remove-comment", cid: text(raw, "cid") };
    case "update-comment": {
      const shot = raw.screenshotDataUrl;
      if (shot !== undefined && shot !== null && typeof shot !== "string") {
        throw invalid("screenshotDataUrl must be a string or null");
      }
      return {
        type: "update-comment",
        cid: text(raw, "cid"),
        text: text(raw, "text"),
        planFirst: optionalBoolean(raw, "planFirst"),
        screenshotDataUrl: shot,
        addAttachments: parseAttachments(raw.addAttachments),
        removeAttachments: parseIndexes(raw.removeAttachments),
      };
    }
    case "dismiss-notice":
      return { type: "dismiss-notice", commentId: text(raw, "commentId") };
    case "reopen-comment": {
      const note = raw.note;
      if (note !== undefined && typeof note !== "string") throw invalid("note must be a string");
      return { type: "reopen-comment", id: text(raw, "id"), note };
    }
    default:
      throw invalid(`unknown type ${String(raw.type)}`);
  }
}
