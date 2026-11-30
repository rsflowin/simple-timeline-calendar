// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  formatMonthDay,
  formatWeekday,
  fromDayIndex,
  todayISO,
  toDayIndex,
} from '../../domain/dates';
import { DEFAULT_CALENDAR, type RoadmapDoc, type Task } from '../../domain/types';
import { PX_PER_DAY } from '../../domain/scale';
import { usePrefs } from '../../store/prefsStore';
import { useRoadmap } from '../../store/roadmapStore';
import { useUi } from '../../store/uiStore';
import { QuickCreate } from '../../components/QuickCreate';
import { TimelineView, type TimelineHandle } from './TimelineView';

const today = toDayIndex(todayISO());
const task = (id: string, start: number, end: number, tagIds: string[] = []): Task => ({
  id,
  title: `Task ${id}`,
  details: '',
  start: fromDayIndex(today + start),
  end: fromDayIndex(today + end),
  tagIds,
  createdAt: '',
  updatedAt: '',
});

// a and b overlap; c fits after a in the same packed row
const doc: RoadmapDoc = {
  tags: [{ id: 'red', name: 'Urgent', color: 'red' }],
  tasks: [task('a', 0, 2, ['red']), task('b', 1, 3), task('c', 5, 6)],
};

const tops = (ids = ['a', 'b', 'c']) =>
  ids.map((id) => screen.getByRole('button', { name: new RegExp(`^Task ${id},`) }).style.top);

describe('TimelineView', () => {
  beforeEach(() => {
    useRoadmap.getState().reset(doc);
    useUi.setState({
      quickCreate: null,
      editing: null,
      selectedId: null,
      peekId: null,
      agendaDate: todayISO(),
    });
    usePrefs.setState({
      zoom: 'day',
      packRows: true,
      tagRowMode: 'dedicated',
      groupLabels: false,
      groupBy: 'tag',
      colorBy: 'tag',
      tagFilter: [],
      clickCreate: true,
      dragBehavior: 'task',
      agendaOpen: false,
    });
  });

  it('labels each bar with its title and date range', () => {
    render(<TimelineView />);
    const a = screen.getByRole('button', { name: /^Task a,/ });
    expect(a.getAttribute('aria-label')).toMatch(/^Task a, \w+ \d+ – \w+ \d+$/);
    // no native tooltip: the hover card shows the full title
    expect(a).not.toHaveAttribute('title');
  });

  it('puts a tag header above each tag group when tag headers are on', () => {
    usePrefs.setState({ groupLabels: true });
    render(<TimelineView />);
    expect(screen.getByText('Urgent')).toBeInTheDocument();
    expect(screen.getByText('No tag')).toBeInTheDocument();
    // 24 px header, then the row; the untagged group gets its own header
    expect(tops()).toEqual(['28px', '84px', '84px']);
    act(() => usePrefs.setState({ tagRowMode: 'compact' }));
    expect(screen.queryByText('No tag')).toBeNull();
  });

  it('groups rows by calendar under calendar-name headers when Group rows by is Calendar', () => {
    const work = { id: 'work', name: 'Work', color: 'green' as const, hidden: false };
    useRoadmap.getState().load([DEFAULT_CALENDAR, work], {
      default: doc,
      work: { tags: [], tasks: [task('w', 0, 1, ['red'])] },
    });
    usePrefs.setState({ groupLabels: true, groupBy: 'calendar' });
    render(<TimelineView />);
    expect(screen.getByText(DEFAULT_CALENDAR.name)).toBeInTheDocument();
    expect(screen.getByText('Work')).toBeInTheDocument();
    // Default: header, red [a] then untagged [b, c] on their own row; Work: header, w
    expect(tops(['a', 'b', 'c', 'w'])).toEqual(['28px', '60px', '60px', '116px']);
    // Compact merges tag tracks inside a calendar, never across calendars
    act(() => usePrefs.setState({ tagRowMode: 'compact' }));
    expect(tops(['a', 'b', 'c', 'w'])).toEqual(['28px', '60px', '60px', '116px']);
    act(() =>
      useRoadmap
        .getState()
        .commit('default', (d) => ({ ...d, tasks: d.tasks.filter((t) => t.id !== 'b') })),
    );
    expect(tops(['a', 'c', 'w'])).toEqual(['28px', '28px', '84px']);
  });

  it('All calendars: same-named tags from different calendars share one group and row', () => {
    const work = { id: 'work', name: 'Work', color: 'green' as const, hidden: false };
    useRoadmap.getState().load([DEFAULT_CALENDAR, work], {
      default: doc,
      work: {
        tags: [{ id: 'red2', name: 'Urgent', color: 'blue' }],
        tasks: [task('w', 4, 5, ['red2'])],
      },
    });
    usePrefs.setState({ groupLabels: true, groupBy: 'tag' });
    render(<TimelineView />);
    expect(screen.getAllByText('Urgent')).toHaveLength(1);
    // Urgent: header, a and w on one row; No tag: header, b and c
    expect(tops(['a', 'w', 'b', 'c'])).toEqual(['28px', '28px', '84px', '84px']);
  });

  it('publishes the month at the centre for the toolbar title', () => {
    render(<TimelineView />);
    expect(useUi.getState().timelineTitle).toMatch(/^[A-Z][a-z]+ \d{4}$/);
  });

  it('packs tasks by tag group when packRows is on, or one row each when packing is off', () => {
    render(<TimelineView />);
    expect(tops()).toEqual(['4px', '36px', '36px']);
    act(() => usePrefs.setState({ packRows: false }));
    expect(tops()).toEqual(['4px', '36px', '68px']);
  });

  it('separates different tags in dedicated mode and merges non-overlapping tracks in compact mode', () => {
    useRoadmap.getState().reset({
      tags: [
        { id: 'red', name: 'Urgent', color: 'red' },
        { id: 'blue', name: 'Backend', color: 'blue' },
      ],
      tasks: [
        task('a', 0, 2, ['red']),
        task('b', 4, 6, ['blue', 'red']),
        task('c', 8, 10, ['red']),
        task('d', 12, 14),
      ],
    });
    render(<TimelineView />);
    // dedicated: red [a, c] on row 0, blue [b] on row 1, untagged [d] on row 2
    expect(tops(['a', 'b', 'c', 'd'])).toEqual(['4px', '36px', '4px', '68px']);

    // compact: non-overlapping tracks [a, c], [b], [d] all share row 0
    act(() => usePrefs.setState({ tagRowMode: 'compact' }));
    expect(tops(['a', 'b', 'c', 'd'])).toEqual(['4px', '4px', '4px', '4px']);

    // dedicated respects reordered tags: blue [b] moves above red [a, c]
    act(() => {
      usePrefs.setState({ tagRowMode: 'dedicated' });
      useRoadmap.getState().commit('default', (d) => ({ ...d, tags: [...d.tags].reverse() }));
    });
    expect(tops(['a', 'b', 'c', 'd'])).toEqual(['36px', '4px', '36px', '68px']);
  });

  it('colours a bar by its first tag, or by its calendar when Colour by is calendar', () => {
    render(<TimelineView />);
    const bg = (id: string) =>
      screen.getByRole('button', { name: new RegExp(`^Task ${id},`) }).style.background;
    expect([bg('a'), bg('b')]).toEqual(['var(--tag-red-bg)', 'var(--tag-gray-bg)']);
    act(() => usePrefs.setState({ colorBy: 'calendar' }));
    expect([bg('a'), bg('b')]).toEqual(['var(--tag-blue-bg)', 'var(--tag-blue-bg)']);
  });

  it('shows the tasks of every visible calendar and none of a hidden one', () => {
    const work = { id: 'work', name: 'Work', color: 'green' as const, hidden: false };
    useRoadmap.getState().load([{ ...DEFAULT_CALENDAR, hidden: true }, work], {
      default: doc,
      work: { tags: [], tasks: [task('w', 0, 1)] },
    });
    usePrefs.setState({ colorBy: 'calendar' });
    render(<TimelineView />);
    expect(screen.queryByRole('button', { name: /^Task a,/ })).toBeNull();
    expect(screen.getByRole('button', { name: /^Task w,/ }).style.background).toBe(
      'var(--tag-green-bg)',
    );
    act(() => useRoadmap.getState().setCalendars((cs) => cs.map((c) => ({ ...c, hidden: false }))));
    expect(screen.getByRole('button', { name: /^Task a,/ })).toBeTruthy();
  });

  it('hides tasks without a selected tag', () => {
    usePrefs.setState({ tagFilter: ['red'] });
    render(<TimelineView />);
    expect(screen.getAllByRole('button', { name: /^Task / }).map((b) => b.textContent)).toEqual([
      'Task a',
    ]);
  });

  it('Enter on a focused bar selects it and opens the Task dialog (NF-4)', () => {
    useUi.setState({ editing: null, selectedId: null });
    render(<TimelineView />);
    fireEvent.click(screen.getByRole('button', { name: /^Task b,/ }), { detail: 0 });
    expect(useUi.getState()).toMatchObject({ selectedId: 'b', editing: { mode: 'edit', id: 'b' } });
  });

  it('renders only tasks overlapping the rendered range', () => {
    useRoadmap.getState().reset({ tags: [], tasks: [task('far', 5000, 5001), task('near', 0, 0)] });
    render(<TimelineView />);
    expect(screen.getAllByRole('button', { name: /^Task / }).map((b) => b.textContent)).toEqual([
      'Task near',
    ]);
  });

  it('jumping far away re-centres the range instead of stretching it', () => {
    useRoadmap.getState().reset({ tags: [], tasks: [task('far', 5000, 5001), task('near', 0, 0)] });
    const ref = createRef<TimelineHandle>();
    render(<TimelineView ref={ref} />);
    act(() => ref.current!.scrollToDay(today + 5000));
    expect(screen.getAllByRole('button', { name: /^Task / }).map((b) => b.textContent)).toEqual([
      'Task far',
    ]);
  });

  it('pressing a bar closes an open quick-create', () => {
    render(
      <>
        <TimelineView />
        <QuickCreate />
      </>,
    );
    const anchor = new DOMRect(0, 0, 10, 10);
    act(() => useUi.getState().openQuickCreate({ start: '2026-01-01', end: '2026-01-01', anchor }));
    fireEvent.pointerDown(screen.getByRole('button', { name: /^Task a,/ }), { button: 0 });
    expect(useUi.getState().quickCreate).toBeNull();
  });

  it('respects clickCreate=false while keeping drag-create in task mode', () => {
    usePrefs.setState({ clickCreate: false, dragBehavior: 'task' });
    render(<TimelineView />);
    const grid = screen.getByRole('region', { name: 'Timeline' }).querySelector('[class*="grid"]')!;

    fireEvent.pointerDown(grid, { button: 0, clientX: 50, clientY: 10 });
    act(() => {
      window.dispatchEvent(new MouseEvent('pointerup', { clientX: 50, clientY: 10 }));
    });
    expect(useUi.getState().quickCreate).toBeNull();

    fireEvent.pointerDown(grid, { button: 0, clientX: 50, clientY: 10 });
    act(() => {
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: 90, clientY: 10 }));
      window.dispatchEvent(new MouseEvent('pointerup', { clientX: 90, clientY: 10 }));
    });
    expect(useUi.getState().quickCreate).not.toBeNull();
  });

  it('disables drag-create, task drag, and resize handles when dragBehavior=none', () => {
    usePrefs.setState({ clickCreate: true, dragBehavior: 'none' });
    render(<TimelineView />);
    const scroller = screen.getByRole('region', { name: 'Timeline' });
    const grid = scroller.querySelector('[class*="grid"]')!;
    const bar = screen.getByRole('button', { name: /^Task a,/ });

    expect(bar.querySelector('[data-handle]')).toBeNull();

    // Dragging empty space does not open quick-create
    fireEvent.pointerDown(grid, { button: 0, clientX: 50, clientY: 10 });
    act(() => {
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: 120, clientY: 10 }));
      window.dispatchEvent(new MouseEvent('pointerup', { clientX: 120, clientY: 10 }));
    });
    expect(useUi.getState().quickCreate).toBeNull();

    // Clicking empty space still opens quick-create when clickCreate=true
    fireEvent.pointerDown(grid, { button: 0, clientX: 50, clientY: 10 });
    act(() => {
      window.dispatchEvent(new MouseEvent('pointerup', { clientX: 50, clientY: 10 }));
    });
    expect(useUi.getState().quickCreate).not.toBeNull();

    // Dragging a bar does not move it or open edit dialog
    const before = useRoadmap.getState().history.present.default.tasks[0];
    fireEvent.pointerDown(bar, { button: 0, clientX: 50, clientY: 10 });
    act(() => {
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: 150, clientY: 10 }));
      window.dispatchEvent(new MouseEvent('pointerup', { clientX: 150, clientY: 10 }));
    });
    expect(useRoadmap.getState().history.present.default.tasks[0]).toEqual(before);
    expect(useUi.getState().editing).toBeNull();

    // Clicking a bar still previews it; a double-click opens the Edit task dialog
    fireEvent.pointerDown(bar, { button: 0, clientX: 50, clientY: 10 });
    act(() => {
      window.dispatchEvent(new MouseEvent('pointerup', { clientX: 50, clientY: 10 }));
    });
    expect(useUi.getState().peekId).toBe('a');
    fireEvent.doubleClick(bar);
    expect(useUi.getState().editing).toEqual({ mode: 'edit', id: 'a' });
  });

  it('pans scrollLeft/scrollTop from both empty grid and task bars when dragBehavior=scroll', () => {
    usePrefs.setState({ clickCreate: false, dragBehavior: 'scroll' });
    render(<TimelineView />);
    const scroller = screen.getByRole('region', { name: 'Timeline' });
    const grid = scroller.querySelector('[class*="grid"]')!;
    const bar = screen.getByRole('button', { name: /^Task a,/ });

    scroller.scrollLeft = 200;
    scroller.scrollTop = 100;

    fireEvent.pointerDown(grid, { button: 0, clientX: 100, clientY: 80 });
    act(() => {
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: 60, clientY: 60 }));
      window.dispatchEvent(new MouseEvent('pointerup', { clientX: 60, clientY: 60 }));
    });
    expect(scroller.scrollLeft).toBe(240);
    expect(scroller.scrollTop).toBe(120);
    expect(useUi.getState().quickCreate).toBeNull();

    fireEvent.pointerDown(bar, { button: 0, clientX: 100, clientY: 80 });
    act(() => {
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: 130, clientY: 70 }));
      window.dispatchEvent(new MouseEvent('pointerup', { clientX: 130, clientY: 70 }));
    });
    expect(scroller.scrollLeft).toBe(210);
    expect(scroller.scrollTop).toBe(130);
    expect(useUi.getState().editing).toBeNull();
  });

  it('opens Agenda for a clicked header day in Day, Week, and Month zooms', () => {
    useUi.setState({ peekId: 'a' });
    const { container } = render(<TimelineView />);
    // Day zoom: top month row is not clickable; only bottom day buttons open Agenda
    const dayHeader = container.querySelector('[class*="header"]')!;
    act(() => usePrefs.setState({ agendaOpen: false }));
    fireEvent.click(dayHeader.firstElementChild!, { clientX: 50 });
    expect(usePrefs.getState().agendaOpen).toBe(false);

    const targetDay = today + 2;
    const btn = screen.getByRole('button', {
      name: `Agenda for ${formatWeekday(targetDay)}, ${formatMonthDay(targetDay)}`,
    });
    fireEvent.click(btn);
    expect(usePrefs.getState().agendaOpen).toBe(true);
    expect(useUi.getState().agendaDate).toBe(fromDayIndex(targetDay));
    expect(useUi.getState().peekId).toBeNull();
    expect(btn).toHaveAttribute('aria-pressed', 'true');
    expect(container.querySelector('[class*="agendaLine"]')).not.toBeNull();
    expect(container.querySelector('[class*="today"]')).not.toBeNull();

    // Clicking the exact selected date again hides the blue line and closes Agenda, keeping today red line
    fireEvent.click(btn);
    expect(usePrefs.getState().agendaOpen).toBe(false);
    expect(container.querySelector('[class*="agendaLine"]')).toBeNull();
    expect(container.querySelector('[class*="today"]')).not.toBeNull();

    // Week zoom: hover shows date preview, clears across zoom switches, click picks day under pointer
    act(() => usePrefs.setState({ zoom: 'week', agendaOpen: false }));
    expect(screen.queryByRole('button', { name: /^Agenda for / })).toBeNull();
    const weekHeader = container.querySelector('[class*="header"]')!;
    const weekTodayLine = container.querySelector('[class*="today"]') as HTMLElement;
    const weekTarget = today + 5;
    const weekX = parseFloat(weekTodayLine.style.left) + 5 * PX_PER_DAY.week;
    fireEvent.mouseMove(weekHeader, { clientX: weekX });
    expect(
      screen.getByText(`${formatWeekday(weekTarget)}, ${formatMonthDay(weekTarget)}`),
    ).toBeInTheDocument();
    act(() => usePrefs.setState({ zoom: 'day' }));
    act(() => usePrefs.setState({ zoom: 'week' }));
    expect(
      screen.queryByText(`${formatWeekday(weekTarget)}, ${formatMonthDay(weekTarget)}`),
    ).toBeNull();
    const weekXAfter =
      parseFloat((container.querySelector('[class*="today"]') as HTMLElement).style.left) +
      5 * PX_PER_DAY.week;
    fireEvent.click(weekHeader, { clientX: weekXAfter });
    expect(usePrefs.getState().agendaOpen).toBe(true);
    expect(useUi.getState().agendaDate).toBe(fromDayIndex(weekTarget));
    expect(container.querySelector('[class*="agendaLine"]')).not.toBeNull();

    // Clicking the exact same week date again hides the blue line while keeping today red line
    fireEvent.click(weekHeader, { clientX: weekXAfter });
    expect(usePrefs.getState().agendaOpen).toBe(false);
    expect(container.querySelector('[class*="agendaLine"]')).toBeNull();
    expect(container.querySelector('[class*="today"]')).not.toBeNull();

    // Month zoom: click picks day under pointer; closing agenda hides blue line while keeping today red line
    act(() => usePrefs.setState({ zoom: 'month', agendaOpen: false }));
    expect(screen.queryByRole('button', { name: /^Agenda for / })).toBeNull();
    const monthTarget = today + 10;
    const monthX =
      parseFloat((container.querySelector('[class*="today"]') as HTMLElement).style.left) +
      10 * PX_PER_DAY.month;
    fireEvent.click(weekHeader, { clientX: monthX });
    expect(usePrefs.getState().agendaOpen).toBe(true);
    expect(useUi.getState().agendaDate).toBe(fromDayIndex(monthTarget));
    expect(container.querySelector('[class*="agendaLine"]')).not.toBeNull();

    act(() => usePrefs.setState({ agendaOpen: false }));
    expect(container.querySelector('[class*="agendaLine"]')).toBeNull();
    expect(container.querySelector('[class*="today"]')).not.toBeNull();
  });
});
