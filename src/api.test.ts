import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { claimDevice, fetchBackup, fetchRoom, joinRoom, judgeCourt, placeBet, previewRoom } from './api'
import { DEFAULT_SERVER } from './rules/address'
import { restoreFormerServers, setFormerServers } from './rules/testing'

const OLD = 'https://staryy.example.com'
const SPARE = 'https://zapasnoy.example.com'
const ROOM = '01JFZZZZZZZZZZZZZZZZZZZZZZ'

describe('сервер переехал: запросы по комнате и заявке (Р-68)', () => {
  let calls: { url: string; key: string | null }[] = []
  beforeEach(() => {
    calls = []
    setFormerServers(OLD)
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url, key: new Headers(init.headers).get('Authorization') })
      return new Response('{}', { status: 500 })
    })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    restoreFormerServers()
  })

  // Чтение, заявка, действия, суд, копия — все адреса комнаты строятся одинаково
  async function askAll(server: string) {
    await fetchRoom(server, ROOM, 'klyuch')
    await fetchBackup(server, ROOM, 'klyuch')
    await placeBet(server, ROOM, 'klyuch', 'E1', { outcome: '1', amount: 100, requestId: 'R1' })
    await judgeCourt(server, ROOM, 'klyuch', 'offer', 'O1', { verdict: 'keep', requestId: 'R2' })
    await previewRoom(server, ROOM, 'priglashenie')
    await joinRoom(server, ROOM, { invite: 'priglashenie', name: 'Боря', requestId: 'R3' })
    await claimDevice(server, ROOM, 'token')
  }
  const paths = ['', '/export', '/events/E1/bets', '/offers/O1/judge', '/preview', '/join', '/device/claim'].map((path) => `/rooms/${ROOM}${path}`)

  it('прежний адрес, со слэшем и без, — на нынешний, с тем же ключом; на прежний — ни одного', async () => {
    for (const server of [OLD, OLD + '/']) {
      calls = []
      await askAll(server)
      expect(calls.map((c) => c.url)).toEqual(paths.map((path) => DEFAULT_SERVER + path))
      expect(calls.map((c) => c.key)).toEqual(['Bearer klyuch', 'Bearer klyuch', 'Bearer klyuch', 'Bearer klyuch', null, null, null])
    }
  })

  it('запасной и нынешний — на свой адрес', async () => {
    for (const server of [SPARE, DEFAULT_SERVER]) {
      calls = []
      await askAll(server)
      expect(calls.map((c) => c.url)).toEqual(paths.map((path) => server + path))
    }
  })
})
