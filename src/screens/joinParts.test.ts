import { IDBFactory } from 'fake-indexeddb'
import { describe, expect, it } from 'vitest'
import type { Result } from '../api'
import { parseInviteLink } from '../rules/link'
import type { RoomStateResponse } from '../rules/protocol'
import { createStore, type SavedJoin, type Store } from '../store/db'
import { admittedRoom, checkJoin, joinHref, joinStatusText, pendingJoins } from './joinParts'

const ROOM = '01JFZZZZZZZZZZZZZZZZZZZZZZ'

function join(extra: Partial<SavedJoin> = {}): SavedJoin {
  return {
    roomId: ROOM,
    server: 'http://localhost:8787',
    invite: 'priglashenie',
    name: 'Боря',
    memberId: 'MB',
    key: 'ключ-заявки',
    roomName: 'Дача',
    hostName: 'Аня',
    status: 'waiting',
    savedAt: 1,
    ...extra,
  }
}

const state: RoomStateResponse = {
  v: 1,
  room: { id: ROOM, name: 'Дача 2026', currency: 'RUB', hostId: 'MA', createdAt: 5 },
  members: [
    { id: 'MA', name: 'Аня' },
    { id: 'MB', name: 'Боря' },
  ],
  me: 'MB',
  events: [],
  now: 10,
}

const admitted: Result<RoomStateResponse> = { ok: true, value: state }
const rejected: Result<RoomStateResponse> = { ok: false, error: 'Ведущий отклонил', status: 403, join: 'rejected' }
const waiting: Result<RoomStateResponse> = { ok: false, error: 'Ждём', status: 403, join: 'waiting' }
const offline: Result<RoomStateResponse> = { ok: false, error: 'Нет связи с сервером', offline: true }
const broken: Result<RoomStateResponse> = { ok: false, error: 'Сервер сломался', status: 500 }

// Хранилище с заявкой и сервер, который отвечает answer; calls — сколько раз спросили
async function setup(answer: Result<RoomStateResponse>, saved = join(), during?: (db: Store) => Promise<void>) {
  const db = createStore(new IDBFactory())
  await db.saveJoin(saved)
  const calls: string[][] = []
  const check = () =>
    checkJoin(
      saved,
      db,
      async (...args) => {
        calls.push(args)
        await during?.(db)
        return answer
      },
      () => 100,
    )
  return { db, calls, check }
}

describe('заявка в «Моих комнатах»: разовая проверка (Р-65)', () => {
  it('впустили — заявка стала комнатой: комната записана, заявки нет; спросили один раз ключом заявки', async () => {
    const { db, calls, check } = await setup(admitted)
    const room = admittedRoom(join(), state, 100)
    expect(await check()).toEqual({ kind: 'admitted', room })
    expect(room).toMatchObject({ id: ROOM, server: 'http://localhost:8787', memberId: 'MB', key: 'ключ-заявки', invite: null, name: 'Дача 2026', savedAt: 100, syncedAt: 100 })
    expect(await db.listRooms()).toEqual([room])
    expect(await db.listJoins()).toEqual([])
    expect(calls).toEqual([['http://localhost:8787', ROOM, 'ключ-заявки']])
  })

  it('впустили, но комната не записалась — заявка цела', async () => {
    const { db } = await setup(admitted)
    // Функцию IndexedDB не запишет — до удаления заявки той же транзакцией дело не доходит
    const bad = { ...admittedRoom(join(), state, 100), name: (() => '') as unknown as string }
    await expect(db.admitJoin(bad)).rejects.toBeDefined()
    expect(await db.listJoins()).toEqual([join()])
    expect(await db.listRooms()).toEqual([])
  })

  it('отклонили — отметка на устройстве; снова не спрашиваем; «Убрать» — записи нет', async () => {
    const { db, check } = await setup(rejected)
    const marked = join({ status: 'rejected' })
    expect(await check()).toEqual({ kind: 'rejected', join: marked })
    expect(await db.listJoins()).toEqual([marked])

    const again = await setup(rejected, marked)
    expect(await again.check()).toEqual({ kind: 'same' })
    expect(again.calls).toEqual([])

    await db.removeJoin(ROOM)
    expect(await db.listJoins()).toEqual([])
  })

  it('нет связи, ещё ждём, другой отказ — заявка цела', async () => {
    for (const answer of [offline, waiting, broken]) {
      const { db, check } = await setup(answer)
      expect(await check()).toEqual({ kind: 'same' })
      expect(await db.listJoins()).toEqual([join()])
      expect(await db.listRooms()).toEqual([])
    }
  })

  it('пока шёл запрос, подали новую заявку — ответ о старой её не трогает', async () => {
    const next = join({ key: 'ключ-новой', memberId: 'MN' })
    for (const answer of [rejected, admitted]) {
      const { db, check } = await setup(answer, join(), (d) => d.saveJoin(next))
      expect(await check()).toEqual({ kind: 'same' })
      expect(await db.listJoins()).toEqual([next])
      expect(await db.listRooms()).toEqual([])
    }
  })

  it('пока шёл запрос, заявку убрали — ответ её не возвращает и комнату не заводит (Р-67)', async () => {
    for (const answer of [rejected, admitted, waiting, offline]) {
      const { db, calls, check } = await setup(answer, join(), (d) => d.removeJoin(ROOM))
      expect(await check()).toEqual({ kind: 'same' })
      expect(calls).toHaveLength(1)
      expect(await db.listJoins()).toEqual([])
      expect(await db.listRooms()).toEqual([])
    }
  })

  it('комната уже на устройстве — не спрашиваем и не заменяем; в списке заявки нет', async () => {
    const { db, calls, check } = await setup(admitted)
    const own = { ...admittedRoom(join(), state, 50), key: 'ключ-телефона' }
    await db.saveRoom(own)
    expect(await check()).toEqual({ kind: 'same' })
    expect(calls).toEqual([])
    expect(await db.listRooms()).toEqual([own])
    expect(pendingJoins([join(), join({ roomId: 'B' })], [own]).map((j) => j.roomId)).toEqual(['B'])
  })

  it('строка: ссылка на тот же экран ожидания с сервером заявки; что с заявкой — словами', () => {
    expect(parseInviteLink(joinHref(join()))).toEqual({ roomId: ROOM, invite: 'priglashenie', server: 'http://localhost:8787' })
    expect(joinHref(join()).startsWith('#/join/')).toBe(true)
    expect(joinStatusText(join())).toBe('ждём, пока ведущий впустит')
    expect(joinStatusText(join({ status: 'rejected' }))).toBe('ведущий отклонил заявку')
  })
})
