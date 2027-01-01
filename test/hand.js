// Made-up hands for tests.
export const FRAME = 1000 / 30;

// A hand holding an invisible pen at x, y. The thumb moves away when not pinched.
const SHAPE = [
  [40, 110], [18, 88], [6, 62], [-2, 34], [-3, 4], [18, 38], [10, 14], [6, 2], [3, -4],
  [34, 36], [30, 16], [26, 26], [30, 38], [48, 40], [46, 22], [42, 32], [44, 44],
  [62, 48], [60, 34], [56, 42], [56, 52],
];
export function penHand(x, y, pinched) {
  const open = pinched ? 0 : 26;
  return SHAPE.map(([hx, hy], i) => {
    const spread = i === 4 ? -open : i === 8 ? open : i === 3 ? -open / 2 : i === 7 ? open / 2 : 0;
    return { x: x + (hx + spread) / 500, y: y + hy / 500 };
  });
}

// An open hand with fingers pointing sideways, seen from its edge or face depending
// on `twist` (radians). side 1 is on the left, pointing right. x, y: middle fingertip.
const OPEN = [
  [-190, 0], [-150, -45], [-110, -68], [-70, -76], [-14, -74], [-95, -34], [-55, -37], [-28, -39], [-6, -40],
  [-92, -8], [-48, -6], [-22, -3], [0, 0], [-96, 16], [-54, 26], [-30, 32], [-8, 38], [-104, 38], [-74, 56],
  [-54, 66], [-14, 72],
];
export function openHand(x, y, side, twist = 0) {
  return OPEN.map(([hx, hy]) => ({
    x: x + (hx * side) / 500,
    y: y + (hy * Math.cos(twist)) / 500,
    z: (hy * Math.sin(twist)) / 500,
  }));
}

// An upright hand seen almost from its edge, as when clapping. x, y: middle of the palm.
export function clapHand(x, y, side) {
  return OPEN.map(([hx, hy]) => ({ x: x + (-hy * side * 0.35) / 500, y: y - (hx + 140) / 500 }));
}
