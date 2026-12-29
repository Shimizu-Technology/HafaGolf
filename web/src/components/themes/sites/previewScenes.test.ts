import { describe, expect, it } from 'vitest';
import { buildScene, showsSample, TENANTS } from '../../../../preview/fixtures';

const tenant = (key: string) => TENANTS.find((item) => item.key === key)!;

describe('preview scenes', () => {
  it.each(TENANTS.map((item) => item.key))('closes registration once %s is finished', (key) => {
    const [event] = buildScene(tenant(key), 'finished').tournaments;
    expect(event).toMatchObject({ status: 'completed', registration_open: false, can_register: false });
  });

  it('labels made-up prizes, winners and scores as samples on a real event too', () => {
    const scene = buildScene(tenant('wishes'), 'finished');
    expect(showsSample(scene, '/golf-for-wishes-2026')).toBe(false);
    expect(showsSample(scene, '/golf-for-wishes-2026/raffle')).toBe(true);
    expect(showsSample(scene, '/golf-for-wishes-2026/leaderboard')).toBe(true);
  });
});
