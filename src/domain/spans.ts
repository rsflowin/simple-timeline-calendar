import { toDayIndex } from './dates';
import type { Span } from './packRows';
import type { Calendar, Docs, RoadmapDoc, Task } from './types';

export interface TaskSpan extends Span {
  task: Task;
}

/** Tasks passing the tag filter (any selected tag; empty = all), as day spans. */
export function visibleSpans(doc: RoadmapDoc, tagFilter: readonly string[]): TaskSpan[] {
  const known = new Set(doc.tags.map((t) => t.id));
  const wanted = new Set(tagFilter.filter((id) => known.has(id)));
  return doc.tasks
    .filter((t) => wanted.size === 0 || t.tagIds.some((id) => wanted.has(id)))
    .map((t) => ({ id: t.id, start: toDayIndex(t.start), end: toDayIndex(t.end), task: t }));
}

/**
 * The visible calendars as one document (tasks and tags concatenated in calendar order), plus
 * each task's calendar for its colour. Views read this; edits go to the task's own calendar.
 */
export function mergeVisible(
  calendars: readonly Calendar[],
  docs: Docs,
): { doc: RoadmapDoc; calendarOf: Map<string, Calendar> } {
  const shown = calendars.filter((c) => !c.hidden);
  const tasks = (c: Calendar) => docs[c.id]?.tasks ?? [];
  const calendarOf = new Map<string, Calendar>();
  for (const c of shown) for (const t of tasks(c)) calendarOf.set(t.id, c);
  return {
    doc: { tasks: shown.flatMap(tasks), tags: shown.flatMap((c) => docs[c.id]?.tags ?? []) },
    calendarOf,
  };
}
