import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { todayISO, type ISODate } from '../domain/dates';
import type { TagRowMode } from '../domain/packRows';
import type { Zoom } from '../domain/scale';

export type ViewMode = 'timeline' | 'calendar' | 'multi';
export type CalendarMode = 'week' | 'month' | 'year';
export type DragBehavior = 'none' | 'scroll' | 'task';
/** Bar colour source: the task's first tag, or its calendar. */
export type ColorBy = 'tag' | 'calendar';
/** Multi view: which end of a lane its first (longest) row sits at. Vertical: top = left. */
export type RowStart = 'top' | 'bottom';
/**
 * Timeline row groups: 'tag' = all visible calendars as one, grouped by first-tag name
 * (shown as "All calendars"; value kept for saved prefs), or 'calendar' = each calendar apart.
 */
export type GroupBy = 'tag' | 'calendar';

export const PANEL_MIN = 260;
export const PANEL_MAX = 720;
export const clampPanelWidth = (w: number) =>
  Math.round(Math.min(PANEL_MAX, Math.max(PANEL_MIN, w)));

interface Prefs {
  view: ViewMode;
  zoom: Zoom;
  calendarMode: CalendarMode;
  /** Date the calendar is showing. Not persisted: the app opens on today. */
  cursor: ISODate;
  packRows: boolean;
  tagRowMode: TagRowMode;
  /** Timeline: a header above each tag's rows (with Pack rows on, one row per tag). */
  groupLabels: boolean;
  groupBy: GroupBy;
  colorBy: ColorBy;
  tagFilter: string[];
  clickCreate: boolean;
  dragBehavior: DragBehavior;
  /** Today's tasks side panel. */
  agendaOpen: boolean;
  /** Width in px of the side panel (agenda and task peek). */
  panelWidth: number;
  /** Multi view: lane order, calendar ids with MULTI_AXIS where the date axis sits. */
  multiOrder: string[];
  /** Multi view: dates run down the middle, calendars left and right. */
  multiVertical: boolean;
  /** Multi view: row stacking of the lanes above / below the date axis. */
  multiRowsAbove: RowStart;
  multiRowsBelow: RowStart;
  set(patch: Partial<Omit<Prefs, 'set'>>): void;
}

export const usePrefs = create<Prefs>()(
  persist(
    (set) => ({
      view: 'timeline',
      zoom: 'week',
      calendarMode: 'month',
      cursor: todayISO(),
      packRows: true,
      tagRowMode: 'dedicated',
      groupLabels: true,
      groupBy: 'tag',
      colorBy: 'tag',
      tagFilter: [],
      clickCreate: true,
      dragBehavior: 'task',
      agendaOpen: false,
      panelWidth: 320,
      multiOrder: [],
      multiVertical: false,
      multiRowsAbove: 'top',
      multiRowsBelow: 'top',
      set: (patch) => set(patch),
    }),
    {
      name: 'timeline-calendar:prefs',
      partialize: ({
        view,
        zoom,
        calendarMode,
        packRows,
        tagRowMode,
        groupLabels,
        groupBy,
        colorBy,
        tagFilter,
        clickCreate,
        dragBehavior,
        agendaOpen,
        panelWidth,
        multiOrder,
        multiVertical,
        multiRowsAbove,
        multiRowsBelow,
      }) => ({
        view,
        zoom,
        calendarMode,
        packRows,
        tagRowMode,
        groupLabels,
        groupBy,
        colorBy,
        tagFilter,
        clickCreate,
        dragBehavior,
        agendaOpen,
        panelWidth,
        multiOrder,
        multiVertical,
        multiRowsAbove,
        multiRowsBelow,
      }),
    },
  ),
);
