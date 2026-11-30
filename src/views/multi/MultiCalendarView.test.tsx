// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { QuickCreate } from '../../components/QuickCreate';
import { fromDayIndex, todayISO, toDayIndex } from '../../domain/dates';
import { DEFAULT_CALENDAR, type Calendar, type Task } from '../../domain/types';
import { usePrefs } from '../../store/prefsStore';
import { useRoadmap } from '../../store/roadmapStore';
import { useUi } from '../../store/uiStore';
import { MULTI_AXIS } from './laneOrder';
import { MultiCalendarView } from './MultiCalendarView';

const today = toDayIndex(todayISO());
const task = (id: string, start: number, end: number): Task => ({
  id,
  title: `Task ${id}`,
  details: '',
  start: fromDayIndex(today + start),
  end: fromDayIndex(today + end),
  tagIds: [],
  createdAt: '',
  updatedAt: '',
});
const work: Calendar = { id: 'work', name: 'Work', color: 'green', hidden: false };
const home: Calendar = { id: 'home', name: 'Home', color: 'red', hidden: false };

/** Lanes and the axis, top to bottom (left to right when vertical). */
const layout = () =>
  [...screen.getByRole('region', { name: 'Multi calendar' }).firstElementChild!.children]
    .slice(1) // the backdrop
    .map((el) => el.getAttribute('aria-label') ?? 'axis');
const lane = (name: string) => screen.getByRole('group', { name });
const bar = (id: string) => screen.getByRole('button', { name: new RegExp(`^Task ${id},`) });

describe('MultiCalendarView', () => {
  beforeEach(() => {
    useRoadmap.getState().load([DEFAULT_CALENDAR, work, home], {
      default: { tags: [], tasks: [task('a', 0, 2), task('b', 1, 3)] },
      work: { tags: [], tasks: [task('w', 0, 1)] },
      home: { tags: [], tasks: [] },
    });
    useUi.setState({ quickCreate: null, editing: null, selectedId: null, peekId: null });
    usePrefs.setState({
      view: 'multi',
      zoom: 'day',
      multiOrder: [],
      multiVertical: false,
      multiRowsAbove: 'top',
      multiRowsBelow: 'top',
      tagFilter: [],
      clickCreate: true,
      dragBehavior: 'task',
      agendaOpen: false,
    });
  });

  it('puts the date axis between the calendar lanes, in the saved order', () => {
    render(<MultiCalendarView />);
    expect(layout()).toEqual([DEFAULT_CALENDAR.name, 'Work', 'axis', 'Home']);
    act(() => usePrefs.setState({ multiOrder: ['home', MULTI_AXIS, 'work', 'default'] }));
    expect(layout()).toEqual(['Home', 'axis', 'Work', DEFAULT_CALENDAR.name]);
  });

  it('shows only visible calendars', () => {
    useRoadmap.getState().setCalendars((cs) => cs.map((c) => ({ ...c, hidden: c.id === 'work' })));
    render(<MultiCalendarView />);
    expect(layout()).toEqual([DEFAULT_CALENDAR.name, 'axis', 'Home']);
    expect(screen.queryByRole('button', { name: /^Task w,/ })).toBeNull();
  });

  it('packs each lane on its own, below the lane name', () => {
    render(<MultiCalendarView />);
    // 24 px name strip + 4 px inset; b overlaps a so takes the next 32 px row
    expect([bar('a').style.top, bar('b').style.top, bar('w').style.top]).toEqual([
      '28px',
      '60px',
      '28px',
    ]);
    expect(lane('Work')).toContainElement(bar('w'));
  });

  it('stacks rows from the bottom on the side of the axis set to Bottom first', () => {
    usePrefs.setState({ multiRowsAbove: 'bottom', multiRowsBelow: 'top' });
    render(<MultiCalendarView />);
    // Default is above the axis: its longest row (a) moves to the bottom slot
    expect([bar('a').style.top, bar('b').style.top]).toEqual(['60px', '28px']);
    // move Default below the axis, where rows still start at the top
    act(() => usePrefs.setState({ multiOrder: ['work', MULTI_AXIS, 'default', 'home'] }));
    expect([bar('a').style.top, bar('b').style.top]).toEqual(['28px', '60px']);
    act(() => usePrefs.setState({ multiRowsBelow: 'bottom' }));
    expect([bar('a').style.top, bar('b').style.top]).toEqual(['60px', '28px']);
  });

  it('moves a whole lane past the axis with the keyboard', async () => {
    render(<MultiCalendarView />);
    screen.getByRole('button', { name: 'Reorder Work' }).focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(usePrefs.getState().multiOrder).toEqual(['default', MULTI_AXIS, 'work', 'home']);
    expect(layout()).toEqual([DEFAULT_CALENDAR.name, 'axis', 'Work', 'Home']);
  });

  it('creates a task in the lane it was clicked in', async () => {
    render(
      <>
        <MultiCalendarView />
        <QuickCreate />
      </>,
    );
    fireEvent.pointerDown(lane('Home'), { button: 0, clientX: 50, clientY: 30 });
    act(() => {
      window.dispatchEvent(new MouseEvent('pointerup', { clientX: 50, clientY: 30 }));
    });
    expect(useUi.getState().quickCreate?.calendarId).toBe('home');
    await userEvent.keyboard('Errand{Enter}');
    expect(useRoadmap.getState().history.present.home.tasks.map((t) => t.title)).toEqual([
      'Errand',
    ]);
  });

  it('runs the days downwards in vertical mode', () => {
    usePrefs.setState({ multiVertical: true });
    render(<MultiCalendarView />);
    // day zoom: 32 px a day, so a (3 days) is 96 px tall; overlapping b goes in the next column
    expect(bar('a').style.height).toBe('96px');
    expect([bar('a').style.left, bar('b').style.left]).toEqual(['4px', '132px']);
  });
});
