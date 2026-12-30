document.title = 'Just Board | Local'
export const key = 'just-board:local'
export const drawing = { role: 2, snapshot: [] }

const status = document.querySelector('output')
document.querySelector('#boardMenu').remove()
const brand = document.querySelector('.brand')
brand.disabled = true
brand.removeAttribute('popovertarget')
brand.removeAttribute('aria-label')
status.textContent = 'Local board'

let readable = false
try {
  const saved = localStorage.getItem(key)
  if (saved !== null) {
    const snapshot = JSON.parse(saved)
    if (!Array.isArray(snapshot)) throw new Error('Invalid board')
    drawing.snapshot = snapshot
  }
  readable = true
} catch {
  status.textContent = 'Local board could not be read. Saving disabled.'
}

export function saveSnapshot(snapshot) {
  if (!readable) return
  try {
    localStorage.setItem(key, snapshot)
    status.textContent = 'Local board saved'
  } catch {
    status.textContent = 'Local board could not be saved'
  }
}
