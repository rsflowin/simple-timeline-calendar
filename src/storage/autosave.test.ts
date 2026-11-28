import { testBackend } from '../test/backend';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addTask, EMPTY_DOC } from '../domain/doc';
import { parseRoadmap } from '../domain/schema';
import { DEFAULT_CALENDAR } from '../domain/types';
import { useRoadmap } from '../store/roadmapStore';
import { memoBackend, type SaveOptions } from './StorageAdapter';
import { flushAutosave, startAutosave } from './autosave';

const input = { title: 'A', details: '', start: '2026-01-05', end: '2026-01-06', tagIds: [] };

describe('autosave', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useRoadmap.getState().reset(EMPTY_DOC);
  });
  afterEach(() => vi.useRealTimers());

  it('saves once, 300 ms after the last change, without keepalive', async () => {
    const save = vi.fn<(json: string, options?: SaveOptions) => Promise<void>>(async () => {});
    const onSaved = vi.fn();
    const stop = startAutosave(testBackend({ save }), () => {}, 300, onSaved);
    useRoadmap.getState().commit('default', (d) => addTask(d, input));
    useRoadmap.getState().commit('default', (d) => addTask(d, input));
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(300);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0][1]).toEqual({ keepalive: false });
    expect(parseRoadmap(save.mock.calls[0][0]).tasks).toHaveLength(2);
    expect(onSaved).toHaveBeenCalledTimes(1);
    stop();
  });

  it('saves at once with keepalive when the page is hidden, and only if something is pending', () => {
    let onHide = () => {};
    vi.stubGlobal('addEventListener', (type: string, fn: () => void) => {
      if (type === 'pagehide') onHide = fn;
    });
    try {
      const save = vi.fn<(json: string, options?: SaveOptions) => Promise<void>>(async () => {});
      const stop = startAutosave(testBackend({ save }), () => {});
      useRoadmap.getState().commit('default', (d) => addTask(d, input));
      onHide();
      expect(save).toHaveBeenCalledTimes(1);
      expect(save.mock.calls[0][1]).toEqual({ keepalive: true });
      onHide();
      expect(save).toHaveBeenCalledTimes(1);
      stop();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('reports save errors without calling onSaved', async () => {
    const onError = vi.fn();
    const onSaved = vi.fn();
    const stop = startAutosave(
      testBackend({
        save: async () => {
          throw new Error('quota');
        },
      }),
      onError,
      300,
      onSaved,
    );
    useRoadmap.getState().commit('default', (d) => addTask(d, input));
    await vi.advanceTimersByTimeAsync(300);
    expect(onError).toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
    stop();
  });

  it('flushAutosave saves pending changes immediately without keepalive', async () => {
    const save = vi.fn<(json: string, options?: SaveOptions) => Promise<void>>(async () => {});
    const stop = startAutosave(testBackend({ save }), () => {});

    flushAutosave();
    expect(save).not.toHaveBeenCalled();

    useRoadmap.getState().commit('default', (d) => addTask(d, input));
    expect(save).not.toHaveBeenCalled();
    flushAutosave();
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0][1]).toEqual({ keepalive: false });

    await vi.advanceTimersByTimeAsync(300);
    expect(save).toHaveBeenCalledTimes(1);
    stop();
  });
});

describe('autosave with several calendars', () => {
  const work = { id: 'work', name: 'Work', color: 'green' as const, hidden: false };
  let log: string[];
  let failing: Set<string>;
  const backend = () =>
    memoBackend(
      {
        load: async () => null,
        save: async () => void log.push('index'),
        backup: async () => {},
        remove: async () => {},
      },
      (id) => ({
        load: async () => null,
        save: async () => {
          if (failing.has(id)) throw new Error(`409 ${id}`);
          log.push(`save ${id}`);
        },
        backup: async () => {},
        remove: async () => void log.push(`remove ${id}`),
      }),
    );

  beforeEach(() => {
    vi.useFakeTimers();
    log = [];
    failing = new Set();
    useRoadmap.getState().load([DEFAULT_CALENDAR, work], { default: EMPTY_DOC, work: EMPTY_DOC });
  });
  afterEach(() => vi.useRealTimers());

  it('writes only the calendar that changed', async () => {
    const stop = startAutosave(backend(), () => {});
    useRoadmap.getState().commit('work', (d) => addTask(d, input));
    await vi.advanceTimersByTimeAsync(300);
    expect(log).toEqual(['save work']);
    stop();
  });

  it("one calendar's failing save doesn't block another, and is retried next flush", async () => {
    const onError = vi.fn();
    failing.add('work');
    const stop = startAutosave(backend(), onError);
    useRoadmap.getState().commit('work', (d) => addTask(d, input));
    useRoadmap.getState().commit('default', (d) => addTask(d, input));
    await vi.advanceTimersByTimeAsync(300);
    expect(log).toEqual(['save default']);
    expect(onError).toHaveBeenCalledTimes(1);
    failing.clear();
    useRoadmap.getState().commit('default', (d) => addTask(d, input));
    await vi.advanceTimersByTimeAsync(300);
    expect(log.slice(1).sort()).toEqual(['save default', 'save work']);
    stop();
  });

  it('saves the list on calendar changes and removes a deleted calendar after it', async () => {
    const stop = startAutosave(backend(), () => {});
    useRoadmap.getState().commit('work', (d) => addTask(d, input));
    useRoadmap.getState().deleteCalendar('work');
    await vi.advanceTimersByTimeAsync(300);
    expect(log).toEqual(['index', 'remove work']);
    stop();
  });

  it('holds back a calendar until release(), then overwrites it', async () => {
    const stop = startAutosave(backend(), () => {}, 300, undefined, ['work']);
    useRoadmap.getState().commit('work', (d) => addTask(d, input));
    await vi.advanceTimersByTimeAsync(300);
    expect(log).toEqual([]);
    stop.release();
    await vi.advanceTimersByTimeAsync(0);
    expect(log).toEqual(['save work']);
    stop();
  });
});
