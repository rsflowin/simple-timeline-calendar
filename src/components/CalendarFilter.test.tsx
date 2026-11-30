// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { todayISO } from '../domain/dates';
import { addTask, EMPTY_DOC } from '../domain/doc';
import { DEFAULT_CALENDAR } from '../domain/types';
import { usePrefs } from '../store/prefsStore';
import { useRoadmap } from '../store/roadmapStore';
import { TimelineView } from '../views/timeline/TimelineView';
import { CalendarFilter } from './CalendarFilter';

const input = (title: string) => ({
  title,
  details: '',
  start: todayISO(),
  end: todayISO(),
  tagIds: [],
});
const work = { id: 'work', name: 'Work', color: 'green' as const, hidden: false };

const bars = () =>
  screen
    .queryAllByRole('button', { name: /^Task \w,/ })
    .map((b) => b.getAttribute('aria-label')!.split(',')[0]);
const calendars = () => useRoadmap.getState().calendars;
const open = () => userEvent.click(screen.getByRole('button', { name: /^Calendars/ }));

describe('CalendarFilter', () => {
  beforeEach(() => {
    useRoadmap.getState().load([DEFAULT_CALENDAR, work], {
      default: addTask(EMPTY_DOC, input('Task a'), 'a'),
      work: addTask(EMPTY_DOC, input('Task w'), 'w'),
    });
    usePrefs.setState({ zoom: 'day', tagFilter: [] });
  });
  afterEach(() => vi.restoreAllMocks());

  it('shows and hides calendars one by one, or all at once', async () => {
    render(
      <>
        <CalendarFilter />
        <TimelineView />
      </>,
    );
    expect(bars()).toEqual(['Task a', 'Task w']);
    await open();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Show Work' }));
    expect(bars()).toEqual(['Task a']);
    expect(screen.getByRole('button', { name: 'Calendars (1 of 2)' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Hide all' }));
    expect(bars()).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Show all' }));
    expect(bars()).toEqual(['Task a', 'Task w']);
  });

  it('recolours and renames a calendar', async () => {
    render(<CalendarFilter />);
    await open();
    await userEvent.click(screen.getByRole('button', { name: 'Change Work colour' }));
    const palette = screen.getByRole('group', { name: 'Work colour' });
    await userEvent.click(within(palette).getByRole('button', { name: 'Purple' }));
    expect(calendars()[1].color).toBe('purple');
    const name = screen.getByRole('textbox', { name: 'Rename Work' });
    await userEvent.clear(name);
    await userEvent.type(name, 'Job{Enter}');
    expect(calendars()[1].name).toBe('Job');
  });

  it('adds a calendar and deletes one after confirming, never the last', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<CalendarFilter />);
    await open();
    await userEvent.type(screen.getByRole('textbox', { name: 'New calendar name' }), 'Home{Enter}');
    expect(calendars().map((c) => c.name)).toEqual(['Default', 'Work', 'Home']);

    await userEvent.click(screen.getByRole('button', { name: 'Delete Work' }));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('its 1 task'));
    expect(calendars().map((c) => c.name)).toEqual(['Default', 'Home']);
    expect('work' in useRoadmap.getState().history.present).toBe(false);

    await userEvent.click(screen.getByRole('button', { name: 'Delete Home' }));
    expect(screen.getByRole('button', { name: 'Delete Default' }).hasAttribute('disabled')).toBe(
      true,
    );
  });

  it('keeps the calendar when the delete is not confirmed', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<CalendarFilter />);
    await open();
    await userEvent.click(screen.getByRole('button', { name: 'Delete Work' }));
    expect(calendars()).toHaveLength(2);
  });
});
