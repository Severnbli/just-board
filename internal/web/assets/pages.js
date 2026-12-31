if (window !== window.top) {
  document.querySelector('#historyTools .brand')?.remove()
  document.querySelector('#boardMenu')?.remove()
}

if (document.querySelector('[data-verified]')) {
  window.opener?.postMessage('embed-verified', location.origin)
}

const openBoard = document.querySelector('#open-board')
if (openBoard) {
  const authorize = document.querySelector('#authorize')
  const status = document.querySelector('[role=status]')
  const instructions = document.querySelector('#instructions')
  let popup

  authorize.onclick = () => {
    popup = window.open('/verify-embed', '_blank')
    status.textContent = popup ? 'Finish verification in the new tab.' : 'Allow popups and try again.'
  }
  window.addEventListener('message', event => {
    if (!popup || event.source !== popup || event.origin !== location.origin || event.data !== 'embed-verified') return
    authorize.hidden = true
    openBoard.hidden = false
    status.textContent = ''
    instructions.textContent = 'Your session is verified. Allow browser access if prompted.'
    openBoard.focus()
  })
  openBoard.onclick = async () => {
    openBoard.disabled = true
    status.textContent = ''
    try {
      await document.requestStorageAccess?.()
      // Legacy numeric URLs redirect to a public ID before the snapshot API can be used.
      const legacy = /^\/boards\/\d+$/.test(location.pathname)
      const response = await fetch(legacy ? '/verify-embed' : '/api' + location.pathname, { redirect: 'manual' })
      if (response.ok) return location.reload()
      if (response.status === 401 || response.type === 'opaqueredirect') {
        openBoard.hidden = true
        authorize.hidden = false
        instructions.textContent = 'Authorize Just Board in a new tab to use your session here.'
        status.textContent = 'Session unavailable. Check your browser’s cookie settings and try again.'
      } else {
        status.textContent = 'Check that your account has access to this board.'
      }
    } catch {
      status.textContent = 'Allow session access in your browser and try again.'
    }
    openBoard.disabled = false
  }
}

const confirmDelete = document.querySelector('#confirm')
for (const button of document.querySelectorAll('[data-delete]')) {
  button.onclick = () => {
    const form = button.form
    const kind = button.dataset.delete
    confirmDelete.querySelector('h2').textContent = 'Delete ' + form.elements.name.value + '?'
    confirmDelete.querySelector('p').textContent = kind === 'Team'
      ? 'Members lose access granted through this team. Boards stay in place.'
      : 'This permanently deletes the board and removes access for everyone.'
    confirmDelete.querySelector('[value=delete]').onclick = () => {
      const action = document.createElement('input')
      action.type = 'hidden'
      action.name = 'action'
      action.value = 'delete'
      form.append(action)
      form.submit()
    }
    confirmDelete.showModal()
  }
}
if (confirmDelete) confirmDelete.querySelector('button').onclick = () => confirmDelete.close()

function startCountdowns(root) {
  for (const button of root.querySelectorAll('[data-wait]')) {
    const until = Date.now() + Number(button.dataset.wait) * 1000
    function update() {
      if (!button.isConnected) return
      const seconds = Math.ceil((until - Date.now()) / 1000)
      button.disabled = seconds > 0
      button.textContent = seconds > 0 ? 'Resend in ' + seconds + 's' : 'Resend'
      if (seconds > 0) setTimeout(update, 1000)
    }
    update()
  }
}
startCountdowns(document)

const sharingLinks = document.querySelectorAll('[data-share]')
if (sharingLinks.length) {
  const dialog = document.createElement('dialog')
  dialog.id = 'sharing'
  dialog.className = 'panel'
  dialog.setAttribute('aria-label', 'Sharing')
  dialog.innerHTML = '<button type="button" autofocus>Close</button><p class="notice" role="status"></p><div></div>'
  document.body.append(dialog)
  const status = dialog.querySelector('[role=status]')
  const content = dialog.querySelector('div')
  dialog.querySelector('button').onclick = () => dialog.close()
  let controller

  async function load(url, body) {
    controller?.abort()
    controller = new AbortController()
    const { signal } = controller
    status.textContent = body ? 'Saving…' : 'Loading…'
    content.inert = true
    try {
      const response = await fetch(url, { method: body ? 'POST' : 'GET', body, signal })
      if (!response.ok || !response.url.includes('?share=1')) {
        status.textContent = response.status === 429
          ? 'Too many requests. Try again later.'
          : 'Sharing is unavailable. Check your access and try again.'
        return
      }
      const page = new DOMParser().parseFromString(await response.text(), 'text/html')
      const section = page.querySelector('section')
      if (!section) throw new Error('Missing sharing controls')
      if (signal.aborted) return
      const notice = section.querySelector('[role=status]')
      status.textContent = notice.textContent
      notice.remove()
      content.replaceChildren(...section.childNodes)
      startCountdowns(content)
      if (body) dialog.querySelector('button').focus()
    } catch {
      if (!signal.aborted) status.textContent = 'Could not load sharing. Try again.'
    } finally {
      if (!signal.aborted) content.inert = false
    }
  }

  for (const link of sharingLinks) {
    link.onclick = event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
      event.preventDefault()
      document.querySelector('#boardMenu')?.hidePopover()
      content.replaceChildren()
      dialog.showModal()
      load(link.href || '?share=1')
    }
  }
  dialog.onsubmit = event => {
    event.preventDefault()
    load(event.target.getAttribute('action'), new URLSearchParams(new FormData(event.target, event.submitter)))
  }
  dialog.onclose = () => {
    controller?.abort()
    content.replaceChildren()
  }
  window.addEventListener('keydown', event => {
    if (dialog.open || event.target.closest('#boardMenu, .brand')) event.stopPropagation()
  }, true)
}
