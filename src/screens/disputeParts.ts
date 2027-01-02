// «Новый спор» (Р-50, #172): одна форма на четыре вида — вид переключателем «Пул · Пари · Лот · Выбор» вверху.
// Адрес — #/room/<номер>/new (вид — пул); старые адреса видов (…/event|offer|lot|choice/new[?repeat=…])
// открывают ту же форму с нужным видом: ссылки и «Повторить» (Р-58) не ломаются. Здесь же — чем заполнить
// форму повторённого пула, лота и выбора (пари — offerParts). Чистые функции без DOM — с тестами
// (disputeParts.test.ts)
import { AUCTION_MAX } from '../rules/auction'
import { plural } from '../rules/currency'
import { OTHER, yesNoOutcomes } from '../rules/event'
import type { ChoiceView, EventView, LotView } from '../rules/protocol'
import type { SavedRoom } from '../store/db'
import { inPlayMember } from './memberParts'
import { REPEAT_AUCTION_MIN, repeatAuctionTimes, repeatTimes } from './offerParts'

export type DisputeKind = 'event' | 'offer' | 'lot' | 'choice'

// Виды в порядке переключателя: подпись и строка «что это» под ним
export const DISPUTE_KINDS: { kind: DisputeKind; label: string; about: string }[] = [
  { kind: 'event', label: 'Пул', about: 'Пул — все ставят на исходы, банк делят угадавшие' },
  { kind: 'offer', label: 'Пари', about: 'Пари — один на один, с любым кэфом; можно торгом' },
  { kind: 'lot', label: 'Лот', about: 'Лот — торг: кто даст больше к концу' },
  { kind: 'choice', label: 'Выбор', about: 'Выбор — вклады в варианты, побеждает большая сумма' },
]

// Адрес «Нового спора» комнаты; без вида — пул
export function newDisputeHref(roomId: string): string {
  return `#/room/${roomId}/new`
}

// «Новый спор» с видом — адрес, который встаёт при выборе вида переключателем (Р-69)
export function disputeKindHref(roomId: string, kind: DisputeKind): string {
  return `#/room/${roomId}/${kind}/new`
}

export type NewDisputeRoute = { id: string; dispute: DisputeKind; repeat?: string }

// Адрес → «Новый спор» с видом; не он — null. repeat — «Повторить» прошедший спор того же вида (Р-58)
export function newDisputeRoute(hash: string): NewDisputeRoute | null {
  const plain = /^#\/room\/([^/?]+)\/new$/.exec(hash)
  if (plain) return { id: decodeURIComponent(plain[1]), dispute: 'event' }
  const repeat = /^#\/room\/([^/?]+)\/(event|offer|lot|choice)\/new\?repeat=([^/?&]+)$/.exec(hash)
  if (repeat) return { id: decodeURIComponent(repeat[1]), dispute: repeat[2] as DisputeKind, repeat: decodeURIComponent(repeat[3]) }
  const old = /^#\/room\/([^/?]+)\/(event|offer|lot|choice)\/new$/.exec(hash)
  if (old) return { id: decodeURIComponent(old[1]), dispute: old[2] as DisputeKind }
  return null
}

// Подсказка вверху формы «Повторить» (Р-58) — одна у всех видов
export const REPEAT_NOTE = 'Повтор: условия прежние, сроки сдвинуты. Проверьте условие — даты в тексте сами не меняются.'

// Дата исхода дальше года от сегодня — тихая строка у поля: вдруг опечатка в годе. Заводить не мешает. Лет — полных,
// по календарю телефона; ровно через год — ещё не дальше. Ближе или даты нет — null
export function farOutcomeNote(expectedAt: number | null, now: number): string | null {
  if (expectedAt === null) return null
  const to = new Date(expectedAt)
  const from = new Date(now)
  const day = to.getMonth() - from.getMonth() || to.getDate() - from.getDate() // день года раньше или позже сегодняшнего
  const years = to.getFullYear() - from.getFullYear() - (day < 0 ? 1 : 0)
  if (years < 1 || (years === 1 && day === 0)) return null
  return `Исход через ${years} ${plural(BigInt(years), ['год', 'года', 'лет'])} — год верный?`
}

// «Повторить» прошедший пул (Р-58): «Новый спор», вид «Пул», с условиями события eventId
export function repeatEventHref(roomId: string, eventId: string): string {
  return `#/room/${roomId}/event/new?repeat=${encodeURIComponent(eventId)}`
}

// То же у лота и выбора: вид «Лот» с условиями лота lotId, вид «Выбор» — выбора choiceId
export function repeatLotHref(roomId: string, lotId: string): string {
  return `#/room/${roomId}/lot/new?repeat=${encodeURIComponent(lotId)}`
}

export function repeatChoiceHref(roomId: string, choiceId: string): string {
  return `#/room/${roomId}/choice/new?repeat=${encodeURIComponent(choiceId)}`
}

// Форма «Повторить» пула (Р-58) — одна для всех, кто нажал: условие, «как проверяем», исходы в прежнем порядке
// без последнего «Другое» (его добавит сервер, Р-16), предмет спора — если он в игре, сроки — repeatTimes.
// Ставки и уточнения не переносятся
export type RepeatEventForm = {
  condition: string
  check: string
  own: string[] | null // null — «Да / Нет»
  subject: string // '' — никто
  closesAt: number
  expectedAt: number
}
export function repeatEventForm(room: Pick<SavedRoom, 'members'>, e: EventView, now: number): RepeatEventForm {
  const titles = e.outcomes.map((o) => o.title)
  const own = titles[titles.length - 1] === OTHER ? titles.slice(0, -1) : titles
  const subject = room.members.find((m) => m.id === e.subjectId && inPlayMember(m))
  return {
    condition: e.condition,
    check: e.check,
    own: yesNoOutcomes(e.outcomes) ? null : own,
    subject: subject?.id ?? '',
    ...repeatTimes(e, now),
  }
}

// Форма «Повторить» лота (Р-58) — продавцу: название, описание, старт и шаг прежние. Конец торга — та же
// длительность, что назначили при выставлении (продления не в счёт), от «сейчас» — как у торга пари
// (repeatAuctionTimes: вверх до минуты, не меньше 15 минут, не дальше 3 дней). Ставки не переносятся
export type RepeatLotForm = { title: string; description: string; start: number; step: number; closesAt: number }
export function repeatLotForm(l: LotView, now: number): RepeatLotForm {
  const { closesAt } = repeatAuctionTimes({ at: l.at, closesAt: l.closesAt, expectedAt: l.closesAt }, now)
  return { title: l.title, description: l.description, start: l.start, step: l.step, closesAt }
}

const MINUTE = 60 * 1000

// Сроки «Повторить» у выбора (Р-58): длительности обеих фаз прежние, вверх до минуты, от «сейчас» по порядку;
// фаза вариантов — не меньше 15 минут (тает, пока форму правят), вклады считаются от её конца. Вместе — не
// дальше 3 дней, вниз до минуты: укорачивается фаза вариантов; ей уже некуда (15 минут) — остаток берут вклады
export function repeatChoiceTimes(c: Pick<ChoiceView, 'at' | 'optionsUntil' | 'closesAt'>, now: number): { optionsUntil: number; closesAt: number } {
  const up = (ms: number) => Math.ceil(ms / MINUTE) * MINUTE
  const stakes = up(c.closesAt - c.optionsUntil)
  const optionsUntil = up(now + Math.max(REPEAT_AUCTION_MIN, c.optionsUntil - c.at))
  const last = Math.floor((now + AUCTION_MAX) / MINUTE) * MINUTE
  if (optionsUntil + stakes <= last) return { optionsUntil, closesAt: optionsUntil + stakes }
  return { optionsUntil: Math.max(up(now + REPEAT_AUCTION_MIN), last - stakes), closesAt: last }
}

// Форма «Повторить» выбора (Р-58) — одна для всех, кто нажал: вопрос, все варианты по порядку, и добавленные
// другими (меньше двух — пустые поля до двух, как в новой форме), получатель — прежний, если в игре, иначе
// ведущий; «касса» — подпись прежнего получателя. Вклады не переносятся
export type RepeatChoiceForm = {
  question: string
  options: string[]
  recipient: string
  cashbox: boolean
  optionsUntil: number
  closesAt: number
}
export function repeatChoiceForm(room: Pick<SavedRoom, 'hostId' | 'members'>, c: ChoiceView, now: number): RepeatChoiceForm {
  const options = c.options.map((o) => o.title)
  while (options.length < 2) options.push('')
  const same = room.members.some((m) => m.id === c.recipientId && inPlayMember(m))
  return {
    question: c.question,
    options,
    recipient: same ? c.recipientId : room.hostId,
    cashbox: same && c.cashbox,
    ...repeatChoiceTimes(c, now),
  }
}
