// «Новый спор» (Р-50, #172): одна форма на четыре вида — вид переключателем «Пул · Пари · Лот · Выбор» вверху.
// Адрес — #/room/<номер>/new (вид — пул); старые адреса видов (…/event/new, …/offer/new[?repeat=…],
// …/lot/new, …/choice/new) открывают ту же форму с нужным видом: ссылки и «Повторить» торг (Р-37) не
// ломаются. Чистые функции без DOM — с тестами (disputeParts.test.ts)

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

// Адрес → «Новый спор» с видом; не он — null. repeat — «Повторить» не состоявшийся торг (только у пари)
export function newDisputeRoute(hash: string): NewDisputeRoute | null {
  const plain = /^#\/room\/([^/?]+)\/new$/.exec(hash)
  if (plain) return { id: decodeURIComponent(plain[1]), dispute: 'event' }
  const repeat = /^#\/room\/([^/?]+)\/offer\/new\?repeat=([^/?&]+)$/.exec(hash)
  if (repeat) return { id: decodeURIComponent(repeat[1]), dispute: 'offer', repeat: decodeURIComponent(repeat[2]) }
  const old = /^#\/room\/([^/?]+)\/(event|offer|lot|choice)\/new$/.exec(hash)
  if (old) return { id: decodeURIComponent(old[1]), dispute: old[2] as DisputeKind }
  return null
}
