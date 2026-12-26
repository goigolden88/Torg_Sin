// Хранилище на устройстве — единственный модуль, который трогает IndexedDB (CLAUDE.md).
// База «torgsin», версия схемы — DB_VERSION; каждая новая версия — шаг в upgrade, старые шаги
// не меняются. Настройки устройства (адрес сервера, пароль компании) — не здесь, а в settings.ts
import { currentServer } from '../rules/address'
import {
  isChoiceView,
  isEventView,
  isLotView,
  isOfferView,
  isSettlementView,
  type ChoiceView,
  type EventView,
  type LotView,
  type OfferView,
  type RoomStateResponse,
  type SettlementView,
} from '../rules/protocol'

export const DB_NAME = 'torgsin'
export const DB_VERSION = 2

const ROOMS = 'rooms'
const JOINS = 'joins' // с версии 2

// Своя комната на этом устройстве: ключ телефона и последнее известное с сервера
export type SavedRoom = {
  id: string // номер комнаты
  // Адрес сервера комнаты: у комнаты свой, «Настройки» его не меняют. Прежний адрес сайта значит нынешний
  // (address.ts, Р-68) и сменяется им с первым ответом нового сервера (withState)
  server: string
  memberId: string // мой номер участника
  key: string // ключ телефона: Authorization: Bearer <ключ>
  invite: string | null // токен приглашения; есть только у ведущего — создал комнату здесь или сменил ссылку
  name: string
  currency: string
  hostId: string
  createdAt: number // время сервера, UTC, мс
  // Вышел (left) и «выбыл» (dropped) — как прислал сервер (Р-40, Р-41): поля только добавлены, версия базы та
  // же; у записей до них и у сервера до выкатки полей нет — участник в комнате и в игре
  members: { id: string; name: string; left?: boolean; dropped?: boolean }[]
  savedAt: number // когда записано на устройстве — порядок в «Моих комнатах»
  syncedAt: number | null // последний ответ сервера о комнате; null — ещё не было
  // События-пул — последнее известное с сервера (Р-18). Поле только добавлено, версия базы та же:
  // у записей до него поля нет — «событий нет» до первого ответа сервера
  events?: EventView[]
  // Пари — последнее известное с сервера (этап 3), так же: поле только добавлено, версия базы та же;
  // у записей до него поля нет — «пари нет» до первого ответа сервера
  offers?: OfferView[]
  // Свод расчёта — последнее известное с сервера (этап 5), так же: поле только добавлено, версия базы
  // та же; у записей до него и у сервера до этапа 5 поля нет — расчёта не показываем
  settlement?: SettlementView
  // Лоты — последнее известное с сервера (этап 7, Р-38), так же: поле только добавлено, версия базы та
  // же; у записей до него и у сервера до лотов поля нет — «лотов нет» до первого ответа сервера
  lots?: LotView[]
  // Выборы — последнее известное с сервера (этап 7, Р-39), так же: поле только добавлено, версия базы та
  // же; у записей до него и у сервера до выбора поля нет — «выборов нет» до первого ответа сервера
  choices?: ChoiceView[]
  // Комната закрыта (Р-43): когда (время сервера, UTC, мс) — как прислал сервер. Поле только добавлено,
  // версия базы та же: у записей до него, у открытой и у сервера до выкатки поля нет — открыта
  closedAt?: number
}

// Копия с сервера на устройстве — только то, что проходит проверку протокола: запись, сохранённая
// до нового поля, не отдаётся — экран ждёт ответа сервера, как будто её нет. Хранимое не
// переписывается: следующий ответ сервера ляжет поверх. Общий путь — для событий и (этап 3) пари
export function fresh<T>(saved: unknown, is: (x: unknown) => x is T): T[] {
  return Array.isArray(saved) ? saved.filter(is) : []
}

// События комнаты на устройстве: старая запись без поля — пусто; устаревшее событие — пропущено
export function savedEvents(room: SavedRoom): EventView[] {
  return fresh(room.events, isEventView)
}

// Пари комнаты на устройстве — тем же путём: старая запись без поля — пусто; устаревшее пари — пропущено
export function savedOffers(room: SavedRoom): OfferView[] {
  return fresh(room.offers, isOfferView)
}

// Лоты комнаты на устройстве — тем же путём: старая запись без поля — пусто; устаревший лот — пропущен
export function savedLots(room: SavedRoom): LotView[] {
  return fresh(room.lots, isLotView)
}

// Выборы комнаты на устройстве — тем же путём: старая запись без поля — пусто; устаревший выбор — пропущен
export function savedChoices(room: SavedRoom): ChoiceView[] {
  return fresh(room.choices, isChoiceView)
}

// Свод расчёта на устройстве: нет поля или не проходит проверку протокола — null (расчёта не показываем)
export function savedSettlement(room: SavedRoom): SettlementView | null {
  return isSettlementView(room.settlement) ? room.settlement : null
}

// Ответ сервера о комнате поверх записанного на устройстве (с событиями, пари и сводом); syncedAt —
// сейчас. Сервер без пари (до этапа 3) — пари нет; без свода (до этапа 5) — свода нет, прежний не остаётся;
// без лотов (до этапа 7) — лотов нет; без выборов — выборов нет; открыта (или сервер до Р-43) — поля
// closedAt нет, прежнее не остаётся. Ответил уже нынешний сервер — прежний адрес сайта в записи
// сменяется нынешним (Р-68); свой и запасной — как были
export function withState(room: SavedRoom, state: RoomStateResponse, now: number): SavedRoom {
  const { room: s, members, events, settlement } = state
  const offers = state.offers ?? []
  const lots = state.lots ?? []
  const choices = state.choices ?? []
  const next: SavedRoom = { ...room, server: currentServer(room.server), name: s.name, currency: s.currency, hostId: s.hostId, createdAt: s.createdAt, members, events, offers, lots, choices, settlement, syncedAt: now }
  if (s.closed) next.closedAt = s.closed.at
  else delete next.closedAt
  return next
}

// Заявка на вход по ссылке, которую ещё не впустили: ключ заявки откроет комнату, когда ведущий
// впустит. Впустили — заявка становится комнатой (SavedRoom) и отсюда убирается
export type SavedJoin = {
  roomId: string // номер комнаты
  server: string // адрес сервера комнаты — из ссылки; «Настройки» его не меняют
  invite: string // токен ссылки, по которой подана заявка
  name: string // моё имя в заявке
  memberId: string // номер заявки — он же мой номер участника, когда впустят
  key: string // ключ заявки: Authorization: Bearer <ключ>
  roomName: string // что показала ссылка: название комнаты и имя ведущего
  hostName: string
  status: 'waiting' | 'rejected'
  savedAt: number
}

// Шаги схемы: от версии, которая была на устройстве, до DB_VERSION. Шаг только добавляет:
// записи прежних версий остаются как есть
function upgrade(db: IDBDatabase, from: number): void {
  if (from < 1) db.createObjectStore(ROOMS, { keyPath: 'id' })
  if (from < 2) db.createObjectStore(JOINS, { keyPath: 'roomId' })
}

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export function openDb(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = (e) => upgrade(request.result, e.oldVersion)
    request.onsuccess = () => {
      const db = request.result
      // Другая вкладка открыла базу новой версии — эту закрываем, чтобы не мешать ей
      db.onversionchange = () => db.close()
      resolve(db)
    }
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('База занята другой вкладкой'))
  })
}

export type Store = {
  listRooms(): Promise<SavedRoom[]>
  getRoom(id: string): Promise<SavedRoom | undefined>
  saveRoom(room: SavedRoom): Promise<void>
  // Вышел из комнаты (Р-40): комната уходит из «Моих комнат»; вернуться — по ссылке-приглашению
  removeRoom(id: string): Promise<void>
  listJoins(): Promise<SavedJoin[]>
  getJoin(roomId: string): Promise<SavedJoin | undefined>
  saveJoin(join: SavedJoin): Promise<void>
  // «Убрать» у заявки (Р-65, Р-67): запись уходит с устройства
  removeJoin(roomId: string): Promise<void>
  // Впустили: комната записана, заявка убрана — одной транзакцией
  admitJoin(room: SavedRoom): Promise<void>
  close(): Promise<void>
}

// factory — indexedDB браузера; в тестах — fake-indexeddb
export function createStore(factory: IDBFactory): Store {
  let opened: Promise<IDBDatabase> | null = null
  const db = () => {
    opened ??= openDb(factory).catch((e: unknown) => {
      opened = null // не вышло — в следующий раз попробовать снова
      throw e
    })
    return opened
  }
  const rooms = async (mode: IDBTransactionMode) => (await db()).transaction(ROOMS, mode).objectStore(ROOMS)
  // Запись: готово, когда транзакция завершилась, а не когда принят запрос
  const write = async (names: string[], run: (tx: IDBTransaction) => void) => {
    const tx = (await db()).transaction(names, 'readwrite')
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error ?? new Error('Запись отменена'))
      run(tx)
    })
  }

  return {
    // Новые сверху
    async listRooms() {
      const all = (await done((await rooms('readonly')).getAll())) as SavedRoom[]
      return all.sort((a, b) => b.savedAt - a.savedAt || (a.id < b.id ? 1 : -1))
    },
    async getRoom(id) {
      return (await done((await rooms('readonly')).get(id))) as SavedRoom | undefined
    },
    // По номеру комнаты: повтор той же комнаты не заводит вторую
    async saveRoom(room) {
      await write([ROOMS], (tx) => tx.objectStore(ROOMS).put(room))
    },
    async removeRoom(id) {
      await write([ROOMS], (tx) => tx.objectStore(ROOMS).delete(id))
    },
    // Новые сверху, как комнаты
    async listJoins() {
      const all = (await done((await db()).transaction(JOINS, 'readonly').objectStore(JOINS).getAll())) as SavedJoin[]
      return all.sort((a, b) => b.savedAt - a.savedAt || (a.roomId < b.roomId ? 1 : -1))
    },
    async getJoin(roomId) {
      return (await done((await db()).transaction(JOINS, 'readonly').objectStore(JOINS).get(roomId))) as SavedJoin | undefined
    },
    async saveJoin(join) {
      await write([JOINS], (tx) => tx.objectStore(JOINS).put(join))
    },
    async removeJoin(roomId) {
      await write([JOINS], (tx) => tx.objectStore(JOINS).delete(roomId))
    },
    async admitJoin(room) {
      await write([ROOMS, JOINS], (tx) => {
        tx.objectStore(ROOMS).put(room)
        tx.objectStore(JOINS).delete(room.id)
      })
    },
    async close() {
      if (opened) (await opened).close()
      opened = null
    },
  }
}

let shared: Store | null = null

// Хранилище сайта
export function store(): Store {
  shared ??= createStore(indexedDB)
  return shared
}
