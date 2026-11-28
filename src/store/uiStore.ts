import { create } from 'zustand';
import { isValidISODate, todayISO, toDayIndex, type DayIndex, type ISODate } from '../domain/dates';
import type { TaskInput } from '../domain/doc';
import { usePrefs } from './prefsStore';

type Editing =
  { mode: 'new'; draft: TaskInput; calendarId?: string } | { mode: 'edit'; id: string } | null;

/** Transient UI state: not persisted, not undoable. */
interface UiState {
  editing: Editing;
  selectedId: string | null;
  /** `calendarId`: where the task goes (a Multi view lane); else the default calendar. */
  quickCreate: { start: ISODate; end: ISODate; anchor: DOMRect; calendarId?: string } | null;
  /** Task shown in the side peek: a click on a bar previews it there. */
  peekId: string | null;
  /** Bar under the mouse, for the hover card. */
  hover: { id: string; anchor: DOMRect } | null;
  /** Month at the centre of the timeline, e.g. `November 2026`; the toolbar shows it. */
  timelineTitle: string;
  shortcutsOpen: boolean;
  /** Day shown in the Agenda briefing panel. Not persisted: the app opens on today. */
  agendaDate: ISODate;
  /** Opens the Task dialog for a new task; dates default to today – today (TD-2), tags to the
   * active filter so the task doesn't vanish on save. `calendarId` presets the Calendar field. */
  openNew(draft?: Partial<TaskInput>, calendarId?: string): void;
  openEdit(id: string): void;
  close(): void;
  select(id: string | null): void;
  openQuickCreate(qc: UiState['quickCreate']): void;
  closeQuickCreate(): void;
  peek(id: string | null): void;
  setHover(hover: UiState['hover']): void;
  setTimelineTitle(title: string): void;
  setShortcutsOpen(open: boolean): void;
  setAgendaDate(date: ISODate): void;
  openAgendaFor(date: ISODate): void;
}

export const useUi = create<UiState>()((set, get) => ({
  editing: null,
  selectedId: null,
  quickCreate: null,
  peekId: null,
  hover: null,
  timelineTitle: '',
  shortcutsOpen: false,
  agendaDate: todayISO(),
  openNew: (draft = {}, calendarId) => {
    const today = todayISO();
    set({
      editing: {
        mode: 'new',
        draft: {
          title: '',
          details: '',
          start: today,
          end: today,
          tagIds: usePrefs.getState().tagFilter,
          ...draft,
        },
        calendarId,
      },
    });
  },
  openEdit: (id) => set({ editing: { mode: 'edit', id } }),
  close: () => set({ editing: null }),
  select: (selectedId) => set({ selectedId }),
  openQuickCreate: (quickCreate) => set({ quickCreate }),
  closeQuickCreate: () => set({ quickCreate: null }),
  peek: (peekId) => set({ peekId }),
  setHover: (hover) => set({ hover }),
  setTimelineTitle: (timelineTitle) => set({ timelineTitle }),
  setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen }),
  setAgendaDate: (agendaDate) => {
    if (isValidISODate(agendaDate)) set({ agendaDate });
  },
  openAgendaFor: (agendaDate) => {
    if (!isValidISODate(agendaDate)) return;
    if (
      usePrefs.getState().agendaOpen &&
      get().peekId === null &&
      get().agendaDate === agendaDate
    ) {
      usePrefs.getState().set({ agendaOpen: false });
      return;
    }
    set({ agendaDate, peekId: null });
    usePrefs.getState().set({ agendaOpen: true });
  },
}));

/** Selected Agenda briefing day when the panel is visible (not overridden by TaskPeek). */
export function useAgendaDay(): DayIndex | undefined {
  const agendaOpen = usePrefs((s) => s.agendaOpen);
  const agendaDate = useUi((s) => s.agendaDate);
  const peekId = useUi((s) => s.peekId);
  return agendaOpen && !peekId ? toDayIndex(agendaDate) : undefined;
}
