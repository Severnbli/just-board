import { controls, faceEachOther, relativeControl, resolvePoint } from './links.js'

// Upgrade legacy endpoints and control offsets before recording the first revision.
export function prepareSnapshot(shapes) {
  let nextId = 1
  for (const shape of shapes) {
    if (shape.type === 'text') shape.height ||= shape.size
    if (shape.type === 'link') {
      for (const key of ['from', 'to']) {
        if (typeof shape[key] === 'number') shape[key] = { id: shape[key], x: 0.5, y: 0.5 }
      }
    }
    if (shape.id) nextId = Math.max(nextId, shape.id + 1)
  }

  for (const link of shapes) {
    if (link.type !== 'link') continue
    if (!link.manual) faceEachOther(shapes, link.from, link.to)
    if (link.relativeControls) continue
    const from = resolvePoint(shapes, link.from)
    const to = resolvePoint(shapes, link.to)
    const points = controls(link, from, to)
    link.startControl = relativeControl(from, to, points[0])
    link.endControl = relativeControl(to, from, points[1])
    link.relativeControls = true
  }
  return nextId
}
