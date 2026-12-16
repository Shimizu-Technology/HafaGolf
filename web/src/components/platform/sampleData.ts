export interface SampleGolfer {
  id: string;
  firstName: string;
  lastName: string;
  team: string;
}

export const SAMPLE_GOLFERS: SampleGolfer[] = [
  { id: 'abara', firstName: 'Fenwick', lastName: 'Abara', team: 'Team 4 · Hole 7' },
  { id: 'halvorsen', firstName: 'Greer', lastName: 'Halvorsen', team: 'Team 9 · Hole 12' },
  { id: 'lindqvist', firstName: 'Avery', lastName: 'Lindqvist', team: 'Team 4 · Hole 7' },
  { id: 'tarrant', firstName: 'Milo', lastName: 'Tarrant', team: 'Team 15 · Hole 2' },
];

export type CheckInLane = 'A–J' | 'K–Z';

export function laneFor(lastName: string): CheckInLane {
  const initial = lastName.trim().charAt(0).toUpperCase();
  return initial >= 'A' && initial <= 'J' ? 'A–J' : 'K–Z';
}
