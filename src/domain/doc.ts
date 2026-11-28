import { isValidISODate } from './dates';
import { newId } from './id';
import {
  LIMITS,
  TAG_COLORS,
  type Calendar,
  type Docs,
  type RoadmapDoc,
  type Tag,
  type TagColor,
  type Task,
} from './types';

export type TaskInput = Pick<Task, 'title' | 'details' | 'start' | 'end' | 'tagIds'>;

export const EMPTY_DOC: RoadmapDoc = { tasks: [], tags: [] };

/** Validates, trims the title and keeps only existing tag ids (deduped, order kept). */
function checked<T extends TaskInput>(t: T, tags: readonly Tag[]): T {
  const title = t.title.trim();
  if (!title) throw new Error('Task title is required');
  if (title.length > LIMITS.title)
    throw new Error(`Task title is longer than ${LIMITS.title} characters`);
  if (t.details.length > LIMITS.details)
    throw new Error(`Task details are longer than ${LIMITS.details} characters`);
  if (!isValidISODate(t.start) || !isValidISODate(t.end))
    throw new Error('Task dates must be YYYY-MM-DD');
  if (t.end < t.start) throw new Error('End date is before start date');
  const tagIds = [...new Set(t.tagIds)].filter((id) => tags.some((g) => g.id === id));
  return { ...t, title, tagIds };
}

const sameTask = (a: TaskInput, b: TaskInput) =>
  a.title === b.title &&
  a.details === b.details &&
  a.start === b.start &&
  a.end === b.end &&
  a.tagIds.length === b.tagIds.length &&
  a.tagIds.every((id, i) => id === b.tagIds[i]);

export function addTask(
  doc: RoadmapDoc,
  input: TaskInput,
  id = newId(),
  now = new Date().toISOString(),
): RoadmapDoc {
  const task: Task = checked({ ...input, id, createdAt: now, updatedAt: now }, doc.tags);
  return { ...doc, tasks: [...doc.tasks, task] };
}

/** Returns `doc` itself when nothing changes, so undo history records no empty step. */
export function updateTask(
  doc: RoadmapDoc,
  id: string,
  patch: Partial<TaskInput>,
  now = new Date().toISOString(),
): RoadmapDoc {
  const i = doc.tasks.findIndex((t) => t.id === id);
  if (i === -1) return doc;
  const next = checked({ ...doc.tasks[i], ...patch }, doc.tags);
  if (sameTask(doc.tasks[i], next)) return doc;
  return { ...doc, tasks: doc.tasks.with(i, { ...next, updatedAt: now }) };
}

/**
 * Import merge: existing tags are never changed. An incoming tag maps onto the existing tag with
 * the same id, else the same name, else is added. Incoming tasks whose id exists update that
 * task; the rest are added. Tasks failing validation are counted in `skipped`.
 */
export function mergeRoadmap(
  doc: RoadmapDoc,
  incoming: RoadmapDoc,
): { doc: RoadmapDoc; added: number; updated: number; skipped: number } {
  const tagIds = new Map<string, string>();
  for (const tag of incoming.tags) {
    const same = doc.tags.find((t) => t.id === tag.id) ?? findTagByName(doc, tag.name);
    if (!same) doc = { ...doc, tags: [...doc.tags, tag] };
    tagIds.set(tag.id, same?.id ?? tag.id);
  }
  let added = 0;
  let updated = 0;
  let skipped = 0;
  for (const { id, title, details, start, end, tagIds: ids } of incoming.tasks) {
    const input = { title, details, start, end, tagIds: ids.flatMap((g) => tagIds.get(g) ?? []) };
    try {
      if (doc.tasks.some((t) => t.id === id)) {
        doc = updateTask(doc, id, input);
        updated++;
      } else {
        doc = addTask(doc, input, id);
        added++;
      }
    } catch {
      skipped++;
    }
  }
  return { doc, added, updated, skipped };
}

/** The calendar holding task `id`. Task ids are unique across calendars (see `uniqueIds`). */
export function calendarOfTask(docs: Docs, id: string): string | undefined {
  return Object.keys(docs).find((c) => docs[c].tasks.some((t) => t.id === id));
}

/**
 * Moves a task to another calendar, applying `input` (its `tagIds` must already be ids in `to`,
 * see `mapTagsByName`). Keeps id and createdAt. Only the two calendars change.
 */
export function moveTask(
  docs: Docs,
  id: string,
  to: string,
  input: TaskInput,
  now = new Date().toISOString(),
): Docs {
  const from = calendarOfTask(docs, id);
  if (from === undefined) return docs;
  if (from === to) {
    const next = updateTask(docs[to], id, input, now);
    return next === docs[to] ? docs : { ...docs, [to]: next };
  }
  const old = docs[from].tasks.find((t) => t.id === id)!;
  const target = addTask(docs[to] ?? EMPTY_DOC, input, id, now);
  const i = target.tasks.length - 1;
  return {
    ...docs,
    [from]: deleteTask(docs[from], id),
    [to]: {
      ...target,
      tasks: target.tasks.with(i, { ...target.tasks[i], createdAt: old.createdAt }),
    },
  };
}

/** Tag ids of `from` → the same-named tags of `to`; tags `to` lacks are dropped. */
export function mapTagsByName(
  from: RoadmapDoc,
  to: RoadmapDoc,
  tagIds: readonly string[],
): string[] {
  return tagIds.flatMap((id) => {
    const tag = from.tags.find((t) => t.id === id);
    const same = tag && findTagByName(to, tag.name);
    return same ? [same.id] : [];
  });
}

/**
 * Gives new ids to tasks and tags of `doc` whose ids another calendar already uses, so that a
 * task id names exactly one task app-wide. Used after importing into a calendar.
 */
export function uniqueIds(doc: RoadmapDoc, others: readonly RoadmapDoc[]): RoadmapDoc {
  const taken = new Set(others.flatMap((d) => [...d.tasks, ...d.tags].map((x) => x.id)));
  const tagMap = new Map<string, string>();
  const tags = doc.tags.map((t) => {
    if (!taken.has(t.id)) return t;
    const id = newId();
    tagMap.set(t.id, id);
    return { ...t, id };
  });
  if (!tagMap.size && !doc.tasks.some((t) => taken.has(t.id))) return doc;
  const tasks = doc.tasks.map((t) => ({
    ...t,
    id: taken.has(t.id) ? newId() : t.id,
    tagIds: t.tagIds.map((g) => tagMap.get(g) ?? g),
  }));
  return { tasks, tags };
}

/** Least-used colour, first in palette order: colours repeat only once all are taken. */
export function nextColor(used: readonly { color: TagColor }[]): TagColor {
  const uses = (c: TagColor) => used.filter((t) => t.color === c).length;
  return TAG_COLORS.reduce((best, c) => (uses(c) < uses(best) ? c : best));
}

/** Validated new calendar, coloured like a new tag. */
export function newCalendar(calendars: readonly Calendar[], name: string, id = newId()): Calendar {
  return { id, name: checkCalendarName(name), color: nextColor(calendars), hidden: false };
}

export function checkCalendarName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('Calendar name is required');
  if (trimmed.length > LIMITS.calendarName)
    throw new Error(`Calendar name is longer than ${LIMITS.calendarName} characters`);
  return trimmed;
}

export function deleteTask(doc: RoadmapDoc, id: string): RoadmapDoc {
  if (!doc.tasks.some((t) => t.id === id)) return doc;
  return { ...doc, tasks: doc.tasks.filter((t) => t.id !== id) };
}

export function findTagByName(doc: RoadmapDoc, name: string): Tag | undefined {
  const n = name.trim().toLowerCase();
  return doc.tags.find((t) => t.name.toLowerCase() === n);
}

function checkTagName(doc: RoadmapDoc, name: string, selfId?: string): string {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('Tag name is required');
  if (trimmed.length > LIMITS.tagName)
    throw new Error(`Tag name is longer than ${LIMITS.tagName} characters`);
  const clash = findTagByName(doc, trimmed);
  if (clash && clash.id !== selfId) throw new Error(`Tag "${trimmed}" already exists`);
  return trimmed;
}

/** Caller passes the id so it can select the new tag right away. */
export function createTag(doc: RoadmapDoc, name: string, id = newId()): RoadmapDoc {
  return {
    ...doc,
    tags: [...doc.tags, { id, name: checkTagName(doc, name), color: nextColor(doc.tags) }],
  };
}

/** Returns `doc` itself when nothing changes. */
export function updateTag(
  doc: RoadmapDoc,
  id: string,
  patch: Partial<Pick<Tag, 'name' | 'color'>>,
): RoadmapDoc {
  const i = doc.tags.findIndex((t) => t.id === id);
  if (i === -1) return doc;
  const old = doc.tags[i];
  const name = patch.name === undefined ? old.name : checkTagName(doc, patch.name, id);
  const color = patch.color ?? old.color;
  if (name === old.name && color === old.color) return doc;
  return { ...doc, tags: doc.tags.with(i, { ...old, name, color }) };
}

export function deleteTag(doc: RoadmapDoc, id: string): RoadmapDoc {
  if (!doc.tags.some((t) => t.id === id)) return doc;
  return {
    tags: doc.tags.filter((t) => t.id !== id),
    tasks: doc.tasks.map((t) =>
      t.tagIds.includes(id) ? { ...t, tagIds: t.tagIds.filter((x) => x !== id) } : t,
    ),
  };
}

/**
 * Reorders `doc.tags` to match `orderedIds`, keeping any omitted tags in original order at the
 * end. Returns `doc` itself when the order is unchanged.
 */
export function reorderTags(doc: RoadmapDoc, orderedIds: readonly string[]): RoadmapDoc {
  if (doc.tags.length < 2) return doc;
  const byId = new Map(doc.tags.map((t) => [t.id, t]));
  const seen = new Set<string>();
  const next: Tag[] = [];
  for (const id of orderedIds) {
    if (seen.has(id)) continue;
    const tag = byId.get(id);
    if (!tag) continue;
    seen.add(id);
    next.push(tag);
  }
  for (const tag of doc.tags) {
    if (!seen.has(tag.id)) next.push(tag);
  }
  if (next.every((t, i) => t === doc.tags[i])) return doc;
  return { ...doc, tags: next };
}
