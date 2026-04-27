const COOKIE_SOURCES = {
  chzzk: {
    urls: [
      'https://www.naver.com/',
      'https://nid.naver.com/',
      'https://chzzk.naver.com/'
    ],
    domainSuffixes: ['naver.com'],
    names: ['NID_AUT', 'NID_SES']
  },
  soop: {
    urls: [
      'https://www.sooplive.com/',
      'https://login.sooplive.co.kr/',
      'https://live.sooplive.com/',
      'https://www.afreecatv.com/',
      'https://login.afreecatv.com/'
    ],
    domainSuffixes: ['sooplive.com', 'afreecatv.com'],
    names: ['AuthTicket']
  }
}

const RTDB = 'https://ctrl-aceb6-default-rtdb.asia-southeast1.firebasedatabase.app'
const MVP_STORAGE_KEY = 'ctrl_helper_mvp_map'
const RECENT_EVENT_STORAGE_KEY = 'ctrl_helper_recent_events'
const RECENT_EVENT_LIMIT = 500

function cookiesGet(details) {
  return new Promise(resolve => {
    chrome.cookies.get(details, cookie => resolve(cookie || null))
  })
}

function cookiesGetAll(details) {
  return new Promise(resolve => {
    chrome.cookies.getAll(details, cookies => resolve(cookies || []))
  })
}

async function getCookieValue(source, name) {
  for (const url of source.urls) {
    const cookie = await cookiesGet({ url, name })
    if (cookie?.value) return cookie.value
  }

  const cookies = await cookiesGetAll({ name })
  const matched = cookies.find(cookie => {
    const domain = (cookie.domain || '').replace(/^\./, '')
    return source.domainSuffixes.some(suffix => domain === suffix || domain.endsWith(`.${suffix}`))
  })
  return matched?.value || ''
}

async function getChzzkCookies() {
  const source = COOKIE_SOURCES.chzzk
  const [nidAut, nidSes] = await Promise.all([
    getCookieValue(source, 'NID_AUT'),
    getCookieValue(source, 'NID_SES')
  ])
  return { ok: Boolean(nidAut && nidSes), nidAut, nidSes }
}

async function getSoopCookies() {
  const source = COOKIE_SOURCES.soop
  const authTicket = await getCookieValue(source, 'AuthTicket')
  return { ok: Boolean(authTicket), authTicket }
}

function storageGet(keys) {
  return new Promise(resolve => chrome.storage.local.get(keys, resolve))
}

function storageSet(values) {
  return new Promise(resolve => chrome.storage.local.set(values, resolve))
}

function sanitizeChatEvent(event) {
  const now = Date.now()
  const nick = String(event?.nick || event?.username || '').trim()
  const msg = String(event?.msg || event?.message || '').trim()
  const platform = event?.platform || 'soop'
  const broadcastId = String(event?.broadcastId || '').trim()
  const channelId = String(event?.channelId || event?.streamer || '').trim()
  const balloons = parseInt(event?.balloons || event?.balloonCount || 0, 10) || 0
  const amount = parseInt(event?.amount || 0, 10) || (balloons * 100)
  return {
    id: event?.id || `${platform}_${channelId}_${broadcastId}_${now}_${Math.random().toString(36).slice(2, 8)}`,
    platform,
    channelId,
    broadcastId,
    nick,
    msg,
    type: event?.type === 'donation' ? 'donation' : 'chat',
    balloons,
    amount,
    timestamp: event?.timestamp || now,
    time: event?.time || new Date(now).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  }
}

async function isDuplicateEvent(key) {
  if (!key) return false
  const data = await storageGet(RECENT_EVENT_STORAGE_KEY)
  const list = data[RECENT_EVENT_STORAGE_KEY] || []
  if (list.includes(key)) return true
  const next = [...list.slice(-(RECENT_EVENT_LIMIT - 1)), key]
  await storageSet({ [RECENT_EVENT_STORAGE_KEY]: next })
  return false
}

async function rtdbWrite(path, data, method = 'PUT') {
  const response = await fetch(`${RTDB}${path}.json`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  })
  if (!response.ok) throw new Error(`RTDB ${method} ${path} failed: HTTP ${response.status}`)
  return response.json().catch(() => null)
}

async function saveChatEvent(rawEvent) {
  const event = sanitizeChatEvent(rawEvent)
  if (!event.nick && !event.msg) return { ok: false, skipped: 'empty' }
  if (event.type === 'donation' && (!event.nick || event.balloons <= 0)) return { ok: false, skipped: 'invalid-donation' }

  const dedupeKey = `${event.platform}:${event.channelId}:${event.broadcastId}:${event.type}:${event.nick}:${event.msg}:${event.balloons}:${Math.floor(event.timestamp / 1000)}`
  if (await isDuplicateEvent(dedupeKey)) return { ok: true, duplicate: true }

  await rtdbWrite('/chats', event, 'POST')
  if (event.type === 'donation') await updateMvp(event)
  return { ok: true }
}

async function updateMvp(event) {
  const data = await storageGet(MVP_STORAGE_KEY)
  const map = data[MVP_STORAGE_KEY] || {}
  const nick = event.nick
  if (!map[nick]) map[nick] = { youtube: 0, chzzk: 0, soop: 0, toonation: 0 }
  map[nick].soop = (map[nick].soop || 0) + event.amount
  await storageSet({ [MVP_STORAGE_KEY]: map })

  const mvp = Object.entries(map)
    .map(([name, p]) => ({
      name,
      youtube: p.youtube || 0,
      chzzk: p.chzzk || 0,
      soop: p.soop || 0,
      toonation: p.toonation || 0,
      total: (p.youtube || 0) + (p.chzzk || 0) + (p.soop || 0) + (p.toonation || 0)
    }))
    .sort((a, b) => b.total - a.total)[0]

  if (mvp) await rtdbWrite('/mvp', mvp)
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message) return false

  if (message.type === 'CTRL_HELPER_SOOP_CHAT_EVENT') {
    ;(async () => {
      try {
        const result = await saveChatEvent(message.event || {})
        sendResponse(result)
      } catch (error) {
        console.warn('[CTRL Helper] SOOP event save failed:', error)
        sendResponse({ ok: false, error: error?.message || 'SOOP event save failed' })
      }
    })()
    return true
  }

  if (message.type === 'CTRL_HELPER_SOOP_WS_STATUS') {
    chrome.storage.local.set({
      ctrl_helper_soop_ws_status: {
        status: message.status || '',
        url: message.url || '',
        at: Date.now(),
        tabId: sender?.tab?.id || null
      }
    })
    sendResponse({ ok: true })
    return true
  }

  if (message.type !== 'CTRL_HELPER_GET_COOKIES') return false

  ;(async () => {
    try {
      const platform = message.platform || 'all'
      const result = { ok: true }
      if (platform === 'all' || platform === 'chzzk') result.chzzk = await getChzzkCookies()
      if (platform === 'all' || platform === 'soop') result.soop = await getSoopCookies()
      sendResponse(result)
    } catch (error) {
      sendResponse({ ok: false, error: error?.message || 'Could not read browser cookies' })
    }
  })()

  return true
})
