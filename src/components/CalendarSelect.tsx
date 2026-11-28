import { useCalendars } from '../store/roadmapStore';

/** Picks one calendar by id. Callers label it and hide it when there is only one calendar. */
export function CalendarSelect({
  value,
  onChange,
  ...rest
}: {
  value: string;
  onChange(id: string): void;
  'aria-label'?: string;
}) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} {...rest}>
      {useCalendars().map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </select>
  );
}
