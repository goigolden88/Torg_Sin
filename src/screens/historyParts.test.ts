import { describe, expect, it } from 'vitest'
import { NORMAL_TIMES } from '../rules/pace'
import type { ChoiceView, EventView, LotView, OfferStatus, OfferView, OutcomeView } from '../rules/protocol'
import { roomSettlement } from '../rules/settle'
import { savedSettlement, type SavedRoom } from '../store/db'
import { choiceState } from './choiceParts'
import { eventState } from './courtParts'
import {
  eventItem,
  eventPastAt,
  historyHref,
  historyItems,
  historyLine,
  myResultText,
  offerItem,
  offerPastAt,
  onlyMine,
  shortCondition,
  spreadLabels,
  totalsLines,
  totalsSeries,
  type OfferPhaseNow,
} from './historyParts'
import { lotState } from './lotParts'
import { offerState } from './offerParts'

const N = ' ' // неразрывный пробел перед знаком валюты
const DAY = 24 * 60 * 60 * 1000

// Аня (A) — ведущая, Боря (B), Вера (V)
const room: SavedRoom = {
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
  ],
  savedAt: 0,
  syncedAt: 0,
}

function outcome(extra: Partial<OutcomeView> = {}): OutcomeView {
  return {
    status: 'proposed',
    proposal: { id: 'P1', at: 100, by: 'A', outcome: 'yes' },
    objectionUntil: 100 + DAY,
    objections: [],
    agreements: [],
    awaiting: [],
    decision: null,
    voters: [],
    votingUntil: null,
    votes: [],
    approved: null,
    finalAt: null,
    void: false,
    payouts: [],
    ...extra,
  }
}

function event(extra: Partial<EventView> = {}): EventView {
  return {
    id: 'E1',
    at: 10,
    authorId: 'A',
    condition: 'В субботу будет дождь',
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
    bets: [
      { id: 'b1', memberId: 'A', outcome: 'yes', amount: 30000, at: 20 },
      { id: 'b2', memberId: 'B', outcome: 'no', amount: 10000, at: 21 },
    ],
    cancelled: null,
    refunds: [],
    outcome: null,
    ...extra,
  }
}

const approvedYes = { outcome: 'yes', at: 200, how: 'unopposed' as const, by: null }
const payouts = [
  { memberId: 'A', staked: 30000, payout: 40000, net: 10000 },
  { memberId: 'B', staked: 10000, payout: 0, net: -10000 },
]
const decided = (at: number) => ({ seed: 's', drawnAt: 150, candidates: [], seats: [], decision: { at, majority: true, verdict: 'cancel' as const } })

describe('прошедшее событие', () => {
  it('приём идёт, закрыт без исхода, предложен — не прошедшее', () => {
    expect(eventPastAt(event({ status: 'open' }), 0)).toBeNull()
    expect(eventPastAt(event(), 1000)).toBeNull()
    expect(eventPastAt(event({ outcome: outcome() }), 1000)).toBeNull()
  })

  it('возражение, голосование, «снято», «ждёт суда» — не прошедшее', () => {
    for (const status of ['disputed', 'voting', 'withdrawn', 'court'] as const) {
      expect(eventPastAt(event({ outcome: outcome({ status }) }), 10 * DAY)).toBeNull()
    }
  })

  it('утверждён, идёт неделя апелляции — не прошедшее; неделя прошла между опросами — прошедшее', () => {
    const e = event({ outcome: outcome({ status: 'approved', approved: approvedYes, finalAt: 200 + 7 * DAY, payouts }) })
    expect(eventPastAt(e, 200 + 7 * DAY - 1)).toBeNull()
    expect(eventPastAt(e, 200 + 7 * DAY)).toBe(200 + 7 * DAY)
  })

  it('утверждён, апелляция — суд решает (finalAt нет) — не прошедшее', () => {
    expect(eventPastAt(event({ outcome: outcome({ status: 'approved', approved: approvedYes, finalAt: null }) }), 100 * DAY)).toBeNull()
  })

  it('окончательный — с мига окончательности', () => {
    expect(eventPastAt(event({ outcome: outcome({ status: 'final', approved: approvedYes, finalAt: 900, payouts }) }), 1000)).toBe(900)
  })

  it('отменено — с мига отмены, и до исхода, и после', () => {
    const cancelled = { at: 70, by: 'A', reason: null }
    expect(eventPastAt(event({ status: 'cancelled', cancelled }), 1000)).toBe(70)
    expect(eventPastAt(event({ status: 'cancelled', cancelled, outcome: outcome({ status: 'cancelled' }) }), 1000)).toBe(70)
  })

  it('отменено судом — с мига решения суда', () => {
    expect(eventPastAt(event({ outcome: outcome({ status: 'cancelled', court: decided(600) }) }), 1000)).toBe(600)
  })
})

describe('строка события', () => {
  it('окончательный: исход и мой итог; не ставивший — не участвовал', () => {
    const e = event({ outcome: outcome({ status: 'final', approved: approvedYes, finalAt: 900, payouts }) })
    expect(eventItem(e, 'A', 1000)).toEqual({ kind: 'event', id: 'E1', condition: 'В субботу будет дождь', at: 900, outcome: 'Да', mine: { kind: 'net', amount: 10000, refund: 0 } })
    expect(eventItem(e, 'B', 1000)?.mine).toEqual({ kind: 'net', amount: -10000, refund: 0 })
    expect(eventItem(e, 'V', 1000)?.mine).toEqual({ kind: 'none' })
  })

  it('«без игры» — пометкой у исхода', () => {
    const e = event({ outcome: outcome({ status: 'final', approved: approvedYes, finalAt: 900, void: true }) })
    expect(eventItem(e, 'A', 1000)?.outcome).toBe('Да — без игры')
  })

  it('отменено и отменено судом — возврат моей ставки', () => {
    const cancelled = event({ status: 'cancelled', cancelled: { at: 70, by: 'A', reason: 'дождя не будет' } })
    expect(eventItem(cancelled, 'A', 1000)).toMatchObject({ outcome: 'отменено', mine: { kind: 'net', amount: 0, refund: 30000 } })
    const court = event({ outcome: outcome({ status: 'cancelled', court: decided(600) }) })
    expect(eventItem(court, 'B', 1000)).toMatchObject({ outcome: 'отменено судом', mine: { kind: 'net', amount: 0, refund: 10000 } })
  })

  it('не прошедшее — строки нет', () => {
    expect(eventItem(event({ outcome: outcome({ status: 'voting' }) }), 'A', 1000)).toBeNull()
  })
})

function offer(extra: Partial<OfferView> = {}): OfferView {
  return {
    id: 'O1',
    at: 10,
    authorId: 'A',
    condition: 'Боря подтянется 20 раз',
    check: 'Видео в чат',
    side: 'yes',
    odds: { a: 3, b: 1 },
    amount: 30000,
    takerAmount: 10000,
    to: 'B',
    closesAt: 50,
    expectedAt: 60,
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

const phase = (p: OfferPhaseNow['phase'], extra: Partial<OfferPhaseNow> = {}): OfferPhaseNow => ({ phase: p, finalAt: null, approved: null, ...extra })
const accepted = offer({ status: 'accepted', accepted: { by: 'B', at: 30 } })

describe('прошедшее пари', () => {
  it('открыто — не прошедшее', () => {
    expect(offerPastAt(offer(), 'open', null)).toBeNull()
  })

  it('не состоялось: истекло, отозвано, закрыто встречным', () => {
    expect(offerPastAt(offer(), 'expired', null)).toBe(50)
    expect(offerPastAt(offer({ withdrawnAt: 40 }), 'withdrawn', null)).toBe(40)
    expect(offerPastAt(offer({ closedBy: { offer: 'O2', at: 45 } }), 'countered', null)).toBe(45)
  })

  it('принято: отметки, гарант, нужен гарант, ждёт суда, утверждено — не прошедшее', () => {
    for (const p of ['marking', 'guarantor', 'need-guarantor', 'court', 'approved'] as const) {
      expect(offerPastAt(accepted, 'accepted', phase(p))).toBeNull()
    }
  })

  it('принято, исход ещё не считался — не прошедшее', () => {
    expect(offerPastAt(accepted, 'accepted', null)).toBeNull()
  })

  it('окончательно — с мига окончательности; отменено судом — с решения суда', () => {
    expect(offerPastAt(accepted, 'accepted', phase('final', { finalAt: 700, approved: { winner: 'author', at: 700, how: 'agreement', by: null } }))).toBe(700)
    expect(offerPastAt(accepted, 'accepted', phase('cancelled', { court: decided(800) }))).toBe(800)
  })
})

describe('строка пари на обещание (Р-44)', () => {
  const final = (winner: 'author' | 'taker') => phase('final', { finalAt: 700, approved: { winner, at: 700, how: 'agreement', by: null } })
  // Аня — автор на «сбудется», Боря принял; проиграет Аня — печёт пирог, Боря — везёт шашлык
  const promised = offer({ status: 'accepted', accepted: { by: 'B', at: 30 }, odds: { a: 1, b: 1 }, amount: 0, takerAmount: 0, promise: { author: 'печёт пирог', taker: 'везёт шашлык' } })
  const due = { offer: 'O1', at: 700, from: 'B', to: 'A', text: 'везёт шашлык', status: 'received' as const, changedAt: 800 }

  it('исход — кто проиграл, что обещал и исполнение из «Расчёта»; мой результат — без суммы', () => {
    expect(offerItem(promised, 'A', 'accepted', final('author'), { room, promises: [due] })).toMatchObject({
      outcome: 'Сбылось. Боря проиграл(а): везёт шашлык — получено',
      mine: { kind: 'promise', won: true },
    })
    expect(offerItem(promised, 'B', 'accepted', final('author'), { room, promises: [due] })?.mine).toEqual({ kind: 'promise', won: false })
    expect(offerItem(promised, 'V', 'accepted', final('author'), { room, promises: [due] })?.mine).toEqual({ kind: 'none' })
    // Отметок ещё нет в «Расчёте» — без исполнения; проиграла Аня — её обещание
    expect(offerItem(promised, 'A', 'accepted', final('taker'), { room, promises: [] })?.outcome).toBe('Не сбылось. Аня проиграл(а): печёт пирог')
  })

  it('не состоялось и отменено судом — без денег', () => {
    expect(offerItem({ ...promised, accepted: null }, 'A', 'expired', null)?.mine).toEqual({ kind: 'promise', won: null })
    expect(offerItem(promised, 'B', 'accepted', phase('cancelled', { court: decided(800) }))).toMatchObject({ outcome: 'отменено судом', mine: { kind: 'promise', won: null } })
  })

  it('мой результат словами', () => {
    expect(myResultText({ kind: 'promise', won: true }, 'RUB')).toBe('выиграли — обещание вам')
    expect(myResultText({ kind: 'promise', won: false }, 'RUB')).toBe('проиграли — обещание за вами')
    expect(myResultText({ kind: 'promise', won: null }, 'RUB')).toBe('на обещание — без денег')
  })

  it('«История» комнаты берёт исполнение из обещаний «Расчёта»', () => {
    const items = historyItems(room, [], [{ ...promised, outcome: null }], 1000, [], [], [due])
    // Исход из ответа не пришёл — пари не прошедшее; строки нет
    expect(items).toEqual([])
  })
})

describe('строка пари', () => {
  const final = (winner: 'author' | 'taker') => phase('final', { finalAt: 700, approved: { winner, at: 700, how: 'agreement', by: null } })

  it('окончательно: «Сбылось» / «Не сбылось» и итог моей стороны', () => {
    expect(offerItem(accepted, 'A', 'accepted', final('author'))).toMatchObject({ outcome: 'Сбылось', mine: { kind: 'net', amount: 10000 } })
    expect(offerItem(accepted, 'B', 'accepted', final('author'))).toMatchObject({ outcome: 'Сбылось', mine: { kind: 'net', amount: -10000 } })
    expect(offerItem(accepted, 'A', 'accepted', final('taker'))).toMatchObject({ outcome: 'Не сбылось', mine: { kind: 'net', amount: -30000 } })
    // Автор — за «не сбудется»: прав автор — не сбылось
    expect(offerItem({ ...accepted, side: 'no' }, 'B', 'accepted', final('author'))?.outcome).toBe('Не сбылось')
    expect(offerItem(accepted, 'V', 'accepted', final('author'))?.mine).toEqual({ kind: 'none' })
  })

  it('отменено судом — возврат моей ставки', () => {
    expect(offerItem(accepted, 'B', 'accepted', phase('cancelled', { court: decided(800) }))).toMatchObject({
      outcome: 'отменено судом',
      mine: { kind: 'net', amount: 0, refund: 10000 },
    })
  })

  it('не состоялось: автору — ноль, остальным — не участвовал', () => {
    const cases: [OfferStatus, Partial<OfferView>, string][] = [
      ['expired', {}, 'не состоялось — истекло'],
      ['withdrawn', { withdrawnAt: 40 }, 'не состоялось — отозвано'],
      ['countered', { closedBy: { offer: 'O2', at: 45 } }, 'не состоялось — закрыто встречным'],
    ]
    for (const [status, extra, text] of cases) {
      expect(offerItem(offer(extra), 'A', status, null)).toMatchObject({ outcome: text, mine: { kind: 'net', amount: 0, refund: 0 } })
      expect(offerItem(offer(extra), 'B', status, null)?.mine).toEqual({ kind: 'none' })
    }
  })

  it('торг (Р-37): не состоялся — с конца торга, автору ноль; состоялся — суммы из сумм, не из кэфа', () => {
    const auction = { start: 100000, step: 10000, latestEnd: 50 + 30 * 60 * 1000 }
    const failed = offer({ to: null, odds: { a: 30000, b: 100000 }, takerAmount: 100000, auction, bidding: { bids: [], best: null, endsAt: 50, result: { how: 'failed', at: 50 } } })
    expect(offerPastAt(failed, 'failed', null)).toBe(50)
    expect(offerItem(failed, 'A', 'failed', null)).toMatchObject({ outcome: 'не состоялось — никто не дал старт', at: 50, mine: { kind: 'net', amount: 0, refund: 0 } })
    expect(offerItem(failed, 'B', 'failed', null)?.mine).toEqual({ kind: 'none' })
    // Между опросами: итога в ответе ещё нет — конец с продлениями
    expect(offerPastAt({ ...failed, bidding: { bids: [], best: null, endsAt: 170, result: null } }, 'failed', null)).toBe(170)
    // Состоялся: Боря дал 10 000 ₽ против 300 ₽ — кэф 1 к 33 вне 1…100, суммы — из торга
    const best = { id: 'b1', at: 40, by: 'B', amount: 1000000 }
    const won = offer({
      to: null,
      status: 'accepted',
      accepted: { by: 'B', at: 50 },
      odds: { a: 30000, b: 1000000 },
      takerAmount: 1000000,
      auction,
      bidding: { bids: [best], best, endsAt: 50, result: { how: 'end', at: 50, bid: 'b1' } },
    })
    const final = phase('final', { finalAt: 700, approved: { winner: 'author', at: 700, how: 'agreement', by: null } })
    expect(offerItem(won, 'A', 'accepted', final)).toMatchObject({ outcome: 'Сбылось', mine: { kind: 'net', amount: 1000000 } })
    expect(offerItem(won, 'B', 'accepted', final)).toMatchObject({ mine: { kind: 'net', amount: -1000000 } })
  })

  it('не прошедшее — строки нет', () => {
    expect(offerItem(accepted, 'A', 'accepted', phase('guarantor'))).toBeNull()
    expect(offerItem(offer(), 'A', 'open', null)).toBeNull()
  })
})

describe('«История» комнаты', () => {
  const finalEvent = event({ id: 'E1', outcome: outcome({ status: 'final', approved: approvedYes, finalAt: 900, payouts }) })
  const cancelledEvent = event({ id: 'E2', status: 'cancelled', cancelled: { at: 300, by: 'A', reason: null }, bets: [] })
  const liveEvent = event({ id: 'E3', status: 'open', closesAt: 10 * DAY })
  const withdrawn = offer({ id: 'O1', status: 'withdrawn', withdrawnAt: 500, to: null, authorId: 'B' })
  const open = offer({ id: 'O2', closesAt: 10 * DAY })

  it('только прошедшее, новое сверху', () => {
    const items = historyItems(room, [finalEvent, cancelledEvent, liveEvent], [withdrawn, open], 1000)
    expect(items.map((x) => [x.id, x.at])).toEqual([
      ['E1', 900],
      ['O1', 500],
      ['E2', 300],
    ])
  })

  it('«С моим участием» — только где я ставил или сторона', () => {
    const items = historyItems(room, [finalEvent, cancelledEvent], [withdrawn], 1000)
    expect(onlyMine(items, true).map((x) => x.id)).toEqual(['E1'])
    expect(onlyMine(items, false)).toHaveLength(3)
  })

  it('мой результат словами', () => {
    expect(myResultText({ kind: 'net', amount: 30000, refund: 0 }, 'RUB')).toBe(`+300${N}₽`)
    expect(myResultText({ kind: 'net', amount: -10000, refund: 0 }, 'RUB')).toBe(`−100${N}₽`)
    expect(myResultText({ kind: 'net', amount: 0, refund: 30000 }, 'RUB')).toBe(`0${N}₽ — вернулось 300${N}₽`)
    expect(myResultText({ kind: 'none' }, 'RUB')).toBe('вы не участвовали')
  })

  it('строка в комнате и адрес', () => {
    expect(historyLine(12)).toBe('История · 12')
    expect(historyLine(0)).toBeNull()
    expect(historyHref('R1')).toBe('#/room/R1/history')
  })
})

describe('график итогов (Р-57)', () => {
  // Пул: Аня 300 ₽ на «Да», Боря 100 ₽ на «Нет»; «Да» утверждено без возражений, через неделю — окончательно
  const objectionUntil = 100 + DAY
  const pool = event({
    id: 'E1',
    outcome: outcome({
      status: 'final',
      objectionUntil,
      approved: { outcome: 'yes', at: objectionUntil, how: 'unopposed', by: null },
      finalAt: objectionUntil + 7 * DAY,
      payouts,
    }),
  })
  const cancelledEvent = event({ id: 'E2', status: 'cancelled', cancelled: { at: 300, by: 'A', reason: null } })
  // Пари: Аня 300 ₽ против 100 ₽ Бори, обе стороны отметили «прав соперник» — окончательно сразу
  const AGREED = 3 * DAY
  const bet = offer({
    id: 'O1',
    status: 'accepted',
    accepted: { by: 'B', at: 30 },
    outcome: {
      phase: 'final',
      marks: { author: 'taker', taker: 'taker' },
      guarantorId: 'V',
      turnAt: AGREED,
      guarantorUntil: null,
      needSince: null,
      nominations: {},
      approved: { winner: 'taker', at: AGREED, how: 'agreement', by: null },
      finalAt: AGREED,
    },
  })
  const withdrawn = offer({ id: 'O2', status: 'withdrawn', withdrawnAt: 500, to: null })
  // Лот Бори: Вера 1 000 ₽, Аня 1 500 ₽ — Аня отметила «Получил»
  const LOT_END = 10 * DAY
  const lotBids = [
    { id: 'lb1', at: LOT_END - 20, by: 'V', amount: 100000 },
    { id: 'lb2', at: LOT_END - 10, by: 'A', amount: 150000 },
  ]
  const lot: LotView = {
    id: 'L1',
    at: 9 * DAY,
    sellerId: 'B',
    title: 'Велосипед',
    description: 'синий',
    start: 100000,
    step: 10000,
    closesAt: LOT_END,
    latestEnd: LOT_END + 30 * 60 * 1000,
    endsAt: LOT_END,
    times: { ...NORMAL_TIMES },
    status: 'received',
    bids: lotBids,
    best: lotBids[1],
    winner: 'A',
    amount: 150000,
    withdrawnAt: null,
    handedAt: LOT_END + 100,
    declinedAt: null,
    disputedAt: null,
    disputeFrom: null,
    silenceUntil: null,
    received: { at: LOT_END + 200, how: 'mark' },
    closedAt: LOT_END + 200,
  }
  // Выбор Ани «Куда едем?» (получатель — Аня): Вера 500 ₽ в Ладогу, Боря 400 ₽ в Карелию — победила Ладога
  const CHOICE_END = 20 * DAY
  const stakes = [
    { id: 's1', at: CHOICE_END - 20, by: 'V', option: '1', amount: 50000 },
    { id: 's2', at: CHOICE_END - 10, by: 'B', option: '2', amount: 40000 },
  ]
  const choice: ChoiceView = {
    id: 'C1',
    at: 15 * DAY,
    authorId: 'A',
    question: 'Куда едем?',
    recipientId: 'A',
    cashbox: false,
    optionsUntil: 16 * DAY,
    closesAt: CHOICE_END,
    latestEnd: CHOICE_END + 30 * 60 * 1000,
    endsAt: CHOICE_END,
    status: 'decided',
    failed: null,
    options: [
      { id: '1', at: 15 * DAY, by: 'A', title: 'Ладога', total: 50000 },
      { id: '2', at: 15 * DAY, by: 'A', title: 'Карелия', total: 40000 },
    ],
    stakes,
    winner: '1',
    how: 'sum',
    draw: null,
    debts: [{ from: 'V', to: 'A', amount: 50000 }],
    closedAt: CHOICE_END,
  }
  const NOW = 30 * DAY
  const events = [pool, cancelledEvent]
  const offers = [bet, withdrawn]

  it('точки — окончательные споры по времени накопленным итогом; отменённое и не состоявшееся — без точки', () => {
    const series = totalsSeries(room, events, offers, NOW, [lot], [choice])
    expect(series.map((p) => [p.kind, p.id, p.at])).toEqual([
      ['offer', 'O1', AGREED],
      ['event', 'E1', objectionUntil + 7 * DAY],
      ['lot', 'L1', LOT_END + 200],
      ['choice', 'C1', CHOICE_END],
    ])
    expect(series.map((p) => p.changes)).toEqual([{ A: -30000, B: 30000 }, { A: 10000, B: -10000 }, { B: 150000, A: -150000 }, { A: 50000, V: -50000 }])
    expect(series.map((p) => p.nets)).toEqual([
      { A: -30000, B: 30000, V: 0 },
      { A: -20000, B: 20000, V: 0 },
      { A: -170000, B: 170000, V: 0 },
      { A: -120000, B: 170000, V: -50000 },
    ])
    expect(series[2].condition).toBe('Велосипед')
    expect(series[3].condition).toBe('Куда едем?')
  })

  it('последняя точка равна «Итогам» (свод расчёта) у каждого участника', () => {
    const settlement = roomSettlement(
      {
        currency: room.currency,
        members: room.members.map((m) => m.id),
        events: events.map((e) => eventState(e, room.hostId)),
        offers: offers.map(offerState),
        lots: [lotState(lot)],
        choices: [choiceState(choice)],
        cases: [],
        transfers: [],
      },
      NOW,
    )
    const totals = savedSettlement({ ...room, settlement })?.members.map((m) => [m.memberId, m.total.amount])
    expect(totals).toEqual([
      ['A', -120000],
      ['B', 170000],
      ['V', -50000],
    ])
    const last = totalsSeries(room, events, offers, NOW, [lot], [choice]).at(-1)
    expect(Object.entries(last?.nets ?? {})).toEqual(totals)
  })

  it('ещё не окончательное, «без игры» и на обещание — без точки', () => {
    const approved = event({ id: 'E3', outcome: outcome({ status: 'approved', approved: approvedYes, finalAt: NOW + DAY, payouts }) })
    const voided = event({ id: 'E4', outcome: outcome({ status: 'final', approved: approvedYes, finalAt: 900, void: true, payouts: [] }) })
    const promised = { ...bet, id: 'O3', odds: { a: 1, b: 1 }, amount: 0, takerAmount: 0, promise: { author: 'печёт пирог', taker: 'везёт шашлык' } }
    expect(totalsSeries(room, [approved, voided], [promised], NOW)).toEqual([])
  })

  it('линии: до 6 участников подписаны все; больше — три первых, три последних и свой, остальные серые', () => {
    expect(totalsLines({ A: -100, B: 300, V: 0 }, 'A')).toEqual([
      { memberId: 'B', total: 300, role: 'named' },
      { memberId: 'V', total: 0, role: 'named' },
      { memberId: 'A', total: -100, role: 'mine' },
    ])
    const nets = { A: 0, B: 700, V: 600, G: 500, D: 400, E: 300, F: 200, H: 100, I: -100 }
    expect(totalsLines(nets, 'A').map((l) => [l.memberId, l.role])).toEqual([
      ['B', 'named'],
      ['V', 'named'],
      ['G', 'named'],
      ['D', 'rest'],
      ['E', 'rest'],
      ['F', 'rest'],
      ['H', 'named'],
      ['A', 'mine'],
      ['I', 'named'],
    ])
    // Равные — по порядку участников
    expect(totalsLines({ A: 0, B: 0 }, 'B').map((l) => l.memberId)).toEqual(['A', 'B'])
  })

  it('подписи не наезжают: сдвиг по высоте, в пределах рисунка', () => {
    // Далеко друг от друга — на своих местах
    expect(spreadLabels([20, 100], [20, 20], 200, 4)).toEqual([10, 90])
    // Близко — вторая ниже первой на зазор
    expect(spreadLabels([50, 52], [20, 20], 200, 4)).toEqual([40, 64])
    // У нижнего края — подняты, у верхнего — опущены
    expect(spreadLabels([195, 198], [20, 20], 200, 4)).toEqual([156, 180])
    expect(spreadLabels([0], [20], 200, 4)).toEqual([0])
    // Не помещаются — от верха подряд, ниже низа
    expect(spreadLabels([10, 10, 10], [40, 40, 40], 100, 4)).toEqual([0, 44, 88])
  })

  it('условие в подсказке обрезано по слову', () => {
    expect(shortCondition('Дойдём до маяка')).toBe('Дойдём до маяка')
    expect(shortCondition('Дойдём до маяка за день, если не пойдёт дождь', 24)).toBe('Дойдём до маяка за день…')
    expect(shortCondition('Сверхдлинноесловобезпробелов', 10)).toBe('Сверхдлинн…')
  })

  it('вышедший участник, чей итог менялся, — тоже линия', () => {
    const series = totalsSeries({ ...room, members: room.members.filter((m) => m.id !== 'B') }, [pool], [], NOW)
    expect(series[0].nets).toEqual({ A: 10000, V: 0, B: -10000 })
  })
})
