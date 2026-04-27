const CTRL_SOOP_SCAN_MS = 700
const CTRL_SOOP_PROCESSED_LIMIT = 5000

let ctrlSoopProcessed = new Set()
let ctrlSoopScanTimer = null
let ctrlSoopObserver = null

function injectSoopWsHook() {
  const script = document.createElement('script')
  script.src = chrome.runtime.getURL('soop-injected.js')
  script.onload = () => script.remove()
  ;(document.head || document.documentElement).prepend(script)
}

function getBroadcastInfo() {
  const vod = location.href.match(/vod\.sooplive\.co(?:\.kr|m)\/player\/(\d+)/)
  if (vod) return { isVod: true, vodId: vod[1], channelId: '', broadcastId: '' }

  const live = location.href.match(/play\.sooplive\.co(?:\.kr|m)\/([^/?#]+)\/(\d+)/)
  if (live) return { isVod: false, channelId: live[1], broadcastId: live[2] }

  const waiting = location.href.match(/play\.sooplive\.co(?:\.kr|m)\/([^/?#]+)/)
  if (waiting) return { isVod: false, channelId: waiting[1], broadcastId: '' }

  return null
}

function isLivePage() {
  const info = getBroadcastInfo()
  if (!info || info.isVod || !info.channelId) return false
  const infoTitle = document.getElementById('infoTitle')
  if (infoTitle?.textContent.includes('오프라인')) return false
  const broadState = document.getElementById('broadState')
  if (broadState) return broadState.textContent.trim() === '방송중'
  return Boolean(info.broadcastId && document.querySelector('video'))
}

function cleanText(value) {
  return String(value || '').replace(/\s+/g, ' ').trim()
}

function cleanUserId(value) {
  return String(value || '').replace(/\(\d+\)$/, '').trim()
}

function parseNumber(value) {
  return parseInt(String(value || '').replace(/[,개\s]/g, ''), 10) || 0
}

function parseDonation(el) {
  const donationEl = el.querySelector('.donation-container, .donation-bubble')
  if (!donationEl) return null

  const infoBtn = el.querySelector('.info-box button, [user_nick], [user-nick]')
  const nick = cleanText(infoBtn?.getAttribute('user_nick') || infoBtn?.getAttribute('user-nick') || infoBtn?.textContent)
  const userId = cleanUserId(infoBtn?.getAttribute('user_id') || infoBtn?.getAttribute('user-id'))
  let balloons = parseNumber(el.querySelector('.money, .info-box em, .money em')?.textContent)

  if (!balloons) {
    const text = donationEl.innerText || donationEl.textContent || ''
    const match = text.match(/(?:별풍선\s*)?([\d,]+)\s*개/)
    if (match) balloons = parseInt(match[1].replace(/,/g, ''), 10) || 0
  }

  if (!balloons) {
    const src = donationEl.querySelector('img')?.getAttribute('src') || ''
    const match = src.match(/p_balloon_(\d+)|balloon_(\d+)/)
    if (match) balloons = parseInt(match[1] || match[2], 10) || 0
  }

  if (!nick || balloons <= 0) return null
  return { type: 'donation', nick, userId, msg: `별풍선 ${balloons}개`, balloons, amount: balloons * 100 }
}

function parseChat(el) {
  const donation = parseDonation(el)
  if (donation) return donation

  const authorEl = el.querySelector('.author, [user_nick], [user-nick], .nickname, .name')
  const msgEl = el.querySelector('p.msg, .message-text p, .msg, .message, .chat-text')
  const nick = cleanText(authorEl?.getAttribute('user_nick') || authorEl?.getAttribute('user-nick') || authorEl?.textContent)
  const msg = cleanText(msgEl?.textContent)
  if (!nick || !msg) return null

  return {
    type: 'chat',
    nick,
    userId: cleanUserId(authorEl?.getAttribute('user_id') || authorEl?.getAttribute('user-id')),
    msg,
    balloons: 0,
    amount: 0
  }
}

function sendSoopEvent(parsed) {
  const info = getBroadcastInfo()
  if (!info || info.isVod || !isLivePage()) return

  const event = {
    ...parsed,
    platform: 'soop',
    channelId: info.channelId,
    broadcastId: info.broadcastId,
    timestamp: Date.now()
  }

  chrome.runtime.sendMessage({ type: 'CTRL_HELPER_SOOP_CHAT_EVENT', event }, () => void chrome.runtime.lastError)
}

function scanSoopChat() {
  if (!isLivePage()) return
  document.querySelectorAll('.chatting-list-item, [class*="chatting-list-item"], li[class*="chat"], div[class*="chat"]').forEach(el => {
    const parsed = parseChat(el)
    if (!parsed) return
    const info = getBroadcastInfo()
    const key = `${info?.broadcastId || ''}:${parsed.type}:${parsed.nick}:${parsed.msg}:${parsed.balloons}`
    if (ctrlSoopProcessed.has(key)) return
    ctrlSoopProcessed.add(key)
    if (ctrlSoopProcessed.size > CTRL_SOOP_PROCESSED_LIMIT) {
      ctrlSoopProcessed = new Set([...ctrlSoopProcessed].slice(-Math.floor(CTRL_SOOP_PROCESSED_LIMIT / 2)))
    }
    sendSoopEvent(parsed)
  })
}

function startSoopCollector() {
  injectSoopWsHook()
  window.addEventListener('__CTRL_HELPER_SOOP_WS__', event => {
    const detail = event.detail || {}
    if (detail.type === 'open-created' || detail.type === 'open' || detail.type === 'close' || detail.type === 'error') {
      chrome.runtime.sendMessage({
        type: 'CTRL_HELPER_SOOP_WS_STATUS',
        status: detail.type,
        url: detail.url || ''
      }, () => void chrome.runtime.lastError)
    }
  })

  ctrlSoopObserver = new MutationObserver(() => scanSoopChat())
  ctrlSoopObserver.observe(document.documentElement, { childList: true, subtree: true })
  ctrlSoopScanTimer = setInterval(scanSoopChat, CTRL_SOOP_SCAN_MS)
  setTimeout(scanSoopChat, 1200)
}

window.addEventListener('pagehide', () => {
  if (ctrlSoopScanTimer) clearInterval(ctrlSoopScanTimer)
  ctrlSoopObserver?.disconnect()
})

startSoopCollector()
