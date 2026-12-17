// Площадка сцены ролика: свой запасной сервер комнат в памяти (часы сдвигаются — сроки исхода и суда
// без ожидания), выдуманная комната «Дача» с участниками и их телефоны. Споры до съёмки заводятся
// запросами к серверу в обход экрана — как в сценариях снимков (scripts/shots/).
import { api, PASSWORD, type Cdp, type RoomsServer, type ServerModule } from '../shots/common.ts'
import { Phone, SITE } from './phone.ts'

export const HOUR = 60 * 60 * 1000
export const DAY = 24 * HOUR

export type Person = { name: string; memberId: string; key: string }
export type RoomState = {
  events: { id: string; outcome: { court?: Court } | null }[]
  offers: { id: string; outcome: { court?: Court } | null }[]
}
type Court = { seats: { member: string | null }[]; candidates: string[] }

export type Stage = {
  server: RoomsServer
  roomId: string
  invite: string
  rooms: string // путь комнаты на сервере
  href: string // адрес комнаты на сайте
  inviteHref: string
  people: Record<string, Person>
  now: () => number // часы сервера
  skip: (ms: number) => void // перевести часы сервера вперёд
  post: <T>(path: string, who: string, body: object) => Promise<T>
  state: () => Promise<RoomState>
  byId: (memberId: string) => Person
  phone: (name: string) => Promise<Phone>
  guest: (name: string) => Promise<Phone> // телефон без комнаты — для входа по ссылке
  close: () => Promise<void>
}

export type StageOptions = { name?: string; currency?: string; members?: string[]; settleMode?: string; seed?: string }

export async function openStage(cdp: Cdp, startServer: ServerModule['startServer'], options: StageOptions = {}): Promise<Stage> {
  let shift = 0
  const seed = options.seed ?? '5eed0063a1b2c3d4'
  const server = await startServer({ file: ':memory:', password: PASSWORD, port: 0, now: () => Date.now() + shift, seed: () => seed })
  const room = await api<{ roomId: string; invite: string; key: string; memberId: string }>(server, '/rooms', '', {
    password: PASSWORD,
    name: options.name ?? 'Дача',
    currency: options.currency ?? 'RUB',
    hostName: 'Аня',
    ...(options.settleMode ? { settleMode: options.settleMode } : {}),
  })
  const rooms = `/rooms/${room.roomId}`
  const people: Record<string, Person> = { Аня: { name: 'Аня', memberId: room.memberId, key: room.key } }
  for (const name of options.members ?? ['Боря', 'Вера', 'Гена', 'Дима', 'Лиза']) {
    const j = await api<{ memberId: string; key: string }>(server, `${rooms}/join`, '', { invite: room.invite, name })
    await api(server, `${rooms}/admit`, room.key, { request: j.memberId })
    people[name] = { name, ...j }
  }
  const query = `?server=${encodeURIComponent(server.url)}`
  const stage: Stage = {
    server,
    roomId: room.roomId,
    invite: room.invite,
    rooms,
    href: `${SITE}#/room/${room.roomId}`,
    inviteHref: `${SITE}#/join/${room.roomId}/${room.invite}${query}`,
    people,
    now: () => Date.now() + shift,
    skip: (ms) => {
      shift += ms
    },
    post: (path, who, body) => api(server, rooms + path, people[who].key, body),
    state: async () => (await (await fetch(server.url + rooms, { headers: { Authorization: 'Bearer ' + room.key } })).json()) as RoomState,
    byId: (memberId) => Object.values(people).find((p) => p.memberId === memberId) as Person,
    phone: async (name) => {
      const { token } = await api<{ token: string }>(server, `${rooms}/device`, people[name].key, {})
      const phone = await Phone.open(cdp, name)
      await phone.goto(`${SITE}#/device/${room.roomId}/${token}${query}`)
      await phone.press('Открыть комнату здесь')
      await phone.waitText('Участники')
      return phone
    },
    guest: (name) => Phone.open(cdp, name),
    close: () => server.close(),
  }
  return stage
}
