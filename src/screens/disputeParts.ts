// «Новый спор» (Р-50, #172): одна форма на четыре вида — вид переключателем «Пул · Пари · Лот · Выбор» вверху.
// Адрес — #/room/<номер>/new (вид — пул); старые адреса видов (…/event/new[?repeat=…],
// …/offer/new[?repeat=…], …/lot/new, …/choice/new) открывают ту же форму с нужным видом: ссылки и «Повторить»
// пула и пари (Р-58) не ломаются. Здесь же — чем заполнить форму повторённого пула. Чистые функции без DOM —
// с тестами (disputeParts.test.ts)
import { OTHER, yesNoOutcomes } from '../rules/event'
import type { EventView } from '../rules/protocol'
import type { SavedRoom } from '../store/db'
import { inPlayMember } from './memberParts'
import { repeatTimes } from './offerParts'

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

export type NewDisputeRoute = { id: string; dispute: DisputeKind; repeat?: string }

// Адрес → «Новый спор» с видом; не он — null. repeat — «Повторить» прошедший спор (Р-58; у пула и пари)
export function newDisputeRoute(hash: string): NewDisputeRoute | null {
  const plain = /^#\/room\/([^/?]+)\/new$/.exec(hash)
  if (plain) return { id: decodeURIComponent(plain[1]), dispute: 'event' }
  const repeat = /^#\/room\/([^/?]+)\/(event|offer)\/new\?repeat=([^/?&]+)$/.exec(hash)
  if (repeat) return { id: decodeURIComponent(repeat[1]), dispute: repeat[2] as DisputeKind, repeat: decodeURIComponent(repeat[3]) }
  const old = /^#\/room\/([^/?]+)\/(event|offer|lot|choice)\/new$/.exec(hash)
  if (old) return { id: decodeURIComponent(old[1]), dispute: old[2] as DisputeKind }
  return null
}

// Подсказка вверху формы «Повторить» (Р-58) — одна у пула и пари
export const REPEAT_NOTE = 'Повтор: условия прежние, сроки сдвинуты. Проверьте условие — даты в тексте сами не меняются.'

// «Повторить» прошедший пул (Р-58): «Новый спор», вид «Пул», с условиями события eventId
export function repeatEventHref(roomId: string, eventId: string): string {
  return `#/room/${roomId}/event/new?repeat=${encodeURIComponent(eventId)}`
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
