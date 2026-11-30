import { EMPTY_DOC } from '../domain/doc';
import { serializeCalendarIndex, serializeRoadmap } from '../domain/schema';
import { useRoadmap } from '../store/roadmapStore';
import { HELD_INDEX } from './boot';
import type { Backend } from './StorageAdapter';

const flushers = new Set<() => void>();

/** Flushes any pending debounced save immediately (e.g. after importing a JSON file). */
export function flushAutosave() {
  for (const flush of flushers) flush();
}

/**
 * Saves 300 ms after the last change, and immediately when the page is hidden. Only what changed
 * is written: each changed calendar to its own adapter, the calendar list when it changed, and a
 * deleted calendar is removed once the list without it is saved. A failed save is retried on the
 * next flush. `held` ids (see `loadWorkspace`) wait until `release()`.
 */
export function startAutosave(
  backend: Backend,
  onError: (e: unknown) => void,
  delay = 300,
  onSaved?: () => void,
  held: Iterable<string> = [],
) {
  const holding = new Set(held);
  let last = useRoadmap.getState();
  const dirty = new Set<string>();
  const removed = new Set<string>();
  let indexDirty = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const flush = (keepalive = false) => {
    clearTimeout(timer);
    timer = undefined;
    const { history, calendars } = useRoadmap.getState();
    const jobs: Promise<unknown>[] = [];
    if (indexDirty && !holding.has(HELD_INDEX)) {
      indexDirty = false;
      const gone = [...removed];
      removed.clear();
      jobs.push(
        backend.index.save(serializeCalendarIndex(calendars), { keepalive }).then(
          () => Promise.all(gone.map((id) => backend.calendar(id).remove())),
          (e) => {
            indexDirty = true;
            gone.forEach((id) => removed.add(id));
            throw e;
          },
        ),
      );
    }
    for (const id of dirty) {
      if (holding.has(id)) continue;
      dirty.delete(id);
      if (!calendars.some((c) => c.id === id)) continue; // deleted
      const json = serializeRoadmap(history.present[id] ?? EMPTY_DOC);
      jobs.push(
        backend
          .calendar(id)
          .save(json, { keepalive })
          .catch((e) => {
            dirty.add(id);
            throw e;
          }),
      );
    }
    void Promise.all(
      jobs.map((j) =>
        j.then(
          () => true,
          (e) => (onError(e), false),
        ),
      ),
    ).then((ok) => ok.length && ok.every(Boolean) && onSaved?.());
  };
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => flush(false), delay);
  };
  const unsubscribe = useRoadmap.subscribe((s) => {
    const before = last;
    last = s;
    if (s.history.present !== before.history.present) {
      const ids = new Set([
        ...Object.keys(s.history.present),
        ...Object.keys(before.history.present),
      ]);
      for (const id of ids) if (s.history.present[id] !== before.history.present[id]) dirty.add(id);
    }
    if (s.calendars !== before.calendars) {
      indexDirty = true;
      for (const c of before.calendars)
        if (!s.calendars.some((x) => x.id === c.id)) removed.add(c.id);
      for (const c of s.calendars)
        if (!before.calendars.some((x) => x.id === c.id)) removed.delete(c.id);
    }
    if (s.history.present !== before.history.present || s.calendars !== before.calendars)
      schedule();
  });
  const flushNow = () => {
    if (timer !== undefined) flush(false);
  };
  const flushOnHide = () => {
    if (timer !== undefined) flush(true);
  };
  const onVisibilityChange = () => {
    if (globalThis.document?.visibilityState === 'hidden') flushOnHide();
  };
  flushers.add(flushNow);
  // `?.` because the node test environment has no window or document.
  globalThis.addEventListener?.('pagehide', flushOnHide);
  globalThis.document?.addEventListener('visibilitychange', onVisibilityChange);

  const stop = () => {
    unsubscribe();
    flushers.delete(flushNow);
    clearTimeout(timer);
    globalThis.removeEventListener?.('pagehide', flushOnHide);
    globalThis.document?.removeEventListener('visibilitychange', onVisibilityChange);
  };
  /** Saves what was held back (overwriting the unreadable data), then saves normally. */
  const release = () => {
    for (const id of holding) {
      if (id === HELD_INDEX) indexDirty = true;
      else dirty.add(id);
    }
    holding.clear();
    flush(false);
  };
  return Object.assign(stop, { release });
}
