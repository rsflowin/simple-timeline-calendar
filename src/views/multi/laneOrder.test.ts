import { describe, expect, it } from 'vitest';
import type { Calendar } from '../../domain/types';
import { laneOrder, MULTI_AXIS as AXIS } from './laneOrder';

const cal = (id: string, hidden = false): Calendar => ({ id, name: id, color: 'blue', hidden });

describe('laneOrder', () => {
  it('without a saved order, splits the visible calendars around the axis', () => {
    expect(laneOrder([cal('a'), cal('b'), cal('c')], [])).toEqual(['a', 'b', AXIS, 'c']);
    expect(laneOrder([cal('a')], [])).toEqual(['a', AXIS]);
    expect(laneOrder([], [])).toEqual([AXIS]);
  });

  it('keeps the saved order, drops hidden and deleted calendars, appends new ones last', () => {
    const cals = [cal('a'), cal('b', true), cal('c'), cal('d')];
    expect(laneOrder(cals, ['c', AXIS, 'b', 'gone', 'a', 'c'])).toEqual(['c', AXIS, 'a', 'd']);
  });
});
