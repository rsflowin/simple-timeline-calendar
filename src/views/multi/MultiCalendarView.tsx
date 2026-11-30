import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type Ref,
} from 'react';
import { arrayMove, reorderAtPointer } from '../../components/reorder';
import { GripIcon } from '../../components/SortableList';
import {
  formatMonthName,
  formatRange,
  fromDayIndex,
  parts,
  todayISO,
  toDayIndex,
  weekday,
  type DayIndex,
} from '../../domain/dates';
import { updateTask } from '../../domain/doc';
import { applyDrag, rangeBetween, type DayRange, type DragKind } from '../../domain/drag';
import { packRows } from '../../domain/packRows';
import { headerRows, PX_PER_DAY, unitRange } from '../../domain/scale';
import { visibleSpans, type TaskSpan } from '../../domain/spans';
import { startNonTaskDrag, startPointerDrag } from '../../hooks/pointerDrag';
import { usePrefs } from '../../store/prefsStore';
import { useCalendars, useRoadmap, useVisible } from '../../store/roadmapStore';
import { useStatus } from '../../store/statusStore';
import { useAgendaDay, useUi } from '../../store/uiStore';
import { openTask } from '../openTask';
import { useTaskColor } from '../taskColor';
import { centreDay, dayAt } from '../timeline/layout';
import { TaskBar } from '../timeline/TaskBar';
import { TimelineHeader } from '../timeline/TimelineHeader';
import type { TimelineHandle } from '../timeline/TimelineView';
import { useTimelineRange } from '../timeline/useTimelineRange';
import { laneOrder, MULTI_AXIS } from './laneOrder';
import t from '../timeline/timeline.module.css';
import styles from './multi.module.css';

/** Row height (horizontal) or column width (vertical) of one packed row in a lane. */
const THICK = { h: 32, v: 128 } as const;
const INSET = 4;
/** Horizontal lanes: the strip above the rows that holds the lane's name. */
const LABEL_STRIP = 24;
const STEP_DAYS = { day: 7, week: 28, month: 91, year: 365 } as const;

/**
 * Multi Calendar view (MC-1 … MC-6): one lane per visible calendar, the date axis between
 * them. Horizontal: days run across, lanes above and below the axis. Vertical: days run down,
 * lanes left and right of it. Switching direction remounts the lanes on the same centre day.
 */
export function MultiCalendarView({ ref }: { ref?: Ref<TimelineHandle> }) {
  const vertical = usePrefs((s) => s.multiVertical);
  return <Lanes key={String(vertical)} ref={ref} vertical={vertical} />;
}

/** Day at the centre of the Multi view, so a direction switch (a remount) keeps the place. */
let lastCentre: DayIndex | undefined;

function Lanes({ ref, vertical }: { ref?: Ref<TimelineHandle>; vertical: boolean }) {
  const { doc, calendarOf } = useVisible();
  const calendars = useCalendars();
  const taskColor = useTaskColor();
  const zoom = usePrefs((s) => s.zoom);
  const savedOrder = usePrefs((s) => s.multiOrder);
  const rowsAbove = usePrefs((s) => s.multiRowsAbove);
  const rowsBelow = usePrefs((s) => s.multiRowsBelow);
  const tagFilter = usePrefs((s) => s.tagFilter);
  const clickCreate = usePrefs((s) => s.clickCreate);
  const dragBehavior = usePrefs((s) => s.dragBehavior);
  const selectedId = useUi((s) => s.selectedId);
  const selectedAgendaDay = useAgendaDay();
  const today = toDayIndex(todayISO());
  const [initialDay] = useState(() => lastCentre ?? today);
  const { ref: scroller, st, sync, scrollToDay } = useTimelineRange(zoom, initialDay, vertical);
  const { from, to, win } = st;
  const px = PX_PER_DAY[st.zoom];
  const thick = vertical ? THICK.v : THICK.h;
  const strip = vertical ? 0 : LABEL_STRIP; // vertical: the label floats over the lane's top
  // Drag callbacks outlive the render that started them; the range may grow mid-drag.
  const live = useRef({ from, px, zoom: st.zoom });
  useLayoutEffect(() => {
    live.current = { from, px, zoom: st.zoom };
  });
  /** Along the time axis / across it, for a pointer position. */
  const along = (e: { clientX: number; clientY: number }) => (vertical ? e.clientY : e.clientX);
  const across = (e: { clientX: number; clientY: number }) => (vertical ? e.clientX : e.clientY);
  /** Box for something at `main` (time axis, length `len`) and `cross` (lane axis, `size`). */
  const box = (main: number, len: number, cross: number, size: number) =>
    vertical
      ? { top: main, height: len, left: cross, width: size }
      : { left: main, width: len, top: cross, height: size };

  const centre = () => {
    const el = scroller.current!;
    const pos = vertical ? el.scrollTop : el.scrollLeft;
    const size = vertical ? el.clientHeight : el.clientWidth;
    return centreDay(live.current.from, live.current.px, pos, size);
  };
  const publishTitle = () => {
    const c = Math.floor(centre());
    lastCentre = c;
    useUi.getState().setTimelineTitle(`${formatMonthName(c)} ${parts(c).year}`);
  };
  // publishTitle reads only refs and the DOM; rerun whenever the range or zoom moves
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(publishTitle, [st]);
  useImperativeHandle(ref, () => ({
    scrollToDay,
    step: (dir) => scrollToDay(Math.floor(centre()) + dir * STEP_DAYS[live.current.zoom]),
    focus: () => scroller.current?.focus({ preventScroll: true }),
  }));

  /** Dashed box while drag-creating, kept until quick-create closes. */
  const [draft, setDraft] = useState<(DayRange & { lane: string; slot: number }) | null>(null);
  /** Bar being moved or resized; it keeps its row until release. */
  const [preview, setPreview] = useState<(DayRange & { id: string }) | null>(null);
  /** The lane being dragged and the order so far. */
  const [drag, setDrag] = useState<{ id: string; order: string[] } | null>(null);
  const [panning, setPanning] = useState(false);
  const laneEls = useRef(new Map<string, HTMLElement>());

  useEffect(
    () =>
      useUi.subscribe((s, prev) => {
        if (!prev.quickCreate || s.quickCreate) return;
        setDraft(null);
        scroller.current?.focus({ preventScroll: true });
      }),
    [scroller],
  );

  const order = useMemo(() => laneOrder(calendars, savedOrder), [calendars, savedOrder]);
  const shownOrder = drag?.order ?? order;
  const spans = useMemo(() => visibleSpans(doc, tagFilter), [doc, tagFilter]);
  const rowsByLane = useMemo(() => {
    const byLane = new Map<string, TaskSpan[]>();
    for (const s of spans) {
      const id = calendarOf.get(s.task.id)?.id;
      if (id !== undefined) byLane.set(id, [...(byLane.get(id) ?? []), s]);
    }
    return new Map([...byLane].map(([id, ss]) => [id, packRows(ss, true)]));
  }, [spans, calendarOf]);
  const { top, bottom } = useMemo(() => headerRows(st.zoom, win[0], win[1]), [st.zoom, win]);
  const length = (to - from) * px;
  const m = (day: number) => (day - from) * px;

  const laneRect = (id: string) => laneEls.current.get(id)!.getBoundingClientRect();
  /** Day under a pointer in lane `id`. */
  const dayIn = (id: string, ev: { clientX: number; clientY: number }) => {
    const r = laneRect(id);
    return dayAt(live.current.from, live.current.px, along(ev) - (vertical ? r.top : r.left));
  };

  const openQuickCreateAt = (lane: string, start: DayIndex, end: DayIndex, slot: number) => {
    setDraft({ start, end, lane, slot });
    const r = laneRect(lane);
    const { from, px } = live.current;
    const b = box(
      (start - from) * px,
      (end - start + 1) * px,
      strip + slot * thick + INSET,
      thick - 2 * INSET,
    );
    // Opened after pointerup: the popover closes on any pointerdown outside it.
    useUi.getState().openQuickCreate({
      start: fromDayIndex(start),
      end: fromDayIndex(end),
      calendarId: lane,
      anchor: new DOMRect(r.left + b.left, r.top + b.top, b.width, b.height),
    });
  };

  const onLanePointerDown = (e: PointerEvent<HTMLDivElement>, lane: string, slots: number) => {
    // Only empty space: bars and the label handle their own presses.
    if (e.button !== 0 || e.target !== e.currentTarget) return;
    if (!clickCreate && dragBehavior === 'none') return;
    e.preventDefault();
    const d0 = dayIn(lane, e);
    const r = laneRect(lane);
    const crossPos = across(e) - (vertical ? r.left : r.top) - strip;
    const slot = Math.min(slots - 1, Math.max(0, Math.floor(crossPos / thick)));
    if (dragBehavior !== 'task') {
      startNonTaskDrag(e, {
        scrollEl: scroller.current,
        pan: dragBehavior === 'scroll',
        onPanChange: setPanning,
        onClick: () => {
          if (!clickCreate) return;
          const [start, end] = unitRange(st.zoom, d0);
          openQuickCreateAt(lane, start, end, slot);
        },
      });
      return;
    }
    startPointerDrag(e, {
      onMove: (_dx, _dy, ev) => {
        const [start, end] = rangeBetween(d0, dayIn(lane, ev));
        setDraft({ start, end, lane, slot });
      },
      onEnd: (_dx, _dy, ev, moved) => {
        if (!moved && !clickCreate) return;
        const [start, end] = moved ? rangeBetween(d0, dayIn(lane, ev)) : unitRange(st.zoom, d0);
        openQuickCreateAt(lane, start, end, slot);
      },
      onCancel: () => setDraft(null),
    });
  };

  const onBarPointerDown = (e: PointerEvent<HTMLButtonElement>, s: TaskSpan) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const bar = e.currentTarget;
    if (dragBehavior !== 'task') {
      startNonTaskDrag(e, {
        scrollEl: scroller.current,
        pan: dragBehavior === 'scroll',
        onPanChange: setPanning,
        onClick: () => {
          bar.focus(); // so the dialog hands focus back to the bar
          openTask(s.id);
        },
      });
      return;
    }
    const handle = (e.target as HTMLElement).dataset.handle;
    const kind: DragKind =
      handle === 'start' ? 'resize-start' : handle === 'end' ? 'resize-end' : 'move';
    const dragged = (dx: number, dy: number) =>
      applyDrag(s, kind, Math.round((vertical ? dy : dx) / live.current.px));
    startPointerDrag(e, {
      onMove: (dx, dy) => setPreview({ id: s.id, ...dragged(dx, dy) }),
      onEnd: (dx, dy, _ev, moved) => {
        setPreview(null);
        if (!moved) {
          bar.focus();
          openTask(s.id);
          return;
        }
        const { start, end } = dragged(dx, dy);
        try {
          // One commit per gesture = one undo step; a zero-day drag changes nothing.
          useRoadmap
            .getState()
            .commitTask(s.id, (d) =>
              updateTask(d, s.id, { start: fromDayIndex(start), end: fromDayIndex(end) }),
            );
        } catch (err) {
          useStatus.getState().show((err as Error).message);
        }
      },
      onCancel: () => setPreview(null),
    });
  };

  /** Lane rect as SortableList's {top, height}, along the lane axis. */
  const slotRect = (id: string) => {
    const r = laneEls.current.get(id)?.getBoundingClientRect();
    return r && (vertical ? { top: r.left, height: r.width } : r);
  };
  const onGripPointerDown = (e: PointerEvent<HTMLButtonElement>, id: string) => {
    if (e.button !== 0) return;
    e.preventDefault();
    let next = order;
    startPointerDrag(e, {
      onMove: (_dx, _dy, ev) => {
        next = reorderAtPointer(next, id, across(ev), slotRect) ?? next;
        setDrag({ id, order: next });
      },
      onEnd: (_dx, _dy, _ev, moved) => {
        setDrag(null);
        if (moved && next !== order) usePrefs.getState().set({ multiOrder: next });
      },
      onCancel: () => setDrag(null),
    });
  };
  const onGripKeyDown = (e: KeyboardEvent<HTMLButtonElement>, id: string) => {
    const back = vertical ? 'ArrowLeft' : 'ArrowUp';
    const fwd = vertical ? 'ArrowRight' : 'ArrowDown';
    if (e.key !== back && e.key !== fwd) return;
    const i = order.indexOf(id);
    const j = e.key === back ? i - 1 : i + 1;
    if (j < 0 || j >= order.length) return;
    e.preventDefault();
    e.stopPropagation();
    const target = e.currentTarget;
    usePrefs.getState().set({ multiOrder: arrayMove(order, i, j) });
    requestAnimationFrame(() => target.focus({ preventScroll: true }));
  };

  const setLaneEl = (id: string) => (el: HTMLElement | null) => {
    if (el) laneEls.current.set(id, el);
    else laneEls.current.delete(id);
  };

  const renderLane = (id: string) => {
    const cal = calendars.find((c) => c.id === id)!;
    const rows = rowsByLane.get(id) ?? [];
    const slots = Math.max(rows.length, 1);
    const size = strip + slots * thick;
    const above = shownOrder.indexOf(id) < shownOrder.indexOf(MULTI_AXIS);
    // 'bottom': the first (longest) row sits at the lane's far end, e.g. against the axis
    const flip = (above ? rowsAbove : rowsBelow) === 'bottom';
    const slotOf = (r: number) => (flip ? slots - 1 - r : r);
    return (
      <div
        key={id}
        ref={setLaneEl(id)}
        className={styles.lane}
        data-dragging={drag?.id === id ? 'true' : undefined}
        style={vertical ? { width: size } : { height: size }}
        role="group"
        aria-label={cal.name}
        onPointerDown={(e) => onLanePointerDown(e, id, slots)}
      >
        <div className={styles.label}>
          <button
            type="button"
            className={styles.grip}
            aria-label={`Reorder ${cal.name}`}
            title={`Drag to reorder, or use ${vertical ? 'Left/Right' : 'Up/Down'} arrows`}
            onPointerDown={(e) => onGripPointerDown(e, id)}
            onKeyDown={(e) => onGripKeyDown(e, id)}
          >
            <GripIcon />
          </button>
          <span
            className={styles.dot}
            style={{
              background: `var(--tag-${cal.color}-bg)`,
              borderColor: `var(--tag-${cal.color}-fg)`,
            }}
          />
          <span className={styles.name}>{cal.name}</span>
        </div>
        {rows.flatMap((row, r) =>
          row.map((s) => {
            const p = preview?.id === s.id ? preview : s;
            if (p.end < from || p.start >= to) return null;
            const start = Math.max(p.start, from);
            const end = Math.min(p.end, to - 1);
            const b = box(
              m(start),
              (end - start + 1) * px,
              strip + slotOf(r) * thick + INSET,
              thick - 2 * INSET,
            );
            return (
              <TaskBar
                key={s.id}
                span={s}
                left={b.left}
                width={b.width}
                top={b.top}
                height={vertical ? b.height : undefined}
                color={taskColor(s.task)}
                selected={s.id === selectedId}
                canDrag={dragBehavior === 'task'}
                tip={p === preview ? formatRange(p.start, p.end) : undefined}
                onPointerDown={(e) => onBarPointerDown(e, s)}
              />
            );
          }),
        )}
        {draft?.lane === id && (
          <div
            className={t.draft}
            style={box(
              m(draft.start),
              (draft.end - draft.start + 1) * px,
              strip + draft.slot * thick + INSET,
              thick - 2 * INSET,
            )}
          >
            {formatRange(draft.start, draft.end)}
          </div>
        )}
      </div>
    );
  };

  /** A line across every lane at `main` (grid lines, today, the agenda day). */
  const line = (main: number, size: number) =>
    vertical ? { top: main, height: size } : { left: main, width: size };

  return (
    <div
      ref={scroller}
      className={`${t.scroller} ${styles.scroller}`}
      data-drag={dragBehavior}
      data-vertical={vertical ? 'true' : undefined}
      data-panning={panning && dragBehavior === 'scroll' ? 'true' : undefined}
      onScroll={() => {
        sync();
        publishTitle();
      }}
      tabIndex={0}
      role="region"
      aria-label="Multi calendar"
    >
      <div className={styles.content} style={vertical ? { height: length } : { width: length }}>
        <div className={styles.backdrop} aria-hidden="true">
          {st.zoom === 'day' &&
            bottom
              .filter((c) => weekday(c.start) >= 5)
              .map((c) => (
                <div key={`we${c.key}`} className={styles.weekend} style={line(m(c.start), px)} />
              ))}
          {bottom.map((c) => (
            <div key={c.key} className={styles.line} style={line(m(c.start), 1)} />
          ))}
          {today >= from && today < to && (
            <div className={styles.today} style={line(m(today) + px / 2 - 1, 2)} />
          )}
          {selectedAgendaDay !== undefined &&
            selectedAgendaDay !== today &&
            selectedAgendaDay >= from &&
            selectedAgendaDay < to && (
              <div
                className={styles.agendaLine}
                style={line(m(selectedAgendaDay) + px / 2 - 1, 2)}
              />
            )}
        </div>
        {shownOrder.map((id) =>
          id === MULTI_AXIS ? (
            <div key={id} ref={setLaneEl(id)} className={styles.axis}>
              <TimelineHeader
                top={top}
                bottom={bottom}
                from={from}
                px={px}
                isDayZoom={st.zoom === 'day'}
                today={st.zoom === 'day' ? today : undefined}
                selectedDay={selectedAgendaDay}
                onSelectDay={(d) => useUi.getState().openAgendaFor(fromDayIndex(d))}
                vertical={vertical}
                className={styles.axisHeader}
              />
            </div>
          ) : (
            renderLane(id)
          ),
        )}
      </div>
    </div>
  );
}
