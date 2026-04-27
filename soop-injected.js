(function () {
  if (window.__ctrlSoopWsHookLoaded) return
  window.__ctrlSoopWsHookLoaded = true

  const NativeWebSocket = window.WebSocket

  function notify(type, payload) {
    window.dispatchEvent(new CustomEvent('__CTRL_HELPER_SOOP_WS__', {
      detail: { type, ...payload }
    }))
  }

  window.WebSocket = function (url, protocols) {
    const ws = protocols ? new NativeWebSocket(url, protocols) : new NativeWebSocket(url)
    const wsUrl = String(url || '')

    notify('open-created', { url: wsUrl })

    ws.addEventListener('open', () => notify('open', { url: wsUrl }))
    ws.addEventListener('close', () => notify('close', { url: wsUrl }))
    ws.addEventListener('error', () => notify('error', { url: wsUrl }))
    ws.addEventListener('message', event => {
      const data = event.data
      if (data instanceof ArrayBuffer) {
        notify('message', { url: wsUrl, binary: true, size: data.byteLength })
      } else if (data instanceof Blob) {
        notify('message', { url: wsUrl, binary: true, size: data.size })
      } else {
        notify('message', { url: wsUrl, binary: false, size: String(data || '').length })
      }
    })

    return ws
  }

  window.WebSocket.prototype = NativeWebSocket.prototype
  window.WebSocket.CONNECTING = NativeWebSocket.CONNECTING
  window.WebSocket.OPEN = NativeWebSocket.OPEN
  window.WebSocket.CLOSING = NativeWebSocket.CLOSING
  window.WebSocket.CLOSED = NativeWebSocket.CLOSED
  Object.keys(NativeWebSocket).forEach(key => {
    try { window.WebSocket[key] = NativeWebSocket[key] } catch (_) {}
  })
})()
