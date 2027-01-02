import { describe, expect, it } from 'vitest'
import { toLocalInput } from '../rules/date'
import type { ChoiceView, EventView, LotView, OfferView } from '../rules/protocol'
import type { SavedRoom } from '../store/db'
import {
  deliveredHref,
  draftIsSent,
  draftTimes,
  draftToSave,
  latestDraftKind,
  parseDispute,
  restoreChoice,
  restoreEvent,
  restoreLot,
  restoreOffer,
  type DraftFields,
  type StoredDraft,
} from './draftParts'

// Местное время телефона: суббота 02.01.2027, 12:00
const at = (day: number, hour = 12) => new Date(2027, 0, day, hour).getTime()
const input = (day: number, hour = 12) => toLocalInput(at(day, hour))
const NOW = at(2)
const FRESH = { closes: input(3), expected: input(4) }

const room = (extra: Partial<SavedRoom> = {}): SavedRoom => ({
  id: 'R1',
  server: 'https://example.com',
  memberId: 'A',
  key: 'k',
  invite: null,
  name: 'Дача',
  currency: 'RUB',
  hostId: 'A',
  createdAt: 0,
  members: [
    { id: 'A', name: 'Аня' },
    { id: 'B', name: 'Боря' },
    { id: 'V', name: 'Вера' },
    { id: 'G', name: 'Гена' },
  ],
  savedAt: 0,
  syncedAt: null,
  ...extra,
})
const marked = (id: string, mark: { left?: true; dropped?: true }, extra: Partial<SavedRoom> = {}) =>
  room({ members: room().members.map((m) => (m.id === id ? { ...m, ...mark } : m)), ...extra })

const offer = (extra: DraftFields = {}): DraftFields => ({
  condition: 'Боря подтянется 20 раз',
  check: 'видео в чат',
  side: 'no',
  mode: 'first',
  stake: 'money',
  promise: '',
  theirs: null,
  a: '3',
  b: '1',
  amount: '300',
  start: '',
  step: null,
  to: 'B',
  closes: input(5),
  expected: input(6),
  guarantor: 'V',
  none: false,
  subject: '',
  currency: 'RUB',
  host: 'A',
  ...extra,
})
const event = (extra: DraftFields = {}): DraftFields => ({
  condition: 'Дождь',
  check: '',
  mode: 'own',
  own: ['Ливень', '', 'Морось'],
  closes: input(5),
  expected: input(6),
  subject: '',
  ...extra,
})
const draft = (fields: DraftFields, extra: Partial<StoredDraft> = {}): StoredDraft => ({ at: 1, fields, pending: null, ...extra })

describe('черновик «Нового спора»: запись и разбор', () => {
  it('туда и обратно — то же, с номером последней отправки', () => {
    const d = draft(offer(), { at: 7, pending: { form: 'f', requestId: 'N1' } })
    expect(parseDispute('offer', draftToSave('offer', d))).toEqual(d)
  })

  it('ничего не набрано (только сроки и кнопки) — черновика нет', () => {
    expect(draftToSave('event', draft(event({ condition: ' ', own: ['', ' '], subject: 'B' })))).toBeNull()
    expect(draftToSave('offer', draft(offer({ condition: '', check: '', amount: '' })))).toBeNull()
    expect(draftToSave('offer', draft(offer({ condition: '', check: '', amount: '5' })))).not.toBeNull()
    expect(draftToSave('choice', draft({ question: '', options: ['', 'Карелия'] }))).not.toBeNull()
  })

  it('нет, мусор, чужая форма — null', () => {
    for (const raw of [null, '', '{мусор', 'null', '[]', '"x"', '{}', '{"fields":[]}', '{"fields":{"condition":5}}']) expect(parseDispute('event', raw)).toBeNull()
  })

  it('битый номер отправки — без номера, текст не теряется', () => {
    const raw = JSON.stringify({ at: 'x', fields: event(), pending: { form: 1 } })
    expect(parseDispute('event', raw)).toEqual({ at: 0, fields: event(), pending: null })
  })

  it('стирается только отправленное: набрали новое — остаётся', () => {
    const raw = draftToSave('event', draft(event()))
    expect(draftIsSent('event', raw, event())).toBe(true)
    expect(draftIsSent('event', raw, event({ condition: 'Снег' }))).toBe(false)
    expect(draftIsSent('event', null, event())).toBe(false)
  })

  it('«+ Спор» — вид, в котором набирали последним', () => {
    const saved: Record<string, string | null> = { event: draftToSave('event', draft(event(), { at: 5 })), offer: draftToSave('offer', draft(offer(), { at: 9 })), lot: '{мусор' }
    expect(latestDraftKind((k) => saved[k] ?? null)).toBe('offer')
    expect(latestDraftKind(() => null)).toBeNull()
  })
})

describe('черновик: сроки', () => {
  const names = { first: 'приём до', second: 'исход к' }
  const fresh = { first: input(3), second: input(4) }
  it('впереди — как набрано', () => {
    expect(draftTimes({ first: input(5), second: input(6) }, fresh, NOW, names)).toEqual({ first: input(5), second: input(6), note: null })
  })
  it('первый прошёл, второй впереди — новый только первый, и сказано', () => {
    expect(draftTimes({ first: input(1), second: input(9) }, fresh, NOW, names)).toEqual({
      first: input(3),
      second: input(9),
      note: 'Срок «приём до» из черновика прошёл — поставлен новый: 03.01.2027, 12:00.',
    })
  })
  it('прошли оба или второй раньше нового первого — новые оба', () => {
    for (const second of [input(1, 20), input(2, 20)]) {
      expect(draftTimes({ first: input(1), second }, fresh, NOW, names)).toEqual({
        ...fresh,
        note: 'Сроки из черновика прошли — поставлены новые: приём до 03.01.2027, 12:00, исход к 04.01.2027, 12:00.',
      })
    }
  })
  it('срока нет или не дата — подсказка новой формы', () => {
    expect(draftTimes({ first: '', second: 'завтра' }, fresh, NOW, names)).toEqual({ ...fresh, note: null })
  })
  it('перепутанные человеком — как набрано: об этом скажет проверка формы', () => {
    expect(draftTimes({ first: input(6), second: input(5) }, fresh, NOW, names)).toEqual({ first: input(6), second: input(5), note: null })
  })
})

describe('черновик пари', () => {
  it('всё годно — поля как были, говорить не о чем', () => {
    const { currency: _c, host: _h, ...same } = offer()
    expect(restoreOffer(offer(), room(), FRESH, NOW)).toEqual({ ...same, notes: [] })
  })

  it('адресат вышел или «выбыл» — открытое, и сказано; сторона та же', () => {
    for (const mark of [{ left: true }, { dropped: true }] as const) {
      const f = restoreOffer(offer(), marked('B', mark), FRESH, NOW)
      expect([f.to, f.side, f.notes]).toEqual(['', 'no', ['Боря больше не в игре — пари теперь открытое, примет любой.']])
    }
    expect(restoreOffer(offer({ to: 'X' }), room(), FRESH, NOW).notes).toEqual(['Участника из черновика больше нет в комнате — пари теперь открытое, примет любой.'])
  })

  it('гарант вышел — выбрать заново; стал ведущим — это «ведущий», без слов', () => {
    const f = restoreOffer(offer(), marked('V', { left: true }), FRESH, NOW)
    expect([f.guarantor, f.notes]).toEqual(['', ['Вера больше не в игре — гаранта выберите заново.']])
    const same = restoreOffer(offer({ host: 'G' }), room({ hostId: 'V' }), FRESH, NOW)
    expect([same.guarantor, same.notes]).toEqual(['', []])
  })

  it('ведущий сменился, а гарант — он по умолчанию: сказано', () => {
    expect(restoreOffer(offer({ guarantor: '', host: 'G' }), room({ hostId: 'V' }), FRESH, NOW).notes).toEqual(['Ведущий комнаты сменился — проверьте гаранта.'])
    expect(restoreOffer(offer({ guarantor: '', host: 'V' }), room({ hostId: 'V' }), FRESH, NOW).notes).toEqual([])
  })

  it('предмет спора вышел — снят; «выбыл» — остаётся, как даёт выбрать форма', () => {
    expect(restoreOffer(offer({ subject: 'G' }), marked('G', { left: true }), FRESH, NOW).notes).toEqual(['Гена больше не в игре — «О ком спор» снято.'])
    expect(restoreOffer(offer({ subject: 'G' }), marked('G', { dropped: true }), FRESH, NOW).subject).toBe('G')
  })

  it('«без гаранта», а судить стало некому — снято', () => {
    const none = offer({ guarantor: '', none: true })
    expect(restoreOffer(none, room(), FRESH, NOW).none).toBe(true)
    const two = room({ members: room().members.slice(0, 2) })
    const f = restoreOffer(none, two, FRESH, NOW)
    expect([f.none, f.notes]).toEqual([false, ['«Без гаранта» больше не выбрать: судить некому.']])
  })

  it('валюта комнаты другая — суммы не подставлены, и сказано', () => {
    const f = restoreOffer(offer({ start: '100', step: '10' }), room({ currency: 'USD' }), FRESH, NOW)
    expect([f.amount, f.start, f.step, f.notes]).toEqual(['', '', null, ['Валюта комнаты сменилась — суммы введите заново.']])
    expect(restoreOffer(offer({ amount: '' }), room({ currency: 'USD' }), FRESH, NOW).notes).toEqual([])
  })

  it('торг: адресата нет, срок назван «конец торга»', () => {
    const f = restoreOffer(offer({ mode: 'auction', closes: input(1), expected: input(9) }), room(), FRESH, NOW)
    expect([f.to, f.notes]).toEqual(['', ['Срок «конец торга» из черновика прошёл — поставлен новый: 03.01.2027, 12:00.']])
  })
})

describe('черновик пула, лота и выбора', () => {
  it('пул: варианты — не меньше двух и не больше предела, длина — по полю', () => {
    expect(restoreEvent(event(), room(), FRESH, NOW)).toEqual({ ...event(), notes: [] })
    const f = restoreEvent(event({ own: Array(20).fill('я'.repeat(500)), condition: 'я'.repeat(5000) }), room(), FRESH, NOW)
    expect([f.own.length, f.own[0].length, f.condition.length]).toEqual([6, 80, 600])
    expect(restoreEvent(event({ own: 'мусор' }), room(), FRESH, NOW).own).toEqual(['', ''])
  })
  it('пул: предмет спора вышел — «Никто», и сказано', () => {
    const f = restoreEvent(event({ subject: 'B' }), marked('B', { left: true }), FRESH, NOW)
    expect([f.subject, f.notes]).toEqual(['', ['Боря больше не в игре — «Предмет спора» снят.']])
  })
  it('лот: конец торга прошёл, валюта другая', () => {
    const fields = { title: 'Велосипед', description: '', start: '1000', step: null, closes: input(1), currency: 'RUB' }
    expect(restoreLot(fields, room({ currency: 'USD' }), input(3), NOW)).toEqual({
      title: 'Велосипед',
      description: '',
      start: '',
      step: null,
      closes: input(3),
      notes: ['Срок «конец торга» из черновика прошёл — поставлен новый: 03.01.2027, 12:00.', 'Валюта комнаты сменилась — суммы введите заново.'],
    })
  })
  it('выбор: получатель вышел — ведущий, «касса» снята, и сказано', () => {
    const fields = { question: 'Куда?', options: ['Ладога'], recipient: 'B', cashbox: true, optionsUntil: input(5), closes: input(6) }
    const fresh = { optionsUntil: input(3), closes: input(4) }
    expect(restoreChoice(fields, room(), fresh, NOW)).toEqual({ ...fields, options: ['Ладога', ''], notes: [] })
    const f = restoreChoice(fields, marked('B', { left: true }), fresh, NOW)
    expect([f.recipient, f.cashbox, f.notes]).toEqual(['A', false, ['Боря больше не в игре — получатель теперь Аня (ведущий).']])
  })
})

describe('ответ потерялся, а спор уже в комнате', () => {
  const times = { objection: 1, silence: 1, appeal: 1, court: 1 }
  const saved: OfferView = {
    id: 'O1',
    at: at(1),
    authorId: 'A',
    condition: 'Боря подтянется 20 раз',
    check: 'видео в чат',
    side: 'no',
    odds: { a: 3, b: 1 },
    amount: 30000,
    takerAmount: 10000,
    to: 'B',
    closesAt: at(5),
    expectedAt: at(6),
    guarantorId: 'V',
    counterTo: null,
    subjectId: null,
    guarantorRule: true,
    status: 'open',
    accepted: null,
    withdrawnAt: null,
    closedBy: null,
    outcome: null,
  }
  const found = (extra: Partial<OfferView>, fields = offer()) => deliveredHref('offer', fields, room({ offers: [{ ...saved, ...extra }] }))
  it('пари: мой текст и срок — адрес; чужое, встречное, другой срок или текст — нет', () => {
    expect(found({}, offer({ condition: ' Боря подтянется 20 раз ' }))).toBe('#/room/R1/offer/O1')
    expect(found({ authorId: 'B' })).toBeNull()
    expect(found({ counterTo: 'O0' })).toBeNull()
    expect(found({ expectedAt: at(7) })).toBeNull()
    expect(found({}, offer({ check: 'на слово' }))).toBeNull()
  })
  it('пул, лот и выбор — тем же правилом', () => {
    const e: EventView = {
      id: 'E1', at: at(1), authorId: 'A', condition: 'Дождь', check: 'окно', outcomes: [{ id: '1', title: 'Да' }, { id: '2', title: 'Нет' }],
      closesAt: at(5), expectedAt: at(6), subjectId: null, subjectRule: false, status: 'open', clarifications: [], bets: [], cancelled: null, refunds: [], outcome: null,
    }
    expect(deliveredHref('event', event({ check: 'окно' }), room({ events: [e] }))).toBe('#/room/R1/event/E1')
    expect(deliveredHref('event', event({ check: 'окно' }), room({ events: [{ ...e, authorId: 'B' }] }))).toBeNull()
    const l: LotView = {
      id: 'L1', at: at(1), sellerId: 'A', title: 'Велосипед', description: '', start: 100, step: 10, closesAt: at(3), latestEnd: at(3), endsAt: at(3), times, status: 'open',
      bids: [], best: null, winner: null, amount: null, withdrawnAt: null, handedAt: null, declinedAt: null, disputedAt: null, disputeFrom: null, silenceUntil: null, received: null, closedAt: null,
    }
    expect(deliveredHref('lot', { title: 'Велосипед', description: '', closes: input(3) }, room({ lots: [l] }))).toBe('#/room/R1/lot/L1')
    const c: ChoiceView = {
      id: 'C1', at: at(1), authorId: 'A', question: 'Куда?', recipientId: 'A', cashbox: false, optionsUntil: at(2, 20), closesAt: at(4), latestEnd: at(4), endsAt: at(4), status: 'options',
      failed: null, options: [], stakes: [], winner: null, how: null, draw: null, debts: [], closedAt: null,
    }
    expect(deliveredHref('choice', { question: 'Куда?', closes: input(4) }, room({ choices: [c] }))).toBe('#/room/R1/choice/C1')
  })
})
