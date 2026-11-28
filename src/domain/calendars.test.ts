import { describe, expect, it } from 'vitest';
import {
  addTask,
  calendarOfTask,
  createTag,
  EMPTY_DOC,
  mapTagsByName,
  moveTask,
  newCalendar,
  uniqueIds,
} from './doc';
import { parseCalendarIndex, serializeCalendarIndex } from './schema';
import { mergeVisible } from './spans';
import { DEFAULT_CALENDAR, type Calendar, type Docs } from './types';

const input = { title: 'A', details: '', start: '2026-01-05', end: '2026-01-06', tagIds: [] };
const work: Calendar = { id: 'work', name: 'Work', color: 'green', hidden: false };

describe('calendar list schema', () => {
  it('round-trips and defaults hidden to false', () => {
    const list = [DEFAULT_CALENDAR, { ...work, hidden: true }];
    expect(parseCalendarIndex(serializeCalendarIndex(list))).toEqual(list);
    const raw = JSON.parse(serializeCalendarIndex([work]));
    delete raw.calendars[0].hidden;
    expect(parseCalendarIndex(JSON.stringify(raw))[0].hidden).toBe(false);
  });
  it('rejects empty lists, duplicate ids, unsafe ids and unknown colours', () => {
    const bad = (calendars: unknown[]) =>
      JSON.stringify({ format: 'timeline-calendar-calendars', version: 1, calendars });
    expect(() => parseCalendarIndex(bad([]))).toThrow('must not be empty');
    expect(() => parseCalendarIndex(bad([work, work]))).toThrow('duplicate');
    expect(() => parseCalendarIndex(bad([{ ...work, id: '../x' }]))).toThrow('may only contain');
    expect(() => parseCalendarIndex(bad([{ ...work, color: 'neon' }]))).toThrow('color');
    expect(() => parseCalendarIndex('{"format":"timeline-calendar"}')).toThrow(
      'Not a calendar list',
    );
  });
});

describe('moveTask', () => {
  const docs: Docs = { default: addTask(EMPTY_DOC, input, 't1', 'then'), work: EMPTY_DOC };

  it('moves a task to another calendar keeping id and createdAt; others untouched', () => {
    const third = addTask(EMPTY_DOC, input, 'x');
    const next = moveTask({ ...docs, third }, 't1', 'work', { ...input, title: 'B' }, 'now');
    expect(next.default.tasks).toEqual([]);
    expect(next.work.tasks).toMatchObject([{ id: 't1', title: 'B', createdAt: 'then' }]);
    expect(next.third).toBe(third);
    expect(calendarOfTask(next, 't1')).toBe('work');
  });
  it('updates in place within one calendar, and returns docs itself when nothing changes', () => {
    expect(moveTask(docs, 't1', 'default', input)).toBe(docs);
    expect(moveTask(docs, 't1', 'default', { ...input, title: 'C' }).work).toBe(docs.work);
  });
});

it('mapTagsByName keeps same-named tags and drops the rest', () => {
  const from = createTag(createTag(EMPTY_DOC, 'Ops', 'o1'), 'Only here', 'h1');
  const to = createTag(EMPTY_DOC, 'ops', 'o2');
  expect(mapTagsByName(from, to, ['o1', 'h1'])).toEqual(['o2']);
});

it('uniqueIds re-ids tasks and tags another calendar uses, remapping tag ids', () => {
  const other = createTag(addTask(EMPTY_DOC, input, 't1'), 'X', 'g1');
  const doc = addTask(createTag(EMPTY_DOC, 'X', 'g1'), { ...input, tagIds: ['g1'] }, 't1');
  const next = uniqueIds(doc, [other]);
  expect(next.tasks[0].id).not.toBe('t1');
  expect(next.tags[0].id).not.toBe('g1');
  expect(next.tasks[0].tagIds).toEqual([next.tags[0].id]);
  const fresh = addTask(EMPTY_DOC, input, 'new');
  expect(uniqueIds(fresh, [other])).toBe(fresh);
});

it('mergeVisible joins visible calendars in order and maps tasks to their calendar', () => {
  const docs: Docs = {
    default: addTask(EMPTY_DOC, input, 'a'),
    work: createTag(addTask(EMPTY_DOC, input, 'b'), 'W', 'w'),
  };
  const { doc, calendarOf } = mergeVisible([DEFAULT_CALENDAR, work], docs);
  expect(doc.tasks.map((t) => t.id)).toEqual(['a', 'b']);
  expect(doc.tags.map((t) => t.id)).toEqual(['w']);
  expect(calendarOf.get('b')).toBe(work);
  const hidden = mergeVisible([DEFAULT_CALENDAR, { ...work, hidden: true }], docs);
  expect(hidden.doc.tasks.map((t) => t.id)).toEqual(['a']);
  expect(hidden.doc.tags).toEqual([]);
  expect(mergeVisible([{ ...work, id: 'new' }], docs).doc).toEqual(EMPTY_DOC);
});

it('newCalendar validates the name and picks the least-used colour', () => {
  expect(newCalendar([DEFAULT_CALENDAR], '  Home ', 'h')).toEqual({
    id: 'h',
    name: 'Home',
    color: 'green',
    hidden: false,
  });
  expect(() => newCalendar([], '  ')).toThrow('required');
});
