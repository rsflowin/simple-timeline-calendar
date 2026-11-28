import { useRef, useState } from 'react';
import { usePrefs } from '../store/prefsStore';
import { useCalendars, useDoc, useRoadmap } from '../store/roadmapStore';
import { Icon } from './Icon';
import { Popover } from './Popover';
import { TagChip } from './TagChip';
import styles from './TagFilter.module.css';

/** Toolbar tag filter (UI-5): tasks having any checked tag; none checked = all tasks. */
export function TagFilter() {
  const tags = useDoc().tags;
  const docs = useRoadmap((s) => s.history.present);
  const shown = useCalendars().filter((c) => !c.hidden);
  // tags belong to calendars: with several shown, head each calendar's tags with its name
  const groups =
    shown.length > 1
      ? shown.map((c) => ({ name: c.name, tags: docs[c.id]?.tags ?? [] }))
      : [{ name: null, tags }];
  const filter = usePrefs((s) => s.tagFilter);
  const setPrefs = usePrefs((s) => s.set);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  // Ids of deleted tags stay in the filter (they come back on undo) but don't count.
  const count = tags.filter((t) => filter.includes(t.id)).length;

  const close = () => {
    setAnchor(null);
    button.current?.focus();
  };
  const toggle = (id: string) =>
    setPrefs({ tagFilter: filter.includes(id) ? filter.filter((x) => x !== id) : [...filter, id] });

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-expanded={anchor !== null}
        className={`${styles.button} ${count ? styles.active : ''}`}
        title="Filter by tag"
        aria-label={count ? `Tags (${count})` : 'Tags'}
        // Without this, the popover's outside-pointerdown closes it and the click reopens it.
        onPointerDown={(e) => anchor && e.stopPropagation()}
        onClick={(e) => (anchor ? close() : setAnchor(e.currentTarget.getBoundingClientRect()))}
      >
        <Icon name="tag" />
        <span className={styles.label}>Tags</span>
        {count ? `(${count})` : ''}
      </button>
      {anchor && (
        <Popover anchor={anchor} label="Filter by tag" onClose={close}>
          <div className={styles.body}>
            {tags.length === 0 && <p className={styles.empty}>No tags yet</p>}
            {groups.map((g) =>
              g.tags.length === 0 ? null : (
                <div
                  key={g.name ?? ''}
                  role={g.name ? 'group' : undefined}
                  aria-label={g.name ?? undefined}
                >
                  {g.name && <p className={styles.group}>{g.name}</p>}
                  {g.tags.map((t) => (
                    <label key={t.id} className={styles.option}>
                      <input
                        type="checkbox"
                        autoFocus={t === tags[0]}
                        checked={filter.includes(t.id)}
                        onChange={() => toggle(t.id)}
                      />
                      <TagChip tag={t} />
                    </label>
                  ))}
                </div>
              ),
            )}
            {/* not disabled when empty: disabling the focused button would drop focus out of the popover */}
            <button
              type="button"
              className={styles.clear}
              autoFocus={tags.length === 0}
              onClick={() => setPrefs({ tagFilter: [] })}
            >
              Clear
            </button>
          </div>
        </Popover>
      )}
    </>
  );
}
