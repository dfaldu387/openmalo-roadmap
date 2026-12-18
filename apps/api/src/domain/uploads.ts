// Extracts action items from a pasted or uploaded transcript or message. Rule-based and
// deterministic: every draft points at the line it came from, and nothing is created
// until a team member reviews it.
import { z } from "zod";
import type { Tx } from "./events.js";
import { parseOrFail } from "./common.js";
import { HttpError } from "../http/errors.js";

export interface Member {
  id: number;
  name: string;
}

export interface Draft {
  id: number;
  text: string;
  ownerId: number | null;
  dueDate: string | null;
  confidence: "explicit" | "suggested";
  source: string;
}

const MAX_DRAFTS = 50;
const ACTION_LINE = /^(?:[-*]\s*\[\s?\]\s*|todo\s*[:\-]\s*|action(?: item)?\s*[:\-]\s*|next steps?\s*[:\-]\s*|follow[- ]?up\s*[:\-]\s*)(.+)$/i;
const SPEAKER = /^([A-Za-z][A-Za-z .'-]{0,40}):\s*(.+)$/;
// Transcript timestamps such as [0:22] or [1:02:33] carry no meaning for a task.
const TIMESTAMP = /^\[\d{1,2}:\d{2}(?::\d{2})?\]\s*/;
const MAX_SUGGESTIONS = 10;
const FIRST_PERSON = /\b(i'll|i will|i can|i'm going to|i am going to|i'll take|let me)\b\s*(.*)$/i;
const SUGGESTION = /\b(need to|needs to|please|can you|could you|will you|should)\b/i;
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/** Finds draft action items. `today` is the business date, so relative dates are stable. */
export function extractDrafts(content: string, members: Member[], today: string): Draft[] {
  const drafts: Draft[] = [];
  const seen = new Set<string>();
  let suggestions = 0;
  const lines = content.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  for (const raw of lines) {
    if (drafts.length >= MAX_DRAFTS) break;
    const line = (raw.replace(TIMESTAMP, "").length > 300 ? raw.replace(TIMESTAMP, "").slice(0, 300) : raw.replace(TIMESTAMP, ""));

    let body: string | null = null;
    let confidence: Draft["confidence"] = "explicit";
    let speaker: Member | null = null;

    const sp = SPEAKER.exec(line);
    // An action can be written after a speaker label, as in "Them: TODO: …".
    const explicit = ACTION_LINE.exec(line) ?? (sp ? ACTION_LINE.exec(sp[2]!) : null);
    if (explicit) {
      body = explicit[1]!;
    } else if (sp) {
      const who = findMember(sp[1]!, members);
      const fp = FIRST_PERSON.exec(sp[2]!);
      if (who && fp) {
        speaker = who;
        body = (fp[2] ?? "").trim() || sp[2]!.trim();
      }
    }
    if (body === null) {
      // A suggestion is conversation, so drop any speaker label before deciding it is a sentence.
      const sentence = sp ? sp[2]! : line;
      if (SUGGESTION.test(sentence) && sentence.length >= 20 && suggestions < MAX_SUGGESTIONS) {
        body = sentence;
        confidence = "suggested";
        suggestions += 1;
      } else {
        continue;
      }
    }

    const mention = /@([A-Za-z][A-Za-z.'-]*)/.exec(body);
    const owner = speaker ?? (mention ? findMember(mention[1]!, members) : null) ?? null;
    const dueDate = extractDue(body, today);
    const text = cleanText(body);
    if (text.length < 3) continue;

    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    drafts.push({
      id: drafts.length,
      text,
      ownerId: owner?.id ?? null,
      dueDate,
      confidence,
      source: line.slice(0, 240),
    });
  }
  return drafts;
}

function findMember(name: string, members: Member[]): Member | null {
  const needle = name.trim().toLowerCase();
  if (!needle) return null;
  return (
    members.find((m) => m.name.toLowerCase() === needle) ??
    members.find((m) => m.name.toLowerCase().split(/\s+/)[0] === needle) ??
    null
  );
}

function cleanText(body: string): string {
  return body
    .replace(/@[A-Za-z][A-Za-z.'-]*[,:]?\s*/g, "")
    .replace(/\s+/g, " ")
    .replace(/^[,:;\-\s]+|[,:;\s]+$/g, "")
    .slice(0, 200);
}

/** "by 2026-12-20", "by today", "by tomorrow", "by friday" (the next occurrence). */
export function extractDue(body: string, today: string): string | null {
  const iso = /\bby\s+(\d{4}-\d{2}-\d{2})\b/i.exec(body);
  if (iso) return iso[1]!;
  const rel = /\bby\s+(today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i.exec(body);
  if (!rel) return null;
  const word = rel[1]!.toLowerCase();
  if (word === "today") return today;
  if (word === "tomorrow") return addDays(today, 1);
  const target = WEEKDAYS.indexOf(word);
  const current = new Date(`${today}T00:00:00Z`).getUTCDay();
  const ahead = (target - current + 7) % 7 || 7;
  return addDays(today, ahead);
}

function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export const uploadSchema = z
  .object({
    projectId: z.number().int().positive(),
    kind: z.enum(["call", "message", "notes"]),
    title: z.string().trim().min(1).max(160),
    content: z.string().min(1).max(100_000),
  })
  .strict();

/** Team members who may be given a task on this project: its team plus its project manager. */
export async function projectAssignees(c: Tx, projectId: number): Promise<Member[]> {
  const rows = (
    await c.query(
      `SELECT u.id, u.name FROM users u
       WHERE u.archived_at IS NULL AND u.role IN ('admin', 'manager', 'team')
         AND (u.id IN (SELECT user_id FROM project_members WHERE project_id = $1)
              OR u.id = (SELECT project_manager_id FROM projects WHERE id = $1))
       ORDER BY u.name`,
      [projectId],
    )
  ).rows as Member[];
  return rows;
}

export async function createUpload(c: Tx, viewer: { id: number }, raw: unknown, today: string): Promise<number> {
  const data = parseOrFail(uploadSchema, raw);
  const project = (await c.query("SELECT id, archived_at FROM projects WHERE id = $1", [data.projectId])).rows[0] as
    | { id: number; archived_at: Date | null }
    | undefined;
  if (!project) throw new HttpError(404, "That project no longer exists.");
  if (project.archived_at) throw new HttpError(400, "Archived projects can't take new uploads.");

  const drafts = extractDrafts(data.content, await projectAssignees(c, data.projectId), today);
  const { rows } = await c.query(
    `INSERT INTO project_uploads (project_id, kind, title, content, drafts, created_by)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6) RETURNING id`,
    [data.projectId, data.kind, data.title, data.content, JSON.stringify(drafts), viewer.id],
  );
  return rows[0].id as number;
}

const updateSchema = z
  .object({
    uploadId: z.number().int().positive(),
    title: z.string().trim().min(1).max(160).optional(),
    kind: z.enum(["call", "message", "notes"]).optional(),
    content: z.string().min(1).max(100_000).optional(),
  })
  .strict();

/**
 * Changes an upload. Changing the text recomputes its drafts, but only before any tasks were
 * made from it: after that the text is part of the record and stays as it was.
 */
export async function updateUpload(c: Tx, raw: unknown, today: string): Promise<number> {
  const data = parseOrFail(updateSchema, raw);
  const row = (await c.query("SELECT project_id, processed_at, content FROM project_uploads WHERE id = $1 FOR UPDATE", [data.uploadId])).rows[0] as
    | { project_id: number; processed_at: Date | null; content: string }
    | undefined;
  if (!row) throw new HttpError(404, "That upload no longer exists.");

  const textChanged = data.content !== undefined && data.content !== row.content;
  if (textChanged && row.processed_at) {
    throw new HttpError(409, "These notes already became tasks, so the text can't change. You can still change the title or type.");
  }

  const sets: string[] = [];
  const params: unknown[] = [];
  const add = (sql: string, value: unknown) => {
    params.push(value);
    sets.push(`${sql} = $${params.length}`);
  };
  if (data.title !== undefined) add("title", data.title);
  if (data.kind !== undefined) add("kind", data.kind);
  if (textChanged) {
    add("content", data.content);
    add("drafts", JSON.stringify(extractDrafts(data.content!, await projectAssignees(c, row.project_id), today)));
    sets[sets.length - 1] = `drafts = $${params.length}::jsonb`;
  }
  if (sets.length === 0) return data.uploadId;
  params.push(data.uploadId);
  await c.query(`UPDATE project_uploads SET ${sets.join(", ")} WHERE id = $${params.length}`, params);
  return data.uploadId;
}

/** Deletes an upload's text and drafts. Tasks already created from it stay as they are. */
export async function deleteUpload(c: Tx, raw: unknown): Promise<number> {
  const data = parseOrFail(z.object({ uploadId: z.number().int().positive() }).strict(), raw);
  const { rowCount } = await c.query("DELETE FROM project_uploads WHERE id = $1", [data.uploadId]);
  if (!rowCount) throw new HttpError(404, "That upload no longer exists.");
  return data.uploadId;
}
