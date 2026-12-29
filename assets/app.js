import { drawing, key, saveSnapshot } from "/assets/storage.js"

const go = new Go()
const response = await fetch('/assets/board.wasm')
if (!response.ok) throw new Error('Could not load board engine')
const { instance } = await WebAssembly.instantiate(await response.arrayBuffer(), go.importObject)
go.run(instance)

const board = document.querySelector('main')
const scene = document.querySelector('#scene')
const linkTools = document.querySelector('#linkTools')
const zoom = document.querySelector('#zoom')
const zoomOut = document.querySelector('#out')
const zoomIn = document.querySelector('#in')
const view = { x: 0, y: 0, scale: 1 }
const copy = document.querySelector('#copy')
const undo = document.querySelector('#undo')
const redo = document.querySelector('#redo')
const selectAll = document.querySelector('#selectAll')
const goToCursor = document.querySelector('#goToCursor')
const focusAll = document.querySelector('#focusAll')
const focusSelection = document.querySelector('#focusSelection')
const paste = document.querySelector('#paste')
const menu = document.querySelector('menu[aria-label="Shape actions"]')
const linkButton = document.querySelector('#link')
const squareButton = document.querySelector('#square')
const variantMenus = document.querySelectorAll('menu[id$="Variants"]')
const resetCurve = document.querySelector('#resetCurve')
const randomCurve = document.querySelector('#randomCurve')
const remove = document.querySelector('#remove')
const coordinates = document.querySelector('#coordinates')
const viewKey = 'view:' + key
const toolKey = 'tool:' + key
let shapes = drawing.snapshot
let selected = []
let drag
let clipboard
let menuPoint
let lastClick
let preview
let cursor = { x: innerWidth / 2, y: innerHeight / 2 }
let placingWithRightButton = false

if (!shapes.length) centerOrigin()

try {
  const saved = JSON.parse(sessionStorage.getItem(viewKey))
  if (shapes.length && saved && Number.isFinite(saved.x) && Number.isFinite(saved.y) &&
      Number.isFinite(saved.scale) && saved.scale >= 0.2 && saved.scale <= 4) {
    Object.assign(view, saved)
    updateView()
  }
} catch {
  // Use the default view if session storage is unavailable or invalid.
}

window.addEventListener('pagehide', () => {
  commitInspector()
  try {
    sessionStorage.setItem(viewKey, JSON.stringify(view))
    const mode = drag?.previousMode || drag?.previousTool || document.querySelector('nav [aria-pressed="true"]').id
    const tool = preview ? (preview.classList.contains('circle') ? 'circle' : 'square') : mode
    sessionStorage.setItem(toolKey, JSON.stringify({
      tool, variant: linkButton.dataset.variant, squareVariant: squareButton.dataset.variant
    }))
  } catch {
    // View and tool persistence are optional when browser storage is unavailable.
  }
})

let pendingPoint
let nextId = 1
for (const shape of shapes) {
  if (shape.type === 'link') {
    for (const key of ['from', 'to']) {
      if (typeof shape[key] === 'number') shape[key] = { id: shape[key], x: 0.5, y: 0.5 }
    }
  }
  if (shape.id) nextId = Math.max(nextId, shape.id + 1)
}

for (const link of shapes) {
  if (link.type !== 'link') continue
  faceEachOther(link.from, link.to)
  if (link.relativeControls) continue
  const from = resolvePoint(link.from)
  const to = resolvePoint(link.to)
  const points = controls(link, from, to)
  link.startControl = relativeControl(from, to, points[0])
  link.endControl = relativeControl(to, from, points[1])
  link.relativeControls = true
}

boardCore.record(JSON.stringify(shapes))

function save() {
  const snapshot = JSON.stringify(shapes)
  const history = boardCore.record(snapshot)
  undo.disabled = !history.undo
  redo.disabled = !history.redo
  saveSnapshot(snapshot)
}

function restoreRevision(direction) {
  menu.hidden = true
  shapes = JSON.parse(boardCore.step(direction))
  selected = []
  if (!shapes.length) centerOrigin()
  activateMode('move')
  save()
}

undo.onclick = () => restoreRevision(-1)
redo.onclick = () => restoreRevision(1)
selectAll.onclick = () => {
  menu.hidden = true
  selected = shapes.filter(shape => shape.type !== 'link')
  activateMode('move')
}

function position(element, x, y) {
  element.style.left = x + 'px'
  element.style.top = y + 'px'
}

function centerOrigin() {
  view.x = innerWidth / 2
  view.y = innerHeight / 2
  updateView()
}

function updateView() {
  updateCoordinates()
  positionLinkTools()
  scene.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`
  document.body.style.backgroundPosition = `${view.x}px ${view.y}px`
  const spacing = 20 * view.scale
  document.body.style.backgroundSize = `${spacing}px ${spacing}px`
  zoom.querySelector('span').textContent = Math.round(view.scale * 100) + '%'
  zoomOut.disabled = view.scale <= 0.2
  zoomIn.disabled = view.scale >= 4
}

const focusDuration = 300
let focusFrame

function animateFocus(target) {
  cancelAnimationFrame(focusFrame)
  const start = {...view}
  const started = performance.now()
  function frame(now) {
    const progress = Math.max(0, (now - started) / focusDuration)
    if (progress >= 1) {
      Object.assign(view, target)
    } else {
      const eased = progress * progress * (3 - 2 * progress)
      view.x = start.x + (target.x - start.x) * eased
      view.y = start.y + (target.y - start.y) * eased
      view.scale = start.scale + (target.scale - start.scale) * eased
      focusFrame = requestAnimationFrame(frame)
    }
    updateView()
  }
  focusFrame = requestAnimationFrame(frame)
}

function scaleAt(scale, x, y, animate = false) {
  const ratio = scale / view.scale
  const target = {
    x: x - (x - view.x) * ratio,
    y: y - (y - view.y) * ratio,
    scale
  }
  if (animate) return animateFocus(target)
  cancelAnimationFrame(focusFrame)
  Object.assign(view, target)
  updateView()
}

function focusContent(selectionOnly) {
  if (drag || adjustment) return
  menu.hidden = true
  const targets = scene.querySelectorAll(selectionOnly ? '.shape.selected, .connector.selected' : '.shape, .connector')
  if (!targets.length) return
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity
  for (const target of targets) {
    const element = target.classList.contains('connector') ? target.lastElementChild : target
    const rect = element.getBoundingClientRect()
    left = Math.min(left, rect.left)
    top = Math.min(top, rect.top)
    right = Math.max(right, rect.right)
    bottom = Math.max(bottom, rect.bottom)
  }
  const fit = Math.min(innerWidth * 0.8 / (right - left), innerHeight * 0.8 / (bottom - top))
  const scale = Math.max(0.2, Math.min(4, view.scale * fit))
  animateFocus({
    x: innerWidth / 2 - ((left + right) / 2 - view.x) * scale / view.scale,
    y: innerHeight / 2 - ((top + bottom) / 2 - view.y) * scale / view.scale,
    scale
  })
}

focusAll.onclick = () => focusContent(false)
focusSelection.onclick = () => focusContent(true)
goToCursor.onclick = () => {
  const point = menu.hidden ? cursor : menuPoint
  menu.hidden = true
  animateFocus({
    x: view.x + innerWidth / 2 - point.x,
    y: view.y + innerHeight / 2 - point.y,
    scale: view.scale
  })
}

function stepZoom(direction, x = innerWidth / 2, y = innerHeight / 2) {
  const percent = Math.round(view.scale * 100) + direction * 10
  scaleAt(Math.max(20, Math.min(400, percent)) / 100, x, y)
}

board.addEventListener('wheel', event => {
  if (!event.ctrlKey) return
  event.preventDefault()
  if (drag || !event.deltaY) return
  menu.hidden = true
  stepZoom(-Math.sign(event.deltaY), event.clientX, event.clientY)
}, { passive: false })
zoomOut.onclick = () => stepZoom(-1)
zoomIn.onclick = () => stepZoom(1)
zoom.onclick = () => scaleAt(1, innerWidth / 2, innerHeight / 2, true)

const modes = document.querySelectorAll('nav [aria-pressed]')
function showMode(id) {
  for (const mode of modes) mode.setAttribute('aria-pressed', mode.id === id)
}

function closeVariants() {
  for (const options of variantMenus) options.hidden = true
  linkButton.ariaExpanded = squareButton.ariaExpanded = 'false'
}

for (const button of [squareButton, linkButton]) {
  const options = document.querySelector('#' + button.id + 'Variants')
  button.oncontextmenu = event => {
    event.preventDefault()
    closeVariants()
    menu.hidden = true
    options.hidden = false
    button.ariaExpanded = 'true'
    const rect = button.getBoundingClientRect()
    position(options, Math.min(rect.left, innerWidth - options.offsetWidth), rect.bottom)
  }
  for (const option of options.querySelectorAll('button')) {
    option.onclick = () => {
      setVariant(button, option)
      button.click()
    }
  }
}

function setVariant(button, option) {
  button.dataset.variant = option.dataset.variant
  for (const item of option.parentElement.children) item.ariaPressed = String(item === option)
  const shortcut = button === squareButton ? 'square (2)' : 'link (3)'
  button.title = option.textContent.trim() + ' ' + shortcut
}

function activateMode(id) {
  closeVariants()
  preview?.remove()
  preview = null
  board.classList.toggle('pan', id === 'pan')
  board.classList.toggle('linking', id === 'link')
  pendingPoint = null
  if (id === 'link') selected = []
  board.classList.toggle('select', id === 'select')
  showMode(id)
  render()
}

for (const button of modes) button.onclick = () => activateMode(button.id)

function cornerRadius(shape) {
  return shape.type === 'circle' ? 0.5 : (shape.roundness ?? 0) / 200
}

// Offset from the nearest point on the square inside the rounded corners.
function cornerOffset(shape, x, y) {
  const inset = 0.5 - cornerRadius(shape)
  const offset = value => value - Math.max(-inset, Math.min(inset, value))
  return { x: offset(x - 0.5), y: offset(y - 0.5) }
}

function borderPoint(shape, x, y) {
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

function pointAt(event, fallback) {
  const x = (event.clientX - view.x) / view.scale
  const y = (event.clientY - view.y) / view.scale
  for (const shape of shapes.slice().reverse()) {
    if (shape.type === 'link') continue
    const u = (x - shape.x) / shape.size
    const v = (y - shape.y) / shape.size
    if (u < 0 || u > 1 || v < 0 || v > 1) continue
    const offset = cornerOffset(shape, u, v)
    if (Math.hypot(offset.x, offset.y) > cornerRadius(shape)) continue
    shape.id ||= nextId++
    return { id: shape.id, x: u, y: v }
  }
  if (fallback) {
    const shape = shapes.find(item => item.id === fallback)
    return { id: fallback, x: (x - shape.x) / shape.size, y: (y - shape.y) / shape.size }
  }
  return null
}

function resolvePoint(point) {
  if (!point.id) return point
  const shape = shapes.find(item => item.id === point.id)
  const edge = borderPoint(shape, point.x, point.y)
  return { x: shape.x + edge.x * shape.size, y: shape.y + edge.y * shape.size }
}

function faceEachOther(from, to, reconnect = false) {
  for (const [anchor, other] of [[from, to], [to, from]]) {
    if (!anchor.id || (!other.id && !reconnect)) continue
    if (!reconnect && Math.hypot(anchor.x - 0.5, anchor.y - 0.5) > 0.05) continue
    const shape = shapes.find(item => item.id === anchor.id)
    const target = other.id ? shapes.find(item => item.id === other.id) : other
    const radius = (target.size || 0) / 2
    const x = (target.x + radius - shape.x) / shape.size
    const y = (target.y + radius - shape.y) / shape.size
    Object.assign(anchor, borderPoint(shape, x, y))
  }
}

function nearestBorders(from, to) {
  if (!from.id || !to.id || from.id === to.id) return
  const first = shapes.find(shape => shape.id === from.id)
  const second = shapes.find(shape => shape.id === to.id)
  const center = shape => ({ x: shape.x + shape.size / 2, y: shape.y + shape.size / 2 })
  const closest = (shape, target) => {
    const x = (target.x - shape.x) / shape.size
    const y = (target.y - shape.y) / shape.size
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

  if (first.type === 'square' && second.type === 'square') {
    // Use the middle of the shared span when parallel edges face each other.
    const target = {}
    for (const axis of ['x', 'y']) {
      const low = Math.max(first[axis], second[axis])
      const high = Math.min(first[axis] + first.size, second[axis] + second.size)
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
  const b = closest(second, first.type === 'circle' ? center(first) : resolvePoint(a))
  const start = second.type === 'circle' ? a : closest(first, resolvePoint(b))
  Object.assign(from, start)
  Object.assign(to, b)
}

function connect(event) {
  const point = pointAt(event)
  if (!point) return
  if (!pendingPoint) {
    pendingPoint = point
    render()
    return
  }
  nearestBorders(pendingPoint, point)
  const first = resolvePoint(pendingPoint)
  const second = resolvePoint(point)
  if (Math.hypot(first.x - second.x, first.y - second.y) < 1 / view.scale) return
  const link = { type: 'link', variant: linkButton.dataset.variant, from: pendingPoint, to: point, relativeControls: true }
  randomizeLink(link)
  shapes.push(link)
  selected = [link]
  activateMode('move')
  save()
}

function renderLinks() {
  for (const link of shapes) {
    if (link.type !== 'link') continue
    const from = resolvePoint(link.from)
    const to = resolvePoint(link.to)
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    line.classList.add('connector')
    line.classList.toggle('selected', selected.includes(link))
    line.setAttribute('width', 1)
    line.setAttribute('height', 1)
    const path = document.createElementNS(line.namespaceURI, 'path')
    path.setAttribute('fill', 'none')
    const pathStart = `M${from.x} ${from.y}`
    const end = `${to.x} ${to.y}`
    if (link.variant === 'simple') {
      path.setAttribute('d', `${pathStart} L${end}`)
    } else {
      const [a, b] = controls(link, from, to)
      path.setAttribute('d', `${pathStart} C${a.x} ${a.y} ${b.x} ${b.y} ${end}`)
    }
    const hit = path.cloneNode()
    hit.setAttribute('stroke', 'transparent')
    hit.setAttribute('stroke-width', 14 / view.scale)
    line.append(hit, path)
    line.onpointerdown = event => start(event, link, false)
    line.oncontextmenu = event => openMenu(event, link)
    scene.append(line)
  }
}

// Express each handle along and perpendicular to the line from its anchor.
function relativeControl(anchor, other, point) {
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

function controls(link, from, to) {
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

function positionLinkTools() {
  const [link] = selected
  linkTools.hidden = selected.length !== 1 || link.type !== 'link'
  if (linkTools.hidden) return

  const from = resolvePoint(link.from)
  const to = resolvePoint(link.to)
  resetCurve.hidden = link.variant !== 'simple'
  randomCurve.hidden = link.variant === 'simple'
  if (link.variant === 'simple') {
    position(linkTools, view.x + (from.x + to.x) * view.scale / 2,
      view.y + (from.y + to.y) * view.scale / 2)
    return
  }
  const [a, b] = controls(link, from, to)
  // The cubic Bézier midpoint has weights 1, 3, 3, 1.
  const x = (from.x + 3 * a.x + 3 * b.x + to.x) / 8
  const y = (from.y + 3 * a.y + 3 * b.y + to.y) / 8
  position(linkTools, view.x + x * view.scale, view.y + y * view.scale)
}

const maxNormalAngle = Math.PI / 3

function angleFromNormal(endpoint, anchor, target) {
  if (!endpoint.id) return 0
  const shape = shapes.find(item => item.id === endpoint.id)
  let nx = anchor.x - shape.x - shape.size / 2
  let ny = anchor.y - shape.y - shape.size / 2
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
    const corner = Math.abs(Math.abs(nx) - Math.abs(ny)) < 1e-8 * shape.size
    const horizontal = corner ? dx * nx >= dy * ny : Math.abs(nx) > Math.abs(ny)
    forward = horizontal ? dx * nx : dy * ny
    sideways = horizontal ? -dy * nx : dx * ny
  }
  return Math.atan2(-sideways, forward)
}

// Keep all four points on the outward side of the supporting line.
function bendLimit(endpoint, anchor, other, near, far, side) {
  if (!endpoint.id) return Infinity
  const angle = side * angleFromNormal(endpoint, anchor, other)
  // 60° from the normal leaves at least 30° from the surface.
  const room = maxNormalAngle - angle
  if (room <= 0 || angle < -maxNormalAngle) return 0
  const tangentLimit = room >= Math.PI / 2 ? Infinity : near.x * Math.tan(room)
  const farLimit = angle < 0 ? (1 - far.x) / Math.tan(-angle) : Infinity
  return Math.min(tangentLimit, farLimit)
}

function randomBend() {
  const control = () => ({ x: 0.2 + Math.random() * 0.25, y: 0.12 + Math.random() * 0.28 })
  return { start: control(), end: control(), side: Math.random() < 0.5 ? -1 : 1 }
}

function applyBend(link, bend) {
  const { start, end, side } = bend
  const from = resolvePoint(link.from)
  const to = resolvePoint(link.to)
  // Reversing the local axes at the far end puts the handles on opposite sides.
  for (const sign of [side, -side]) {
    const limit = Math.min(
      bendLimit(link.from, from, to, start, end, sign),
      bendLimit(link.to, to, from, end, start, sign)
    )
    if (limit < 0.05) continue
    link.startControl = { x: start.x, y: sign * Math.min(start.y, limit) }
    link.endControl = { x: end.x, y: sign * Math.min(end.y, limit) }
    return true
  }
  return false
}

function randomizeLink(link) {
  if (link.variant === 'simple') return
  if (!applyBend(link, randomBend()) && !link.startControl) {
    link.startControl = { x: 1 / 3, y: 0 }
    link.endControl = { x: 1 / 3, y: 0 }
  }
}

function movedLinks() {
  const ids = new Set(selected.map(shape => shape.id).filter(Boolean))
  return shapes.filter(link => link.type === 'link' && (ids.has(link.from.id) || ids.has(link.to.id)))
}

function updateMovedLinks() {
  for (const link of movedLinks()) faceEachOther(link.from, link.to, true)
}

linkTools.onpointerdown = event => event.stopPropagation()
linkTools.onclick = () => {
  if (drag || preview || linkTools.hidden) return
  const [link] = selected
  nearestBorders(link.from, link.to)
  randomizeLink(link)
  render()
  save()
}

function endpoint(point, key, link) {
  const handle = document.createElement('div')
  handle.className = 'endpoint'
  handle.title = key === 'from' ? 'Start point' : 'End point'
  if (key.endsWith('Control')) {
    handle.classList.add('control')
    handle.title = key === 'startControl' ? 'Start direction' : 'End direction'
    const anchor = resolvePoint(link[key === 'startControl' ? 'from' : 'to'])
    const guide = document.createElement('div')
    guide.className = 'guide'
    position(guide, anchor.x, anchor.y)
    guide.style.width = Math.hypot(point.x - anchor.x, point.y - anchor.y) + 'px'
    guide.style.transform = `rotate(${Math.atan2(point.y - anchor.y, point.x - anchor.x)}rad)`
    scene.append(guide)
  }
  const { x, y } = resolvePoint(point)
  position(handle, x, y)
  if (link) {
    handle.onpointerdown = event => {
      if (event.button !== 0 || drag) return
      event.stopPropagation()
      event.preventDefault()
      drag = { id: event.pointerId, link, key, x: event.clientX, y: event.clientY }
      board.setPointerCapture(event.pointerId)
    }
    handle.oncontextmenu = event => openMenu(event, link)
  } else {
    handle.style.pointerEvents = 'none'
  }
  scene.append(handle)
}

function selectionBounds() {
  return boardCore.bounds(selected)
}

const inspector = document.querySelector('aside')
const figureName = document.querySelector('#figureName')

const properties = document.querySelector('#properties')
const inputs = Object.fromEntries([...properties.querySelectorAll('input, textarea')].map(input => [input.name, input]))

function fontSize(shape, field = 'title') {
  return shape[field + 'FontSize'] ?? shape.fontSize ?? Math.min(16, shape.size / 6)
}

function commitInspector() {
  if (properties.contains(document.activeElement)) document.activeElement.blur()
}

function rounded(value) {
  return Number(value.toFixed(2))
}

function showInput(input, value) {
  input.placeholder = value === undefined ? 'Mixed' : ''
  input.value = typeof value === 'number' ? rounded(value) : value ?? ''
}

function renderInspector() {
  inspector.hidden = !selected.length
  if (!selected.length) return
  const [first] = selected
  const group = selected.length > 1
  const link = first.type === 'link'
  properties.hidden = link
  if (link) {
    figureName.textContent = 'Link'
    return
  }
  const figures = selected.filter(shape => shape.type !== 'link')
  const type = selected.every(shape => shape.type === first.type) ? first.type : 'mixed'
  figureName.textContent = type[0].toUpperCase() + type.slice(1)
  const bounds = selectionBounds()
  document.querySelector('#singleSize').hidden = group
  document.querySelector('#groupSize').hidden = !group
  showInput(inputs.x, bounds.left + (group ? bounds.width / 2 : 0))
  showInput(inputs.y, -(bounds.top + (group ? bounds.height / 2 : 0)))
  showInput(inputs.size, first.size)
  inputs.width.min = rounded(bounds.width * 24 / bounds.smallest)
  inputs.height.min = rounded(bounds.height * 24 / bounds.smallest)
  showInput(inputs.width, bounds.width)
  showInput(inputs.height, bounds.height)
  const title = first.title || ''
  showInput(inputs.title, figures.every(shape => (shape.title || '') === title) ? title : undefined)
  inputs.description.closest('.textFields').hidden = !figures.every(shape => shape.variant === 'note')
  const description = first.description || ''
  showInput(inputs.description, figures.every(shape => (shape.description || '') === description) ? description : undefined)
  for (const field of ['title', 'description']) {
    const font = fontSize(first, field)
    showInput(inputs[field + 'FontSize'], figures.every(shape => fontSize(shape, field) === font) ? font : undefined)
  }
  inputs.roundness.parentElement.hidden = type !== 'square'
  const roundness = first.roundness ?? 0
  showInput(inputs.roundness, figures.every(shape => (shape.roundness ?? 0) === roundness) ? roundness : undefined)
}

function resizeSelection(bounds, positions, scale) {
  boardCore.resize(bounds, positions, selected, scale)
}

function applyProperty(input) {
  const name = input.name
  const value = input.valueAsNumber
  const figures = selected.filter(shape => shape.type !== 'link')
  if (name === 'title' || name === 'description') {
    for (const shape of figures) shape[name] = input.value.trim()
  } else if (!Number.isFinite(value) || !input.validity.valid) {
    renderInspector()
    return
  } else if (name.endsWith('FontSize') || name === 'roundness') {
    for (const shape of figures) shape[name] = value
  } else {
    const bounds = selectionBounds()
    if (name === 'x' || name === 'y') {
      const start = name === 'x' ? bounds.left : bounds.top
      const extent = name === 'x' ? bounds.width : bounds.height
      const target = name === 'y' ? -value : value
      const offset = target - start - (figures.length > 1 ? extent / 2 : 0)
      for (const shape of figures) shape[name] += offset
      updateMovedLinks()
    } else {
      const extent = name === 'height' ? bounds.height : bounds.width
      resizeSelection(bounds, selected, value / extent)
    }
  }
  render()
}

properties.onchange = event => {
  applyProperty(event.target)
  save()
}

let adjustment
properties.onpointerdown = event => {
  const input = event.target
  if (input.type !== 'number' || event.button !== 0 || adjustment) return
  event.preventDefault()
  document.activeElement.blur()
  input.setPointerCapture(event.pointerId)
  const bounds = selectionBounds()
  const extent = input === inputs.height ? bounds.height :
    input === inputs.width || input === inputs.size ? bounds.width : null
  const field = input === inputs.descriptionFontSize ? 'description' : 'title'
  const initial = input === inputs.roundness ? selected[0].roundness ?? 0 : fontSize(selected[0], field)
  adjustment = {
    input, id: event.pointerId, x: event.clientX, y: event.clientY,
    bounds, extent, distance: 0,
    value: extent ?? (input.value === '' ? initial : input.valueAsNumber),
    minimum: extent ? extent * 24 / bounds.smallest : input.min === '' ? -Infinity : Number(input.min),
    originals: selected.map(shape => ({ ...shape })),
    links: ['x', 'y'].includes(input.name) ? movedLinks().map(link => ({
      link, from: { ...link.from }, to: { ...link.to }
    })) : [],
    moved: false
  }
}

function updateAdjustment(event) {
  let delta = event.clientX - adjustment.x
  // Continue vertically when the pointer reaches either horizontal edge.
  if (!delta && (event.clientX <= 1 || event.clientX >= innerWidth - 2)) {
    delta = adjustment.y - event.clientY
  }
  if (!adjustment.moved) {
    if (Math.abs(delta) < 3) return
    adjustment.moved = true
    document.body.classList.add('adjusting')
  }
  if (!delta) return
  adjustment.x = event.clientX
  adjustment.y = event.clientY
  const { input, originals, bounds, extent } = adjustment
  const step = event.ctrlKey ? 0.01 : event.shiftKey ? 0.1 : 1
  adjustment.distance += delta * step
  const maximum = input.max === '' ? Infinity : Number(input.max)
  const value = Math.min(maximum, Math.max(adjustment.minimum, adjustment.value + adjustment.distance))
  if (extent) {
    resizeSelection(bounds, originals, value / extent)
    render()
    return
  }
  selected.forEach((shape, index) => Object.assign(shape, originals[index]))
  input.value = rounded(value)
  applyProperty(input)
}

properties.onpointermove = event => {
  if (adjustment?.id === event.pointerId && event.buttons === 1) updateAdjustment(event)
}

document.addEventListener('mouseup', event => {
  if (adjustment && event.button === 0) {
    updateAdjustment(event)
    finishAdjustment(false)
  }
})

function finishAdjustment(cancel) {
  const { input, id, originals, links, moved } = adjustment
  adjustment = null
  document.body.classList.remove('adjusting')
  if (input.hasPointerCapture(id)) input.releasePointerCapture(id)
  if (cancel && moved) {
    selected.forEach((shape, index) => {
      if (!Object.hasOwn(originals[index], input.name)) delete shape[input.name]
      Object.assign(shape, originals[index])
    })
    for (const { link, from, to } of links) Object.assign(link, { from, to })
    render()
  } else if (moved) {
    save()
  } else if (!cancel) {
    input.focus()
    input.select()
  }
}

properties.onpointerup = event => {
  if (adjustment?.id !== event.pointerId) return
  updateAdjustment(event)
  finishAdjustment(false)
}
properties.onlostpointercapture = event => {
  if (adjustment?.id === event.pointerId) finishAdjustment(true)
}

properties.onkeydown = event => {
  event.stopPropagation()
  if (event.isComposing) return
  if (event.target === inputs.description && event.key === 'Enter' && !event.ctrlKey && !event.metaKey) return
  if (event.key === 'Escape') renderInspector()
  if (event.key === 'Enter' || event.key === 'Escape') event.target.blur()
}

function render() {
  focusAll.disabled = !shapes.length
  focusSelection.disabled = !selected.length
  copy.disabled = !selected.some(item => item.type !== 'link')
  remove.disabled = !selected.length
  renderInspector()
  scene.replaceChildren()
  renderLinks()
  const linkedIds = new Set()
  for (const link of selected) {
    if (link.type !== 'link') continue
    if (link.from.id) linkedIds.add(link.from.id)
    if (link.to.id) linkedIds.add(link.to.id)
  }
  for (const shape of shapes) {
    if (shape.type === 'link') continue
    const element = document.createElement('div')
    element.className = 'shape ' + shape.type
    element.style.width = element.style.height = shape.size + 'px'
    if (shape.roundness) element.style.borderRadius = shape.roundness / 2 + '%'
    if (shape.variant === 'note') {
      element.classList.add('note')
      for (const field of ['title', 'description']) {
        const label = document.createElement('span')
        label.style.fontSize = fontSize(shape, field) + 'px'
        label.textContent = shape[field] || ''
        element.append(label)
      }
      element.title = [shape.title, shape.description].filter(Boolean).join('\n')
    } else if (shape.title) {
      const label = document.createElement('span')
      label.textContent = element.title = shape.title
      label.style.fontSize = fontSize(shape) + 'px'
      element.append(label)
    }
    position(element, shape.x, shape.y)
    element.onpointerdown = event => start(event, shape, false)
    element.oncontextmenu = event => openMenu(event, shape)
    scene.append(element)
    if (selected.includes(shape)) element.classList.add('selected')
    else if (linkedIds.has(shape.id)) element.classList.add('linked')
  }
  if (selected.length && selected[0].type !== 'link' && document.querySelector('#move').ariaPressed === 'true') {
    const bounds = selectionBounds()
    const { left, top, width, height } = bounds
    if (selected.length > 1) {
      const outline = document.createElement('div')
      outline.className = 'groupBounds'
      position(outline, left, top)
      outline.style.width = width + 'px'
      outline.style.height = height + 'px'
      scene.append(outline)
    }
    const handle = document.createElement('div')
    handle.className = 'handle'
    position(handle, left + width, top + height)
    handle.onpointerdown = event => start(event, selected[0], bounds)
    handle.oncontextmenu = event => openMenu(event, selected[0])
    scene.append(handle)
  }
  if (pendingPoint) endpoint(pendingPoint, 'from')
  positionLinkTools()
  if (!linkTools.hidden && document.querySelector('#move').ariaPressed === 'true') {
    const [link] = selected
    if (link.variant !== 'simple') {
      const [a, b] = controls(link, resolvePoint(link.from), resolvePoint(link.to))
      endpoint(a, 'startControl', link)
      endpoint(b, 'endControl', link)
    }
    endpoint(link.from, 'from', link)
    endpoint(link.to, 'to', link)
  }
}

function updateCoordinates() {
  const x = Math.round((cursor.x - view.x) / view.scale)
  const y = Math.round((view.y - cursor.y) / view.scale)
  coordinates.textContent = `X ${x}  Y ${y}`
}

function movePreview(event) {
  cursor = { x: event.clientX, y: event.clientY }
  updateCoordinates()
  if (preview) position(preview, cursor.x, cursor.y)
}

document.addEventListener('pointermove', movePreview)
document.addEventListener('pointerdown', event => {
  movePreview(event)
  placingWithRightButton = false
}, true)

for (const type of ['circle', 'square']) {
  document.querySelector('#' + type).onclick = () => {
    if (drag) return
    document.querySelector('#titleInput')?.blur()
    activateMode('move')
    preview = document.createElement('div')
    preview.className = 'shape preview ' + type
    if (type === 'square' && squareButton.dataset.variant === 'note') preview.classList.add('note')
    const size = Math.max(24, Math.min(120, board.clientWidth - 20, board.clientHeight - 80))
    preview.style.width = preview.style.height = size + 'px'
    position(preview, cursor.x, cursor.y)
    board.append(preview)
  }
}

board.addEventListener('pointerdown', event => {
  if (!preview || ![0, 2].includes(event.button)) return
  event.preventDefault()
  event.stopPropagation()
  placingWithRightButton = event.button === 2
  const size = preview.offsetWidth / view.scale
  const type = preview.classList.contains('circle') ? 'circle' : 'square'
  const x = (event.clientX - view.x) / view.scale - size / 2
  const y = (event.clientY - view.y) / view.scale - size / 2
  selected = [{ type, size, x, y }]
  if (preview.classList.contains('note')) selected[0].variant = 'note'
  shapes.push(...selected)
  lastClick = null
  activateMode('move')
  save()
}, true)

board.addEventListener('contextmenu', event => {
  if (!placingWithRightButton) return
  event.preventDefault()
  event.stopPropagation()
  placingWithRightButton = false
}, true)

function openMenu(event, shape) {
  event.preventDefault()
  event.stopPropagation()
  if (drag) return
  document.querySelector('#titleInput')?.blur()
  pendingPoint = null
  if (!selected.includes(shape)) selected = shape ? [shape] : []
  render()
  menuPoint = { x: event.clientX, y: event.clientY }
  paste.disabled = !clipboard
  menu.hidden = false
  position(menu, Math.min(menuPoint.x, innerWidth - menu.offsetWidth),
    Math.min(menuPoint.y, innerHeight - menu.offsetHeight))
}

board.oncontextmenu = event => openMenu(event, null)
document.addEventListener('pointerdown', event => {
  if (!properties.contains(event.target)) commitInspector()
  if (!event.target.closest('menu[id$=Variants]')) closeVariants()
  if (!menu.contains(event.target)) menu.hidden = true
}, true)
window.addEventListener('blur', () => {
  closeVariants()
  menu.hidden = true
})

function editText(event) {
  menu.hidden = true
  const [shape] = selected
  const note = shape.variant === 'note'
  const top = view.y + shape.y * view.scale
  const description = note && event.clientY > top + shape.size * view.scale * 0.3
  const field = description ? 'description' : 'title'
  const input = document.createElement(description ? 'textarea' : 'input')
  input.id = 'titleInput'
  input.setAttribute('aria-label', 'Shape ' + field)
  input.value = shape[field] || ''
  input.style.width = Math.max(100 / view.scale, shape.size * 0.85) + 'px'
  input.style.fontSize = fontSize(shape, field) + 'px'
  const center = note ? (description ? 0.65 : 0.15) : 0.5
  if (description) input.style.height = Math.max(50 / view.scale, shape.size * 0.6) + 'px'
  position(input, shape.x + shape.size / 2, shape.y + shape.size * center)
  input.onpointerdown = event => event.stopPropagation()
  input.oncontextmenu = event => event.stopPropagation()
  input.onkeydown = event => {
    event.stopPropagation()
    if (event.isComposing) return
    if (description && event.key === 'Enter' && !event.ctrlKey && !event.metaKey) return
    if (event.key === 'Escape') input.value = shape[field] || ''
    if (event.key === 'Enter' || event.key === 'Escape') input.blur()
  }
  input.onblur = () => {
    shape[field] = input.value.trim()
    render()
    save()
  }
  scene.append(input)
  input.focus()
  input.select()
}

copy.onclick = () => {
  const figures = selected.filter(shape => shape.type !== 'link')
  if (!figures.length) return
  const ids = new Set(figures.map(shape => shape.id))
  const links = shapes.filter(shape => shape.type === 'link' && ids.has(shape.from.id) && ids.has(shape.to.id))
  clipboard = [...figures, ...links].map(shape => ({ ...shape }))
  paste.disabled = false
  menu.hidden = true
}
paste.onclick = () => {
  const first = clipboard[0]
  const dx = menu.hidden ? 24 / view.scale :
    (menuPoint.x - view.x) / view.scale - first.size / 2 - first.x
  const dy = menu.hidden ? 24 / view.scale :
    (menuPoint.y - view.y) / view.scale - first.size / 2 - first.y
  const ids = new Map()
  const pasted = clipboard.map(shape => {
    if (shape.type === 'link') {
      return {
        ...shape,
        from: { ...shape.from, id: ids.get(shape.from.id) },
        to: { ...shape.to, id: ids.get(shape.to.id) }
      }
    }
    const id = nextId++
    ids.set(shape.id, id)
    return { ...shape, id, x: shape.x + dx, y: shape.y + dy }
  })
  shapes.push(...pasted)
  selected = pasted.filter(shape => shape.type !== 'link')
  copy.click()
  render()
  save()
}
remove.onclick = () => {
  menu.hidden = true
  pendingPoint = null
  const ids = new Set(selected.map(shape => shape.id).filter(Boolean))
  shapes = shapes.filter(shape => !selected.includes(shape) &&
    (shape.type !== 'link' || !ids.has(shape.from.id) && !ids.has(shape.to.id)))
  selected = []
  if (!shapes.length) centerOrigin()
  render()
  save()
}

function moveEndpoint(point, dx, dy) {
  const anchor = resolvePoint(point)
  const x = anchor.x + dx
  const y = anchor.y + dy
  if (!point.id) return { x, y }
  const shape = shapes.find(item => item.id === point.id)
  const u = (x - shape.x) / shape.size
  const v = (y - shape.y) / shape.size
  if (u === 0.5 && v === 0.5) return point
  return borderPoint(shape, u, v)
}

function start(event, shape, resize) {
  event.stopPropagation()
  if (drag || ![0, 1].includes(event.button)) return
  cancelAnimationFrame(focusFrame)
  document.querySelector('#titleInput')?.blur()
  event.preventDefault()
  if (viewer) shape = null
  const pan = event.button === 1 || board.classList.contains('pan')
  if (!pan && board.classList.contains('linking')) {
    connect(event)
    return
  }
  if (event.button === 0 && event.ctrlKey && !resize) {
    lastClick = null
    if (!shape) return
    if (selected.includes(shape)) {
      selected = selected.filter(item => item !== shape)
    } else if (shape.type === 'link') {
      if (selected.length) return
      selected = [shape]
    } else if (selected[0]?.type === 'link') {
      selected = [shape]
    } else {
      selected.push(shape)
    }
    render()
    return
  }
  if (pan || resize || !shape) lastClick = null
  const selecting = !pan && board.classList.contains('select')
  if (!pan && (selecting || !selected.includes(shape))) selected = shape ? [shape] : []
  board.classList.toggle('panning', pan)
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY,
    initial: pan ? {...view} : {...shape}, positions: selected.map(item => ({...item})),
    initialShape: shape, selecting, resize, pan }
  if (event.button === 1) {
    drag.previousTool = document.querySelector('nav [aria-pressed="true"]').id
    showMode('pan')
  }
  if (!viewer && event.pointerType === 'mouse' && event.button === 0 && !selecting && !resize) {
    drag.hold = setTimeout(() => {
      drag.previousMode = pan ? 'pan' : 'move'
      drag.pan = false
      drag.selecting = true
      lastClick = null
      board.classList.remove('panning')
      selected = shape ? [shape] : []
      activateMode('select')
    }, 350)
  }
  board.setPointerCapture(event.pointerId)
  render()
}

board.onpointerdown = event => start(event, null, false)
board.onauxclick = event => {
  if (event.button === 1) event.preventDefault()
}
board.onpointermove = event => {
  if (drag?.id !== event.pointerId) return
  const dx = event.clientX - drag.x
  const dy = event.clientY - drag.y
  if (drag.link) {
    if (dx || dy) {
      if (drag.key.endsWith('Control')) {
        const start = drag.key === 'startControl'
        const anchor = resolvePoint(drag.link[start ? 'from' : 'to'])
        const other = resolvePoint(drag.link[start ? 'to' : 'from'])
        drag.link[drag.key] = relativeControl(anchor, other, {
          x: (event.clientX - view.x) / view.scale,
          y: (event.clientY - view.y) / view.scale
        })
        render()
        return
      }
      const point = pointAt(event, drag.link[drag.key].id)
      if (!point) return
      const other = resolvePoint(drag.link[drag.key === 'from' ? 'to' : 'from'])
      const target = resolvePoint(point)
      if (Math.hypot(target.x - other.x, target.y - other.y) < 1 / view.scale) return
      if (point.id) {
        const shape = shapes.find(item => item.id === point.id)
        drag.link[drag.key] = borderPoint(shape, point.x, point.y)
      } else {
        drag.link[drag.key] = point
      }
      render()
    }
    return
  }
  if (drag.hold && !drag.selecting) {
    if (Math.hypot(dx, dy) <= 4) return
    clearTimeout(drag.hold)
    drag.hold = null
  }
  const { x, y } = drag.initial
  if (drag.pan) {
    view.x = x + dx
    view.y = y + dy
    updateView()
    return
  }
  if (drag.selecting) {
    if (!drag.box && Math.hypot(dx, dy) <= 4) return
    const left = Math.min(drag.x, event.clientX)
    const top = Math.min(drag.y, event.clientY)
    const right = left + Math.abs(dx)
    const bottom = top + Math.abs(dy)
    selected = shapes.filter(shape => {
      if (shape.type === 'link') return false
      const x = view.x + shape.x * view.scale
      const y = view.y + shape.y * view.scale
      const size = shape.size * view.scale
      return x <= right && x + size >= left && y <= bottom && y + size >= top
    })
    render()
    drag.box ||= document.createElement('div')
    drag.box.className = 'marquee'
    position(drag.box, left, top)
    drag.box.style.width = Math.abs(dx) + 'px'
    drag.box.style.height = Math.abs(dy) + 'px'
    board.append(drag.box)
    return
  }
  if (!drag.initialShape) return
  if (drag.resize) {
    const { width, height } = drag.resize
    const scale = 1 + 2 * (dx + dy) / ((width + height) * view.scale)
    resizeSelection(drag.resize, drag.positions, scale)
  } else {
    selected.forEach((shape, index) => {
      const initial = drag.positions[index]
      if (shape.type === 'link') {
        const from = moveEndpoint(initial.from, dx / view.scale, dy / view.scale)
        const to = moveEndpoint(initial.to, dx / view.scale, dy / view.scale)
        const a = resolvePoint(from)
        const b = resolvePoint(to)
        if (Math.hypot(a.x - b.x, a.y - b.y) < 1 / view.scale) return
        if (!drag.bend && Math.hypot(dx, dy) <= 4) return
        if (shape.variant === 'simple') {
          Object.assign(shape, { from, to })
          return
        }
        // Keep one random sample throughout the drag, including pointer release.
        drag.bend ||= randomBend()
        const moved = { from, to }
        if (applyBend(moved, drag.bend)) Object.assign(shape, moved)
        return
      }
      shape.x = initial.x + dx / view.scale
      shape.y = initial.y + dy / view.scale
    })
    if (drag.initialShape.type !== 'link') updateMovedLinks()
  }
  render()
}
board.onpointerup = event => {
  if (drag?.id !== event.pointerId || drag.pan || drag.resize) return
  const distance = Math.hypot(event.clientX - drag.x, event.clientY - drag.y)
  if (drag.link) {
    board.onpointermove(event)
    return
  }
  if (drag.selecting || (drag.initialShape?.type === 'link' && !drag.hold)) board.onpointermove(event)
  if (drag.initialShape?.type === 'link' || drag.previousMode || drag.box || distance > 4 || !selected.length) {
    lastClick = null
    return
  }
  selected = [drag.initialShape]
  render()
  // Pointer capture and rendering replace the original click target.
  if (lastClick?.shape === selected[0] && event.timeStamp - lastClick.time < 500) {
    lastClick = null
    editText(event)
  } else {
    lastClick = { shape: selected[0], time: event.timeStamp }
  }
}
board.onlostpointercapture = event => {
  if (drag?.id === event.pointerId) {
    clearTimeout(drag.hold)
    drag.box?.remove()
    if (drag.previousTool) showMode(drag.previousTool)
    if (drag.previousMode) activateMode(drag.previousMode)
    if (!drag.pan && !drag.selecting) save()
    board.classList.remove('panning')
    if (drag.previousTool) render()
    drag = null
  }
}
const toolShortcuts = {
  Digit1: 'circle', Digit2: 'square', Digit3: 'link',
  Numpad1: 'circle', Numpad2: 'square', Numpad3: 'link',
  KeyQ: 'select', KeyW: 'move', KeyE: 'pan'
}
document.addEventListener('keydown', event => {
  if (adjustment) {
    event.stopPropagation()
    if (event.key === 'Escape') finishAdjustment(true)
    return
  }
  if (event.key === 'Tab' && !properties.contains(event.target) && linkTools.hidden) event.preventDefault()
}, true)

document.onkeydown = event => {
  if (drag || adjustment) return
  const shortcut = event.ctrlKey || event.metaKey
  const { code, key } = event
  if (shortcut && !event.altKey && code === 'KeyZ') {
    menu.hidden = true
    const action = event.shiftKey ? redo : undo
    action.click()
  }
  else if (shortcut && !event.altKey && !event.shiftKey && code === 'KeyA') selectAll.click()
  else if (!shortcut && !event.altKey && !event.shiftKey && ['KeyZ', 'KeyX', 'KeyC'].includes(code)) {
    if (event.repeat) return
    if (code === 'KeyZ') focusAll.click()
    else if (code === 'KeyX') focusSelection.click()
    else goToCursor.click()
  }
  else if (!shortcut && !event.altKey && !event.shiftKey && Object.hasOwn(toolShortcuts, code)) {
    if (code.startsWith('Numpad') && key !== code.slice(-1)) return
    menu.hidden = true
    if (!event.repeat) document.getElementById(toolShortcuts[code]).click()
  }
  else if (key === 'Escape') {
    if ([...variantMenus].some(options => !options.hidden)) {
      closeVariants()
      return
    }
    menu.hidden = true
    if (preview) activateMode('move')
    if (board.classList.contains('linking')) {
      selected = []
      activateMode('move')
    }
  }
  else if (selected.length && (key === 'Delete' || key === 'Backspace')) remove.click()
  else if (shortcut && code === 'KeyC' && selected.length) copy.click()
  else if (shortcut && code === 'KeyV' && clipboard) {
    menu.hidden = true
    paste.click()
  }
  else return
  event.preventDefault()
}


let savedTools
updateCoordinates()
try {
  savedTools = JSON.parse(sessionStorage.getItem(toolKey))
} catch {
  // Use the default tools if session storage is unavailable or invalid.
}
for (const button of [squareButton, linkButton]) {
  const variant = button === squareButton ? savedTools?.squareVariant : savedTools?.variant
  const options = document.querySelector('#' + button.id + 'Variants')
  for (const option of options.children) {
    if (option.dataset.variant === variant) setVariant(button, option)
  }
}
const viewer = drawing.role < 2
if (viewer) {
  for (const id of ['circle', 'square', 'link', 'move', 'select', 'undo', 'redo']) {
    document.getElementById(id).disabled = true
  }
  document.addEventListener('keydown', event => {
    if (!['KeyZ', 'KeyX', 'KeyC', 'KeyE'].includes(event.code) || event.ctrlKey || event.metaKey) {
      event.stopImmediatePropagation()
    }
  }, true)
  board.addEventListener('contextmenu', event => {
    event.preventDefault()
    event.stopImmediatePropagation()
  }, true)
}
const tool = viewer ? 'pan' : savedTools?.tool
if (tool === 'circle' || tool === 'square') {
  document.getElementById(tool).click()
} else if (Array.from(modes).some(button => button.id === tool)) {
  activateMode(tool)
} else {
  render()
}
