/** List reordering shared by SortableList and the Multi view's lanes. */

export function arrayMove<T>(list: readonly T[], from: number, to: number): T[] {
  const copy = [...list];
  const [item] = copy.splice(from, 1);
  copy.splice(to, 0, item);
  return copy;
}

/** `order` with `dragId` moved to the slot under `clientY`; null if it stays put. */
export function reorderAtPointer(
  order: readonly string[],
  dragId: string,
  clientY: number,
  getRect: (id: string) => { top: number; height: number } | undefined,
): string[] | null {
  const curIdx = order.indexOf(dragId);
  if (curIdx === -1) return null;
  let nextIdx = curIdx;
  for (let i = 0; i < curIdx; i++) {
    const r = getRect(order[i]);
    if (r && r.height > 0 && clientY < r.top + r.height / 2) {
      nextIdx = i;
      break;
    }
  }
  if (nextIdx === curIdx) {
    for (let i = order.length - 1; i > curIdx; i--) {
      const r = getRect(order[i]);
      if (r && r.height > 0 && clientY > r.top + r.height / 2) {
        nextIdx = i;
        break;
      }
    }
  }
  return nextIdx === curIdx ? null : arrayMove(order, curIdx, nextIdx);
}
