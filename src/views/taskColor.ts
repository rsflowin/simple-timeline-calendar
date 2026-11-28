import type { Calendar, Task } from '../domain/types';

/** Bar colours: the task's calendar colour (tag colours show on chips only). */
export function taskColor(task: Task, calendarOf: ReadonlyMap<string, Calendar>) {
  const color = calendarOf.get(task.id)?.color ?? 'gray';
  return { background: `var(--tag-${color}-bg)`, color: `var(--tag-${color}-fg)` };
}
