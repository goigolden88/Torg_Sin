import { describe, expect, it } from 'vitest'
import { NORMAL_TIMES } from '../rules/pace'
import type { ChoiceView, EventView, LotView, OfferView } from '../rules/protocol'
import type { SavedRoom } from '../store/db'
import { emptyText, feedCards, feedCounts, filterFeed, orderFeed, type FeedCard } from './feedParts'

const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
// «Сейчас» — 28.11.2026 12:00 UTC
const NOW = Date.UTC(2026, 10, 28, 12, 0)
const TZ = 'UTC'
// Суммы — с неразрывными пробелами; в проверках — обычные
const plain = (s: string | null | undefined) => (s ?? '').replace(/[  ]/g, ' ')

// Комната «Дача»: Аня (A) — ведущая, Боря (B), Вера (V), Гена (G); на устройстве — Аня
const base: SavedRoom = {
  id: 'R1',
  server: 'https://example.test',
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
  syncedAt: NOW,
}

// Пул «В субботу будет дождь»: приём до завтра; Аня — 300 ₽ на «Да», Боря — 100 ₽ на «Нет»
function event(extra: Partial<EventView> = {}): EventView {
  return {
    id: 'E1',
    at: 0,
    authorId: 'V',
    condition: 'В субботу будет дождь',
    check: 'Смотрим в окно',
    outcomes: [
      { id: 'yes', title: 'Да' },
      { id: 'no', title: 'Нет' },
    ],
    closesAt: NOW + DAY,
    expectedAt: NOW + 2 * DAY,
    subjectId: null,
    subjectRule: true,
    status: 'open',
    clarifications: [],
    bets: [
      { id: 'b1', memberId: 'A', outcome: 'yes', amount: 30000, at: 10 },
      { id: 'b2', memberId: 'B', outcome: 'no', amount: 10000, at: 20 },
    ],
    cancelled: null,
    refunds: [],
    outcome: null,
    ...extra,
  }
}

// Пари Бори Ане «Гена не опоздает на электричку»: Боря 300 ₽ на «сбудется» против 100 ₽, гарант — Вера
function offer(extra: Partial<OfferView> = {}): OfferView {
  return {
    id: 'O1',
    at: 0,
    authorId: 'B',
    condition: 'Гена не опоздает на электричку',
    check: 'Фото на перроне',
    side: 'yes',
    odds: { a: 3, b: 1 },
    amount: 30000,
    takerAmount: 10000,
    to: 'A',
    closesAt: NOW + 3 * HOUR,
    expectedAt: NOW + DAY,
    guarantorId: 'V',
    counterTo: null,
    subjectId: null,
    guarantorRule: true,
    status: 'open',
    accepted: null,
    withdrawnAt: null,
    closedBy: null,
    outcome: null,
    ...extra,
  }
}

// Лот Бори «Велосипед»: торг ещё 3 часа, лучшая ставка — Вера, 1 500 ₽, шаг 100 ₽
function lot(extra: Partial<LotView> = {}): LotView {
  const bids = extra.bids ?? [{ id: 'l1', at: 10, by: 'V', amount: 150000 }]
  return {
    id: 'L1',
    at: 0,
    sellerId: 'B',
    title: 'Велосипед',
    description: '',
    start: 100000,
    step: 10000,
    closesAt: NOW + 3 * HOUR,
    latestEnd: NOW + 4 * HOUR,
    endsAt: NOW + 3 * HOUR,
    times: { ...NORMAL_TIMES },
    status: 'open',
    bids,
    best: bids[bids.length - 1] ?? null,
    winner: null,
    amount: null,
    withdrawnAt: null,
    handedAt: null,
    declinedAt: null,
    disputedAt: null,
    disputeFrom: null,
    silenceUntil: null,
    received: null,
    closedAt: null,
    ...extra,
  }
}

// Выбор Веры «Куда едем?»: вклады ещё 2 часа; Аня — 500 ₽ в «Ладогу», Гена — 800 ₽ в «Карелию»
function choice(extra: Partial<ChoiceView> = {}): ChoiceView {
  return {
    id: 'C1',
    at: 0,
    authorId: 'V',
    question: 'Куда едем?',
    recipientId: 'V',
    cashbox: false,
    optionsUntil: NOW - HOUR,
    closesAt: NOW + 2 * HOUR,
    latestEnd: NOW + 3 * HOUR,
    endsAt: NOW + 2 * HOUR,
    status: 'open',
    failed: null,
    options: [
      { id: '1', at: 0, by: 'V', title: 'Ладога', total: 50000 },
      { id: '2', at: 0, by: 'V', title: 'Карелия', total: 80000 },
    ],
    stakes: [
      { id: 's1', at: 10, by: 'A', option: '1', amount: 50000 },
      { id: 's2', at: 20, by: 'G', option: '2', amount: 80000 },
    ],
    winner: null,
    how: null,
    draw: null,
    debts: [],
    closedAt: null,
    ...extra,
  }
}

// Отменённое событие — окончательное, в ленте внизу
const cancelled = event({ id: 'E2', condition: 'Шашлык к шести', bets: [], status: 'cancelled', cancelled: { by: 'V', at: NOW - DAY, reason: null } })

const room = (extra: Partial<SavedRoom> = {}): SavedRoom => ({
  ...base,
  events: [event(), cancelled],
  offers: [offer()],
  lots: [lot()],
  choices: [choice()],
  ...extra,
})

const find = (cards: FeedCard[], id: string) => {
  const c = cards.find((x) => x.id === id)
  if (!c) throw new Error('нет карточки ' + id)
  return c
}

describe('лента комнаты: пометка «предмет спора» (Р-26)', () => {
  it('у пула — ставка предмета спора на себя, у пари — предмет спора на стороне „сбудется“', () => {
    const cards = feedCards(room({ events: [event({ subjectId: 'A' })], offers: [offer({ subjectId: 'B' })] }), NOW, TZ)
    expect(plain(find(cards, 'E1').flag)).toBe('⚑ Аня (вы) — предмет спора — ставит на себя: 300 ₽ на „Да“')
    expect(find(cards, 'O1').flag).toBe('⚑ Боря — предмет спора — на стороне „сбудется“')
    expect(find(cards, 'L1').flag).toBeNull()
  })

  it('без предмета спора — без пометки', () => {
    const cards = feedCards(room(), NOW, TZ)
    expect(cards.every((c) => c.flag === null)).toBe(true)
  })
})

describe('лента комнаты: порядок', () => {
  it('«ждут вас» сверху, дальше по ближайшему сроку, окончательные — вниз', () => {
    const cards = feedCards(room(), NOW, TZ)
    // Пари Ане ждёт ответа; выбор кончится через 2 ч, лот — через 3 ч, пул — завтра; отменённое — внизу
    expect(cards.map((c) => c.id)).toEqual(['O1', 'C1', 'L1', 'E1', 'E2'])
    expect(find(cards, 'O1').waiting).toContain('Боря предлагает вам пари')
    expect(find(cards, 'E2').final).toBe(true)
    expect(find(cards, 'E2').step).toBe('Пул · итог: отменено')
  })

  it('без срока — ниже идущих со сроком; окончательные — новые выше; равные — как были', () => {
    const card = (id: string, deadline: number | null, extra: Partial<FeedCard> = {}): FeedCard => ({
      kind: 'event',
      id,
      href: id,
      title: id,
      step: '',
      big: null,
      basis: '',
      mine: null,
      flag: null,
      waiting: null,
      actions: [],
      deadline,
      final: false,
      ...extra,
    })
    const list = [
      card('old', NOW - 2 * DAY, { final: true }),
      card('none', null),
      card('late', NOW + DAY),
      card('fresh', NOW - DAY, { final: true }),
      card('soon', NOW + HOUR),
      card('me', NOW + 2 * DAY, { waiting: 'ваш голос' }),
      card('soon2', NOW + HOUR),
    ]
    expect(orderFeed(list).map((c) => c.id)).toEqual(['me', 'soon', 'soon2', 'late', 'none', 'fresh', 'old'])
  })
})

describe('лента комнаты: фильтры', () => {
  const cards = feedCards(room(), NOW, TZ)

  it('по виду — только этот вид; «Ждут вас» — только ждущие', () => {
    expect(filterFeed(cards, 'offer').map((c) => c.id)).toEqual(['O1'])
    expect(filterFeed(cards, 'event').map((c) => c.id)).toEqual(['E1', 'E2'])
    expect(filterFeed(cards, 'waiting').map((c) => c.id)).toEqual(['O1'])
    expect(filterFeed(cards, 'all')).toHaveLength(5)
  })

  it('числа на чипах', () => {
    expect(feedCounts(cards)).toEqual({ all: 5, waiting: 1, event: 2, offer: 1, lot: 1, choice: 1 })
  })

  it('пусто — словами', () => {
    expect(emptyText('all', 0)).toContain('«+ Спор»')
    expect(emptyText('waiting', 3)).toBe('Сейчас ничего не ждёт вас')
    expect(emptyText('lot', 3)).toBe('Здесь пока пусто')
  })

  it('пари, предложенное другому, Ане не ждёт', () => {
    const other = feedCards(room({ offers: [offer({ to: 'G' })] }), NOW, TZ)
    expect(filterFeed(other, 'waiting')).toEqual([])
  })
})

describe('карточка пула', () => {
  it('главное число — доля «Да», основание — банк, ставка на «Да» и коэффициент; позиция; «Да / Нет» — с исходом', () => {
    const c = find(feedCards(room(), NOW, TZ), 'E1')
    expect(c.step).toBe('Пул · приём до 29.11 · 1 дн')
    expect({ ...c.big, value: plain(c.big?.value) }).toEqual({ value: '75 %', label: 'Да', tone: 'yes' })
    expect(plain(c.basis)).toBe('банк 400 ₽, на „Да“ 300 ₽ — коэффициент 1,33 · ставок: 2')
    expect(plain(c.mine)).toBe('вы: 300 ₽ на „Да“')
    expect(c.actions).toEqual([
      { label: 'Да', href: '#/room/R1/event/E1?side=yes', tone: 'yes' },
      { label: 'Нет', href: '#/room/R1/event/E1?side=no', tone: 'no' },
    ])
  })

  it('без «Да» — ведущий исход; ставок нет — числа нет', () => {
    const own = event({
      outcomes: [
        { id: 'a', title: 'Ладога' },
        { id: 'b', title: 'Карелия' },
      ],
      bets: [{ id: 'b1', memberId: 'B', outcome: 'b', amount: 30000, at: 10 }],
    })
    const c = find(feedCards(room({ events: [own] }), NOW, TZ), 'E1')
    expect({ ...c.big, value: plain(c.big?.value) }).toEqual({ value: '100 %', label: 'Карелия', tone: 'plain' })
    const empty = find(feedCards(room({ events: [event({ bets: [] })] }), NOW, TZ), 'E1')
    expect(empty.big).toBeNull()
    expect(empty.basis).toBe('ставок пока нет')
  })

  it('приём закрыт — кнопок ставки нет', () => {
    const c = find(feedCards(room({ events: [event({ closesAt: NOW - HOUR, status: 'closed' })] }), NOW, TZ), 'E1')
    expect(c.actions).toEqual([])
    expect(c.step).toBe('Пул · приём закрыт — ждём исхода')
  })
})

describe('карточка пари', () => {
  it('суммы сторон, основание, «Принять» — адресату', () => {
    const c = find(feedCards(room(), NOW, TZ), 'O1')
    expect(plain(c.step)).toBe('Пари · Боря → вам · приём до 15:00 · 3 ч')
    expect(plain(c.big?.value)).toBe('300 ₽ к 100 ₽')
    expect(plain(c.big?.label)).toBe('банк 400 ₽')
    expect(plain(c.basis)).toContain('Боря ставит 300 ₽ на „сбудется“')
    expect(c.actions.map((a) => plain(a.label))).toEqual(['Принять 100 ₽'])
    expect(c.actions[0].href).toBe('#/room/R1/offer/O1')
  })

  it('автору — «ваше пари», без «Принять»', () => {
    const c = find(feedCards({ ...room(), memberId: 'B' }, NOW, TZ), 'O1')
    expect(c.mine).toBe('ваше пари')
    expect(c.actions).toEqual([])
    expect(c.waiting).toBeNull()
  })
})

describe('карточка лота и выбора', () => {
  it('лот: лучшая ставка, «Перебить» — не продавцу', () => {
    const c = find(feedCards(room(), NOW, TZ), 'L1')
    expect(plain(c.big?.value)).toBe('1 500 ₽')
    expect(c.big?.label).toBe('лучшая · Вера')
    expect(c.step).toBe('Лот · торг до 15:00 · 3 ч')
    expect(c.actions.map((a) => plain(a.label))).toEqual(['Перебить: 1 600 ₽'])
    const seller = find(feedCards({ ...room(), memberId: 'B' }, NOW, TZ), 'L1')
    expect(seller.actions).toEqual([])
    expect(seller.mine).toBe('вы продаёте')
    const best = find(feedCards({ ...room(), memberId: 'V' }, NOW, TZ), 'L1')
    expect(best.actions).toEqual([])
    expect(plain(best.mine)).toBe('ваша ставка 1 500 ₽ — лучшая')
  })

  it('выбор: лидер и основание, мой вклад', () => {
    const c = find(feedCards(room(), NOW, TZ), 'C1')
    expect(plain(c.big?.value)).toBe('800 ₽')
    expect(c.big?.label).toBe('лидер · „Карелия“')
    expect(plain(c.basis)).toBe('всего вложено 1 300 ₽ · вариантов: 2 · получатель — Вера')
    expect(plain(c.mine)).toBe('вы вложили 500 ₽ в „Ладога“')
    expect(c.step).toBe('Выбор · вклады до 14:00 · 2 ч')
  })
})

describe('кому действий нет', () => {
  it('закрытая комната и «выбыл» — без «Да / Нет», «Принять», «Перебить»', () => {
    const closed = feedCards(room({ closedAt: NOW - HOUR }), NOW, TZ)
    for (const c of closed) expect(c.actions).toEqual([])
    const dropped = feedCards(room({ members: base.members.map((m) => (m.id === 'A' ? { ...m, dropped: true } : m)) }), NOW, TZ)
    expect(find(dropped, 'E1').actions).toEqual([])
    expect(find(dropped, 'L1').actions).toEqual([])
  })
})
