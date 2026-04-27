window.postMessage({ type: 'CTRL_HELPER_PONG' }, window.location.origin)

window.addEventListener('message', event => {
  if (event.source !== window) return
  if (event.origin !== window.location.origin) return

  if (event.data?.type === 'CTRL_HELPER_PING') {
    window.postMessage({ type: 'CTRL_HELPER_PONG' }, window.location.origin)
    return
  }

  if (event.data?.type !== 'CTRL_HELPER_GET_COOKIES') return

  chrome.runtime.sendMessage({
    type: 'CTRL_HELPER_GET_COOKIES',
    platform: event.data.platform || 'all'
  }, response => {
    if (chrome.runtime.lastError) {
      window.postMessage({
        type: 'CTRL_HELPER_COOKIES',
        error: chrome.runtime.lastError.message
      }, window.location.origin)
      return
    }

    const payload = {
      type: 'CTRL_HELPER_COOKIES',
      error: response?.error || '',
      silent: Boolean(event.data.silent)
    }
    if (Object.prototype.hasOwnProperty.call(response || {}, 'chzzk')) payload.chzzk = response.chzzk || null
    if (Object.prototype.hasOwnProperty.call(response || {}, 'soop')) payload.soop = response.soop || null
    window.postMessage(payload, window.location.origin)
  })
})
