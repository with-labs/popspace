/*
  End-to-end smoke test for a running PopSpace stack (docker compose or yarn dev).

    yarn smoke-test

  It signs in as the admin from the root .env, creates a room, uploads an
  image, creates a notepad through hermes, edits it through unicorn, checks
  that a stranger can't read the notepad or the file, then deletes everything
  it created. Exits with 1 if any check fails.

  By default every service is reached on its own port (8888-8891). Behind the
  single-origin reverse proxy, set SMOKE_BASE_URL=https://popspace.example.com
  and the API, hermes and unicorn are reached under /api, /hermes, /unicorn.
*/
const path = require('path')
const zlib = require('zlib')
const { createRequire } = require('module')

// ws and ShareDB come from unicorn's dependencies
const unicornRequire = createRequire(path.join(__dirname, '..', 'unicorn', 'package.json'))
const WebSocket = unicornRequire('ws')
const ShareDBClient = unicornRequire('sharedb/lib/client')
ShareDBClient.types.register(unicornRequire('rich-text').type)

const base = process.env.SMOKE_BASE_URL && process.env.SMOKE_BASE_URL.replace(/\/$/, '')
const toWs = (url) => url.replace(/^http/, 'ws')
const urls = {
  ui: base || process.env.SMOKE_UI_URL || 'http://localhost:8888',
  api: base ? `${base}/api` : process.env.SMOKE_API_URL || 'http://localhost:8889',
  hermes: base ? `${toWs(base)}/hermes` : process.env.SMOKE_HERMES_URL || 'ws://localhost:8890',
  unicorn: base ? `${base}/unicorn` : process.env.SMOKE_UNICORN_URL || 'http://localhost:8891',
}
const TIMEOUT_MS = 15000

// a 2x2 red PNG, so the API has to run it through sharp for a thumbnail
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEklEQVQImWO4Iyd3R06OAUIBACGmBGH6Pla+AAAAAElFTkSuQmCC',
  'base64'
)

const results = []
const check = async (name, fn) => {
  try {
    const detail = await fn()
    results.push({ name, ok: true })
    console.log(`  ok    ${name}${detail ? ` (${detail})` : ''}`)
  } catch (error) {
    results.push({ name, ok: false })
    console.log(`  FAIL  ${name}: ${error.message}`)
  }
}
const assert = (condition, message) => {
  if (!condition) throw new Error(message)
}
const withTimeout = (promise, label) => Promise.race([
  promise,
  new Promise((_, reject) => setTimeout(() => reject(new Error(`${label} timed out`)), TIMEOUT_MS)),
])

const http = async (url, options = {}) => {
  const res = await withTimeout(fetch(url, { redirect: 'manual', ...options }), url)
  const body = Buffer.from(await res.arrayBuffer())
  return { status: res.status, headers: res.headers, body, text: () => body.toString('utf8') }
}

const api = async (endpoint, token, body) => {
  const headers = { 'content-type': 'application/json' }
  if (token) headers.authorization = `Bearer ${Buffer.from(token).toString('base64')}`
  const res = await http(`${urls.api}${endpoint}`, body === undefined
    ? { headers }
    : { method: 'POST', headers, body: JSON.stringify(body) })
  let json = null
  try { json = JSON.parse(res.text()) } catch (e) {}
  return { status: res.status, json }
}

const newSession = async () => {
  const res = await api('/stub_user', null, {})
  assert(res.json && res.json.sessionToken, `stub_user returned ${res.status}`)
  return res.json.sessionToken
}

const hermesCreateNotepad = (token, roomRoute) => new Promise((resolve, reject) => {
  const socket = new WebSocket(urls.hermes)
  let nextId = 0
  const pending = new Map()
  const send = (kind, payload) => new Promise((res) => {
    const id = `smoke_${nextId++}`
    pending.set(id, res)
    socket.send(JSON.stringify({ id, kind, payload }))
  })
  socket.on('error', reject)
  socket.on('message', async (raw) => {
    const message = JSON.parse(raw.toString())
    if (message.kind === 'system' && message.payload && message.payload.socketReady) {
      try {
        const auth = await send('auth', { token, roomRoute })
        assert(auth.kind !== 'error', `hermes auth failed: ${JSON.stringify(auth.payload)}`)
        const created = await send('createWidget', {
          type: 'NOTEPAD',
          widgetState: { title: 'Smoke test notepad' },
          transform: { position: { x: 0, y: 0 }, size: { width: 400, height: 300 } },
        })
        assert(created.kind === 'widgetCreated', `createWidget returned ${created.kind}: ${JSON.stringify(created.payload)}`)
        resolve(created.payload.widgetId)
      } catch (error) {
        reject(error)
      } finally {
        socket.close()
      }
    } else if (message.requestId && pending.has(message.requestId)) {
      pending.get(message.requestId)(message)
      pending.delete(message.requestId)
    }
  })
})

// joins the room over hermes and runs fn(send, authResponse) on the open socket
const hermesSession = (token, roomRoute, fn) => new Promise((resolve, reject) => {
  const socket = new WebSocket(urls.hermes)
  let nextId = 0
  const pending = new Map()
  const send = (kind, payload) => withTimeout(new Promise((res) => {
    const id = `smoke_${nextId++}`
    pending.set(id, res)
    socket.send(JSON.stringify({ id, kind, payload }))
  }), `hermes ${kind}`)
  socket.on('error', reject)
  socket.on('message', async (raw) => {
    const message = JSON.parse(raw.toString())
    if (message.kind === 'system' && message.payload && message.payload.socketReady) {
      try {
        const auth = await send('auth', { token, roomRoute })
        assert(auth.kind !== 'error', `hermes auth failed: ${JSON.stringify(auth.payload)}`)
        resolve(await fn(send, auth))
      } catch (error) {
        reject(error)
      } finally {
        socket.close()
      }
    } else if (message.requestId && pending.has(message.requestId)) {
      pending.get(message.requestId)(message)
      pending.delete(message.requestId)
    }
  })
})

// a large RGB PNG (a gradient, so it compresses to a small upload) to check that
// the API handles photo-sized wallpapers
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (buffer) => {
  let c = 0xffffffff
  for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
const pngChunk = (type, data) => {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, crc])
}
const makePng = (width, height) => {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2, 0, 0, 0], 8) // 8-bit RGB, no interlace
  const rows = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y++) {
    const row = y * (width * 3 + 1)
    const shade = Math.round((y / height) * 255)
    for (let x = 0; x < width; x++) rows.set([30, 60 + (shade >> 2), shade], row + 1 + x * 3)
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', zlib.deflateSync(rows)),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}
const pngSize = (buffer) => ({ width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) })

const uploadWallpaper = async (token, body, name, type) => {
  const form = new FormData()
  form.append('file', new Blob([body], { type }), name)
  const res = await withTimeout(fetch(`${urls.api}/upload_wallpaper`, {
    method: 'POST',
    headers: { authorization: `Bearer ${Buffer.from(token).toString('base64')}` },
    body: form,
  }), 'upload_wallpaper')
  let json = null
  try { json = await res.json() } catch (e) {}
  return { status: res.status, json }
}

// opens a ShareDB connection to unicorn carrying the session cookie
const unicornDoc = (token, docId) => {
  const socket = new WebSocket(toWs(urls.unicorn), {
    headers: token ? { cookie: `ndl_session=${encodeURIComponent(token)}` } : {},
  })
  const connection = new ShareDBClient.Connection(socket)
  const doc = connection.get('documents', String(docId))
  const call = (method, ...args) => withTimeout(new Promise((resolve, reject) => {
    doc[method](...args, (error) => (error ? reject(error) : resolve()))
  }), `unicorn ${method}`)
  return { doc, call, close: () => socket.close() }
}
const docText = (doc) => doc.data.ops.map((op) => (typeof op.insert === 'string' ? op.insert : '')).join('')

const main = async () => {
  console.log(`PopSpace smoke test: ui ${urls.ui}, api ${urls.api}, hermes ${urls.hermes}, unicorn ${urls.unicorn}\n`)
  const state = {}

  console.log('UI')
  await check('serves the app', async () => {
    const res = await http(`${urls.ui}/`)
    assert(res.status === 200 && res.text().includes('<div id="root">'), `got ${res.status}`)
    state.scripts = [...res.text().matchAll(/src="([^"]+\.js)"/g)].map((m) => m[1])
  })
  await check('serves its scripts with a single React version', async () => {
    assert(state.scripts && state.scripts.length, 'no scripts in index.html')
    const versions = new Set()
    for (const src of state.scripts) {
      const res = await http(new URL(src, urls.ui).href)
      assert(res.status === 200, `${src} returned ${res.status}`)
      for (const m of res.text().matchAll(/"(1[6-9]\.\d+\.\d+)"/g)) versions.add(m[1])
    }
    assert(!versions.has('18.3.1'), 'the bundle contains React 18 next to the app\'s React 17')
    return `${state.scripts.length} scripts`
  })

  console.log('API')
  await check('health and media providers', async () => {
    const health = await http(`${urls.api}/health`)
    assert(health.status === 200, `/health returned ${health.status}`)
    const providers = await api('/media_providers')
    assert(providers.json && providers.json.success, `/media_providers returned ${providers.status}`)
  })
  await check('creates a session', async () => {
    state.token = await newSession()
    const actor = await api('/actor', state.token)
    assert(actor.json && actor.json.actor, `/actor returned ${actor.status}`)
    return `actor ${actor.json.actor.actorId}`
  })
  await check('admin login', async () => {
    const { ADMIN_USERNAME: username, ADMIN_PASSWORD: password } = process.env
    assert(username && password, 'ADMIN_USERNAME / ADMIN_PASSWORD are not set')
    const res = await api('/admin_login', state.token, { username, password })
    assert(res.json && res.json.actor && res.json.actor.admin, `admin_login returned ${res.status}: ${res.json && res.json.message}`)
  })
  await check('creates a room', async () => {
    const res = await api('/create_meeting', state.token, { templateName: 'new' })
    const room = res.json && res.json.newMeeting
    assert(room && room.route && room.roomId, `create_meeting returned ${res.status}: ${res.json && res.json.message}`)
    state.room = room
    const list = await api('/admin/rooms', state.token)
    assert(list.json && list.json.rooms.some((r) => String(r.roomId) === String(room.roomId)), 'new room missing from /admin/rooms')
    return room.route
  })
  await check('uploads an image and serves it back to its owner only', async () => {
    assert(state.room, 'no room')
    const form = new FormData()
    form.append('roomRoute', state.room.route)
    form.append('file', new Blob([PNG], { type: 'image/png' }), 'smoke.png')
    const res = await withTimeout(fetch(`${urls.api}/upload_file`, {
      method: 'POST',
      headers: { authorization: `Bearer ${Buffer.from(state.token).toString('base64')}` },
      body: form,
    }), 'upload_file')
    const json = await res.json()
    assert(json.file && json.file.url, `upload_file returned ${res.status}: ${json.message}`)
    state.file = json.file
    // the thumbnail and dominant color come from sharp
    assert(json.file.thumbnailUrl && json.file.dominantColor, 'no thumbnail or dominant color, so sharp did not process the image')
    const ownerCookie = { cookie: `ndl_session=${encodeURIComponent(state.token)}` }
    const owner = await http(new URL(json.file.url, urls.api).href, { headers: ownerCookie })
    assert(owner.status === 200 && owner.body.equals(PNG), `owner download returned ${owner.status}`)
    const thumbnail = await http(new URL(json.file.thumbnailUrl, urls.api).href, { headers: ownerCookie })
    assert(thumbnail.status === 200 && thumbnail.body.subarray(1, 4).toString() === 'PNG', `thumbnail returned ${thumbnail.status}`)
    const strangerCookie = { cookie: `ndl_session=${encodeURIComponent(await newSession())}` }
    const stranger = await http(new URL(json.file.url, urls.api).href, { headers: strangerCookie })
    assert(stranger.status >= 400, `a stranger could download the file (${stranger.status})`)
    return `color ${json.file.dominantColor}, stranger got ${stranger.status}`
  })

  console.log('hermes')
  await check('health', async () => {
    const res = await http(`${urls.hermes.replace(/^ws/, 'http')}/health`)
    assert(res.status === 200, `got ${res.status}`)
  })
  await check('joins the room and creates a notepad', async () => {
    assert(state.room, 'no room')
    state.widgetId = await withTimeout(hermesCreateNotepad(state.token, state.room.route), 'hermes')
    return `widget ${state.widgetId}`
  })

  console.log('wallpapers')
  await check('uploads a large photo-sized wallpaper', async () => {
    const image = makePng(6000, 4000)
    const res = await uploadWallpaper(state.token, image, 'smoke wallpaper (6000x4000).png', 'image/png')
    const wallpaper = res.json && res.json.wallpaper
    assert(wallpaper && wallpaper.url, `upload_wallpaper returned ${res.status}: ${res.json && res.json.message}`)
    state.wallpaper = wallpaper
    assert(wallpaper.category === 'userUploads', `category is ${wallpaper.category}`)
    assert(/^rgb\(\d+, \d+, \d+\)$/.test(wallpaper.dominantColor || ''), `dominant color is ${wallpaper.dominantColor}`)
    // the canvas shows the original, so it must come back unchanged
    const original = await http(new URL(wallpaper.url, urls.api).href)
    assert(original.status === 200 && original.body.equals(image), `original returned ${original.status}`)
    const thumbnail = await http(new URL(wallpaper.thumbnailUrl, urls.api).href)
    assert(thumbnail.status === 200, `thumbnail returned ${thumbnail.status}`)
    const thumbSize = pngSize(thumbnail.body)
    assert(thumbSize.width <= 200 && thumbSize.height <= 200, `thumbnail is ${thumbSize.width}x${thumbSize.height}`)
    return `${(image.length / 1024).toFixed(0)} KB, thumbnail ${thumbSize.width}x${thumbSize.height}, color ${wallpaper.dominantColor}`
  })
  await check('lists the upload in its owner\'s wallpapers only', async () => {
    assert(state.wallpaper, 'no wallpaper')
    const own = await api('/list_wallpapers', state.token)
    assert(own.json && own.json.wallpapers.some((w) => w.id === state.wallpaper.id), 'missing from the owner\'s list')
    const other = await api('/list_wallpapers', await newSession())
    assert(other.json && !other.json.wallpapers.some((w) => w.id === state.wallpaper.id), 'listed for another user')
  })
  await check('only the owner can delete a wallpaper, and its file survives others\' attempts', async () => {
    assert(state.wallpaper, 'no wallpaper')
    const res = await api('/delete_wallpaper', await newSession(), { wallpaperId: state.wallpaper.id })
    assert(res.status === 403, `another user's delete returned ${res.status}`)
    const original = await http(new URL(state.wallpaper.url, urls.api).href)
    assert(original.status === 200, `the file is gone after a refused delete (${original.status})`)
    const missing = await api('/delete_wallpaper', state.token, { wallpaperId: 999999999 })
    assert(missing.status === 404, `deleting a missing wallpaper returned ${missing.status}`)
  })
  await check('rejects files that are not JPG, PNG or WebP images', async () => {
    const text = await uploadWallpaper(state.token, Buffer.from('not an image at all'), 'notes.png', 'image/png')
    assert(text.status === 400, `a text file disguised as PNG returned ${text.status}`)
    const gif = await uploadWallpaper(state.token, Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00;'), 'a.gif', 'image/gif')
    assert(gif.status === 400, `a GIF returned ${gif.status}`)
    const broken = Buffer.concat([PNG.subarray(0, 40), Buffer.alloc(40)])
    const damaged = await uploadWallpaper(state.token, broken, 'damaged.png', 'image/png')
    assert(damaged.status === 400, `a damaged PNG returned ${damaged.status}`)
    return 'text, GIF and damaged PNG refused'
  })
  await check('saves the wallpaper and its scaling for everyone who joins', async () => {
    assert(state.room && state.wallpaper, 'no room or wallpaper')
    await withTimeout(hermesSession(state.token, state.room.route, async (send, auth) => {
      const set = await send('updateWallpaper', { wallpaperId: state.wallpaper.id })
      assert(set.kind !== 'error', `updateWallpaper failed: ${JSON.stringify(set.payload)}`)
      const roomState = { ...auth.payload.roomData.state, wallpaperFit: 'fit', wallpaperSize: 'large', wallpaperRepeats: false }
      const saved = await send('updateRoomState', roomState)
      assert(saved.kind === 'roomStateUpdated', `updateRoomState returned ${saved.kind}`)
    }), 'hermes')
    return withTimeout(hermesSession(state.token, state.room.route, async (_, auth) => {
      const { state: roomState, wallpaper } = auth.payload.roomData
      assert(wallpaper && String(wallpaper.id) === String(state.wallpaper.id), 'the room lost its wallpaper')
      assert(roomState.wallpaperFit === 'fit' && roomState.wallpaperSize === 'large', `saved ${roomState.wallpaperFit} / ${roomState.wallpaperSize}`)
      assert(roomState.wallpaperRepeats === false, 'the legacy repeat flag changed')
      return `${roomState.wallpaperFit}, ${roomState.wallpaperSize}`
    }), 'hermes')
  })

  console.log('unicorn')
  await check('health, no X-Powered-By, image optimizer closed', async () => {
    const res = await http(`${urls.unicorn}/health`)
    assert(res.status === 200, `/health returned ${res.status}`)
    assert(!res.headers.get('x-powered-by'), `X-Powered-By: ${res.headers.get('x-powered-by')}`)
    const image = await http(`${urls.unicorn}/_next/image?url=%2Ffavicon.png&w=64&q=75`)
    assert(image.status === 404, `/_next/image returned ${image.status}`)
  })
  if (!base) {
    // behind the proxy the standalone editor page's /_next assets aren't routed to unicorn
    await check('editor page and its Next.js assets', async () => {
      const page = await http(`${urls.unicorn}/?docId=1`)
      assert(page.status === 200, `page returned ${page.status}`)
      const assets = [...new Set([...page.text().matchAll(/\/_next\/static\/[^"]+\.js/g)].map((m) => m[0]))]
      assert(assets.length, 'no Next.js scripts on the page')
      for (const asset of assets) {
        const res = await http(`${urls.unicorn}${asset}`)
        assert(res.status === 200, `${asset} returned ${res.status}`)
      }
      return `${assets.length} assets`
    })
  }
  await check('room member edits the notepad and the edit is saved', async () => {
    assert(state.widgetId, 'no notepad')
    const writer = unicornDoc(state.token, state.widgetId)
    try {
      await writer.call('fetch')
      if (!writer.doc.type) await writer.call('create', [{ insert: '\n' }], 'rich-text')
      await writer.call('submitOp', [{ insert: 'smoke test ' }])
    } finally {
      writer.close()
    }
    const reader = unicornDoc(state.token, state.widgetId)
    try {
      await reader.call('fetch')
      assert(docText(reader.doc).startsWith('smoke test '), `read back "${docText(reader.doc)}"`)
      return `version ${reader.doc.version}`
    } finally {
      reader.close()
    }
  })
  await check('stranger and anonymous clients are refused', async () => {
    assert(state.widgetId, 'no notepad')
    for (const [who, token] of [['stranger', await newSession()], ['anonymous', null]]) {
      const client = unicornDoc(token, state.widgetId)
      try {
        const error = await client.call('fetch').then(() => null, (e) => e)
        assert(error && error.code === 'ERR_FORBIDDEN', `${who} could read the notepad`)
      } finally {
        client.close()
      }
    }
  })

  console.log('cleanup')
  await check('deletes what the test created', async () => {
    if (state.file) {
      const res = await api('/delete_file', state.token, { fileId: state.file.id })
      assert(res.status === 200, `delete_file returned ${res.status}`)
    }
    if (state.wallpaper) {
      const res = await api('/delete_wallpaper', state.token, { wallpaperId: state.wallpaper.id })
      assert(res.status === 200, `delete_wallpaper returned ${res.status}`)
    }
    if (state.room) {
      const res = await api('/admin/delete_room', state.token, { roomId: state.room.roomId })
      assert(res.status === 200, `delete_room returned ${res.status}`)
    }
    if (state.token) await api('/admin_logout', state.token, {})
  })

  const failed = results.filter((r) => !r.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  process.exit(failed.length ? 1 : 0)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
