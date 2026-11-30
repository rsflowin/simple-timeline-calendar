import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { serializeCalendarIndex } from '../src/domain/schema.ts';
import { DEFAULT_CALENDAR } from '../src/domain/types.ts';
import {
  assertValidRoadmapId,
  StoreConflictError,
  type RoadmapStore,
  type StoredRoadmap,
} from './store.ts';

function computeRevision(json: string): string {
  const hash = createHash('sha256').update(json, 'utf8').digest('hex').slice(0, 16);
  return `"${hash}"`;
}

function isNotFound(err: unknown): boolean {
  return (err as NodeJS.ErrnoException | null)?.code === 'ENOENT';
}

/**
 * Layout under `dataDir`:
 *   calendars.json        the calendar list
 *   calendars/<id>.json   one roadmap file per calendar
 *   backups/              unreadable data and deleted calendars
 * A pre-calendars `roadmap.json` becomes the `default` calendar on first access.
 */
export function createFileStore(dataDir: string): RoadmapStore {
  const root = path.resolve(dataDir);
  const indexFile = path.join(root, 'calendars.json');
  const locks = new Map<string, Promise<void>>();

  const roadmapPath = (roadmapId: string) =>
    path.join(root, 'calendars', `${assertValidRoadmapId(roadmapId)}.json`);

  const withLock = async <T>(key: string, fn: () => Promise<T>): Promise<T> => {
    const prev = locks.get(key) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = prev.then(() => next);
    locks.set(key, tail);
    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (locks.get(key) === tail) locks.delete(key);
    }
  };

  const readCurrent = async (file: string): Promise<StoredRoadmap | null> => {
    try {
      const json = await readFile(file, 'utf8');
      return { json, revision: computeRevision(json) };
    } catch (err) {
      if (isNotFound(err)) return null;
      throw err;
    }
  };

  const write = async (file: string, json: string, expectedRevision?: string | null) => {
    if (expectedRevision !== undefined) {
      const current = await readCurrent(file);
      if (expectedRevision === null) {
        if (current !== null) throw new StoreConflictError();
      } else if (current === null || current.revision !== expectedRevision) {
        throw new StoreConflictError();
      }
    }
    await mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${randomUUID()}.tmp`;
    await writeFile(tmp, json, 'utf8');
    await rename(tmp, file);
    return { json, revision: computeRevision(json) };
  };

  const backupPath = async (id: string, suffix = '') => {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const dir = path.join(root, 'backups');
    await mkdir(dir, { recursive: true });
    return path.join(dir, `${id}-${stamp}-${randomUUID().slice(0, 8)}${suffix}.json`);
  };

  return {
    async load(roadmapId) {
      const file = roadmapPath(roadmapId);
      return withLock(file, () => readCurrent(file));
    },

    async save(roadmapId, json, expectedRevision) {
      const file = roadmapPath(roadmapId);
      return withLock(file, () => write(file, json, expectedRevision));
    },

    async backup(roadmapId, json) {
      const id = assertValidRoadmapId(roadmapId);
      await writeFile(await backupPath(id), json, 'utf8');
    },

    async remove(roadmapId) {
      const file = roadmapPath(roadmapId);
      await withLock(file, async () => {
        try {
          await rename(file, await backupPath(roadmapId, '-deleted'));
        } catch (err) {
          if (!isNotFound(err)) throw err;
        }
      });
    },

    async loadIndex() {
      return withLock(indexFile, async () => {
        const current = await readCurrent(indexFile);
        if (current) return current;
        // First start after the multi-calendar upgrade: the old single roadmap becomes Default.
        const legacy = path.join(root, 'roadmap.json');
        const target = roadmapPath(DEFAULT_CALENDAR.id);
        await mkdir(path.dirname(target), { recursive: true });
        try {
          await rename(legacy, target);
        } catch (err) {
          if (!isNotFound(err)) throw err;
        }
        return write(indexFile, serializeCalendarIndex([DEFAULT_CALENDAR]), null);
      });
    },

    async saveIndex(json, expectedRevision) {
      return withLock(indexFile, () => write(indexFile, json, expectedRevision));
    },
  };
}
