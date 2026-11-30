import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { checkCalendarName, newCalendar } from '../domain/doc';
import { LIMITS, type Calendar } from '../domain/types';
import { flushAutosave } from '../storage/autosave';
import { useCalendars, useRoadmap } from '../store/roadmapStore';
import { Icon } from './Icon';
import { Popover } from './Popover';
import { ColorSwatches } from './TagManager';
import styles from './CalendarFilter.module.css';

const update = (id: string, patch: Partial<Calendar>) =>
  useRoadmap.getState().setCalendars((cs) => cs.map((c) => (c.id === id ? { ...c, ...patch } : c)));

const setAllHidden = (hidden: boolean) =>
  useRoadmap
    .getState()
    .setCalendars((cs) =>
      cs.some((c) => c.hidden !== hidden) ? cs.map((c) => ({ ...c, hidden })) : cs,
    );

/** Toolbar calendar list: show/hide each calendar (shared through the server), recolour, rename,
 * add and delete. Not undoable, like calendar settings elsewhere. */
export function CalendarFilter() {
  const calendars = useCalendars();
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const shown = calendars.filter((c) => !c.hidden).length;
  const partial = shown < calendars.length;

  const close = () => {
    setAnchor(null);
    flushAutosave();
    button.current?.focus();
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-expanded={anchor !== null}
        className={`${styles.button} ${partial ? styles.active : ''}`}
        title="Calendars"
        aria-label={partial ? `Calendars (${shown} of ${calendars.length})` : 'Calendars'}
        // Without this, the popover's outside-pointerdown closes it and the click reopens it.
        onPointerDown={(e) => anchor && e.stopPropagation()}
        onClick={(e) => (anchor ? close() : setAnchor(e.currentTarget.getBoundingClientRect()))}
      >
        <Icon name="calendar" />
        <span className={styles.label}>Calendars</span>
        {partial ? `(${shown}/${calendars.length})` : ''}
      </button>
      {anchor && (
        <Popover anchor={anchor} label="Calendars" onClose={close}>
          <div className={`${styles.body} ${styles.list}`}>
            {calendars.map((c, i) => (
              <CalendarRow key={c.id} calendar={c} first={i === 0} only={calendars.length === 1} />
            ))}
            <div className={styles.actions}>
              <button type="button" onClick={() => setAllHidden(false)}>
                Show all
              </button>
              <button type="button" onClick={() => setAllHidden(true)}>
                Hide all
              </button>
            </div>
            <AddCalendar />
          </div>
        </Popover>
      )}
    </>
  );
}

function CalendarRow({
  calendar: c,
  first,
  only,
}: {
  calendar: Calendar;
  first: boolean;
  only: boolean;
}) {
  // null = not being edited, so the input follows the list (e.g. after a reload)
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const errorId = useId();

  const rename = () => {
    if (draft === null) return;
    try {
      update(c.id, { name: checkCalendarName(draft) });
      setDraft(null);
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter') rename();
    if (e.key === 'Escape' && draft !== null) {
      e.preventDefault(); // revert only; don't also close the popover
      e.stopPropagation();
      setDraft(null);
      setError(null);
    }
  };
  const remove = () => {
    const { history, deleteCalendar } = useRoadmap.getState();
    const n = history.present[c.id]?.tasks.length ?? 0;
    const tasks = `${n} task${n === 1 ? '' : 's'}`;
    // the server keeps the file in backups/, but the app itself can't bring it back
    if (confirm(`Delete calendar "${c.name}" and its ${tasks}? This can't be undone.`))
      deleteCalendar(c.id);
  };

  return (
    <>
      <div className={styles.row}>
        <input
          type="checkbox"
          autoFocus={first}
          aria-label={`Show ${c.name}`}
          checked={!c.hidden}
          onChange={() => update(c.id, { hidden: !c.hidden })}
        />
        <button
          type="button"
          className={styles.dot}
          aria-label={`Change ${c.name} colour`}
          aria-expanded={picking}
          title="Colour"
          style={{
            background: `var(--tag-${c.color}-bg)`,
            borderColor: `var(--tag-${c.color}-fg)`,
          }}
          onClick={() => setPicking(!picking)}
        />
        <input
          className={styles.name}
          aria-label={`Rename ${c.name}`}
          maxLength={LIMITS.calendarName}
          value={draft ?? c.name}
          aria-invalid={error !== null}
          aria-describedby={error ? errorId : undefined}
          onChange={(e) => {
            setDraft(e.target.value);
            setError(null);
          }}
          onBlur={rename}
          onKeyDown={onKeyDown}
        />
        <button
          type="button"
          className={styles.delete}
          aria-label={`Delete ${c.name}`}
          title={only ? 'The last calendar cannot be deleted' : 'Delete calendar'}
          disabled={only}
          onClick={remove}
        >
          <Icon name="close" />
        </button>
      </div>
      {picking && (
        <ColorSwatches
          label={`${c.name} colour`}
          value={c.color}
          onChange={(color) => update(c.id, { color })}
        />
      )}
      {error && (
        <p id={errorId} role="alert" className={styles.error}>
          {error}
        </p>
      )}
    </>
  );
}

function AddCalendar() {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();
  return (
    <form
      className={styles.add}
      onSubmit={(e) => {
        e.preventDefault();
        try {
          const { calendars, setCalendars } = useRoadmap.getState();
          const calendar = newCalendar(calendars, name);
          setCalendars((cs) => [...cs, calendar]);
          setName('');
        } catch (err) {
          setError((err as Error).message);
        }
      }}
    >
      <div className={styles.row}>
        <input
          className={styles.name}
          aria-label="New calendar name"
          placeholder="New calendar"
          maxLength={LIMITS.calendarName}
          value={name}
          aria-invalid={error !== null}
          aria-describedby={error ? errorId : undefined}
          onChange={(e) => {
            setName(e.target.value);
            setError(null);
          }}
        />
        <button type="submit">Add</button>
      </div>
      {error && (
        <p id={errorId} role="alert" className={styles.error}>
          {error}
        </p>
      )}
    </form>
  );
}
