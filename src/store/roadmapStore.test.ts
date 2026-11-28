import { beforeEach, describe, expect, it } from 'vitest';
import { addTask, deleteTask, EMPTY_DOC } from '../domain/doc';
import { DEFAULT_CALENDAR } from '../domain/types';
import { useRoadmap } from './roadmapStore';

const input = { title: 'A', details: '', start: '2026-01-05', end: '2026-01-06', tagIds: [] };
const tasks = () => useRoadmap.getState().history.present.default.tasks;

describe('roadmapStore', () => {
  beforeEach(() => useRoadmap.getState().reset(EMPTY_DOC));

  it('commits, undoes and redoes', () => {
    useRoadmap.getState().commit('default', (d) => addTask(d, input));
    expect(tasks()).toHaveLength(1);
    useRoadmap.getState().undo();
    expect(tasks()).toHaveLength(0);
    useRoadmap.getState().redo();
    expect(tasks()).toHaveLength(1);
  });

  it('a failed commit changes nothing', () => {
    const before = useRoadmap.getState().history;
    expect(() =>
      useRoadmap.getState().commit('default', (d) => addTask(d, { ...input, title: '' })),
    ).toThrow();
    expect(useRoadmap.getState().history).toBe(before);
  });
});

describe('roadmapStore with several calendars', () => {
  const work = { id: 'work', name: 'Work', color: 'green' as const, hidden: false };
  beforeEach(() =>
    useRoadmap.getState().load([DEFAULT_CALENDAR, work], { default: EMPTY_DOC, work: EMPTY_DOC }),
  );

  it('a commit replaces only its own calendar', () => {
    const before = useRoadmap.getState().history.present;
    useRoadmap.getState().commit('work', (d) => addTask(d, input, 'w1'));
    const after = useRoadmap.getState().history.present;
    expect(after.default).toBe(before.default);
    expect(after.work.tasks).toHaveLength(1);
  });

  it('commitTask edits the calendar holding the task', () => {
    useRoadmap.getState().commit('work', (d) => addTask(d, input, 'w1'));
    useRoadmap.getState().commitTask('w1', (d) => deleteTask(d, 'w1'));
    expect(useRoadmap.getState().history.present.work.tasks).toEqual([]);
    const h = useRoadmap.getState().history;
    useRoadmap.getState().commitTask('missing', (d) => deleteTask(d, 'missing'));
    expect(useRoadmap.getState().history).toBe(h);
  });

  it('deleting a calendar drops it from all history, so undo cannot bring it back', () => {
    useRoadmap.getState().commit('work', (d) => addTask(d, input, 'w1'));
    useRoadmap.getState().commit('default', (d) => addTask(d, input, 'd1'));
    useRoadmap.getState().deleteCalendar('work');
    useRoadmap.getState().undo();
    useRoadmap.getState().undo();
    const s = useRoadmap.getState();
    expect(s.calendars).toEqual([DEFAULT_CALENDAR]);
    expect('work' in s.history.present).toBe(false);
    expect(s.history.future.some((d) => 'work' in d)).toBe(false);
  });
});
