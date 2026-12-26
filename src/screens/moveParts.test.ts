import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchRoom, OFFLINE, type Failure } from '../api'
import { DEFAULT_SERVER } from '../rules/address'
import { PROTOCOL_VERSION, type RoomStateResponse } from '../rules/protocol'
import { restoreFormerServers, setFormerServers } from '../rules/testing'
import { createStore, store, type SavedJoin, type SavedRoom } from '../store/db'
import { checkJoin } from './joinParts'
import { MOVED_NO_ACCESS, MOVED_NO_ROOM, OFFLINE_SHOWN, roomFailText } from './moveParts'
import { refreshStale } from './useSavedRooms'

const OLD = 'https://staryy.example.com'
const SPARE = 'https://zapasnoy.example.com'
const ROOM = '01JFZZZZZZZZZZZZZZZZZZZZZZ'

const noRoom: Failure = { ok: false, error: 'Нет такой комнаты', status: 404 }
const wrongKey: Failure = { ok: false, error: 'Нет доступа: этот телефон не участник комнаты', status: 403 }
const waiting: Failure = { ok: false, error: 'Ждём, пока ведущий впустит', status: 403, join: 'waiting' }
const offline: Failure = { ok: false, error: OFFLINE, offline: true }
const broken: Failure = { ok: false, error: 'Ошибка сервера — попробуйте ещё раз', status: 500 }

describe('слова об отказе на экранах комнаты (Р-68)', () => {
  beforeEach(() => setFormerServers(OLD))
  afterEach(restoreFormerServers)

  it('с нового сервера комната ещё не отвечала: её нет — «переехал»', () => {
    expect(roomFailText(OLD, noRoom)).toBe(MOVED_NO_ROOM)
    expect(MOVED_NO_ROOM).toBe('Сервер ТоргСина переехал, этой комнаты на нём пока нет — показано последнее известное. Напишите ведущему')
  })
  it('этого телефона в ней нет — к отказу сервера добавлено; впустили после копии (заявка ждёт) — тоже', () => {
    expect(roomFailText(OLD, wrongKey)).toBe(
      'Нет доступа: этот телефон не участник комнаты. Сервер переехал: если вы вошли в последние сутки, вход мог не попасть в копию — напишите ведущему',
    )
    expect(roomFailText(OLD, waiting)).toBe(`Ждём, пока ведущий впустит. ${MOVED_NO_ACCESS}`)
  })
  it('нет сети и другой отказ — про переезд ни слова', () => {
    expect(roomFailText(OLD, offline)).toBe(OFFLINE_SHOWN)
    expect(roomFailText(OLD, broken)).toBe(broken.error)
  })
  it('уже ответила с нового (адрес нынешний), свой и запасной — отказы как были', () => {
    for (const server of [DEFAULT_SERVER, SPARE]) {
      for (const failure of [noRoom, wrongKey, waiting, broken]) expect(roomFailText(server, failure)).toBe(failure.error)
      expect(roomFailText(server, offline)).toBe(OFFLINE_SHOWN)
    }
  })
})

describe('сервер переехал: запись на устройстве после ответа (Р-68)', () => {
  const state: RoomStateResponse = {
    v: PROTOCOL_VERSION,
    room: { id: ROOM, name: 'Дача 2026', currency: 'RUB', hostId: 'MA', createdAt: 5 },
    members: [
      { id: 'MA', name: 'Аня' },
      { id: 'MB', name: 'Боря' },
    ],
    me: 'MB',
    events: [],
    now: 10,
  }
  const room: SavedRoom = {
    id: ROOM,
    server: OLD,
    memberId: 'MB',
    key: 'klyuch',
    invite: null,
    name: 'Дача 2026',
    currency: 'RUB',
    hostId: 'MA',
    createdAt: 5,
    members: [],
    savedAt: 1,
    syncedAt: 1,
  }
  const join: SavedJoin = {
    roomId: ROOM,
    server: OLD,
    invite: 'priglashenie',
    name: 'Боря',
    memberId: 'MB',
    key: 'klyuch',
    roomName: 'Дача',
    hostName: 'Аня',
    status: 'waiting',
    savedAt: 1,
  }

  // answer null — нет сети; hosts — куда ходили
  let hosts: string[] = []
  function serve(answer: { status: number; body: object } | null) {
    vi.stubGlobal('fetch', async (url: string) => {
      hosts.push(new URL(url).origin)
      if (!answer) throw new TypeError('Failed to fetch')
      return Response.json(answer.body, { status: answer.status })
    })
  }
  const refuse = (failure: Failure) => ({ status: failure.status!, body: { v: PROTOCOL_VERSION, error: failure.error, ...(failure.join ? { join: failure.join } : {}) } })

  beforeEach(() => {
    hosts = []
    setFormerServers(OLD)
    vi.stubGlobal('indexedDB', new IDBFactory())
  })
  afterEach(async () => {
    await store().close()
    vi.unstubAllGlobals()
    restoreFormerServers()
  })

  it('комната: ответила — адрес нынешний, ключ тот же; нет сети, 404 и 403 — запись прежняя', async () => {
    const shown: SavedRoom[] = []
    // Одно хранилище сайта на файл тестов (store) — комната пишется заново перед каждым ответом
    for (const answer of [null, refuse(noRoom), refuse(wrongKey)]) {
      serve(answer)
      await store().saveRoom(room)
      await refreshStale([room], (r) => shown.push(r))
      expect(await store().listRooms()).toEqual([room])
    }
    expect(shown).toEqual([])
    serve({ status: 200, body: state })
    await refreshStale([room], (r) => shown.push(r))
    const [saved, ...rest] = await store().listRooms()
    expect(rest).toEqual([])
    expect(saved).toMatchObject({ server: DEFAULT_SERVER, key: 'klyuch', memberId: 'MB', savedAt: 1 })
    expect(shown).toEqual([saved])
    expect(new Set(hosts)).toEqual(new Set([DEFAULT_SERVER]))
  })

  it('заявка: проверяется на новом; впустили — комната с нынешним адресом; нет сети, 404 и 403 — прежняя', async () => {
    const db = createStore(new IDBFactory())
    await db.saveJoin(join)
    for (const answer of [null, refuse(noRoom), refuse(wrongKey), refuse(waiting)]) {
      serve(answer)
      expect(await checkJoin(join, db, fetchRoom, () => 100)).toEqual({ kind: 'same' })
      expect(await db.listJoins()).toEqual([join])
    }
    serve({ status: 200, body: state })
    expect((await checkJoin(join, db, fetchRoom, () => 100)).kind).toBe('admitted')
    expect(await db.listJoins()).toEqual([])
    expect(await db.listRooms()).toMatchObject([{ id: ROOM, server: DEFAULT_SERVER, key: 'klyuch', memberId: 'MB' }])
    expect(new Set(hosts)).toEqual(new Set([DEFAULT_SERVER]))
  })
})
