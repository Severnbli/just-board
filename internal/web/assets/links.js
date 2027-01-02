export function cornerRadius(shape) {
  return shape.type === 'circle' ? 0.5 : (shape.roundness ?? 0) / 200
}

// Offset from the nearest point on the square inside the rounded corners.
export function cornerOffset(shape, x, y) {
  const inset = 0.5 - cornerRadius(shape)
  const offset = value => value - Math.max(-inset, Math.min(inset, value))
  return { x: offset(x - 0.5), y: offset(y - 0.5) }
}

export function borderPoint(shape, x, y) {
  const radius = cornerRadius(shape)
  const edge = boardCore.border(x, y, radius === 0.5)
  const inset = 0.5 - radius
  if (radius && radius < 0.5 && Math.min(Math.abs(edge.x - 0.5), Math.abs(edge.y - 0.5)) > inset) {
    // Intersect the center ray with the outer arc of the corner circle.
    const length = Math.hypot(x - 0.5, y - 0.5)
    const dx = (x - 0.5) / length
    const dy = (y - 0.5) / length
    const projection = inset * (Math.abs(dx) + Math.abs(dy))
    const offset = inset * (Math.abs(dx) - Math.abs(dy))
    const distance = projection + Math.sqrt(Math.max(0, radius ** 2 - offset ** 2))
    return { id: shape.id, x: 0.5 + dx * distance, y: 0.5 + dy * distance }
  }
  return { id: shape.id, ...edge }
}

export function resolvePoint(shapes, point) {
  if (!point.id) return point
  const shape = shapes.find(item => item.id === point.id)
  const edge = borderPoint(shape, point.x, point.y)
  return { x: shape.x + edge.x * shape.size, y: shape.y + edge.y * (shape.height ?? shape.size) }
}

export function faceEachOther(shapes, from, to, reconnect = false) {
  for (const [anchor, other] of [[from, to], [to, from]]) {
    if (!anchor.id || !other.id) continue
    if (!reconnect && Math.hypot(anchor.x - 0.5, anchor.y - 0.5) > 0.05) continue
    const shape = shapes.find(item => item.id === anchor.id)
    const target = shapes.find(item => item.id === other.id)
    const x = (target.x + target.size / 2 - shape.x) / shape.size
    const y = (target.y + (target.height ?? target.size) / 2 - shape.y) / (shape.height ?? shape.size)
    Object.assign(anchor, borderPoint(shape, x, y))
  }
}

function closest(shape, target) {
  const x = (target.x - shape.x) / shape.size
  const y = (target.y - shape.y) / (shape.height ?? shape.size)
  const radius = cornerRadius(shape)
  if (radius) {
    const offset = cornerOffset(shape, x, y)
    const distance = Math.hypot(offset.x, offset.y)
    if (!distance) return borderPoint(shape, x, y)
    const scale = radius / distance - 1
    return { id: shape.id, x: x + offset.x * scale, y: y + offset.y * scale }
  }
  return { id: shape.id, x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) }
}

// Prefer the topmost figure under the pointer, then the nearest visible border.
export function snapTarget(shapes, point, range) {
  let nearest
  for (let i = shapes.length - 1; i >= 0; i--) {
    const shape = shapes[i]
    if (shape.type === 'link') continue
    const x = (point.x - shape.x) / shape.size
    const y = (point.y - shape.y) / (shape.height ?? shape.size)
    const offset = cornerOffset(shape, x, y)
    const distance = Math.hypot(offset.x * shape.size, offset.y * (shape.height ?? shape.size)) - cornerRadius(shape) * shape.size
    if (distance <= 0) return { shape, point: { x, y } }
    // Allow for rounding when converting the normalized border distance back to pixels.
    if (distance <= range + 1e-9 && (!nearest || distance < nearest.distance)) {
      nearest = { shape, point: closest(shape, point), distance }
    }
  }
  return nearest
}

export function nearestBorders(shapes, from, to) {
  if (!from.id || !to.id) {
    const attached = from.id ? from : to
    if (attached.id) {
      const shape = shapes.find(item => item.id === attached.id)
      Object.assign(attached, closest(shape, from.id ? to : from))
    }
    return
  }
  if (from.id === to.id) return
  const first = shapes.find(shape => shape.id === from.id)
  const second = shapes.find(shape => shape.id === to.id)
  const center = shape => ({ x: shape.x + shape.size / 2, y: shape.y + (shape.height ?? shape.size) / 2 })
  if (first.type !== 'circle' && second.type !== 'circle') {
    // Use the middle of the shared span when parallel edges face each other.
    const target = {}
    for (const axis of ['x', 'y']) {
      const low = Math.max(first[axis], second[axis])
      const extent = shape => axis === 'x' ? shape.size : shape.height ?? shape.size
      const high = Math.min(first[axis] + extent(first), second[axis] + extent(second))
      target[axis] = (low + high) / 2
    }
    const a = closest(first, target)
    const b = closest(second, target)
    if ([a, b].every(point => point.x === 0 || point.x === 1 || point.y === 0 || point.y === 1)) {
      Object.assign(from, a)
      Object.assign(to, b)
      return
    }
  }

  // Project onto squares first so a circle faces the nearest edge or corner.
  const a = closest(first, center(second))
  const b = closest(second, first.type === 'circle' ? center(first) : resolvePoint(shapes, a))
  const start = second.type === 'circle' ? a : closest(first, resolvePoint(shapes, b))
  Object.assign(from, start)
  Object.assign(to, b)
}

// Clip a line segment to the selection rectangle, including its edges.
function segmentTouches(a, b, box) {
  let start = 0, end = 1
  for (const axis of ['x', 'y']) {
    const delta = b[axis] - a[axis]
    const low = box.min[axis] - a[axis]
    const high = box.max[axis] - a[axis]
    if (!delta) {
      if (low > 0 || high < 0) return false
      continue
    }
    start = Math.max(start, Math.min(low / delta, high / delta))
    end = Math.min(end, Math.max(low / delta, high / delta))
  }
  return start <= end
}

function midpoint(a, b) {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
}

// A cubic stays inside the bounds of its control points. Split only the
// portions that could touch the box, down to a quarter of a screen pixel.
function curveTouches(a, b, c, d, box, tolerance) {
  const left = Math.min(a.x, b.x, c.x, d.x)
  const right = Math.max(a.x, b.x, c.x, d.x)
  const top = Math.min(a.y, b.y, c.y, d.y)
  const bottom = Math.max(a.y, b.y, c.y, d.y)
  if (left > box.max.x || right < box.min.x || top > box.max.y || bottom < box.min.y) return false
  if (right - left <= tolerance && bottom - top <= tolerance) return true
  const ab = midpoint(a, b), bc = midpoint(b, c), cd = midpoint(c, d)
  const abc = midpoint(ab, bc), bcd = midpoint(bc, cd)
  const middle = midpoint(abc, bcd)
  return curveTouches(a, ab, abc, middle, box, tolerance) ||
    curveTouches(middle, bcd, cd, d, box, tolerance)
}

export function linkTouches(shapes, link, box, scale) {
  const from = resolvePoint(shapes, link.from)
  const to = resolvePoint(shapes, link.to)
  if (link.variant === 'simple') return segmentTouches(from, to, box)
  const [a, b] = controls(link, from, to)
  return curveTouches(from, a, b, to, box, 0.25 / scale)
}

export function relativeControl(anchor, other, point) {
  const dx = other.x - anchor.x
  const dy = other.y - anchor.y
  const lengthSquared = dx * dx + dy * dy
  if (!lengthSquared) return { x: 1 / 3, y: 0 }
  const x = point.x - anchor.x
  const y = point.y - anchor.y
  return {
    x: (x * dx + y * dy) / lengthSquared,
    y: (y * dx - x * dy) / lengthSquared
  }
}

function controlPoint(anchor, other, control = { x: 1 / 3, y: 0 }) {
  const dx = other.x - anchor.x
  const dy = other.y - anchor.y
  return {
    x: anchor.x + dx * control.x - dy * control.y,
    y: anchor.y + dy * control.x + dx * control.y
  }
}

export function controls(link, from, to) {
  if (link.relativeControls) {
    return [controlPoint(from, to, link.startControl), controlPoint(to, from, link.endControl)]
  }
  // Older boards stored offsets in pixels, with an implicit bend when absent.
  const distance = Math.hypot(to.x - from.x, to.y - from.y)
  const curvature = Math.min(1 / 3, 120 / Math.max(1, distance))
  const offset = { x: (from.y - to.y) * curvature, y: (to.x - from.x) * curvature }
  return [from, to].map((point, index) => {
    const delta = link[index ? 'endControl' : 'startControl'] || offset
    return { x: point.x + delta.x, y: point.y + delta.y }
  })
}

const maxNormalAngle = Math.PI / 3

function angleFromNormal(shapes, endpoint, anchor, target) {
  if (!endpoint.id) return 0
  const shape = shapes.find(item => item.id === endpoint.id)
  let nx = anchor.x - shape.x - shape.size / 2
  const height = shape.height ?? shape.size
  let ny = anchor.y - shape.y - height / 2
  if (cornerRadius(shape)) {
    const offset = cornerOffset(shape, (anchor.x - shape.x) / shape.size, (anchor.y - shape.y) / shape.size)
    nx = offset.x
    ny = offset.y
  }
  const dx = target.x - anchor.x
  const dy = target.y - anchor.y
  let forward = dx * nx + dy * ny
  let sideways = dx * ny - dy * nx
  if (!cornerRadius(shape)) {
    const horizontalEdge = Math.abs(nx) / shape.size
    const verticalEdge = Math.abs(ny) / height
    const corner = Math.abs(horizontalEdge - verticalEdge) < 1e-8
    const horizontal = corner ? dx * nx >= dy * ny : horizontalEdge > verticalEdge
    forward = horizontal ? dx * nx : dy * ny
    sideways = horizontal ? -dy * nx : dx * ny
  }
  return Math.atan2(-sideways, forward)
}

// Keep all four points on the outward side of the supporting line.
function bendLimit(shapes, endpoint, anchor, other, near, far, side) {
  if (!endpoint.id) return Infinity
  const angle = side * angleFromNormal(shapes, endpoint, anchor, other)
  // 60° from the normal leaves at least 30° from the surface.
  const room = maxNormalAngle - angle
  if (room <= 0 || angle < -maxNormalAngle) return 0
  const tangentLimit = room >= Math.PI / 2 ? Infinity : near.x * Math.tan(room)
  const farLimit = angle < 0 ? (1 - far.x) / Math.tan(-angle) : Infinity
  return Math.min(tangentLimit, farLimit)
}

export function randomBend() {
  const control = () => ({ x: 0.2 + Math.random() * 0.25, y: 0.12 + Math.random() * 0.28 })
  return { start: control(), end: control(), side: Math.random() < 0.5 ? -1 : 1 }
}

export function applyBend(shapes, link, bend) {
  const { start, end, side } = bend
  const from = resolvePoint(shapes, link.from)
  const to = resolvePoint(shapes, link.to)
  // Reversing the local axes at the far end puts the handles on opposite sides.
  for (const sign of [side, -side]) {
    const limit = Math.min(
      bendLimit(shapes, link.from, from, to, start, end, sign),
      bendLimit(shapes, link.to, to, from, end, start, sign)
    )
    if (limit < 0.05) continue
    link.startControl = { x: start.x, y: sign * Math.min(start.y, limit) }
    link.endControl = { x: end.x, y: sign * Math.min(end.y, limit) }
    return true
  }
  return false
}

export function randomizeLink(shapes, link) {
  if (link.variant === 'simple') return
  if (!applyBend(shapes, link, randomBend()) && !link.startControl) {
    link.startControl = { x: 1 / 3, y: 0 }
    link.endControl = { x: 1 / 3, y: 0 }
  }
}
