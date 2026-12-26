type Point = readonly [number, number];
const turn = 2 * Math.PI;

export function rounded(value: number) {
  return Math.round(value * 10) / 10;
}

export function pointText([x, y]: Point) {
  return rounded(x) + " " + rounded(y);
}

function mix(from: number, to: number, t: number) {
  return from + (to - from) * t;
}

function ease(t: number, start: number, end: number) {
  const x = Math.max(0, Math.min(1, (t - start) / (end - start)));
  return x * x * (3 - 2 * x);
}

function travel(from: Point, to: Point, t: number, bend = 0): Point {
  const arc = 4 * t * (1 - t) * bend;
  return [mix(from[0], to[0], t) - (to[1] - from[1]) * arc,
    mix(from[1], to[1], t) + (to[0] - from[0]) * arc];
}

// Stop each thread at the ring. The opening shows the actual page underneath.
function towards(from: Point, to: Point, distance: number): Point {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  return travel(from, to, length ? Math.min(distance / length, 1) : 0);
}

function line(a: Point, b: Point, startRadius: number, endRadius: number) {
  return "M" + pointText(towards(a, b, startRadius)) + "L" + pointText(towards(b, a, endRadius));
}

const loose: Point[] = [
  [-166, 192], [24, 76], [306, -18], [323, 241], [792, 72], [678, 275],
  [10, 431], [298, 582], [527, 447], [844, 493],
];
const logo: Point[] = [
  [68, 130], [182, 244], [357, 25], [357, 177], [647, 130], [533, 245],
  [280, 368], [355, 439], [357, 335], [429, 373],
];
const branchEdges = [[0, 1], [2, 3], [4, 5], [6, 7], [7, 8]];
const bridges = [[1, 6, 0.635], [3, 8, 0.754], [5, 9, 0.869]];
const bends = [-0.14, 0.17, -0.18, 0.22, 0.12, -0.19, 0.17, 0.15, -0.16, -0.15];
const order = [0.6, 0.3, 0.8, 0.2, 1, 0.55, 0.15, 0, 0.4, 0.7];

export function visitPose(t: number) {
  const a = t * turn;
  const thick = ease(t, 0.29, 0.454) * (1 - ease(t, 0.754, 0.88));
  const skin = ease(t, 0.398, 0.472) * (1 - ease(t, 0.751, 0.813));
  const head = ease(t, 0.416, 0.65);
  const tail = ease(t, 0.742, 0.881);
  const nodes = logo.map((target, i) => {
    const drift: Point = [
      loose[i][0] + 80 * Math.sin(a + i * 1.47) + 28 * Math.cos(2 * a + i * 0.93),
      loose[i][1] + 53 * Math.cos(a + i * 1.13) + 23 * Math.sin(2 * a + i * 1.68),
    ];
    const delay = order[i] * 0.032;
    const join = ease(t, 0.095 + delay, 0.353 + delay) * (1 - ease(t, 0.816 + delay, 0.962 + delay));
    const at = travel(drift, target, join, mix(bends[i], -bends[i], ease(t, 0.67, 0.77)));
    const outer = mix(i === 7 ? 18.5 : 15.5, i < 6 ? 24.6 : 21.5, thick);
    const inner = (i === 7 ? 11.8 : 9.25) * (1 - thick);
    return { at, radius: (outer + inner) / 2, width: outer - inner };
  });
  const edge = (i: number, j: number) => line(nodes[i].at, nodes[j].at, nodes[i].radius, nodes[j].radius);
  const cuts = bridges.map(([i, j, crossing]) => {
    const cut = ease(head, crossing - 0.055, crossing + 0.047) * (1 - ease(t, 0.824, 0.956));
    const left = towards(nodes[i].at, nodes[j].at, nodes[i].radius);
    const right = towards(nodes[j].at, nodes[i].at, nodes[j].radius);
    const length = (1 - cut) / 2;
    return "M" + pointText(left) + "L" + pointText(travel(left, right, length)) +
      "M" + pointText(right) + "L" + pointText(travel(right, left, length));
  }).join("");
  return { nodes, cuts, branches: branchEdges.map(([i, j]) => edge(i, j)).join(""),
    cross: edge(1, 3) + edge(3, 5) + edge(7, 9), width: mix(7.4, 43, thick), skin,
    crossOpacity: 0.38 * (1 - ease(t, 0.095, 0.37) * (1 - ease(t, 0.82, 0.99))),
    sweep: 1 - head - tail };
}

const seeds: Point[] = [[-50,-43], [-82,3], [-25,20], [24,-50], [83,-13], [-3,57], [69,45]];
export const linked: Point[] = [[-12.8,-32], [-35.2,32], [35.2,32]];
const card: Point[] = [[-44,0], [0,0], [44,0]];
const satellites = [[0,0.19,0.006], [0,-0.21,0.025], [2,-0.25,0], [2,0.24,0.016]];

export function switchPose(t: number) {
  const a = turn * t;
  const drift = (i: number): Point => [
    seeds[i][0] + 15 * Math.sin(a + i * 1.56) + 7 * Math.sin(2 * a + i * 0.7),
    seeds[i][1] + 12 * Math.cos(a + i * 1.19) + 7 * Math.sin(2 * a + i * 1.25),
  ];
  const fold = ease(t, 0.081, 0.282) * (1 - ease(t, 0.754, 0.947));
  const peel = ease(t, 0.325, 0.506) * (1 - ease(t, 0.573, 0.739));
  const rightPeel = ease(t, 0.344, 0.507) * (1 - ease(t, 0.57, 0.712));
  const core = linked.map((at, i) => travel(travel(drift(i), at, fold, [0.14,-0.2,0.16][i]),
    card[i], i === 2 ? rightPeel : peel, [0.48,-0.13,0.24][i]));
  const companions = satellites.map(([home, bend, delay], i) => {
    const join = ease(t, 0.068 + delay, 0.261 + delay) * (1 - ease(t, 0.759 + delay, 0.932 + delay));
    const size = 1 - ease(join, 0.61, 1);
    return { at: travel(drift(i + 3), core[home], join, bend), radius: 5.15 * size, width: 2.4 * size };
  });
  const hinge = core[1];
  const radius = mix(mix(6.1, 8.6, fold), 13.2, peel);
  const width = mix(mix(2.25, 3.8, fold), 4.55, peel);
  const terminals = [core[0], core[2]].map((tip, i) => {
    const amount = i === 0 ? peel : rightPeel;
    const lift = Math.sin(Math.PI * amount);
    const size = 1 - ease(amount, 0.22, 0.94);
    const at: Point = [tip[0] + (i === 0 ? -9.5 : 9) * lift, tip[1] + (i === 0 ? -9 : 6) * lift];
    const radius = mix(5.6, 8.6, fold) * size;
    return { at, radius, width: mix(2.65, 3.85, fold) * size, tip, lift };
  });
  const threads = terminals.map((node, i) => {
    const control = travel(hinge, node.tip, 0.5, (i === 0 ? 0.12 : -0.12) * node.lift);
    const clear = Math.max(0, node.radius - Math.hypot(node.at[0] - node.tip[0], node.at[1] - node.tip[1]));
    return "M" + pointText(towards(hinge, control, radius)) + "Q" + pointText(control) + " " + pointText(towards(node.tip, control, clear));
  }).join("");
  const pair = (i: number) => line(companions[i].at, companions[i+1].at, companions[i].radius, companions[i+1].radius);
  return { nodes: [...companions, ...terminals, { at: hinge, radius, width: width + 0.3 }],
    pairs: pair(0) + pair(2), pairOpacity: 1 - fold,
    cross: line(core[2], companions[0].at, terminals[1].radius, companions[0].radius),
    crossOpacity: (1 - fold) * (1 - ease(Math.hypot(core[2][0] - companions[0].at[0], core[2][1] - companions[0].at[1]), 53, 107)) * 0.72,
    threads, width, dot: 1.7 * (1 - fold) };
}

export const loopDuration = { entry: 6400, switch: 3200 } as const;
