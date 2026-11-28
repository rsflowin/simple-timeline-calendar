import { useMemo } from 'react';
import { create } from 'zustand';
import { calendarOfTask, EMPTY_DOC } from '../domain/doc';
import { initHistory, pushHistory, redo, undo, type History } from '../domain/history';
import { mergeVisible } from '../domain/spans';
import { DEFAULT_CALENDAR, type Calendar, type Docs, type RoadmapDoc } from '../domain/types';

interface RoadmapState {
  /** Every calendar's document; one undo stack for the whole app. */
  history: History<Docs>;
  /** Calendar list. Not undoable: it is settings, like Google Calendar's. */
  calendars: Calendar[];
  /** One call = one undo step, changing only that calendar. Throws (and changes nothing) if
   * `update` throws. */
  commit(calendarId: string, update: (doc: RoadmapDoc) => RoadmapDoc): void;
  /** `commit` on the calendar holding task `id`; nothing if no calendar has it. */
  commitTask(id: string, update: (doc: RoadmapDoc) => RoadmapDoc): void;
  /** One undo step over several calendars (moving a task between them). */
  commitDocs(update: (docs: Docs) => Docs): void;
  setCalendars(update: (calendars: Calendar[]) => Calendar[]): void;
  /** Removes the calendar and its document from all of history, so undo can't bring it back. */
  deleteCalendar(id: string): void;
  /** Replace without history — for loading at startup. Import uses commit instead. */
  load(calendars: Calendar[], docs: Docs): void;
  /** `load` with just the Default calendar holding `doc`. */
  reset(doc: RoadmapDoc): void;
  undo(): void;
  redo(): void;
}

const without = (docs: Docs, id: string): Docs => {
  if (!(id in docs)) return docs;
  const rest = { ...docs };
  delete rest[id];
  return rest;
};

export const useRoadmap = create<RoadmapState>()((set, get) => ({
  history: initHistory({ [DEFAULT_CALENDAR.id]: EMPTY_DOC }),
  calendars: [DEFAULT_CALENDAR],
  commitDocs: (update) => {
    const h = get().history;
    set({ history: pushHistory(h, update(h.present)) });
  },
  commit: (calendarId, update) =>
    get().commitDocs((docs) => {
      const doc = docs[calendarId] ?? EMPTY_DOC;
      const next = update(doc);
      return next === doc ? docs : { ...docs, [calendarId]: next };
    }),
  commitTask: (id, update) => {
    const calendarId = calendarOfTask(get().history.present, id);
    if (calendarId !== undefined) get().commit(calendarId, update);
  },
  setCalendars: (update) => set((s) => ({ calendars: update(s.calendars) })),
  deleteCalendar: (id) =>
    set(({ calendars, history: { past, present, future } }) => ({
      calendars: calendars.filter((c) => c.id !== id),
      history: {
        past: past.map((d) => without(d, id)),
        present: without(present, id),
        future: future.map((d) => without(d, id)),
      },
    })),
  load: (calendars, docs) => set({ calendars, history: initHistory(docs) }),
  reset: (doc) => get().load([DEFAULT_CALENDAR], { [DEFAULT_CALENDAR.id]: doc }),
  undo: () => set((s) => ({ history: undo(s.history) })),
  redo: () => set((s) => ({ history: redo(s.history) })),
}));

/** The visible calendars merged into one document, plus each task's calendar. */
export function useVisible() {
  const docs = useRoadmap((s) => s.history.present);
  const calendars = useRoadmap((s) => s.calendars);
  return useMemo(() => mergeVisible(calendars, docs), [calendars, docs]);
}

/** What the views show: tasks and tags of every visible calendar. */
export const useDoc = () => useVisible().doc;

export const useCalendars = () => useRoadmap((s) => s.calendars);

export const useCalendarDoc = (id: string) => useRoadmap((s) => s.history.present[id] ?? EMPTY_DOC);

/** Where a new task goes: the first visible calendar, else the first one. */
export function defaultCalendarId(): string {
  const { calendars } = useRoadmap.getState();
  return (calendars.find((c) => !c.hidden) ?? calendars[0]).id;
}

/** Shows the calendar if hidden, so a task just saved into it doesn't vanish (as TD-2). */
export function showCalendar(id: string) {
  const { calendars, setCalendars } = useRoadmap.getState();
  if (calendars.some((c) => c.id === id && c.hidden))
    setCalendars((cs) => cs.map((c) => (c.id === id ? { ...c, hidden: false } : c)));
}
