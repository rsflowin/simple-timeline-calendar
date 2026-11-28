import type { Calendar } from '../../domain/types';

/** The date axis's place in the Multi view's lane order. Not a calendar id (those have no `|`). */
export const MULTI_AXIS = '|axis';

/**
 * Lane order for the Multi view: the visible calendars in `saved` order with MULTI_AXIS where
 * the date axis goes (before it: above / left; after it: below / right). Calendars not in
 * `saved` go last; without a saved axis, it splits the lanes in half.
 */
export function laneOrder(calendars: readonly Calendar[], saved: readonly string[]): string[] {
  const shown = calendars.filter((c) => !c.hidden).map((c) => c.id);
  const known = new Set([...shown, MULTI_AXIS]);
  const order = [...new Set(saved)].filter((id) => known.has(id));
  for (const id of shown) if (!order.includes(id)) order.push(id);
  if (!order.includes(MULTI_AXIS)) order.splice(Math.ceil(shown.length / 2), 0, MULTI_AXIS);
  return order;
}
