/**
 * Where things sit on the course drawings, in percent. Printed by
 * `scripts/course-art/course.cc` when the drawings are rendered.
 */
type Point = readonly [number, number];

export const BOARD_GREENS: readonly { hole: number; tall: Point; wide: Point }[] = [
  { hole: 1, tall: [44.6, 28.3], wide: [33.2, 54.5] },
  { hole: 2, tall: [45.0, 17.6], wide: [19.0, 54.8] },
  { hole: 3, tall: [25.9, 18.7], wide: [18.7, 69.5] },
  { hole: 4, tall: [18.8, 35.9], wide: [40.7, 73.2] },
  { hole: 5, tall: [29.8, 23.2], wide: [25.5, 65.8] },
  { hole: 6, tall: [34.0, 33.7], wide: [39.0, 61.9] },
  { hole: 7, tall: [59.8, 21.2], wide: [25.6, 44.0] },
  { hole: 8, tall: [83.9, 18.3], wide: [23.9, 28.6] },
  { hole: 9, tall: [48.9, 41.7], wide: [47.8, 52.1] },
  { hole: 10, tall: [79.0, 47.6], wide: [54.2, 34.4] },
  { hole: 11, tall: [93.7, 67.7], wide: [69.7, 29.3] },
  { hole: 12, tall: [72.9, 52.8], wide: [58.6, 38.1] },
  { hole: 13, tall: [62.9, 71.5], wide: [73.4, 44.4] },
  { hole: 14, tall: [87.4, 81.7], wide: [79.4, 33.2] },
  { hole: 15, tall: [32.3, 80.5], wide: [81.4, 60.5] },
  { hole: 16, tall: [12.6, 68.0], wide: [73.4, 72.8] },
  { hole: 17, tall: [47.5, 56.9], wide: [62.3, 52.6] },
  { hole: 18, tall: [20.6, 48.2], wide: [54.6, 70.0] },
];

export const YARDAGE_HOLE: { tee: Point; turn: Point; green: Point; flight: string } = {
  tee: [58.2, 88.8],
  turn: [74.3, 56.0],
  green: [45.5, 11.9],
  flight: 'M58.2 115.1Q63.0 104.4 66.4 96.8Q69.8 89.1 72.0 80.9Q74.3 72.6 73.3 65.1Q72.4 57.5 68.0 49.4Q63.6 41.2 58.3 33.6Q53.0 26.0 49.2 20.7L45.5 15.4',
};

export const FLAG_CUP: { tall: Point; wide: Point } = { tall: [69.3, 37.9], wide: [73.2, 55.3] };
