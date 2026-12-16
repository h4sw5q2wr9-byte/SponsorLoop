import { describe, expect, it } from 'vitest';
import { cleanOwnCode, validOwnCode, toCloud, fromCloud, totalLaps } from '../src/lib/ownCode.js';

describe('code invullen', () => {
  it('maakt de code netjes en controleert de lengte', () => {
    expect(cleanOwnCode('loop-test 26')).toBe('LOOPTEST26');
    expect(validOwnCode('LOOP26')).toBe(true);
    expect(validOwnCode('LOOP2')).toBe(false);
    expect(validOwnCode('A'.repeat(25))).toBe(false);
    expect(cleanOwnCode('A'.repeat(30))).toHaveLength(24);
  });
  it('stuurt alleen naam, rondes en kleur', () => {
    const c = toCloud([{ id: '1', name: 'Groep 5', laps: 6, color: '#fff', extra: 1 }], 500, 123);
    expect(c).toEqual({ classes: [{ name: 'Groep 5', laps: 6, color: '#fff' }], schoolGoal: 500, updatedAt: 123 });
    expect(toCloud([], 'abc', 1).schoolGoal).toBeNull();
  });
  it('haalt de stand terug, ook als Firebase er een object van maakt', () => {
    const back = fromCloud({ classes: { 1: { name: 'B', laps: 2 }, 0: { name: 'A', laps: '3' } }, schoolGoal: 100, updatedAt: 9 });
    expect(back.classes.map((c) => [c.name, c.laps])).toEqual([['A', 3], ['B', 2]]);
    expect(new Set(back.classes.map((c) => c.id)).size).toBe(2);
    expect(back.classes.every((c) => c.color)).toBe(true);
    expect(back.goal).toBe(100);
    expect(totalLaps(back.classes)).toBe(5);
    expect(fromCloud(null).classes).toEqual([]);
  });
});
