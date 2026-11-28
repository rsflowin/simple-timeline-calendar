import type { Task } from '../domain/types';
import { usePrefs } from '../store/prefsStore';
import { useVisible } from '../store/roadmapStore';

/**
 * Bar colours (Display → Colour by): the first tag's colour (default) or the
 * task's calendar colour; neutral grey when there is none.
 */
export function useTaskColor() {
  const { doc, calendarOf } = useVisible();
  const colorBy = usePrefs((s) => s.colorBy);
  return (task: Task) => {
    const color =
      (colorBy === 'calendar'
        ? calendarOf.get(task.id)?.color
        : doc.tags.find((t) => t.id === task.tagIds[0])?.color) ?? 'gray';
    return { background: `var(--tag-${color}-bg)`, color: `var(--tag-${color}-fg)` };
  };
}
