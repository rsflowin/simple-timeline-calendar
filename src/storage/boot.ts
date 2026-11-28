import { EMPTY_DOC, uniqueIds } from '../domain/doc';
import { parseCalendarIndex, parseRoadmap, serializeRoadmap } from '../domain/schema';
import { DEFAULT_CALENDAR, type Calendar, type Docs, type RoadmapDoc } from '../domain/types';
import type { Backend, StorageAdapter } from './StorageAdapter';

/** `held` id for the calendar list itself (no calendar id is empty). */
export const HELD_INDEX = '';

/**
 * Loads the calendar list, then every calendar on its own with `loadRoadmap`, so one unreadable
 * calendar never empties another. `held` lists what must not be saved over yet (DATA-5): ids of
 * calendars whose unreadable text has no backup, and `HELD_INDEX` when the list couldn't be read.
 */
export async function loadWorkspace(backend: Backend): Promise<{
  calendars: Calendar[];
  docs: Docs;
  error: string | null;
  unreadable: string | null;
  held: string[];
}> {
  let calendars: Calendar[];
  try {
    const raw = await backend.index.load();
    calendars = raw === null ? [DEFAULT_CALENDAR] : parseCalendarIndex(raw);
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    return {
      calendars: [DEFAULT_CALENDAR],
      docs: { [DEFAULT_CALENDAR.id]: EMPTY_DOC },
      error: `Couldn't load the calendar list (${reason}). Reload before editing, or choose Start fresh to replace it.`,
      unreadable: null,
      held: [HELD_INDEX, DEFAULT_CALENDAR.id],
    };
  }
  const results = await Promise.all(calendars.map((c) => loadRoadmap(backend.calendar(c.id))));
  const docs: Record<string, RoadmapDoc> = {};
  // ids must be unique app-wide; a copied file could break that
  results.forEach((r, i) => (docs[calendars[i].id] = uniqueIds(r.doc, Object.values(docs))));
  const errors = results.flatMap((r, i) => (r.error ? [`${calendars[i].name}: ${r.error}`] : []));
  return {
    calendars,
    docs,
    error: errors.length ? errors.join(' ') : null,
    unreadable: results.find((r) => r.unreadable !== null)?.unreadable ?? null,
    held: calendars.filter((_, i) => !results[i].backedUp).map((c) => c.id),
  };
}

/**
 * Never throws on bad data: it is backed up and the app starts empty with a sentence to show.
 * `unreadable` is the raw text when parsing failed, so the UI can offer it for download.
 * `backedUp` is false only when that text exists nowhere else: don't save over it yet (DATA-5).
 */
export async function loadRoadmap(
  adapter: Pick<StorageAdapter, 'load' | 'save' | 'backup'>,
): Promise<{
  doc: RoadmapDoc;
  error: string | null;
  unreadable: string | null;
  backedUp: boolean;
}> {
  let raw: string | null;
  try {
    raw = await adapter.load();
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    return {
      doc: EMPTY_DOC,
      error: `Couldn't load saved roadmap (${reason}). Reload before editing, or choose Start fresh to replace it.`,
      unreadable: null,
      backedUp: false,
    };
  }
  if (raw === null) return { doc: EMPTY_DOC, error: null, unreadable: null, backedUp: true };
  try {
    return { doc: parseRoadmap(raw), error: null, unreadable: null, backedUp: true };
  } catch (e) {
    const reason = `Saved roadmap couldn't be read (${e instanceof Error ? e.message : String(e)})`;
    try {
      await adapter.backup(raw);
    } catch {
      // No backup: leave the original data in place rather than overwrite it.
      return {
        doc: EMPTY_DOC,
        error: `${reason} and no backup could be written. Export or download it before making changes; starting with an empty roadmap. Your changes aren't saved until you download the backup or choose Start fresh.`,
        unreadable: raw,
        backedUp: false,
      };
    }
    // Overwrite so the next start doesn't back it up again; failing here is harmless.
    try {
      await adapter.save(serializeRoadmap(EMPTY_DOC));
    } catch {
      // Already backed up.
    }
    return {
      doc: EMPTY_DOC,
      error: `${reason}. A backup copy was kept; starting with an empty roadmap.`,
      unreadable: raw,
      backedUp: true,
    };
  }
}
