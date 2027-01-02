import { drawing, key, saveSnapshot } from "/assets/storage.js"
import {
  borderPoint, controls, faceEachOther,
  linkTouches, nearestBorders, randomizeLink, relativeControl, resolvePoint, snapTarget
} from './links.js'
import { prepareSnapshot } from './snapshot.js'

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
const deselectAll = document.querySelector('#deselectAll')
const goToCursor = document.querySelector('#goToCursor')
const bringToFront = document.querySelector('#bringToFront')
const sendToBack = document.querySelector('#sendToBack')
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
const figureTypes = ['circle', 'square', 'text']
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
    const tool = preview?.dataset.type ?? mode
    sessionStorage.setItem(toolKey, JSON.stringify({
      tool, variant: linkButton.dataset.variant, squareVariant: squareButton.dataset.variant
    }))
  } catch {
    // View and tool persistence are optional when browser storage is unavailable.
  }
})

let pendingPoint
let nextId = prepareSnapshot(shapes)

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
deselectAll.onclick = () => {
  menu.hidden = true
  selected = []
  render()
}

selectAll.onclick = () => {
  menu.hidden = true
  selected = [...shapes]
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
let zoomTarget

function animateFocus(target) {
  zoomTarget = undefined
  cancelAnimationFrame(focusFrame)
  const start = {...view}
  const started = performance.now()
  function frame(now) {
    const progress = Math.max(0, (now - started) / focusDuration)
    if (progress >= 1) {
      zoomTarget = undefined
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
  zoomTarget = undefined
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

function stepZoom(direction, pointer) {
  const scale = pointer ? view.scale : zoomTarget ?? view.scale
  const percent = Math.round(scale * 100) + direction * 10
  const target = Math.max(20, Math.min(400, percent)) / 100
  if (pointer) return scaleAt(target, pointer.clientX, pointer.clientY)
  scaleAt(target, innerWidth / 2, innerHeight / 2, true)
  zoomTarget = target
}

board.addEventListener('wheel', event => {
  if (!event.ctrlKey) return
  event.preventDefault()
  if (drag || !event.deltaY) return
  menu.hidden = true
  stepZoom(-Math.sign(event.deltaY), event)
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
  button.onkeydown = event => {
    if (event.key === 'ArrowDown') button.oncontextmenu(event)
  }
  button.oncontextmenu = event => {
    event.preventDefault()
    closeVariants()
    menu.hidden = true
    options.hidden = false
    button.ariaExpanded = 'true'
    const rect = button.getBoundingClientRect()
    position(options, Math.min(rect.left, innerWidth - options.offsetWidth), rect.bottom)
    if (event.type === 'keydown') options.querySelector('[aria-pressed="true"]').focus()
  }
  for (const option of options.querySelectorAll('button')) {
    option.onclick = () => {
      button.focus()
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

function pointAt(event) {
  const position = {
    x: (event.clientX - view.x) / view.scale,
    y: (event.clientY - view.y) / view.scale
  }
  const target = snapTarget(shapes, position, 16 / view.scale)
  if (!target) return position
  const { shape, point } = target
  shape.id ||= nextId++
  return { ...point, id: shape.id }
}

function connect(event) {
  const point = pointAt(event)
  if (!pendingPoint) {
    pendingPoint = point
    render()
    return
  }
  if (point.id && pendingPoint.id === point.id) return
  const from = { ...pendingPoint }
  if (from.id && point.id) faceEachOther(shapes, from, point, true)
  else nearestBorders(shapes, from, point)
  const first = resolvePoint(shapes, from)
  const second = resolvePoint(shapes, point)
  if (Math.hypot(first.x - second.x, first.y - second.y) < 1 / view.scale) return
  const link = { type: 'link', variant: linkButton.dataset.variant, from, to: point, relativeControls: true }
  randomizeLink(shapes, link)
  shapes.push(link)
  selected = [link]
  activateMode('move')
  save()
}

function linkMidpoint(link) {
  const from = resolvePoint(shapes, link.from)
  const to = resolvePoint(shapes, link.to)
  if (link.variant === 'simple') return { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }
  const [a, b] = controls(link, from, to)
  // The cubic Bézier midpoint has weights 1, 3, 3, 1.
  return {
    x: (from.x + 3 * a.x + 3 * b.x + to.x) / 8,
    y: (from.y + 3 * a.y + 3 * b.y + to.y) / 8
  }
}

function titlePosition(link) {
  const center = linkMidpoint(link)
  const offset = link.titleOffset || { x: 0, y: fontSize(link) + 4 }
  return { x: center.x + offset.x, y: center.y + offset.y }
}

function renderLinkTitle(link) {
  const label = document.createElement('div')
  label.className = 'linkTitle'
  label.dataset.color = itemColor(link)
  label.classList.toggle('selected', selected.includes(link))
  label.textContent = link.title
  label.style.fontSize = fontSize(link) + 'px'
  const point = titlePosition(link)
  position(label, point.x, point.y)
  label.oncontextmenu = event => openMenu(event, link)
  label.onpointerdown = event => {
    if (event.button !== 0 || event.ctrlKey || viewer || document.querySelector('#move').ariaPressed !== 'true') {
      start(event, link, false)
      return
    }
    event.stopPropagation()
    event.preventDefault()
    if (drag) return
    selected = [link]
    const center = linkMidpoint(link)
    drag = {
      id: event.pointerId, link, key: 'titleOffset', x: event.clientX, y: event.clientY,
      offset: { x: point.x - center.x, y: point.y - center.y }
    }
    board.setPointerCapture(event.pointerId)
    render()
  }
  scene.append(label)
}

function renderLinks() {
  for (const link of shapes) {
    if (link.type !== 'link') continue
    const from = resolvePoint(shapes, link.from)
    const to = resolvePoint(shapes, link.to)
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
    if (selected.includes(link)) {
      const outline = path.cloneNode()
      outline.classList.add('linkOutline')
      line.append(outline)
    }
    line.dataset.color = itemColor(link)
    path.setAttribute('stroke', line.dataset.color)
    line.append(hit, path)
    line.onpointerdown = event => start(event, link, false)
    line.oncontextmenu = event => openMenu(event, link)
    scene.append(line)
    if (link.title) renderLinkTitle(link)
  }
}

// Express each handle along and perpendicular to the line from its anchor.
function positionLinkTools() {
  const [link] = selected
  linkTools.hidden = selected.length !== 1 || link.type !== 'link'
  if (linkTools.hidden) return

  resetCurve.hidden = (!link.from.id && !link.to.id) || link.variant !== 'simple'
  randomCurve.hidden = link.variant === 'simple'
  const center = linkMidpoint(link)
  position(linkTools, view.x + center.x * view.scale, view.y + center.y * view.scale)
}

function movedLinks(ids) {
  return shapes.filter(link => link.type === 'link' && !link.manual && (ids.has(link.from.id) || ids.has(link.to.id)))
}

linkTools.onpointerdown = event => event.stopPropagation()
linkTools.onclick = () => {
  if (drag || preview || linkTools.hidden) return
  const [link] = selected
  if (link.from.id && link.to.id) delete link.manual
  nearestBorders(shapes, link.from, link.to)
  randomizeLink(shapes, link)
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
    const anchor = resolvePoint(shapes, link[key === 'startControl' ? 'from' : 'to'])
    const guide = document.createElement('div')
    guide.className = 'guide'
    position(guide, anchor.x, anchor.y)
    guide.style.width = Math.hypot(point.x - anchor.x, point.y - anchor.y) + 'px'
    guide.style.transform = `rotate(${Math.atan2(point.y - anchor.y, point.x - anchor.x)}rad)`
    scene.append(guide)
  }
  const { x, y } = resolvePoint(shapes, point)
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
const linkType = document.querySelector('#linkType')

linkType.onchange = () => {
  for (const link of selected) {
    if (link.type !== 'link' || link.variant === linkType.value) continue
    link.variant = linkType.value
    if (link.variant === 'simple') {
      delete link.startControl
      delete link.endControl
    } else {
      randomizeLink(shapes, link)
    }
  }
  render()
  save()
}

linkType.onkeydown = event => event.stopPropagation()

const properties = document.querySelector('#properties')
const inputs = Object.fromEntries([...properties.querySelectorAll('input, textarea')].map(input => [input.name, input]))

const fillControls = document.querySelector('#fillControls')
const defaultColor = document.querySelector('#defaultColor')
const pickColor = document.querySelector('#pickColor')
const samplePreview = document.querySelector('#samplePreview')
if (window.EyeDropper) pickColor.title = 'Pick color (Shift+click to sample the screen)'
const presets = document.querySelector('#colorPresets')
for (const color of ['#ffffff', '#c9e6ff', '#b9ebd0', '#ffe2ac', '#ffb9b9', '#d4c2ff', '#51667f', '#19253d']) {
  const button = document.createElement('button')
  button.type = 'button'
  button.title = color
  button.setAttribute('aria-label', color)
  button.style.setProperty('--swatch', color)
  button.onclick = () => setColors(() => color)
  presets.append(button)
}

function sampleColor(target) {
  return target.closest('[data-color]')?.dataset.color || '#f9fafc'
}

function sampling(active) {
  samplePreview.hidden = true
  board.classList.toggle('sampling', active)
  pickColor.ariaPressed = String(active)
}

pickColor.onclick = async event => {
  if (board.classList.contains('sampling')) {
    sampling(false)
    return
  }
  if (event.shiftKey && window.EyeDropper) {
    try {
      const { sRGBHex } = await new EyeDropper().open()
      setColors(() => sRGBHex)
      return
    } catch (error) {
      if (error.name === 'AbortError') return
    }
  }
  sampling(true)
}

document.addEventListener('pointerdown', event => {
  if (!board.classList.contains('sampling') || pickColor.contains(event.target)) return
  sampling(false)
  if (!board.contains(event.target)) return
  event.preventDefault()
  event.stopImmediatePropagation()
  setColors(() => sampleColor(event.target))
}, true)

function itemColor(shape) {
  if (/^#[0-9a-f]{6}$/i.test(shape.color)) return shape.color.toLowerCase()
  if (shape.type === 'link') return '#51667f'
  if (shape.type === 'text') return '#172033'
  return shape.type === 'circle' ? '#c9e6ff' : '#ffe2ac'
}

function setColors(colorFor) {
  if (!selected.length) return
  for (const shape of selected) {
    const color = colorFor()
    if (color) shape.color = color
    else delete shape.color
  }
  render()
  save()
}

document.querySelector('#randomColor').onclick = () => {
  setColors(() => '#' + Math.floor(Math.random() * 0x1000000).toString(16).padStart(6, '0'))
}
defaultColor.onclick = () => setColors(() => null)

function fontSize(shape, field = 'title') {
  return shape[field + 'FontSize'] ?? shape.fontSize ?? (shape.type === 'link' ? 16 : Math.min(16, shape.size / 6))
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

function positionBounds() {
  const figures = selectionBounds()
  if (!selected.some(item => item.type === 'link')) return figures
  let { left, top } = figures
  let right = Number.isFinite(left) ? left + figures.width : -Infinity
  let bottom = Number.isFinite(top) ? top + figures.height : -Infinity
  for (const path of scene.querySelectorAll('.connector.selected path:last-child')) {
    const box = path.getBBox()
    left = Math.min(left, box.x)
    top = Math.min(top, box.y)
    right = Math.max(right, box.x + box.width)
    bottom = Math.max(bottom, box.y + box.height)
  }
  return { left, top, width: right - left, height: bottom - top }
}

function renderInspector() {
  inspector.hidden = !selected.length
  if (!selected.length) return
  const figures = selected.filter(shape => shape.type !== 'link')
  const links = selected.filter(shape => shape.type === 'link')
  const first = figures[0]
  const group = figures.length > 1
  linkType.parentElement.hidden = !!figures.length
  if (!figures.length) {
    const variant = links[0].variant
    linkType.value = links.every(link => link.variant === variant) ? variant : ''
  }
  const bounds = positionBounds()
  const centered = group || links.length > 0
  showInput(inputs.x, bounds.left + (centered ? bounds.width / 2 : 0))
  showInput(inputs.y, -(bounds.top + (centered ? bounds.height / 2 : 0)))
  const separateAxes = !group && first?.type === 'text'
  document.querySelector('#singleSize').hidden = group || separateAxes || !!links.length
  document.querySelector('#groupSize').hidden = (!group && !separateAxes) || !!links.length
  const color = itemColor(selected[0])
  inputs.color.value = color
  const hasText = figures.some(shape => shape.type === 'text')
  const label = links.length || hasText ? 'Color' : 'Fill color'
  const uniform = selected.every(item => itemColor(item) === color)
  fillControls.querySelector('span').textContent = uniform ? label : label + ' (Mixed)'
  for (const button of presets.children) button.ariaPressed = String(uniform && button.title === color)
  defaultColor.disabled = !selected.some(item => item.color)
  const title = selected[0].title || ''
  showInput(inputs.title, selected.every(item => (item.title || '') === title) ? title : undefined)
  const font = fontSize(selected[0])
  showInput(inputs.titleFontSize, selected.every(item => fontSize(item) === font) ? font : undefined)
  if (links.length) {
    inputs.description.closest('.textFields').hidden = true
    inputs.roundness.parentElement.hidden = true
    figureName.textContent = figures.length ? 'Mixed' : links.length === 1 ? 'Link' : 'Links'
    return
  }
  const type = figures.every(shape => shape.type === first.type) ? first.type : 'mixed'
  figureName.textContent = type[0].toUpperCase() + type.slice(1)
  showInput(inputs.size, first.size)
  inputs.width.min = separateAxes ? 24 : rounded(bounds.width * 24 / bounds.smallest)
  inputs.height.min = separateAxes ? 24 : rounded(bounds.height * 24 / bounds.smallest)
  showInput(inputs.width, bounds.width)
  showInput(inputs.height, bounds.height)
  inputs.description.closest('.textFields').hidden = !figures.every(shape => shape.variant === 'note')
  const description = first.description || ''
  showInput(inputs.description, figures.every(shape => (shape.description || '') === description) ? description : undefined)
  const descriptionFont = fontSize(first, 'description')
  showInput(inputs.descriptionFontSize, figures.every(shape => fontSize(shape, 'description') === descriptionFont) ?
    descriptionFont : undefined)
  inputs.roundness.parentElement.hidden = type !== 'square'
  const roundness = first.roundness ?? 0
  showInput(inputs.roundness, figures.every(shape => (shape.roundness ?? 0) === roundness) ? roundness : undefined)
}

function resizeText(original, width, height) {
  const shape = selected[0]
  shape.x = original.x + (original.size - width) / 2
  shape.y = original.y + (original.height - height) / 2
  shape.size = width
  shape.height = height
}

function resizeField(bounds, originals, name, value) {
  if (originals.length === 1 && originals[0].type === 'text') {
    resizeText(originals[0], name === 'width' ? value : bounds.width, name === 'height' ? value : bounds.height)
  } else {
    const extent = name === 'height' ? bounds.height : bounds.width
    resizeSelection(bounds, originals, value / extent)
  }
}

function resizeSelection(bounds, positions, scale) {
  boardCore.resize(bounds, positions, selected, scale)
  selected.forEach((shape, index) => {
    if (shape.type === 'link') return
    const original = positions[index]
    const ratio = shape.size / original.size
    for (const field of ['title', 'description']) {
      if (field === 'description' && shape.variant !== 'note') continue
      const key = field + 'FontSize'
      if (ratio === 1 && !Object.hasOwn(original, key)) delete shape[key]
      else shape[key] = fontSize(original, field) * ratio
    }
  })
}

function applyProperty(input) {
  const name = input.name
  const value = input.valueAsNumber
  const figures = selected.filter(shape => shape.type !== 'link')
  if (name === 'color' || name === 'title' || name === 'description') {
    for (const shape of selected) shape[name] = input.value.trim()
  } else if (!Number.isFinite(value) || !input.validity.valid) {
    renderInspector()
    return
  } else if (name.endsWith('FontSize') || name === 'roundness') {
    for (const shape of selected) shape[name] = value
  } else {
    if (name === 'x' || name === 'y') {
      const bounds = positionBounds()
      const start = name === 'x' ? bounds.left : bounds.top
      const extent = name === 'x' ? bounds.width : bounds.height
      const target = name === 'y' ? -value : value
      const centered = selected.length > 1 || !figures.length
      const offset = target - start - (centered ? extent / 2 : 0)
      translate(movingItems(), name === 'x' ? offset : 0, name === 'y' ? offset : 0)
    } else {
      resizeField(selectionBounds(), selected.map(shape => ({ ...shape })), name, value)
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
  const first = selected[0]
  const initial = input === inputs.roundness ? first.roundness ?? 0 : first && fontSize(first, field)
  const movement = ['x', 'y'].includes(input.name) ? movingItems() : null
  adjustment = {
    input, id: event.pointerId, x: event.clientX, y: event.clientY,
    bounds, extent, distance: 0,
    value: extent ?? (input.value === '' ? initial : input.valueAsNumber),
    minimum: extent && (selected.length > 1 || first.type !== 'text') ?
      extent * 24 / bounds.smallest : input.min === '' ? -Infinity : Number(input.min),
    originals: movement ? [] : selected.map(shape => ({ ...shape })),
    movement,
    links: movement ? movement.links.map(link => ({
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
    resizeField(bounds, originals, input.name, value)
    render()
    return
  }
  if (adjustment.movement) {
    const offset = rounded(value) - adjustment.value
    translate(adjustment.movement, input === inputs.x ? offset : 0, input === inputs.y ? -offset : 0)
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
  const { input, id, originals, links, moved, extent, movement: adjustmentMovement } = adjustment
  adjustment = null
  document.body.classList.remove('adjusting')
  if (input.hasPointerCapture(id)) input.releasePointerCapture(id)
  if (cancel && moved) {
    originals.forEach((original, index) => {
      const shape = selected[index]
      if (extent) {
        for (const key of ['titleFontSize', 'descriptionFontSize']) {
          if (!Object.hasOwn(originals[index], key)) delete shape[key]
        }
      }
      if (!Object.hasOwn(originals[index], input.name)) delete shape[input.name]
      Object.assign(shape, originals[index])
    })
    if (adjustmentMovement) {
      for (const { item, initial } of adjustmentMovement.items) Object.assign(item, initial)
    }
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
  if (event.target.type === 'button') return
  event.stopPropagation()
  if (event.isComposing) return
  if (event.target === inputs.description && event.key === 'Enter' && !event.ctrlKey && !event.metaKey) return
  if (event.key === 'Escape') renderInspector()
  if (event.key === 'Enter' || event.key === 'Escape') event.target.blur()
}

function render() {
  focusAll.disabled = !shapes.length
  focusSelection.disabled = !selected.length
  selectAll.disabled = !shapes.length
  copy.disabled = !selected.length
  bringToFront.disabled = sendToBack.disabled = !selected.some(item => item.type !== 'link')
  deselectAll.disabled = remove.disabled = !selected.length
  scene.replaceChildren()
  // Draw all links below the figures, regardless of their position in the snapshot.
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
    element.dataset.color = itemColor(shape)
    element.style.width = shape.size + 'px'
    element.style.height = (shape.height ?? shape.size) + 'px'
    if (shape.type === 'text') {
      element.style.color = element.dataset.color
    } else if (/^#[0-9a-f]{6}$/i.test(shape.color)) {
      element.style.backgroundColor = shape.color
      const [red, green, blue] = shape.color.slice(1).match(/../g).map(channel => parseInt(channel, 16))
      const dark = red * 0.299 + green * 0.587 + blue * 0.114 < 128
      element.style.color = dark ? 'white' : '#172033'
      element.style.borderColor = dark ? '#dbe2ed' : '#536477'
      if (shape.variant === 'note') element.style.backgroundImage = 'linear-gradient(currentColor, currentColor)'
    }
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
  const figures = selected.filter(shape => shape.type !== 'link')
  renderInspector()
  if (figures.length && document.querySelector('#move').ariaPressed === 'true') {
    const bounds = selectionBounds()
    const { left, top, width, height } = bounds
    if (figures.length > 1) {
      const outline = document.createElement('div')
      outline.className = 'groupBounds'
      position(outline, left, top)
      outline.style.width = width + 'px'
      outline.style.height = height + 'px'
      scene.append(outline)
    }
    for (const [x, y] of [[1, 1], [-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const handle = document.createElement('div')
      handle.className = 'handle'
      if (!y) handle.classList.add('horizontal')
      if (!x) handle.classList.add('vertical')
      position(handle, left + width * (1 + x) / 2, top + height * (1 + y) / 2)
      handle.onpointerdown = event => start(event, figures[0], { ...bounds, x, y })
      handle.oncontextmenu = event => openMenu(event, figures[0])
      scene.append(handle)
    }
  }
  if (pendingPoint) endpoint(pendingPoint, 'from')
  positionLinkTools()
  if (!linkTools.hidden && document.querySelector('#move').ariaPressed === 'true') {
    const [link] = selected
    if (link.variant !== 'simple') {
      const [a, b] = controls(link, resolvePoint(shapes, link.from), resolvePoint(shapes, link.to))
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
  if (board.classList.contains('sampling')) {
    samplePreview.hidden = !board.contains(event.target)
    if (!samplePreview.hidden) {
      samplePreview.style.backgroundColor = sampleColor(event.target)
      const x = cursor.x + 50 <= innerWidth ? cursor.x + 16 : cursor.x - 50
      const y = cursor.y + 50 <= innerHeight ? cursor.y + 16 : cursor.y - 50
      position(samplePreview, x, y)
    }
  }
}

document.addEventListener('pointermove', movePreview)
board.onpointerleave = () => { samplePreview.hidden = true }
document.addEventListener('pointerdown', event => {
  movePreview(event)
  placingWithRightButton = false
}, true)

for (const type of figureTypes) {
  document.getElementById(type).onclick = () => startShape(type, { x: innerWidth / 2, y: innerHeight / 2 })
}

function startShape(type, point) {
  if (drag) return
  document.querySelector('#titleInput')?.blur()
  const note = type === 'square' && squareButton.dataset.variant === 'note'
  const screenSize = Math.max(24, Math.min(120, board.clientWidth - 20, board.clientHeight - 80))
  if (point) return placeShape(type, note, screenSize, point)

  activateMode('move')
  preview = document.createElement('div')
  preview.dataset.type = type
  preview.className = 'shape preview ' + type
  if (note) preview.classList.add('note')
  preview.style.width = preview.style.height = screenSize + 'px'
  position(preview, cursor.x, cursor.y)
  board.append(preview)
}

board.addEventListener('pointerdown', event => {
  if (!preview || ![0, 2].includes(event.button)) return
  event.preventDefault()
  event.stopPropagation()
  placingWithRightButton = event.button === 2
  placeShape(preview.dataset.type, preview.classList.contains('note'), preview.offsetWidth, cursor)
}, true)

function placeShape(type, note, screenSize, point) {
  const size = screenSize / view.scale
  const titleFontSize = fontSize({ size: screenSize }) / view.scale
  const x = (point.x - view.x) / view.scale - size / 2
  const y = (point.y - view.y) / view.scale - size / 2
  selected = [{ type, size, x, y, titleFontSize }]
  if (type === 'text') selected[0].height = size
  if (note) {
    selected[0].variant = 'note'
    selected[0].descriptionFontSize = titleFontSize
  }
  shapes.push(...selected)
  lastClick = null
  activateMode('move')
  save()
  if (type === 'text') editText()
}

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
  input.style.width = Math.max(100 / view.scale, shape.type === 'link' ? 180 : shape.size * 0.85) + 'px'
  input.style.fontSize = fontSize(shape, field) + 'px'
  const center = note ? (description ? 0.65 : 0.15) : 0.5
  if (description) input.style.height = Math.max(50 / view.scale, shape.size * 0.6) + 'px'
  const point = shape.type === 'link' ? titlePosition(shape) :
    { x: shape.x + shape.size / 2, y: shape.y + (shape.height ?? shape.size) * center }
  position(input, point.x, point.y)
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

function moveLayers(toFront) {
  menu.hidden = true
  const selection = new Set(selected)
  const figures = shapes.filter(shape => shape.type !== 'link')
  const moving = figures.filter(shape => selection.has(shape))
  const remaining = figures.filter(shape => !selection.has(shape))
  const ordered = toFront ? remaining.concat(moving) : moving.concat(remaining)
  if (ordered.every((shape, index) => shape === figures[index])) return
  const links = shapes.filter(shape => shape.type === 'link')
  shapes = ordered.concat(links)
  render()
  save()
}

bringToFront.onclick = () => moveLayers(true)
sendToBack.onclick = () => moveLayers(false)

copy.onclick = () => {
  const selection = new Set(selected)
  const figures = shapes.filter(shape => shape.type !== 'link' && selection.has(shape))
  if (!selected.length) return
  const ids = new Set(figures.map(shape => shape.id).filter(Boolean))
  const links = shapes.filter(shape => shape.type === 'link' &&
    (selection.has(shape) || ids.has(shape.from.id) && ids.has(shape.to.id)))
  const copyPoint = point => ids.has(point.id) ? point : resolvePoint(shapes, point)
  const anchor = selected.find(item => item.type !== 'link') || selected[0]
  clipboard = {
    anchor: figures.length ? figures.indexOf(anchor) : links.indexOf(anchor),
    selected: [...figures, ...links].map(shape => selection.has(shape)),
    items: structuredClone([...figures, ...links.map(link => ({
      ...link, from: copyPoint(link.from), to: copyPoint(link.to)
    }))])
  }
  paste.disabled = false
  menu.hidden = true
}
paste.onclick = () => {
  const first = clipboard.items[clipboard.anchor]
  const center = first.type === 'link' ?
    { x: (first.from.x + first.to.x) / 2, y: (first.from.y + first.to.y) / 2 } :
    { x: first.x + first.size / 2, y: first.y + (first.height ?? first.size) / 2 }
  const dx = menu.hidden ? 24 / view.scale : (menuPoint.x - view.x) / view.scale - center.x
  const dy = menu.hidden ? 24 / view.scale : (menuPoint.y - view.y) / view.scale - center.y
  const ids = new Map()
  const pastePoint = point => point.id ? { ...point, id: ids.get(point.id) } :
    { x: point.x + dx, y: point.y + dy }
  const pasted = clipboard.items.map(shape => {
    if (shape.type === 'link') {
      return {
        ...shape,
        from: pastePoint(shape.from),
        to: pastePoint(shape.to)
      }
    }
    const id = nextId++
    ids.set(shape.id, id)
    return { ...shape, id, x: shape.x + dx, y: shape.y + dy }
  })
  shapes.push(...pasted)
  selected = pasted.filter((shape, index) => clipboard.selected[index])
  selected.unshift(...selected.splice(clipboard.anchor, 1))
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

function movingItems() {
  const items = new Set(selected)
  const ids = new Set()
  for (const link of selected) {
    if (link.type !== 'link') continue
    if (link.from.id) ids.add(link.from.id)
    if (link.to.id) ids.add(link.to.id)
  }
  if (ids.size) {
    for (const shape of shapes) {
      if (ids.has(shape.id)) items.add(shape)
    }
  }
  for (const item of items) {
    if (item.id) ids.add(item.id)
  }
  return {
    items: [...items].map(item => ({ item, initial: { ...item } })),
    links: movedLinks(ids).filter(link => !items.has(link))
  }
}

function translate(movement, x, y) {
  for (const { item, initial } of movement.items) {
    if (item.type === 'link') {
      for (const key of ['from', 'to']) {
        const point = initial[key]
        if (!point.id) item[key] = { x: point.x + x, y: point.y + y }
      }
    } else {
      item.x = initial.x + x
      item.y = initial.y + y
    }
  }
  for (const link of movement.links) faceEachOther(shapes, link.from, link.to, true)
}

function start(event, shape, resize) {
  event.stopPropagation()
  if (drag || ![0, 1].includes(event.button)) return
  zoomTarget = undefined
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
    initial: pan ? {...view} : {...shape},
    positions: resize ? selected.map(item => ({...item})) : null,
    movement: !pan && !resize && !selecting && shape ? movingItems() : null,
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
      if (drag.key === 'titleOffset') {
        if (!drag.moved && Math.hypot(dx, dy) <= 4) return
        drag.moved = true
        drag.link.titleOffset = { x: drag.offset.x + dx / view.scale, y: drag.offset.y + dy / view.scale }
        render()
        return
      }
      if (drag.key.endsWith('Control')) {
        const start = drag.key === 'startControl'
        const anchor = resolvePoint(shapes, drag.link[start ? 'from' : 'to'])
        const other = resolvePoint(shapes, drag.link[start ? 'to' : 'from'])
        drag.link[drag.key] = relativeControl(anchor, other, {
          x: (event.clientX - view.x) / view.scale,
          y: (event.clientY - view.y) / view.scale
        })
        drag.link.manual = true
        render()
        return
      }
      const point = pointAt(event)
      const other = resolvePoint(shapes, drag.link[drag.key === 'from' ? 'to' : 'from'])
      const target = resolvePoint(shapes, point)
      if (Math.hypot(target.x - other.x, target.y - other.y) < 1 / view.scale) return
      if (point.id) {
        const shape = shapes.find(item => item.id === point.id)
        drag.link[drag.key] = borderPoint(shape, point.x, point.y)
      } else {
        drag.link[drag.key] = point
      }
      drag.link.manual = true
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
    const box = {
      min: { x: (left - view.x) / view.scale, y: (top - view.y) / view.scale },
      max: { x: (right - view.x) / view.scale, y: (bottom - view.y) / view.scale }
    }
    selected = shapes.filter(shape => {
      if (shape.type === 'link') return linkTouches(shapes, shape, box, view.scale)
      const x = view.x + shape.x * view.scale
      const y = view.y + shape.y * view.scale
      const width = shape.size * view.scale
      const height = (shape.height ?? shape.size) * view.scale
      return x <= right && x + width >= left && y <= bottom && y + height >= top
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
    drag.delta = { dx, dy }
    resizeFromHandle(event.shiftKey)
    return
  } else {
    const x = dx / view.scale
    const y = dy / view.scale
    translate(drag.movement, x, y)
  }
  render()
}
function resizeFromHandle(proportional) {
  const { width, height, x, y } = drag.resize
  const dw = 2 * x * drag.delta.dx / view.scale
  const dh = 2 * y * drag.delta.dy / view.scale
  const original = drag.positions[0]
  if (!proportional && drag.positions.length === 1 && original.type === 'text') {
    resizeText(original, Math.max(24, width + dw), Math.max(24, height + dh))
    if (original.titleFontSize === undefined) delete selected[0].titleFontSize
    else selected[0].titleFontSize = original.titleFontSize
  } else {
    const extent = Math.abs(x) * width + Math.abs(y) * height
    resizeSelection(drag.resize, drag.positions, 1 + (dw + dh) / extent)
  }
  render()
}

function updateResizeModifier(event) {
  if (event.key === 'Shift' && drag?.resize && drag.delta && !event.repeat) {
    resizeFromHandle(event.shiftKey)
  }
}
document.addEventListener('keydown', updateResizeModifier)
document.addEventListener('keyup', updateResizeModifier)

board.onpointerup = event => {
  if (drag?.id !== event.pointerId || drag.pan || drag.resize) return
  const distance = Math.hypot(event.clientX - drag.x, event.clientY - drag.y)
  if (drag.link) {
    board.onpointermove(event)
    if (drag.key !== 'titleOffset' || drag.moved) {
      lastClick = null
      return
    }
  } else {
    if (drag.selecting || (drag.initialShape?.type === 'link' && !drag.hold)) board.onpointermove(event)
    if (drag.previousMode || drag.box || distance > 4 || !selected.length) {
      lastClick = null
      return
    }
    selected = [drag.initialShape]
  }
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
  Digit1: 'circle', Digit2: 'square', Digit3: 'link', Digit4: 'text',
  Numpad1: 'circle', Numpad2: 'square', Numpad3: 'link', Numpad4: 'text',
  KeyQ: 'select', KeyW: 'move', KeyE: 'pan'
}
document.addEventListener('keydown', event => {
  if (board.classList.contains('sampling')) {
    if (event.key === 'Escape') sampling(false)
    event.stopPropagation()
    return
  }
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
  else if (shortcut && !event.altKey && !event.shiftKey && code === 'KeyD') deselectAll.click()
  else if (shortcut && !event.altKey && !event.shiftKey && code === 'KeyF' && !bringToFront.disabled) bringToFront.click()
  else if (shortcut && !event.altKey && !event.shiftKey && code === 'KeyB' && !sendToBack.disabled) sendToBack.click()
  else if (!shortcut && !event.altKey && !event.shiftKey && ['KeyZ', 'KeyX', 'KeyC'].includes(code)) {
    if (event.repeat) return
    if (code === 'KeyZ') focusAll.click()
    else if (code === 'KeyX') focusSelection.click()
    else goToCursor.click()
  }
  else if (!shortcut && !event.altKey && !event.shiftKey && Object.hasOwn(toolShortcuts, code)) {
    if (code.startsWith('Numpad') && key !== code.slice(-1)) return
    menu.hidden = true
    if (event.repeat) return
    const tool = toolShortcuts[code]
    if (figureTypes.includes(tool)) startShape(tool)
    else document.getElementById(tool).click()
  }
  else if (key === 'Escape') {
    if ([...variantMenus].some(options => !options.hidden)) {
      document.querySelector('nav [aria-expanded="true"]').focus()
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
  for (const id of [...figureTypes, 'link', 'move', 'select', 'undo', 'redo']) {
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
if (figureTypes.includes(tool)) {
  startShape(tool)
} else if (Array.from(modes).some(button => button.id === tool)) {
  activateMode(tool)
} else {
  render()
}
