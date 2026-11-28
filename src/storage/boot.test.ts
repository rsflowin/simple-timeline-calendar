import { describe, expect, it, vi } from 'vitest';
import { addTask, EMPTY_DOC } from '../domain/doc';
import { parseRoadmap, serializeCalendarIndex, serializeRoadmap } from '../domain/schema';
import { DEFAULT_CALENDAR } from '../domain/types';
import { HELD_INDEX, loadRoadmap, loadWorkspace } from './boot';
import { memoBackend } from './StorageAdapter';

const input = { title: 'A', details: '', start: '2026-01-05', end: '2026-01-06', tagIds: [] };

const adapter = (raw: string | null) => ({
  load: async () => raw,
  save: vi.fn(),
  backup: vi.fn(async () => {}),
});

describe('loadRoadmap', () => {
  it('returns an empty doc when nothing is saved', async () => {
    expect(await loadRoadmap(adapter(null))).toEqual({
      doc: { tasks: [], tags: [] },
      error: null,
      unreadable: null,
      backedUp: true,
    });
  });
  it('loads a valid doc', async () => {
    const doc = { tasks: [], tags: [{ id: 'g', name: 'A', color: 'blue' as const }] };
    expect(await loadRoadmap(adapter(serializeRoadmap(doc)))).toEqual({
      doc,
      error: null,
      unreadable: null,
      backedUp: true,
    });
  });
  it('backs up unreadable data instead of discarding it', async () => {
    const a = adapter('{broken');
    const result = await loadRoadmap(a);
    expect(a.backup).toHaveBeenCalledWith('{broken');
    expect(result.doc).toEqual({ tasks: [], tags: [] });
    expect(result.error).toMatch('not valid JSON');
    expect(result.error).toMatch('A backup copy was kept; starting with an empty roadmap.');
    expect(result.unreadable).toBe('{broken');
    expect(result.backedUp).toBe(true);
  });
  it('overwrites unreadable data with an empty doc after backing it up, so it is backed up once', async () => {
    const calls: string[] = [];
    const save = vi.fn<(json: string) => Promise<void>>(async () => {
      calls.push('save');
    });
    await loadRoadmap({
      load: async () => '{broken',
      save,
      backup: async () => {
        calls.push('backup');
      },
    });
    expect(calls).toEqual(['backup', 'save']);
    expect(parseRoadmap(save.mock.calls[0][0])).toEqual({ tasks: [], tags: [] });
  });
  it('leaves the data in place when the backup fails', async () => {
    const a = {
      ...adapter('{broken'),
      backup: async () => {
        throw new Error('quota');
      },
    };
    const result = await loadRoadmap(a);
    expect(a.save).not.toHaveBeenCalled();
    expect(result.error).toMatch("Saved roadmap couldn't be read (File is not valid JSON)");
    expect(result.error).toMatch('no backup could be written');
    expect(result.error).not.toMatch('backup copy was kept');
    expect(result.unreadable).toBe('{broken');
    expect(result.doc).toEqual({ tasks: [], tags: [] });
    expect(result.backedUp).toBe(false);
  });
  it('still starts when the empty doc cannot be saved after a backup', async () => {
    const a = {
      ...adapter('{broken'),
      save: async () => {
        throw new Error('quota');
      },
    };
    const result = await loadRoadmap(a);
    expect(result.error).toMatch('not valid JSON');
    expect(result.unreadable).toBe('{broken');
  });
  it('starts empty and holds back autosave when loading fails (e.g. server unreachable)', async () => {
    const result = await loadRoadmap({
      load: async () => {
        throw new Error('network down');
      },
      save: vi.fn(),
      backup: vi.fn(),
    });
    expect(result.doc).toEqual({ tasks: [], tags: [] });
    expect(result.error).toMatch("Couldn't load saved roadmap (network down)");
    expect(result.unreadable).toBeNull();
    expect(result.backedUp).toBe(false);
  });
});

describe('loadWorkspace', () => {
  const work = { id: 'work', name: 'Work', color: 'green' as const, hidden: false };
  const fake = (files: Record<string, string | null>, failBackup = false) =>
    memoBackend(
      { load: async () => files.index, save: vi.fn(), backup: vi.fn(), remove: vi.fn() },
      (id) => ({
        load: async () => files[id] ?? null,
        save: vi.fn(async () => {}),
        backup: vi.fn(async () => {
          if (failBackup) throw new Error('disk full');
        }),
        remove: vi.fn(),
      }),
    );

  it('starts with just Default when no list is saved (local storage, first run)', async () => {
    const r = await loadWorkspace(fake({ index: null }));
    expect(r.calendars).toEqual([DEFAULT_CALENDAR]);
    expect(r.docs).toEqual({ default: EMPTY_DOC });
    expect(r.held).toEqual([]);
  });

  it('an unreadable calendar leaves the others loaded and holds back only itself', async () => {
    const good = serializeRoadmap(addTask(EMPTY_DOC, input, 't1'));
    const r = await loadWorkspace(
      fake(
        { index: serializeCalendarIndex([DEFAULT_CALENDAR, work]), default: good, work: '{x' },
        true,
      ),
    );
    expect(r.docs.default.tasks).toHaveLength(1);
    expect(r.docs.work).toEqual(EMPTY_DOC);
    expect(r.error).toMatch(/^Work: Saved roadmap couldn't be read/);
    expect(r.unreadable).toBe('{x');
    expect(r.held).toEqual(['work']);
  });

  it('holds everything when the list itself cannot be read', async () => {
    const r = await loadWorkspace(fake({ index: '{broken' }));
    expect(r.error).toMatch("Couldn't load the calendar list");
    expect(r.held).toEqual([HELD_INDEX, 'default']);
  });

  it('re-ids a task id that two calendar files share', async () => {
    const same = serializeRoadmap(addTask(EMPTY_DOC, input, 'dup'));
    const r = await loadWorkspace(
      fake({ index: serializeCalendarIndex([DEFAULT_CALENDAR, work]), default: same, work: same }),
    );
    expect(r.docs.default.tasks[0].id).toBe('dup');
    expect(r.docs.work.tasks[0].id).not.toBe('dup');
  });
});
