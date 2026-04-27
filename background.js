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

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.type !== 'CTRL_HELPER_GET_COOKIES') return false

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
