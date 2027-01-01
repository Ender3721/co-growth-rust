type Coordinate = { x: number; y: number; z: number };
export type Rotation = Coordinate & { w: number };
const identity: Rotation = { x: 0, y: 0, z: 0, w: 1 };

// A drag turns the scene about axes in the screen plane. Compose on the left
// so a drag to the right always moves the front towards the right, even at a pole.
export function turn(view: Rotation, dx: number, dy: number, radius: number): Rotation {
  const length = Math.hypot(dx, dy);
  if (!length || radius <= 0) return view;
  const half = length / (2 * radius);
  const a = dy * Math.sin(half) / length, b = dx * Math.sin(half) / length, c = Math.cos(half);
  const x = c * view.x + a * view.w + b * view.z;
  const y = c * view.y + b * view.w - a * view.z;
  const z = c * view.z + a * view.y - b * view.x;
  const w = c * view.w - a * view.x - b * view.y;
  const norm = Math.hypot(x, y, z, w);
  return { x: x / norm, y: y / norm, z: z / norm, w: w / norm };
}

// Rows of the same rotation matrix drive both the points and the axis indicator.
export function cameraAxes({ x, y, z, w }: Rotation) {
  return {
    right: { x: 1 - 2 * (y*y + z*z), y: 2 * (x*y - z*w), z: 2 * (x*z + y*w) },
    up: { x: 2 * (x*y + z*w), y: 1 - 2 * (x*x + z*z), z: 2 * (y*z - x*w) },
    front: { x: 2 * (x*z - y*w), y: 2 * (y*z + x*w), z: 1 - 2 * (x*x + y*y) }
  };
}

function dot(a: Coordinate, b: Coordinate) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function openingRotation(points: Coordinate[]) {
  let best = turn(turn(identity, .58, 0, 1), 0, -.34, 1), bestArea = 0;
  if (points.length < 4) return best;
  const stride = Math.ceil(points.length / 512);
  // Maximize the spread of the opening projection once, with a bounded sample.
  for (const pitch of [-.72, -.34, 0, .34, .72, 1.4]) {
    for (const yaw of [-1.2, -.58, 0, .58, 1.4, 1.8]) {
      const candidate = turn(turn(identity, yaw, 0, 1), 0, pitch, 1);
      const { right, up } = cameraAxes(candidate);
      let sx = 0, sy = 0, xx = 0, yy = 0, xy = 0, n = 0;
      for (let i = 0; i < points.length; i += stride) {
        const x = dot(points[i], right), y = dot(points[i], up);
        sx += x; sy += y; xx += x*x; yy += y*y; xy += x*y; n++;
      }
      const area = (xx - sx*sx/n) * (yy - sy*sy/n) - (xy - sx*sy/n) ** 2;
      if (area > bestArea) { bestArea = area; best = candidate; }
    }
  }
  return best;
}

// Fix the pivot and bounding sphere in 3D, before rotation or legend filtering.
export function cloudScene<T extends Coordinate>(points: T[]) {
  const center = { x: 0, y: 0, z: 0 };
  for (const p of points) {
    center.x += p.x; center.y += p.y; center.z += p.z;
  }
  const count = points.length || 1;
  center.x /= count; center.y /= count; center.z /= count;
  let radius = 0;
  const offsets = points.map(point => {
    const x = point.x - center.x, y = point.y - center.y, z = point.z - center.z;
    radius = Math.max(radius, Math.hypot(x, y, z));
    return { point, x, y, z };
  });
  return { offsets, radius: radius || 1, opening: openingRotation(offsets) };
}

export function orbitRadius(width: number, height: number, controls = 0) {
  const size = Math.min(width, height);
  const margin = Math.max(16, Math.min(42, size * .065), width < size + 360 ? controls + 8 : 0);
  return Math.max(1, size / 2 - Math.min(margin, size * .22));
}

export function projectCloud<T extends Coordinate>(
  scene: ReturnType<typeof cloudScene<T>>, width: number, height: number,
  axes: ReturnType<typeof cameraAxes>, zoom: number, controls = 0
) {
  if (!scene.offsets.length || width <= 0 || height <= 0) return [];
  const scale = orbitRadius(width, height, controls) * zoom / scene.radius;
  const size = Math.max(3.2, Math.min(7, Math.sqrt(width * height / scene.offsets.length) * .16));
  // Orthographic positions keep the centroid fixed. Depth affects occlusion,
  // dot size, opacity and glow without translating or resizing the cloud.
  return scene.offsets.map(offset => {
    const depth = dot(offset, axes.front) / scene.radius;
    return { ...offset.point, screenX: width / 2 + dot(offset, axes.right) * scale,
      screenY: height / 2 - dot(offset, axes.up) * scale, depth, radius: Math.max(3, size / (1 - depth * .2)) };
  }).sort((a, b) => a.depth - b.depth);
}
