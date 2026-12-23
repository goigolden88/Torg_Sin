import { describe, expect, it } from 'vitest'
import type { EventView, OfferView, OutcomeView } from '../rules/protocol'
import type { SavedRoom } from '../store/db'
import { cardFrom, duelText, guessedText, memberCard, memberHref, scoreText } from './versusParts'

const DAY = 24 * 60 * 60 * 1000
const NOW = 100 * DAY
const text = (s: string) => s.replace(/ /g, ' ')

// Комната глазами участника me: Аня (A) — ведущая, Боря (B), Вера (V), Гена (G)
const roomOf = (me: string): SavedRoom => ({
  id: 'R1',
  server: 'https://example.test',
  memberId: me,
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
  syncedAt: 0,
})

// Пул, окончательный с дня day: итоги участников
function pool(id: string, day: number, nets: Record<string, number>, extra: Partial<OutcomeView> = {}): EventView {
  const at = day * DAY
  return {
    id,
    at: 10,
    authorId: 'A',
    condition: 'Пул ' + id,
    check: 'Смотрим в окно',
    outcomes: [
      { id: 'yes', title: 'Да' },
      { id: 'no', title: 'Нет' },
    ],
    closesAt: 50,
    expectedAt: 60,
    subjectId: null,
    subjectRule: false,
    status: 'closed',
    clarifications: [],
    bets: [],
    cancelled: null,
    refunds: [],
    outcome: {
      status: 'final',
      proposal: { id: 'P' + id, at: 100, by: 'A', outcome: 'yes' },
      objectionUntil: 100 + DAY,
      objections: [],
      agreements: [],
      awaiting: [],
      decision: null,
      voters: [],
      votingUntil: null,
      votes: [],
      approved: { outcome: 'yes', at, how: 'unopposed', by: null },
      finalAt: at,
      void: false,
      payouts: Object.entries(nets).map(([memberId, net]) => ({ memberId, staked: 100000, payout: 100000 + net, net })),
      ...extra,
    },
  }
}

// Пари автора author с принявшим taker, стороны согласились в день day: прав winner. Ставят поровну — amount
function bet(id: string, day: number, author: string, taker: string, winner: 'author' | 'taker', extra: Partial<OfferView> = {}): OfferView {
  const at = day * DAY
  return {
    id,
    at: 10,
    authorId: author,
    condition: 'Пари ' + id,
    check: 'Видео в чат',
    side: 'yes',
    odds: { a: 1, b: 1 },
    amount: 10000,
    takerAmount: 10000,
    to: taker,
    closesAt: 50,
    expectedAt: 60,
    guarantorId: 'G',
    counterTo: null,
    subjectId: null,
    guarantorRule: true,
    status: 'accepted',
    accepted: { by: taker, at: 30 },
    withdrawnAt: null,
    closedBy: null,
    outcome: {
      phase: 'final',
      marks: { author: winner, taker: winner },
      guarantorId: 'G',
      turnAt: at,
      guarantorUntil: null,
      needSince: null,
      nominations: {},
      approved: { winner, at, how: 'agreement', by: null },
      finalAt: at,
    },
    ...extra,
  }
}

const promise = { odds: { a: 1, b: 1 }, amount: 0, takerAmount: 0, promise: { author: 'печёт пирог', taker: 'везёт шашлык' } }

// Пари решил гарант за автора, апелляция — суд единогласно отменил
function cancelledByCourt(id: string): OfferView {
  const seat = (member: string) => ({
    member,
    since: 5 * DAY,
    until: 8 * DAY,
    replaced: null,
    vote: { id: 'v' + member, at: 6 * DAY, by: member, verdict: 'cancel' as const },
  })
  const approved = { winner: 'author' as const, at: 4 * DAY, how: 'guarantor' as const, by: 'G' }
  return bet(id, 4, 'A', 'B', 'author', {
    outcome: {
      phase: 'cancelled',
      marks: { author: 'author', taker: 'taker' },
      guarantorId: 'G',
      turnAt: 3 * DAY,
      guarantorUntil: null,
      needSince: null,
      nominations: {},
      approved,
      finalAt: null,
      appeal: { id: 'ap', at: 5 * DAY, by: 'B', reason: 'не так было', joined: [] },
      court: { seed: 's', drawnAt: 5 * DAY, candidates: ['V'], seats: [seat('V')], decision: { at: 6 * DAY, majority: true, verdict: 'cancel' } },
    },
  })
}

const card = (me: string, member: string, events: EventView[], offers: OfferView[]) => memberCard(roomOf(me), member, events, offers, NOW)

describe('пари между вами', () => {
  it('вы — автор и вы — принявший: победа по стороне, деньги — итог по пари между вами', () => {
    const offers = [
      bet('O1', 1, 'A', 'B', 'author'), // Аня +100
      bet('O2', 2, 'B', 'A', 'taker', { odds: { a: 3, b: 1 }, amount: 30000 }), // Аня — принявшая, +300
      bet('O3', 3, 'B', 'A', 'author', { amount: 50000, takerAmount: 50000 }), // Аня −500
    ]
    const { duel } = card('A', 'B', [], offers)
    expect(duel).toMatchObject({ score: { mine: 2, theirs: 1 }, promises: 0, money: -10000 })
    expect(duel?.offers.map((o) => o.id)).toEqual(['O1', 'O2', 'O3'])
  })

  it('у друга — тот же счёт наоборот, деньги с другим знаком', () => {
    const offers = [bet('O1', 1, 'A', 'B', 'author'), bet('O2', 2, 'B', 'A', 'taker', { amount: 30000 }), bet('O3', 3, 'A', 'B', 'taker')]
    const events = [pool('E1', 4, { A: 5000, B: -5000 })]
    const mine = card('A', 'B', events, offers)
    const theirs = card('B', 'A', events, offers)
    expect(mine.duel).toMatchObject({ score: { mine: 2, theirs: 1 }, money: 30000 })
    expect(theirs.duel).toMatchObject({ score: { mine: 1, theirs: 2 }, money: -30000 })
    expect(mine.pools).toEqual({ mine: 1, theirs: 0 })
    expect(theirs.pools).toEqual({ mine: 0, theirs: 1 })
  })

  it('торг (Р-37) — как обычное пари, суммы — из торга', () => {
    const best = { id: 'b1', at: 40, by: 'B', amount: 1000000 }
    const auction = bet('O1', 1, 'A', 'B', 'author', {
      to: null,
      accepted: { by: 'B', at: 50 },
      odds: { a: 30000, b: 1000000 },
      amount: 30000,
      takerAmount: 1000000,
      auction: { start: 100000, step: 10000, latestEnd: 50 + 30 * 60 * 1000 },
      bidding: { bids: [best], best, endsAt: 50, result: { how: 'end', at: 50, bid: 'b1' } },
    })
    expect(card('A', 'B', [], [auction]).duel).toMatchObject({ score: { mine: 1, theirs: 0 }, money: 1000000 })
  })

  it('на обещание (Р-44) — в счёт побед и в «угадал», но не в деньги и не в самый большой выигрыш', () => {
    const offers = [bet('O1', 1, 'A', 'B', 'taker'), bet('O2', 2, 'B', 'A', 'taker', promise)]
    const c = card('A', 'B', [], offers)
    expect(c.duel).toMatchObject({ score: { mine: 1, theirs: 1 }, promises: 1, money: -10000 })
    expect(c.guessed.offers).toEqual({ right: 1, total: 2 })
    const only = card('A', 'A', [], [offers[1]])
    expect(only.guessed.offers).toEqual({ right: 1, total: 1 })
    expect(only.best).toBeNull()
  })

  it('отменено судом, отозвано, не принято, исход ещё не окончательный — не считаются', () => {
    const revoked = bet('O2', 1, 'A', 'B', 'author', { status: 'withdrawn', accepted: null, withdrawnAt: 40, outcome: null })
    const expired = bet('O3', 1, 'A', 'B', 'author', { status: 'expired', accepted: null, outcome: null })
    const waiting = bet('O4', 1, 'A', 'B', 'author')
    waiting.outcome = { ...waiting.outcome!, phase: 'marking', marks: { author: null, taker: null }, approved: null, finalAt: null }
    const c = card('A', 'B', [], [cancelledByCourt('O1'), revoked, expired, waiting])
    expect(c.duel).toEqual({ score: { mine: 0, theirs: 0 }, offers: [], promises: 0, money: 0 })
    expect(c.guessed).toEqual({ pools: { right: 0, total: 0 }, offers: { right: 0, total: 0 } })
    expect(c.best).toBeNull()
  })

  it('пари с третьим — не между вами, но в «угадал» друга', () => {
    const offers = [bet('O1', 1, 'B', 'V', 'author'), bet('O2', 2, 'A', 'V', 'author')]
    const c = card('A', 'B', [], offers)
    expect(c.duel).toMatchObject({ score: { mine: 0, theirs: 0 }, offers: [], money: 0 })
    expect(c.guessed.offers).toEqual({ right: 1, total: 1 })
  })
})

describe('пулы «против»', () => {
  it('все четыре сочетания: считаются только плюс против минуса', () => {
    const events = [
      pool('E1', 1, { A: 100, B: -100 }),
      pool('E2', 2, { A: -100, B: 100 }),
      pool('E3', 3, { A: 100, B: 100, V: -200 }),
      pool('E4', 4, { A: -100, B: -100, V: 200 }),
      pool('E5', 5, { A: 300, B: -300 }),
    ]
    const c = card('A', 'B', events, [])
    expect(c.pools).toEqual({ mine: 2, theirs: 1 })
    // В главный счёт и деньги не подмешиваются
    expect(c.duel).toMatchObject({ score: { mine: 0, theirs: 0 }, money: 0 })
  })

  it('ноль у одного из двоих и пул без одного — не «против»; у нуля нет и «угадал»', () => {
    const events = [pool('E1', 1, { A: 100, B: 0, V: -100 }), pool('E2', 2, { A: 0, B: -100, V: 100 }), pool('E3', 3, { A: 100, V: -100 })]
    const c = card('A', 'B', events, [])
    expect(c.pools).toBeNull()
    expect(c.guessed.pools).toEqual({ right: 0, total: 1 })
  })

  it('«без игры», отменённый и ещё не окончательный — не считаются', () => {
    const cancelled: EventView = { ...pool('E1', 1, { A: 100, B: -100 }), status: 'cancelled', cancelled: { at: 70, by: 'A', reason: null } }
    const court = pool('E2', 1, { A: 100, B: -100 }, { status: 'cancelled' })
    const voided = pool('E3', 1, { A: 100, B: -100 }, { void: true })
    const waiting = pool('E4', 1, { A: 100, B: -100 }, { status: 'approved', finalAt: NOW + DAY })
    const c = card('A', 'B', [cancelled, court, voided, waiting], [])
    expect(c.pools).toBeNull()
    expect(c.guessed.pools).toEqual({ right: 0, total: 0 })
    expect(c.best).toBeNull()
  })
})

describe('самый большой выигрыш', () => {
  it('наибольший чистый плюс среди пулов и пари на деньги', () => {
    const c = card('A', 'B', [pool('E1', 1, { B: 40000, V: -40000 })], [bet('O1', 2, 'B', 'V', 'author'), bet('O2', 3, 'B', 'V', 'taker', { amount: 90000 })])
    expect(c.best).toEqual({ kind: 'event', id: 'E1', condition: 'Пул E1', at: DAY, amount: 40000 })
  })

  it('поровну — более поздний, хоть в списке он и раньше', () => {
    const c = card('A', 'B', [pool('E1', 5, { B: 10000, V: -10000 })], [bet('O1', 2, 'B', 'V', 'author')])
    expect(c.best).toMatchObject({ kind: 'event', id: 'E1', at: 5 * DAY })
  })

  it('одни проигрыши — выигрыша нет', () => {
    expect(card('A', 'B', [pool('E1', 1, { B: -100, V: 100 })], []).best).toBeNull()
  })
})

describe('своя карточка', () => {
  it('без счёта между вами и пулов «против»; «угадал» и выигрыш — свои', () => {
    const c = card('A', 'A', [pool('E1', 1, { A: 70000, B: -70000 })], [bet('O1', 2, 'A', 'B', 'taker')])
    expect(c).toEqual({
      duel: null,
      pools: null,
      guessed: { pools: { right: 1, total: 1 }, offers: { right: 0, total: 1 } },
      best: { kind: 'event', id: 'E1', condition: 'Пул E1', at: DAY, amount: 70000 },
    })
  })
})

describe('слова и адрес', () => {
  it('счёт — имя в именительном падеже; перенос — только перед именем', () => {
    expect(text(scoreText('Вы', { mine: 5, theirs: 3 }, 'Боря'))).toBe('Вы 5 : 3 Боря')
    expect(scoreText('Вы', { mine: 5, theirs: 3 }, 'Боря').split(' ')).toHaveLength(2)
    expect(text(scoreText('В пулах — вы', { mine: 2, theirs: 1 }, 'Боря'))).toBe('В пулах — вы 2 : 1 Боря')
  })

  it('основание счёта — сколько пари и сколько из них на обещание', () => {
    const offers = Array.from({ length: 8 }, (_, i) => bet('O' + i, 1, 'A', 'B', 'author'))
    expect(duelText({ offers, promises: 1 })).toBe('8 пари между вами, 1 — на обещание')
    expect(duelText({ offers: offers.slice(1), promises: 0 })).toBe('7 пари между вами')
  })

  it('«угадал(а)» — без процентов, с основанием; чего не было — без него', () => {
    expect(guessedText({ pools: { right: 3, total: 5 }, offers: { right: 2, total: 3 } })).toEqual({ head: 'Угадал(а) 5 из 8', basis: '3 из 5 пулов, 2 из 3 пари' })
    expect(guessedText({ pools: { right: 0, total: 1 }, offers: { right: 0, total: 0 } })).toEqual({ head: 'Угадал(а) 0 из 1', basis: '0 из 1 пула' })
    expect(guessedText({ pools: { right: 0, total: 0 }, offers: { right: 2, total: 2 } })?.basis).toBe('2 из 2 пари')
    expect(guessedText({ pools: { right: 0, total: 0 }, offers: { right: 0, total: 0 } })).toBeNull()
  })

  it('адрес карточки; откуда — из ?from=, незнакомое — «История»', () => {
    expect(memberHref('R1', 'B', 'members')).toBe('#/room/R1/member/B?from=members')
    expect(['history', 'settle', 'members', 'nope', undefined].map(cardFrom)).toEqual(['history', 'settle', 'members', 'history', 'history'])
  })
})
