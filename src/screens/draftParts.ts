// Черновик «Нового спора» (Р-69): набранное в форме пула, пари, лота и выбора переживает перезагрузку
// страницы и уход с экрана. Лежит строкой JSON в localStorage этого устройства (src/settings.ts) — свой у
// каждой комнаты и у каждого вида. В нём — поля формы, как на экране (люди — номерами, не именами), и номер
// последнего запроса: ответ потерялся, страницу обновили — та же форма уйдёт с тем же номером и второго спора
// не заведёт (Р-13). Негодное на сегодня (прошедший срок, вышедший участник, суммы в прежней валюте) не
// подставляется, а называется словами (notes). Чистые функции без DOM — с тестами (draftParts.test.ts);
// чтение, запись и «Очистить» — useDraft.ts
import { formatDateTime, fromLocalInput } from '../rules/date'
import { MAX_CHOICE_OPTION, MAX_CHOICE_OPTIONS } from '../rules/choice'
import { MAX_EVENT_TEXT, MAX_OUTCOME, MAX_OUTCOMES, MIN_OUTCOMES } from '../rules/event'
import { MAX_LOT_TITLE } from '../rules/lot'
import { offerGuarantor } from '../rules/offer'
import type { PendingRequest } from '../rules/request'
import { savedChoices, savedEvents, savedLots, savedOffers, type SavedRoom } from '../store/db'
import { choiceHref } from './choiceParts'
import { DISPUTE_KINDS, type DisputeKind } from './disputeParts'
import { eventHref, nameOf } from './eventParts'
import { lotHref } from './lotParts'
import { inPlayMember } from './memberParts'
import { offerHref, playingRolesOf } from './offerParts'

export type DraftFields = Record<string, unknown>
// at — когда записан (какой из черновиков комнаты последний); pending — номер последней отправки этой формы
export type StoredDraft = { at: number; fields: DraftFields; pending: PendingRequest | null }

// Поля, которые человек набирает: пусты все — черновика нет. Сроки и выборы кнопками — не в счёт
const TYPED: Record<DisputeKind, string[]> = {
  event: ['condition', 'check', 'own'],
  offer: ['condition', 'check', 'promise', 'theirs', 'amount', 'start', 'step'],
  lot: ['title', 'description', 'start', 'step'],
  choice: ['question', 'options'],
}

export function draftTyped(kind: DisputeKind, fields: DraftFields): boolean {
  return TYPED[kind].some((key) => {
    const x = fields[key]
    return (Array.isArray(x) ? x : [x]).some((t) => typeof t === 'string' && t.trim() !== '')
  })
}

// Что сохранить; набранного нет — null: черновика нет
export function draftToSave(kind: DisputeKind, draft: StoredDraft): string | null {
  return draftTyped(kind, draft.fields) ? JSON.stringify(draft) : null
}

// Сохранённое → черновик; нет, мусор или ничего не набрано — null
export function parseDispute(kind: DisputeKind, raw: string | null): StoredDraft | null {
  if (raw === null) return null
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return null
  }
  if (!isRecord(value) || !isRecord(value.fields) || !draftTyped(kind, value.fields)) return null
  const p = value.pending
  const pending = isRecord(p) && typeof p.form === 'string' && typeof p.requestId === 'string' ? { form: p.form, requestId: p.requestId } : null
  return { at: typeof value.at === 'number' ? value.at : 0, fields: value.fields, pending }
}

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x)
}

// Отправленное стирается, только если сохранено ровно оно: набрали новое, пока шла отправка (или во второй
// вкладке), — новое остаётся
export function draftIsSent(kind: DisputeKind, raw: string | null, sent: DraftFields): boolean {
  const saved = parseDispute(kind, raw)
  return saved !== null && JSON.stringify(saved.fields) === JSON.stringify(sent)
}

// «+ Спор» открывает вид, в котором набирали последним; черновиков нет — null (пул)
export function latestDraftKind(read: (kind: DisputeKind) => string | null): DisputeKind | null {
  let latest: { kind: DisputeKind; at: number } | null = null
  for (const { kind } of DISPUTE_KINDS) {
    const draft = parseDispute(kind, read(kind))
    if (draft && (!latest || draft.at > latest.at)) latest = { kind, at: draft.at }
  }
  return latest?.kind ?? null
}

const SHORT = 40 // суммы, кэф, дата в поле
const text = (fields: DraftFields, key: string, max = SHORT) => (typeof fields[key] === 'string' ? fields[key].slice(0, max) : '')
const textOrNull = (fields: DraftFields, key: string, max = SHORT) => (typeof fields[key] === 'string' ? text(fields, key, max) : null)
function texts(fields: DraftFields, key: string, max: number, least: number, most: number): string[] {
  const x = fields[key]
  const list = (Array.isArray(x) ? x : []).slice(0, most).map((t) => (typeof t === 'string' ? t.slice(0, max) : ''))
  while (list.length < least) list.push('')
  return list
}

// Два срока формы — строками полей datetime-local. Первый прошёл — ставится свежая подсказка (fresh) и говорится
// об этом; второй остался раньше нового первого — тоже свежий. Срока нет или он не дата — подсказка, как в новой форме
type Times = { first: string; second: string }
export function draftTimes(saved: Times, fresh: Times, now: number, names: Times): Times & { note: string | null } {
  const at = fromLocalInput(saved.first)
  const passed = at !== null && at <= now
  const first = at === null || passed ? fresh.first : saved.first
  const end = fromLocalInput(saved.second)
  const late = end === null || (first !== saved.first && end < (fromLocalInput(first) ?? 0))
  const second = late ? fresh.second : saved.second
  if (!passed) return { first, second, note: null }
  const shown = (s: string) => formatDateTime(fromLocalInput(s) ?? now)
  return {
    first,
    second,
    note: late
      ? `Сроки из черновика прошли — поставлены новые: ${names.first} ${shown(first)}, ${names.second} ${shown(second)}.`
      : `Срок «${names.first}» из черновика прошёл — поставлен новый: ${shown(first)}.`,
  }
}

// Суммы — в валюте, в которой их набирали: комната теперь в другой — не подставлять
const NEW_CURRENCY = 'Валюта комнаты сменилась — суммы введите заново.'
const sameCurrency = (fields: DraftFields, room: SavedRoom) => fields.currency === room.currency
const hasSum = (fields: DraftFields, keys: string[]) => keys.some((key) => text(fields, key).trim() !== '')

const player = (room: SavedRoom, id: string) => room.members.some((m) => m.id === id && inPlayMember(m))
const gone = (room: SavedRoom, id: string) => (room.members.some((m) => m.id === id) ? `${nameOf(room, id)} больше не в игре` : 'Участника из черновика больше нет в комнате')

const inRoom = (room: SavedRoom, id: string) => room.members.some((m) => m.id === id && !m.left) // предмет спора: «выбыл» — можно

// Предмет спора пула: вышел из комнаты — «Никто»
export function draftSubject(subject: string, room: SavedRoom): { subject: string; notes: string[] } {
  if (!subject || inRoom(room, subject)) return { subject, notes: [] }
  return { subject: '', notes: [`${gone(room, subject)} — «Предмет спора» снят.`] }
}

// Люди пари: адресат — в игре, предмет — в комнате, гарант — в игре и не сторона; «без гаранта» — есть кому судить; host —
// ведущий, при котором набирали: сменился, а гарант — он по умолчанию, — сказать
export type OfferPeople = { to: string; guarantor: string; none: boolean; subject: string }
export function draftOfferPeople(p: OfferPeople, host: string, room: SavedRoom): OfferPeople & { notes: string[] } {
  const notes: string[] = []
  let { to, guarantor, none, subject } = p
  if (to && (to === room.memberId || !player(room, to))) {
    notes.push(`${gone(room, to)} — пари теперь открытое, примет любой.`)
    to = ''
  }
  if (subject && !inRoom(room, subject)) {
    notes.push(`${gone(room, subject)} — «О ком спор» снято.`)
    subject = ''
  }
  // Гарант стал ведущим — это «ведущий» в форме, тот же человек
  if (guarantor === room.hostId) guarantor = ''
  else if (guarantor && (guarantor === room.memberId || guarantor === to || guarantor === subject || !player(room, guarantor))) {
    notes.push(player(room, guarantor) ? 'Гарант из черновика — теперь сторона спора: выберите другого.' : `${gone(room, guarantor)} — гаранта выберите заново.`)
    guarantor = ''
  } else if (!guarantor && !none && host !== room.hostId) notes.push('Ведущий комнаты сменился — проверьте гаранта.')
  if (none && !offerGuarantor({ to: to || null, guarantor: null, noGuarantor: true, subject: subject || null }, room.memberId, playingRolesOf(room)).ok) {
    notes.push('«Без гаранта» больше не выбрать: судить некому.')
    none = false
  }
  return { to, guarantor, none, subject, notes }
}

// Черновик → поля формы. fresh — сроки новой формы, now — время сервера
type FormTimes = { closes: string; expected: string }
const CLOSES = { first: 'приём до', second: 'исход к' }
function formTimes(fields: DraftFields, fresh: FormTimes, now: number, names: Times) {
  const t = draftTimes({ first: text(fields, 'closes'), second: text(fields, 'expected') }, { first: fresh.closes, second: fresh.expected }, now, names)
  return { closes: t.first, expected: t.second, note: t.note }
}
const said = (...notes: (string | null)[]) => notes.filter((n): n is string => n !== null)

export function restoreEvent(fields: DraftFields, room: SavedRoom, fresh: FormTimes, now: number) {
  const t = formTimes(fields, fresh, now, CLOSES)
  const s = draftSubject(text(fields, 'subject'), room)
  return {
    condition: text(fields, 'condition', MAX_EVENT_TEXT * 2),
    check: text(fields, 'check', MAX_EVENT_TEXT * 2),
    mode: fields.mode === 'own' ? ('own' as const) : ('yes-no' as const),
    own: texts(fields, 'own', MAX_OUTCOME * 2, MIN_OUTCOMES, MAX_OUTCOMES),
    closes: t.closes,
    expected: t.expected,
    subject: s.subject,
    notes: [...said(t.note), ...s.notes],
  }
}

export function restoreOffer(fields: DraftFields, room: SavedRoom, fresh: FormTimes, now: number) {
  const auction = fields.mode === 'auction'
  const t = formTimes(fields, fresh, now, auction && fields.stake !== 'promise' ? { ...CLOSES, first: 'конец торга' } : CLOSES)
  const host = text(fields, 'host')
  const { notes, ...people } = draftOfferPeople(
    { to: auction ? '' : text(fields, 'to'), guarantor: text(fields, 'guarantor'), none: fields.none === true, subject: text(fields, 'subject') },
    host,
    room,
  )
  const money = sameCurrency(fields, room)
  return {
    condition: text(fields, 'condition', MAX_EVENT_TEXT * 2),
    check: text(fields, 'check', MAX_EVENT_TEXT * 2),
    side: fields.side === 'no' ? ('no' as const) : ('yes' as const),
    mode: auction ? ('auction' as const) : ('first' as const),
    stake: fields.stake === 'promise' ? ('promise' as const) : ('money' as const),
    promise: text(fields, 'promise', MAX_EVENT_TEXT * 2),
    theirs: textOrNull(fields, 'theirs', MAX_EVENT_TEXT * 2),
    a: textOrNull(fields, 'a') ?? '1',
    b: textOrNull(fields, 'b') ?? '1',
    amount: money ? text(fields, 'amount') : '',
    start: money ? text(fields, 'start') : '',
    step: money ? textOrNull(fields, 'step') : null,
    closes: t.closes,
    expected: t.expected,
    ...people,
    notes: [...said(t.note, !money && hasSum(fields, ['amount', 'start', 'step']) ? NEW_CURRENCY : null), ...notes],
  }
}

export function restoreLot(fields: DraftFields, room: SavedRoom, fresh: string, now: number) {
  const at = fromLocalInput(text(fields, 'closes'))
  const passed = at !== null && at <= now
  const closes = at === null || passed ? fresh : text(fields, 'closes')
  const money = sameCurrency(fields, room)
  return {
    title: text(fields, 'title', MAX_LOT_TITLE * 2),
    description: text(fields, 'description', MAX_EVENT_TEXT * 2),
    start: money ? text(fields, 'start') : '',
    step: money ? textOrNull(fields, 'step') : null,
    closes,
    notes: said(
      passed ? `Срок «конец торга» из черновика прошёл — поставлен новый: ${formatDateTime(fromLocalInput(fresh) ?? now)}.` : null,
      !money && hasSum(fields, ['start', 'step']) ? NEW_CURRENCY : null,
    ),
  }
}

// Получатель больше не в игре — ведущий, «касса» — подпись прежнего
export function draftRecipient(recipient: string, cashbox: boolean, room: SavedRoom): { recipient: string; cashbox: boolean; notes: string[] } {
  if (player(room, recipient)) return { recipient, cashbox, notes: [] }
  return { recipient: room.hostId, cashbox: false, notes: [`${gone(room, recipient)} — получатель теперь ${nameOf(room, room.hostId)} (ведущий).`] }
}

export function restoreChoice(fields: DraftFields, room: SavedRoom, fresh: { optionsUntil: string; closes: string }, now: number) {
  const t = draftTimes({ first: text(fields, 'optionsUntil'), second: text(fields, 'closes') }, { first: fresh.optionsUntil, second: fresh.closes }, now, {
    first: 'варианты до',
    second: 'вклады до',
  })
  const r = draftRecipient(text(fields, 'recipient') || room.hostId, fields.cashbox === true, room)
  return {
    question: text(fields, 'question', MAX_EVENT_TEXT * 2),
    options: texts(fields, 'options', MAX_CHOICE_OPTION * 2, 2, MAX_CHOICE_OPTIONS),
    recipient: r.recipient,
    cashbox: r.cashbox,
    optionsUntil: t.first,
    closes: t.second,
    notes: [...said(t.note), ...r.notes],
  }
}

// Ответ на отправку потерялся, а спор заведён: в комнате уже есть мой спор с тем же текстом и сроком — его адрес;
// нет — null. Тогда черновик — копия заведённого, и отправлять его второй раз незачем
export function deliveredHref(kind: DisputeKind, fields: DraftFields, room: SavedRoom): string | null {
  const same = (key: string, value: string) => typeof fields[key] === 'string' && fields[key].trim() === value
  const at = (key: string, value: number) => fromLocalInput(text(fields, key)) === value
  const me = room.memberId
  if (kind === 'event') {
    const e = savedEvents(room).find((x) => x.authorId === me && same('condition', x.condition) && same('check', x.check) && at('expected', x.expectedAt))
    return e ? eventHref(room.id, e.id) : null
  }
  if (kind === 'offer') {
    const o = savedOffers(room).find((x) => x.authorId === me && x.counterTo === null && same('condition', x.condition) && same('check', x.check) && at('expected', x.expectedAt))
    return o ? offerHref(room.id, o.id) : null
  }
  if (kind === 'lot') {
    const l = savedLots(room).find((x) => x.sellerId === me && same('title', x.title) && same('description', x.description) && at('closes', x.closesAt))
    return l ? lotHref(room.id, l.id) : null
  }
  const c = savedChoices(room).find((x) => x.authorId === me && same('question', x.question) && at('closes', x.closesAt))
  return c ? choiceHref(room.id, c.id) : null
}
