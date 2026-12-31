const endpoint = '/api' + location.pathname
const status = document.querySelector('output')
const conflict = document.querySelector('#conflict')
function showUnavailable() {
  if (window === window.top) location.replace('/boards')
  else status.textContent = 'Board access unavailable. Reload to try again.'
}

const response = await fetch(endpoint)
if (!response.ok) {
  showUnavailable()
  throw new Error('Drawing unavailable')
}

export const drawing = await response.json()
document.title = 'Just Board | ' + drawing.name
// Keep existing drafts, view settings and tools under their original storage keys.
export const key = 'just-board:' + drawing.account + ':/drawings/' + location.pathname.slice('/boards/'.length)
const draftKey = 'draft:' + key

// Resolve old storage keys through the authenticated redirect before moving a draft.
async function migrateLegacyStorage() {
  const prefix = 'just-board:' + drawing.account + ':/drawings/'
  const entries = [['draft:', localStorage], ['view:', sessionStorage], ['tool:', sessionStorage]]
  const paths = new Set()
  for (const [type, storage] of entries) {
    for (const item of Object.keys(storage)) {
      if (!item.startsWith(type + prefix)) continue
      const id = item.slice((type + prefix).length)
      if (/^[0-9]+$/.test(id)) paths.add(id)
    }
  }
  for (const id of paths) {
    const redirect = await fetch('/boards/' + id)
    if (!redirect.redirected || redirect.url !== location.href.split('#')[0]) continue
    for (const [type, storage] of entries) {
      const oldKey = type + prefix + id
      const value = storage.getItem(oldKey)
      if (value !== null && storage.getItem(type + key) === null) {
        storage.setItem(type + key, value)
        storage.removeItem(oldKey)
      }
    }
    break
  }
}

let revision = drawing.revision
let pending
let timer
let busy = false
let delay = 1000
let stopped = false
let saved = JSON.stringify(drawing.snapshot)

function store() {
  try {
    if (pending) localStorage.setItem(draftKey, JSON.stringify({ revision, snapshot: pending }))
    else localStorage.removeItem(draftKey)
  } catch {
    status.textContent = 'Local recovery unavailable'
  }
}

function closeDrawing() {
  stopped = true
  clearTimeout(timer)
  pending = undefined
  store()
  showUnavailable()
}

function pause() {
  conflict.hidden = false
  status.textContent = 'Conflict'
  clearTimeout(timer)
}

function write(method, snapshot) {
  return fetch(endpoint, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': drawing.csrf },
    body: JSON.stringify({ revision, snapshot: JSON.parse(snapshot) }),
    signal: AbortSignal.timeout(15000)
  })
}

async function flush() {
  if (busy || stopped || !pending || !conflict.hidden) return
  busy = true
  const snapshot = pending
  try {
    const reply = await write('PUT', snapshot)
    if (stopped) return
    if ([401, 403, 404].includes(reply.status)) return closeDrawing()
    if (reply.status === 409) return pause()
    if (reply.status === 507) {
      if (pending !== snapshot) timer = setTimeout(flush, 350)
      else status.textContent = (await reply.text()).trim() + ' Reduce the board size to save.'
      return
    }
    if (reply.status === 400) {
      status.textContent = 'Board exceeds limits or contains invalid data'
      return
    }
    if (!reply.ok) throw new Error('Save failed')
    revision = (await reply.json()).revision
    saved = snapshot
    delay = 1000
    if (pending === snapshot) {
      pending = undefined
      status.textContent = 'Saved'
    } else {
      timer = setTimeout(flush, 350)
    }
    store()
  } catch {
    status.textContent = 'Offline'
    timer = setTimeout(flush, delay)
    delay = Math.min(delay * 2, 30000)
  } finally {
    busy = false
  }
}

export function saveSnapshot(snapshot) {
  if (stopped || drawing.role < 2 || snapshot === pending) return
  if (!busy && snapshot === saved && conflict.hidden) {
    pending = undefined
    status.textContent = 'Saved'
    store()
    return
  }
  pending = snapshot
  store()
  if (!conflict.hidden) return
  status.textContent = 'Saving'
  clearTimeout(timer)
  timer = setTimeout(flush, 350)
}

try {
  await migrateLegacyStorage()
  const draft = JSON.parse(localStorage.getItem(draftKey))
  if (drawing.role < 2) {
    store()
    status.textContent = 'Viewer'
  } else if (draft && draft.snapshot !== saved) {
    drawing.snapshot = JSON.parse(draft.snapshot)
    pending = draft.snapshot
    if (draft.revision !== revision) pause()
    else timer = setTimeout(flush, 350)
  } else {
    status.textContent = 'Saved'
    store()
  }
} catch {
  status.textContent = 'Local recovery unavailable'
}

document.querySelector('#reloadLatest').onclick = () => {
  stopped = true
  pending = undefined
  store()
  location.reload()
}

const copy = document.querySelector('#saveCopy')
copy.onclick = async () => {
  copy.disabled = true
  try {
    const snapshot = pending
    const reply = await write('POST', snapshot)
    if ([401, 403, 404].includes(reply.status)) return closeDrawing()
    if (reply.status === 507) {
      status.textContent = (await reply.text()).trim() + ' Copy could not be saved.'
      return
    }
    if (!reply.ok) throw new Error('Copy failed')
    const { id } = await reply.json()
    if (pending !== snapshot) return
    stopped = true
    pending = undefined
    store()
    if (window === window.top) location.assign('/boards/' + id)
    else {
      conflict.hidden = true
      status.textContent = 'Copy saved. Reload to reopen this board.'
    }
  } catch {
    status.textContent = 'Copy failed. Try again.'
  } finally {
    copy.disabled = false
  }
}

async function checkAccess() {
  if (stopped || busy) return
  try {
    const reply = await fetch(endpoint)
    if ([401, 403, 404].includes(reply.status)) return closeDrawing()
    if (!reply.ok) return
    const current = await reply.json()
    if (busy || stopped) return
    if (current.account !== drawing.account || current.role < 2 && drawing.role >= 2) return closeDrawing()
    if (current.role !== drawing.role || current.revision !== revision && conflict.hidden) {
      if (pending) pause()
      else location.reload()
    }
  } catch {
    if (pending && conflict.hidden) status.textContent = 'Offline'
  }
}

window.addEventListener('focus', checkAccess)
setInterval(checkAccess, 15000)
