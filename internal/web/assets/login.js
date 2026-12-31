const request = document.querySelector('#request')
const verify = document.querySelector('#verify')
const challenge = document.querySelector('#challenge')
const send = request.querySelector('button')
const message = document.querySelector('[role=status]')
let token = ''
let widget

function ready() {
  widget = turnstile.render(challenge, {
    sitekey: challenge.dataset.key,
    action: 'auth_code',
    callback(value) {
      token = value
      send.disabled = false
    },
    'expired-callback'() {
      send.disabled = true
      turnstile.reset(widget)
    }
  })
}

async function submit(path, data) {
  try {
    const response = await fetch('/auth/' + path, { method: 'POST', body: data })
    if (response.ok) return true
    message.textContent = await response.text() || 'Try again later.'
  } catch {
    message.textContent = 'Check your connection and try again.'
  }
  return false
}

request.onsubmit = async event => {
  event.preventDefault()
  send.disabled = true
  const data = new URLSearchParams(new FormData(request))
  if (challenge) data.set('token', token)
  if (await submit('code', data)) {
    message.textContent = 'Check your email for a six-digit code.'
    verify.hidden = false
    verify.elements.code.focus()
    send.textContent = 'Resend code'
  }
  if (challenge) {
    token = ''
    turnstile.reset(widget)
  } else {
    send.disabled = false
  }
}

verify.onsubmit = async event => {
  event.preventDefault()
  if (await submit('verify', new URLSearchParams(new FormData(verify)))) {
    const next = new URLSearchParams(location.search).get('next')
    location.assign(/^\/(boards(\/(?:\d+|[a-f0-9]{64}))?|account|verify-embed|invitations\/[a-f0-9]+)$/.test(next) ? next : '/boards')
  }
}
