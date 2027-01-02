import { describe, expect, it } from 'vitest'
import { checkChoiceTimes } from '../rules/choice'
import { OTHER } from '../rules/event'
import { checkLotTimes } from '../rules/lot'
import type { ChoiceView, EventView, LotView } from '../rules/protocol'
import type { SavedRoom } from '../store/db'
import {
  DISPUTE_KINDS,
  disputeKindHref,
  farOutcomeNote,
  newDisputeHref,
  newDisputeRoute,
  repeatChoiceForm,
  repeatChoiceHref,
  repeatChoiceTimes,
  repeatEventForm,
  repeatEventHref,
  repeatLotForm,
  repeatLotHref,
} from './disputeParts'

const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

describe('«Новый спор»: адреса', () => {
  it('свой адрес — пул', () => {
    expect(newDisputeHref('R1')).toBe('#/room/R1/new')
    expect(newDisputeRoute('#/room/R1/new')).toEqual({ id: 'R1', dispute: 'event' })
  })

  it('старые адреса видов открывают ту же форму с нужным видом', () => {
    expect(newDisputeRoute('#/room/R1/event/new')).toEqual({ id: 'R1', dispute: 'event' })
    expect(newDisputeRoute('#/room/R1/offer/new')).toEqual({ id: 'R1', dispute: 'offer' })
    expect(newDisputeRoute('#/room/R1/lot/new')).toEqual({ id: 'R1', dispute: 'lot' })
    expect(newDisputeRoute('#/room/R1/choice/new')).toEqual({ id: 'R1', dispute: 'choice' })
  })

  it('вид, выбранный переключателем, — в адресе и после перезагрузки тот же (Р-69)', () => {
    for (const { kind } of DISPUTE_KINDS) expect(newDisputeRoute(disputeKindHref('R1', kind))).toEqual({ id: 'R1', dispute: kind })
  })

  it('«Повторить» торг (Р-37) — пари с номером исходного', () => {
    expect(newDisputeRoute('#/room/R1/offer/new?repeat=O%201')).toEqual({ id: 'R1', dispute: 'offer', repeat: 'O 1' })
  })

  it('«Повторить» пул (Р-58) — пул с номером исходного; номер с кодированными знаками — раскодирован', () => {
    expect(repeatEventHref('R1', 'E1')).toBe('#/room/R1/event/new?repeat=E1')
    expect(newDisputeRoute('#/room/R1/event/new?repeat=E1')).toEqual({ id: 'R1', dispute: 'event', repeat: 'E1' })
    expect(newDisputeRoute(repeatEventHref('R1', 'E 1/?&я'))).toEqual({ id: 'R1', dispute: 'event', repeat: 'E 1/?&я' })
    expect(newDisputeRoute('#/room/R%201/event/new?repeat=E%201')).toEqual({ id: 'R 1', dispute: 'event', repeat: 'E 1' })
  })

  it('«Повторить» лот и выбор (Р-58) — свой вид с номером исходного', () => {
    expect(repeatLotHref('R1', 'L1')).toBe('#/room/R1/lot/new?repeat=L1')
    expect(newDisputeRoute('#/room/R1/lot/new?repeat=L1')).toEqual({ id: 'R1', dispute: 'lot', repeat: 'L1' })
    expect(newDisputeRoute(repeatLotHref('R1', 'L 1/?&я'))).toEqual({ id: 'R1', dispute: 'lot', repeat: 'L 1/?&я' })
    expect(repeatChoiceHref('R1', 'C1')).toBe('#/room/R1/choice/new?repeat=C1')
    expect(newDisputeRoute('#/room/R1/choice/new?repeat=C1')).toEqual({ id: 'R1', dispute: 'choice', repeat: 'C1' })
    expect(newDisputeRoute(repeatChoiceHref('R1', 'C 1/?&я'))).toEqual({ id: 'R1', dispute: 'choice', repeat: 'C 1/?&я' })
  })

  it('пустой номер повтора — не адрес', () => {
    for (const kind of ['event', 'offer', 'lot', 'choice']) expect(newDisputeRoute(`#/room/R1/${kind}/new?repeat=`)).toBeNull()
  })

  it('номер комнаты — раскодирован', () => {
    expect(newDisputeRoute('#/room/R%201/lot/new')?.id).toBe('R 1')
  })

  it('другие адреса — не «Новый спор»', () => {
    expect(newDisputeRoute('#/room/R1')).toBeNull()
    expect(newDisputeRoute('#/room/R1/offer/O1')).toBeNull()
    expect(newDisputeRoute('#/room/R1/event/new?side=yes')).toBeNull()
    expect(newDisputeRoute('#/room/R1/new/offer')).toBeNull()
    expect(newDisputeRoute('#/new')).toBeNull()
  })

  it('переключатель — четыре вида по порядку', () => {
    expect(DISPUTE_KINDS.map((k) => k.label)).toEqual(['Пул', 'Пари', 'Лот', 'Выбор'])
  })
})

describe('дата исхода дальше года — «год верный?»', () => {
  const at = (year: number, month: number, day: number, hour = 12) => new Date(year, month - 1, day, hour).getTime()
  const NOW = at(2026, 12, 31)

  it('ближе года, ровно через год и без даты — строки нет', () => {
    expect(farOutcomeNote(null, NOW)).toBeNull()
    expect(farOutcomeNote(at(2027, 1, 1), NOW)).toBeNull()
    expect(farOutcomeNote(at(2027, 12, 31, 23), NOW)).toBeNull()
    expect(farOutcomeNote(at(2020, 1, 1), NOW)).toBeNull()
  })

  it('дальше — полных лет, слово по числу', () => {
    expect(farOutcomeNote(at(2028, 1, 1), NOW)).toBe('Исход через 1 год — год верный?')
    expect(farOutcomeNote(at(2028, 12, 30), NOW)).toBe('Исход через 1 год — год верный?')
    expect(farOutcomeNote(at(2028, 12, 31), NOW)).toBe('Исход через 2 года — год верный?')
    expect(farOutcomeNote(at(2032, 1, 2), NOW)).toBe('Исход через 5 лет — год верный?')
    expect(farOutcomeNote(at(2206, 12, 31), NOW)).toBe('Исход через 180 лет — год верный?')
  })
})

describe('«Повторить» прошедший пул (Р-58)', () => {
  // Местное время телефона: пятница 04.12.2026, 19:00 — «приём до»
  const local = (day: number, hour: number) => new Date(2026, 11, day, hour).getTime()
  const members: SavedRoom['members'] = [
    { id: 'A', name: 'Аня' },
    { id: 'B', name: 'Боря' },
    { id: 'V', name: 'Вера' },
  ]
  const without = (id: string, mark: { left?: true; dropped?: true }) => ({ members: members.map((m) => (m.id === id ? { ...m, ...mark } : m)) })
  const outcomes = (...titles: string[]) => titles.map((title, i) => ({ id: String(i + 1), title }))
  const event = (extra: Partial<EventView> = {}): EventView => ({
    id: 'E1',
    at: local(1, 12),
    authorId: 'B',
    condition: 'Кто победит в пятницу',
    check: 'Счёт на табло',
    outcomes: outcomes('Да', 'Нет'),
    closesAt: local(4, 19),
    expectedAt: local(4, 23),
    subjectId: null,
    subjectRule: true,
    status: 'closed',
    clarifications: [{ id: 'C1', at: local(2, 12), text: 'Овертайм считается' }],
    bets: [{ id: 'S1', at: local(2, 13), memberId: 'V', outcome: '1', amount: 30000 }],
    cancelled: null,
    refunds: [],
    outcome: null,
    ...extra,
  })
  const NOW = local(12, 10)

  it('«Да / Нет»: условие и проверка на месте, сроки — через неделю в то же время; ставок и уточнений нет', () => {
    expect(repeatEventForm({ members }, event(), NOW)).toEqual({
      condition: 'Кто победит в пятницу',
      check: 'Счёт на табло',
      own: null,
      subject: '',
      closesAt: local(18, 19),
      expectedAt: local(18, 23),
    })
  })

  it('приём короче двух суток — шаг сутки', () => {
    const e = event({ at: local(3, 20) })
    expect(repeatEventForm({ members }, e, NOW)).toMatchObject({ closesAt: local(12, 19), expectedAt: local(12, 23) })
  })

  it('свои исходы — в прежнем порядке, без последнего «Другое»', () => {
    const e = event({ outcomes: outcomes('Зенит', 'Спартак', 'Ничья', OTHER) })
    expect(repeatEventForm({ members }, e, NOW).own).toEqual(['Зенит', 'Спартак', 'Ничья'])
    // «Да» и «Нет», названные своими, — тоже свои: у события есть «Другое»
    expect(repeatEventForm({ members }, event({ outcomes: outcomes('Да', 'Нет', OTHER) }), NOW).own).toEqual(['Да', 'Нет'])
  })

  it('предмет спора — если он в игре; вышел или «выбыл» — «Никто»', () => {
    const e = event({ subjectId: 'V' })
    expect(repeatEventForm({ members }, e, NOW).subject).toBe('V')
    expect(repeatEventForm(without('V', { left: true }), e, NOW).subject).toBe('')
    expect(repeatEventForm(without('V', { dropped: true }), e, NOW).subject).toBe('')
  })
})

describe('«Повторить» прошедший лот (Р-58)', () => {
  const T0 = Date.UTC(2026, 11, 1, 12)
  const lot = (span: number, extra: Partial<LotView> = {}): LotView => ({
    id: 'L1',
    at: T0,
    sellerId: 'B',
    title: 'Велосипед «Кама»',
    description: 'Синий, звонок в подарок',
    start: 100000,
    step: 25000,
    closesAt: T0 + span,
    latestEnd: T0 + span + 30 * MINUTE,
    endsAt: T0 + span,
    times: { objection: DAY, appeal: 7 * DAY, silence: 3 * DAY, court: 3 * DAY },
    status: 'unsold',
    bids: [],
    best: null,
    winner: null,
    amount: null,
    withdrawnAt: null,
    handedAt: null,
    declinedAt: null,
    disputedAt: null,
    disputeFrom: null,
    silenceUntil: null,
    received: null,
    closedAt: T0 + span,
    ...extra,
  })
  const NOW = Date.UTC(2026, 11, 20, 9, 30)

  it('название, описание, старт и свой шаг — прежние; торг — той же длительности, ставок нет', () => {
    const sold = lot(20 * HOUR, { status: 'received', bids: [{ id: 'S1', at: T0 + HOUR, by: 'V', amount: 150000 }] })
    expect(repeatLotForm(sold, NOW)).toEqual({
      title: 'Велосипед «Кама»',
      description: 'Синий, звонок в подарок',
      start: 100000,
      step: 25000,
      closesAt: NOW + 20 * HOUR,
    })
  })

  it('продления ставками — не в счёт; конец — вверх до минуты', () => {
    expect(repeatLotForm(lot(HOUR, { endsAt: T0 + HOUR + 30 * MINUTE }), NOW).closesAt).toBe(NOW + HOUR)
    expect(repeatLotForm(lot(HOUR), NOW + 1000).closesAt).toBe(NOW + HOUR + MINUTE)
  })

  it('торг 10 минут → 15: срок не станет меньше разрешённых, пока форму правят', () => {
    const { closesAt } = repeatLotForm(lot(10 * MINUTE), NOW)
    expect(closesAt).toBe(NOW + 15 * MINUTE)
    expect(checkLotTimes({ closesAt }, NOW + 4 * MINUTE)).toBeNull()
  })

  it('торг 3 дня → не дальше предела, вниз до минуты', () => {
    expect(repeatLotForm(lot(3 * DAY), NOW).closesAt).toBe(NOW + 3 * DAY)
    const now = NOW + 20 * 1000
    const { closesAt } = repeatLotForm(lot(3 * DAY), now)
    expect(closesAt).toBe(NOW + 3 * DAY)
    expect(checkLotTimes({ closesAt }, now)).toBeNull()
  })
})

describe('«Повторить» прошедший выбор (Р-58)', () => {
  const T0 = Date.UTC(2026, 11, 1, 12)
  const members: SavedRoom['members'] = [
    { id: 'A', name: 'Аня' },
    { id: 'B', name: 'Боря' },
    { id: 'V', name: 'Вера' },
  ]
  const room = { hostId: 'A', members }
  const without = (id: string, mark: { left?: true; dropped?: true }) => ({ hostId: 'A', members: members.map((m) => (m.id === id ? { ...m, ...mark } : m)) })
  const choice = (extra: Partial<ChoiceView> = {}): ChoiceView => ({
    id: 'C1',
    at: T0,
    authorId: 'A',
    question: 'Куда едем?',
    recipientId: 'B',
    cashbox: true,
    optionsUntil: T0 + 2 * HOUR,
    closesAt: T0 + 26 * HOUR,
    latestEnd: T0 + 26 * HOUR + 30 * MINUTE,
    endsAt: T0 + 26 * HOUR,
    status: 'decided',
    failed: null,
    options: [
      { id: '1', at: T0, by: 'A', title: 'Ладога', total: 50000 },
      { id: '2', at: T0, by: 'A', title: 'Карелия', total: 0 },
      { id: 'O3', at: T0 + HOUR, by: 'V', title: 'Выборг', total: 0 },
    ],
    stakes: [{ id: 'S1', at: T0 + 3 * HOUR, by: 'V', option: '1', amount: 50000 }],
    winner: '1',
    how: 'sum',
    draw: null,
    debts: [{ from: 'V', to: 'B', amount: 50000 }],
    closedAt: T0 + 26 * HOUR,
    ...extra,
  })
  const NOW = Date.UTC(2026, 11, 20, 9, 30)
  const spans = (options: number, stakes: number) => ({ at: T0, optionsUntil: T0 + options, closesAt: T0 + options + stakes })

  it('вопрос, все варианты — и добавленные другими, получатель и «касса»; обе фазы — той же длительности', () => {
    expect(repeatChoiceForm(room, choice(), NOW)).toEqual({
      question: 'Куда едем?',
      options: ['Ладога', 'Карелия', 'Выборг'],
      recipient: 'B',
      cashbox: true,
      optionsUntil: NOW + 2 * HOUR,
      closesAt: NOW + 26 * HOUR,
    })
  })

  it('вариантов было меньше двух — пустые поля до двух', () => {
    expect(repeatChoiceForm(room, choice({ options: [] }), NOW).options).toEqual(['', ''])
    expect(repeatChoiceForm(room, choice({ options: choice().options.slice(0, 1) }), NOW).options).toEqual(['Ладога', ''])
  })

  it('получатель вышел или «выбыл» — ведущий, без подписи «касса»', () => {
    expect(repeatChoiceForm(without('B', { left: true }), choice(), NOW)).toMatchObject({ recipient: 'A', cashbox: false })
    expect(repeatChoiceForm(without('B', { dropped: true }), choice(), NOW)).toMatchObject({ recipient: 'A', cashbox: false })
  })

  it('фаза вариантов 10 минут → 15, вклады 10 минут — как были; сроки — вверх до минуты', () => {
    const times = repeatChoiceTimes(spans(10 * MINUTE, 10 * MINUTE), NOW)
    expect(times).toEqual({ optionsUntil: NOW + 15 * MINUTE, closesAt: NOW + 25 * MINUTE })
    expect(checkChoiceTimes(times, NOW + 4 * MINUTE)).toBeNull()
    expect(repeatChoiceTimes(spans(HOUR + 1, HOUR + 1), NOW)).toEqual({ optionsUntil: NOW + 61 * MINUTE, closesAt: NOW + 122 * MINUTE })
  })

  it('вместе 3 дня — укорачивается фаза вариантов, а не вклады', () => {
    const now = NOW + 20 * 1000
    const times = repeatChoiceTimes(spans(DAY, 2 * DAY), now)
    expect(times).toEqual({ optionsUntil: NOW + DAY, closesAt: NOW + 3 * DAY })
    expect(checkChoiceTimes(times, now)).toBeNull()
  })

  it('вместе 3 дня, а варианты — 10 минут: им всё равно 15, остаток — вкладам', () => {
    const times = repeatChoiceTimes(spans(10 * MINUTE, 3 * DAY - 10 * MINUTE), NOW)
    expect(times).toEqual({ optionsUntil: NOW + 15 * MINUTE, closesAt: NOW + 3 * DAY })
    expect(checkChoiceTimes(times, NOW + 4 * MINUTE)).toBeNull()
  })
})
