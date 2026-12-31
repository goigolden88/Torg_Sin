import { describe, expect, it } from 'vitest'
import type { BiddingView, CourtVerdict, OfferOutcomeView, OfferView } from '../rules/protocol'
import type { SavedRoom } from '../store/db'
import {
  amountsOddsLabel,
  auctionOpenText,
  auctionResultText,
  auctionLine,
  auctionSummary,
  bidAskText,
  bidIsLarge,
  latestEndLine,
  mayRevokeOffer,
  moreTermsLine,
  nextBid,
  nomineesOf,
  offerSidesOf,
  offerState,
  outbid,
  playingRolesOf,
  promiseLine,
  promiseOf,
  promiseResultText,
  promiseSummary,
  repeatAuctionTimes,
  repeatForm,
  repeatHref,
  repeatRounding,
  repeatTimes,
  roomRolesOf,
  stakesLine,
  stakesOf,
  unitsText,
} from './offerParts'
import { checkOfferTimes, offerStatus } from '../rules/offer'

// Тысячи и знак валюты отделены неразрывным пробелом — сравниваем как обычные
const plain = (s: string | null | undefined) => s?.replace(/ /g, ' ') ?? s
const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE

// Боря (B) — автор торга, Аня (A) — ведущая, Вера (V) и Гена (G) торгуются
const room = (memberId: string): SavedRoom => ({
  id: 'R1',
  server: 'https://example.test',
  memberId,
  key: 'k',
  invite: null,
  name: 'Регата',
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

const T0 = 1_000_000
const END = T0 + 15 * MINUTE

// Торг: Боря ставит 300 ₽ на «сбудется», старт 1 000 ₽, шаг 100 ₽, конец через 15 минут
function auction(bidding: Partial<BiddingView> = {}, extra: Partial<OfferView> = {}): OfferView {
  const bids = bidding.bids ?? []
  const best = bids[bids.length - 1] ?? null
  return {
    id: 'O1',
    at: T0,
    authorId: 'B',
    condition: 'Придём первыми к буйку',
    check: 'Фото с финиша',
    side: 'yes',
    odds: { a: 30000, b: best?.amount ?? 100000 },
    amount: 30000,
    takerAmount: best?.amount ?? 100000,
    to: null,
    closesAt: END,
    expectedAt: END + HOUR,
    guarantorId: 'A',
    counterTo: null,
    subjectId: null,
    guarantorRule: true,
    auction: { start: 100000, step: 10000, latestEnd: END + 30 * MINUTE },
    bidding: { bids, best, endsAt: END, result: null, ...bidding },
    status: 'open',
    accepted: null,
    withdrawnAt: null,
    closedBy: null,
    outcome: null,
    ...extra,
  }
}

const bid = (id: string, by: string, amount: number, at = T0 + MINUTE) => ({ id, at, by, amount })

// Обычное пари: Боря ставит 300 ₽ на «сбудется», кэф 3 к 1 — соперник 100 ₽; кому — to
function simple(extra: Partial<OfferView> = {}): OfferView {
  return {
    id: 'O2',
    at: T0,
    authorId: 'B',
    condition: 'Подтянусь 20 раз',
    check: 'Видео в чат',
    side: 'yes',
    odds: { a: 3, b: 1 },
    amount: 30000,
    takerAmount: 10000,
    to: null,
    closesAt: END,
    expectedAt: END + HOUR,
    guarantorId: 'A',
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

describe('«Отозвать» на экране пари (Р-64)', () => {
  const may = (o: OfferView, now = T0 + MINUTE, me = 'B') => mayRevokeOffer(offerState(o), me, now)

  it('открыто — автору, до последнего мига приёма; не автору — нет', () => {
    expect(may(simple())).toBe(true)
    expect(may(simple(), END - 1)).toBe(true)
    expect(may(simple(), T0 + MINUTE, 'V')).toBe(false)
  })

  it('истекло — нет, и между опросами: статус из ответа ещё «open»', () => {
    expect(may(simple(), END)).toBe(false)
    expect(may(simple({ status: 'expired' }), END + HOUR)).toBe(false)
  })

  it('отозвано, принято, закрыто встречным — нет', () => {
    expect(may(simple({ status: 'withdrawn', withdrawnAt: T0 + 1 }))).toBe(false)
    expect(may(simple({ status: 'accepted', accepted: { by: 'V', at: T0 + 1 } }))).toBe(false)
    expect(may(simple({ status: 'countered', closedBy: { offer: 'O3', at: T0 + 1 } }))).toBe(false)
  })

  it('торг: без встречных — да, со встречным — нет, не состоялся — нет', () => {
    expect(may(auction())).toBe(true)
    expect(may(auction({ bids: [bid('b1', 'V', 100000)] }))).toBe(false)
    expect(may(auction(), END)).toBe(false)
  })
})

describe('«Ещё условия» одной строкой', () => {
  const at = Date.UTC(2026, 11, 16, 9, 0)
  it('кэф, сроки, гарант', () => {
    expect(moreTermsLine({ odds: '3 к 1', start: null, closesAt: at, expectedAt: at + 24 * HOUR, guarantor: 'гарант Вера', subject: null }, 'UTC')).toBe(
      'кэф 3 к 1 · приём до 16.12.2026, 09:00 · исход к 17.12.2026, 09:00 · гарант Вера',
    )
  })

  it('торг — старт и конец торга; предмет спора; сроки не разобрались — прочерк', () => {
    expect(moreTermsLine({ odds: null, start: '1 000 ₽', closesAt: null, expectedAt: null, guarantor: 'без гаранта', subject: 'Боря' }, 'UTC')).toBe(
      'торг от 1 000 ₽ · конец торга — · исход к — · без гаранта · о ком — Боря',
    )
  })
})

describe('стороны пари крупно', () => {
  it('открытое: автору — «выиграете» на сумму соперника; кому — «открытое — любой»', () => {
    const v = offerSidesOf(room('B'), simple(), T0, false)
    expect(v.rows.map((r) => [r.label, plain(r.sum), r.mine])).toEqual([
      ['Боря (вы) — за „сбудется“', '300 ₽', true],
      ['открытое — любой — за „не сбудется“', '100 ₽', false],
    ])
    expect(plain(v.win)).toBe('выиграете — +100 ₽')
  })

  it('адресату, который может принять, — «выиграете» на сумму автора; постороннему — нет', () => {
    expect(plain(offerSidesOf(room('V'), simple({ to: 'V' }), T0, true).win)).toBe('выиграете — +300 ₽')
    expect(offerSidesOf(room('V'), simple({ to: 'V' }), T0, true).rows[1].label).toBe('Вера (вы) — за „не сбудется“')
    expect(offerSidesOf(room('G'), simple({ to: 'V' }), T0, false).win).toBeNull()
  })

  it('принятое — соперник и когда принял; «выиграете» — принявшему', () => {
    const v = offerSidesOf(room('V'), simple({ accepted: { by: 'V', at: Date.UTC(2026, 0, 2, 3, 4) } }), T0, false)
    expect(v.rows[1].label).toMatch(/^Вера \(вы\) — за „не сбудется“, принято /)
    expect(v.rows[1].mine).toBe(true)
    expect(plain(v.win)).toBe('выиграете — +300 ₽')
  })

  it('торг: лучшее встречное; без встречных — старт', () => {
    const v = offerSidesOf(room('A'), auction({ bids: [bid('b1', 'V', 400000)] }), T0, false)
    expect([v.rows[1].label, plain(v.rows[1].sum)]).toEqual(['Вера — лучшее встречное, за „не сбудется“', '4 000 ₽'])
    expect(offerSidesOf(room('A'), auction(), T0, false).rows[1].label).toBe('торг — старт, за „не сбудется“')
    // Конец торга между опросами: лучшее принято само
    expect(offerSidesOf(room('A'), auction({ bids: [bid('b1', 'V', 400000)] }), END, false).rows[1].label).toMatch(/^Вера — за „не сбудется“, торг закончен /)
  })

  it('на обещание — без сумм и «выиграете»', () => {
    const v = offerSidesOf(room('B'), simple({ promise: { author: 'везу шашлык', taker: 'мою машину' } }), T0, false)
    expect([v.rows[0].sum, v.rows[1].sum, v.win]).toEqual([null, null, null])
  })
})

describe('«выиграете» — только пока выиграть ещё можно', () => {
  const DAY = 24 * HOUR
  const DONE = END + 2 * HOUR // исход утверждён
  const win = (o: OfferView, now: number, me = 'B', taker = false) => plain(offerSidesOf(room(me), o, now, taker).win)
  // Принятое Верой пари с ходом исхода с сервера
  const accepted = (outcome: Partial<OfferOutcomeView> = {}) =>
    simple({
      status: 'accepted',
      accepted: { by: 'V', at: T0 + MINUTE },
      outcome: {
        phase: 'marking',
        marks: { author: null, taker: null },
        guarantorId: 'A',
        turnAt: END + HOUR + 3 * DAY,
        guarantorUntil: END + HOUR + 6 * DAY,
        needSince: null,
        nominations: {},
        approved: null,
        finalAt: null,
        ...outcome,
      },
    })
  const approved = (how: 'agreement' | 'guarantor' | 'court', extra: Partial<OfferOutcomeView> = {}) =>
    accepted({ guarantorUntil: null, approved: { winner: 'author', at: DONE, how, by: how === 'guarantor' ? 'A' : null }, ...extra })
  // Суд по апелляции Веры: голоса мест
  const court = (verdict: CourtVerdict | null): Partial<OfferOutcomeView> => ({
    appeal: { id: 'AP', at: DONE + HOUR, by: 'V', reason: 'Не так', joined: [] },
    court: {
      hostId: 'A',
      seed: '5eed',
      drawnAt: DONE + HOUR,
      candidates: ['G'],
      seats: [{ member: 'G', since: DONE + HOUR, until: DONE + HOUR + 3 * DAY, replaced: null, vote: verdict && { id: 'v1', at: DONE + 2 * HOUR, by: 'G', ...verdict } }],
      decision: null,
    },
  })

  it('открыто — есть, до последнего мига приёма; истекло — нет, и между опросами; стороны и суммы остаются', () => {
    expect(win(simple(), END - 1)).toBe('выиграете — +100 ₽')
    expect(win(simple(), END)).toBeNull()
    expect(offerSidesOf(room('B'), simple({ status: 'expired' }), END, false).rows.map((r) => plain(r.sum))).toEqual(['300 ₽', '100 ₽'])
  })

  it('отозвано, заменено встречным — нет', () => {
    expect(win(simple({ status: 'withdrawn', withdrawnAt: T0 + 1 }), T0 + 2)).toBeNull()
    expect(win(simple({ status: 'countered', closedBy: { offer: 'O3', at: T0 + 1 } }), T0 + 2)).toBeNull()
  })

  it('торг: идёт — есть; кончился со встречным — соперник принят, есть; без победителя — нет', () => {
    const bids = { bids: [bid('b1', 'V', 400000)] }
    expect(win(auction(), T0)).toBe('выиграете — +1 000 ₽')
    expect(win(auction(bids), END)).toBe('выиграете — +4 000 ₽')
    expect(win(auction(bids), END, 'V')).toBe('выиграете — +300 ₽')
    expect(win(auction(), END)).toBeNull()
  })

  it('принято, исход не утверждён — есть обеим сторонам: отметки, гарант, «ждёт суда»', () => {
    expect(win(accepted(), END + HOUR)).toBe('выиграете — +100 ₽')
    expect(win(accepted(), END + HOUR, 'V')).toBe('выиграете — +300 ₽')
    const split = { marks: { author: 'author', taker: 'taker' }, turnAt: DONE, guarantorUntil: DONE + 3 * DAY } as const
    expect(win(accepted({ ...split, phase: 'guarantor' }), DONE)).toBe('выиграете — +100 ₽')
    const waits = { ...court(null), appeal: null }
    expect(win(accepted({ ...split, ...waits, phase: 'court', needSince: DONE }), DONE + 2 * HOUR)).toBe('выиграете — +100 ₽')
  })

  it('исход утверждён — нет ни выигравшему, ни проигравшему: согласием, гарантом, судом, и пока апелляция в суде', () => {
    for (const me of ['B', 'V']) {
      expect(win(approved('agreement', { phase: 'final', finalAt: DONE }), DONE, me)).toBeNull()
      expect(win(approved('guarantor', { phase: 'approved', finalAt: DONE + 7 * DAY }), DONE, me)).toBeNull()
      expect(win(approved('guarantor', { phase: 'approved', ...court(null) }), DONE + 2 * HOUR, me)).toBeNull()
      expect(win(approved('court', { phase: 'final', ...court({ verdict: 'change', winner: 'author' }) }), DONE + 3 * HOUR, me)).toBeNull()
    }
  })

  it('суд отменил пари — нет: по апелляции и по «ждёт суда»', () => {
    expect(win(approved('guarantor', { phase: 'cancelled', ...court({ verdict: 'cancel' }) }), DONE + 3 * HOUR)).toBeNull()
    const waits = { ...court({ verdict: 'cancel' }), appeal: null }
    expect(win(accepted({ ...waits, phase: 'cancelled', turnAt: DONE, needSince: DONE }), DONE + 3 * HOUR)).toBeNull()
  })
})

describe('кэф торга из сумм', () => {
  it('меньшая сторона — 1; до 10 — с одним знаком, дальше — целым; ровно — без дроби', () => {
    expect(amountsOddsLabel(30000, 1000000)).toBe('1 к 33')
    expect(amountsOddsLabel(30000, 100000)).toBe('1 к 3,3')
    expect(amountsOddsLabel(30000, 45000)).toBe('1 к 1,5')
    expect(amountsOddsLabel(30000, 30000)).toBe('1 к 1')
    expect(amountsOddsLabel(30000, 10000)).toBe('3 к 1')
    expect(amountsOddsLabel(30000, 60000)).toBe('1 к 2')
  })
})

describe('суммы торга', () => {
  it('без встречных — старт; со встречными — лучшее', () => {
    expect(stakesOf(auction())).toEqual({ author: 30000, taker: 100000, bank: 130000, exact: true })
    const o = auction({ bids: [bid('b1', 'V', 100000), bid('b2', 'G', 400000)] })
    expect(stakesOf(o)).toEqual({ author: 30000, taker: 400000, bank: 430000, exact: true })
  })

  it('строка сумм: старт, лучшее встречное, принято', () => {
    expect(plain(stakesLine(room('A'), auction(), T0))).toBe('Боря ставит 300 ₽ на „сбудется“, старт — 1 000 ₽ (кэф 1 к 3,3), встречных нет')
    const o = auction({ bids: [bid('b1', 'V', 1000000)] })
    expect(plain(stakesLine(room('V'), o, T0))).toBe('Боря ставит 300 ₽ на „сбудется“, лучшее встречное — вы, 10 000 ₽ (кэф 1 к 33), банк 10 300 ₽')
    // Конец торга между опросами: лучшее принято само
    expect(plain(stakesLine(room('B'), o, END))).toBe('вы ставите 300 ₽ на „сбудется“, Вера — 10 000 ₽ (кэф 1 к 33), банк 10 300 ₽')
  })
})

describe('встречное в торге', () => {
  it('подставить: без встречных — старт, дальше — лучшее + шаг', () => {
    expect(nextBid(auction())).toBe(100000)
    expect(nextBid(auction({ bids: [bid('b1', 'V', 400000)] }))).toBe(410000)
  })

  it('вдвое больше лучшего (без встречных — старта) — второе подтверждение', () => {
    const o = auction({ bids: [bid('b1', 'G', 400000)] })
    expect(bidIsLarge(o, 799999)).toBe(false)
    expect(bidIsLarge(o, 800000)).toBe(true)
    expect(bidIsLarge(auction(), 200000)).toBe(true)
    expect(bidIsLarge(auction(), 150000)).toBe(false)
  })

  it('окно: «вы ставите … против … автора — кэф», большое — текст второго подтверждения', () => {
    const o = auction({ bids: [bid('b1', 'G', 400000)] })
    const t = bidAskText(room('V'), o, 1000000)
    expect(plain(t.body)).toBe('Вы ставите 10 000 ₽ против 300 ₽ автора (Боря) — кэф 1 к 33, банк 10 300 ₽.')
    expect(plain(t.twice)).toBe('10 000 ₽ — вдвое больше лучшего встречного (4 000 ₽). Проверьте, нет ли лишнего нуля: встречное не отзывается.')
    expect(bidAskText(room('V'), o, 410000).twice).toBeNull()
    expect(plain(bidAskText(room('V'), auction(), 300000).twice)).toBe('3 000 ₽ — вдвое больше старта (1 000 ₽). Проверьте, нет ли лишнего нуля: встречное не отзывается.')
  })

  it('«вас перебили» — только тому, чьё встречное перебито, пока торг идёт', () => {
    const o = auction({ bids: [bid('b1', 'V', 100000), bid('b2', 'G', 400000)] })
    expect(outbid(o, 'V', T0 + 2 * MINUTE)).toBe(true)
    expect(outbid(o, 'G', T0 + 2 * MINUTE)).toBe(false)
    expect(outbid(o, 'A', T0 + 2 * MINUTE)).toBe(false)
    expect(outbid(o, 'V', END)).toBe(false)
  })
})

describe('ход и конец торга', () => {
  it('состояние для правил: встречные, конец с продлениями, как принято', () => {
    const o = auction({ bids: [bid('b1', 'V', 100000)], endsAt: END + 2 * MINUTE })
    expect(offerState(o).auction).toEqual({ start: 100000, step: 10000, endsAt: END + 2 * MINUTE, bids: [bid('b1', 'V', 100000)], taken: null })
    expect(offerStatus(offerState(o), END + MINUTE)).toBe('open')
    expect(offerStatus(offerState(o), END + 2 * MINUTE)).toBe('accepted')
    expect(offerStatus(offerState(auction()), END)).toBe('failed')
  })

  it('строка «торг до …, осталось …»', () => {
    expect(auctionOpenText(END, END - 5 * MINUTE)).toMatch(/^торг до .+, осталось 5 мин$/)
  })

  it('итог: торг закончен — соперник и сумма; не состоялось; идёт — ничего', () => {
    const o = auction({ bids: [bid('b1', 'V', 1000000)] })
    expect(auctionResultText(room('B'), o, T0 + 2 * MINUTE)).toBeNull()
    expect(plain(auctionResultText(room('B'), o, END))).toBe('Торг закончен — соперник Вера, 10 000 ₽')
    expect(plain(auctionResultText(room('V'), o, END))).toBe('Торг закончен — соперник Вера (вы), 10 000 ₽')
    const now = auction(
      { bids: [bid('b1', 'V', 1000000)], result: { how: 'now', at: T0 + 3 * MINUTE, bid: 'b1' } },
      { status: 'accepted', accepted: { by: 'V', at: T0 + 3 * MINUTE } },
    )
    expect(plain(auctionResultText(room('B'), now, T0 + 4 * MINUTE))).toBe('Торг закончен (автор принял сейчас) — соперник Вера, 10 000 ₽')
    expect(auctionResultText(room('B'), auction(), END)).toBe('Не состоялось — никто не дал старт')
  })

  it('«Торг закончится не позже …» — конец + 30 минут', () => {
    expect(latestEndLine(END)).toContain('Торг закончится не позже ')
    expect(latestEndLine(END)).toContain('не больше чем на 30 минут')
  })
})

describe('форма торга', () => {
  it('сумма в поле из минимальных единиц', () => {
    expect(unitsText(100000, 'RUB')).toBe('1000')
    expect(unitsText(10050, 'RUB')).toBe('100,5')
    expect(unitsText(5, 'RUB')).toBe('0,05')
  })

  it('под формой: суммы, старт с кэфом, шаг; чего не хватает', () => {
    expect(plain(auctionSummary({ side: 'yes', amount: 30000, start: 100000, step: 10000, currency: 'RUB' }))).toBe(
      'Вы ставите 300 ₽ на „сбудется“; соперник — не меньше 1 000 ₽ на „не сбудется“ (старт, кэф 1 к 3,3), каждое следующее встречное — больше лучшего хотя бы на 100 ₽. Кто даст больше всех к концу торга — тот соперник; принять лучшее можно и раньше.',
    )
    expect(auctionSummary({ side: 'yes', amount: null, start: 100000, step: 10000, currency: 'RUB' })).toBe('Введите свою сумму — здесь появится, сколько ставит каждый.')
    expect(auctionSummary({ side: 'no', amount: 30000, start: null, step: null, currency: 'RUB' })).toBe('Введите старт — наименьшую сумму соперника.')
  })

  it('прижатая строка: суммы коротко; чего не хватает', () => {
    expect(plain(auctionLine({ amount: 30000, start: 100000, currency: 'RUB' }))).toBe('Вы 300 ₽ · соперник от 1 000 ₽')
    expect(auctionLine({ amount: null, start: 100000, currency: 'RUB' })).toBe('Введите свою сумму')
    expect(auctionLine({ amount: 30000, start: null, currency: 'RUB' })).toBe('Введите старт торга')
  })
})

// Пари на обещание (Р-44): Боря — автор на «сбудется», Вера приняла
function promised(extra: Partial<OfferView> = {}): OfferView {
  return {
    ...auction(),
    auction: undefined,
    bidding: undefined,
    odds: { a: 1, b: 1 },
    amount: 0,
    takerAmount: 0,
    promise: { author: 'везёт шашлык', taker: 'моет машину' },
    ...extra,
  }
}

describe('пари на обещание', () => {
  it('вместо суммы — «на обещание: автора / соперника»; одно и то же — «у обоих»; сумм нет', () => {
    expect(stakesOf(promised())).toBeNull()
    expect(stakesLine(room('V'), promised(), T0)).toBe('на обещание: везёт шашлык / моет машину')
    expect(stakesLine(room('V'), promised({ promise: { author: 'везёт шашлык', taker: 'везёт шашлык' } }))).toBe('на обещание: везёт шашлык (у обоих)')
    expect(promiseLine({ author: 'a', taker: 'b' })).toBe('на обещание: a / b')
  })

  it('состояние для правил — с обещаниями (встречное и исход их видят)', () => {
    expect(offerState(promised()).promise).toEqual({ author: 'везёт шашлык', taker: 'моет машину' })
    expect(offerState(auction()).promise).toBeUndefined()
  })

  it('обещание стороны и итог — проигравший и его обещание', () => {
    const o = promised({ accepted: { by: 'V', at: T0 + MINUTE } })
    expect(promiseOf(o, 'author')).toBe('везёт шашлык')
    expect(promiseOf(o, 'taker')).toBe('моет машину')
    expect(promiseOf(auction(), 'author')).toBeNull()
    expect(promiseResultText(room('V'), o, 'author')).toBe('Вера проиграл(а): моет машину')
    expect(promiseResultText(room('V'), o, 'taker')).toBe('Боря проиграл(а): везёт шашлык')
  })

  it('под формой: кто что сделает; чего не хватает — что ввести', () => {
    expect(promiseSummary('везу шашлык', 'моет машину')).toBe(
      'Проиграете — вы: везу шашлык. Проиграет соперник — он: моет машину. Денег на кону нет: итог и «кто кому» не меняются.',
    )
    expect(promiseSummary('  ', 'моет машину')).toBe('Введите своё обещание — здесь появится, кто что сделает, если проиграет.')
    expect(promiseSummary('везу шашлык', ' ')).toBe('Введите обещание соперника: что он сделает, если проиграет.')
  })
})

describe('кого предлагаем в гаранты: только кто в игре (Р-41)', () => {
  const DONE = END + 2 * HOUR // гарант отказался
  const need = (extra: Partial<OfferView> = {}) =>
    simple({
      status: 'accepted',
      accepted: { by: 'V', at: T0 + MINUTE },
      outcome: {
        phase: 'need-guarantor',
        marks: { author: 'author', taker: 'taker' },
        guarantorId: 'A',
        turnAt: END + HOUR,
        guarantorUntil: END + 73 * HOUR,
        needSince: DONE,
        nominations: {},
        approved: null,
        finalAt: null,
      },
      ...extra,
    })
  const marked = (me: string, id: string, mark: { left?: true; dropped?: true }): SavedRoom => ({
    ...room(me),
    members: room(me).members.map((m) => (m.id === id ? { ...m, ...mark } : m)),
  })

  it('новый гарант: выбывшего и вышедшего нет, снятая метка возвращает', () => {
    expect(nomineesOf(room('B'), need(), DONE)).toEqual(['A', 'G'])
    expect(nomineesOf(marked('B', 'G', { dropped: true }), need(), DONE)).toEqual(['A'])
    expect(nomineesOf(marked('B', 'G', { left: true }), need(), DONE)).toEqual(['A'])
    expect(nomineesOf(marked('B', 'G', {}), need(), DONE)).toEqual(['A', 'G'])
  })

  it('никого не осталось — пусто; не стороне и пока гарант решает — тоже', () => {
    expect(nomineesOf(marked('B', 'G', { dropped: true }), need({ subjectId: 'A' }), DONE)).toEqual([])
    expect(nomineesOf(room('G'), need(), DONE)).toEqual([])
    expect(nomineesOf(room('B'), simple({ accepted: { by: 'V', at: T0 + MINUTE } }), DONE)).toEqual([])
  })

  it('выбывшая сторона доигрывает своё — называет гаранта', () => {
    expect(nomineesOf(marked('B', 'B', { dropped: true }), need(), DONE)).toEqual(['A', 'G'])
  })

  it('роли для выбора — без выбывших и вышедших; для своего доигрывания — все', () => {
    expect(playingRolesOf(marked('B', 'G', { dropped: true })).members).toEqual(['A', 'B', 'V'])
    expect(playingRolesOf(marked('B', 'G', { left: true })).members).toEqual(['A', 'B', 'V'])
    expect(roomRolesOf(marked('B', 'G', { dropped: true })).members).toEqual(['A', 'B', 'V', 'G'])
  })

  it('«Повторить» без гаранта: выбывшие не судят — «без гаранта» не подставляется', () => {
    const o = simple({ to: 'V', guarantorId: null, accepted: { by: 'V', at: T0 + MINUTE } })
    const r = marked('B', 'G', { dropped: true })
    expect(repeatForm(r, o, DONE).none).toBe(true) // судит ведущая
    const alone: SavedRoom = { ...r, members: r.members.filter((m) => m.id !== 'A') }
    expect(repeatForm(alone, o, DONE).none).toBe(false)
  })
})

describe('«Повторить» прошедшее пари (Р-58)', () => {
  const LATER = T0 + 20 * HOUR + 30 * 1000
  const taken = (extra: Partial<OfferView> = {}) => simple({ to: 'V', accepted: { by: 'V', at: T0 + MINUTE }, ...extra })
  // Комната, где участник id вышел или помечен «выбыл»
  const without = (me: string, id: string, mark: { left: true } | { dropped: true }): SavedRoom => {
    const r = room(me)
    return { ...r, members: r.members.map((m) => (m.id === id ? { ...m, ...mark } : m)) }
  }

  it('ссылка — «Новый спор» с номером пари', () => {
    expect(repeatHref('R1', 'O1')).toBe('#/room/R1/offer/new?repeat=O1')
  })

  it('автор: те же условия, «Кому» — соперник; не приняли — прежний адресат или открытое', () => {
    expect(repeatForm(room('B'), taken({ to: null }), LATER)).toMatchObject({
      condition: 'Подтянусь 20 раз',
      check: 'Видео в чат',
      side: 'yes',
      odds: { a: 3, b: 1 },
      amount: 30000,
      auction: null,
      promise: null,
      to: 'V',
      subject: '',
      guarantor: '',
      none: false,
    })
    expect(repeatForm(room('B'), simple({ to: 'G' }), LATER).to).toBe('G')
    expect(repeatForm(room('B'), simple(), LATER).to).toBe('')
  })

  it('принявший: сторона обратная, своя сумма, кэф 2 к 1 → 1 к 2, «Кому» — автор', () => {
    const o = taken({ odds: { a: 2, b: 1 }, takerAmount: 15000 })
    expect(repeatForm(room('V'), o, LATER)).toMatchObject({ side: 'no', odds: { a: 1, b: 2 }, amount: 15000, to: 'B' })
  })

  it('копейки в округлении: принявшему — подпись, что было; автору и третьему — нет, их кэф прежний', () => {
    // 3 к 1: 1 000,55 против 333,51; обратно 333,51 × 3 = 1 000,53
    const o = taken({ amount: 100055, takerAmount: 33351 })
    const v = repeatForm(room('V'), o, LATER)
    expect(v).toMatchObject({ amount: 33351, odds: { a: 1, b: 3 }, rivalWas: 100055 })
    const note = 'В прошлый раз было 1 000,55 ₽ — копейки ушли в округление.'
    expect(plain(repeatRounding(v, v.odds, 33351, 'RUB'))).toBe(note)
    // Поменял сумму или кэф — подписи нет, вернул — снова есть
    expect(repeatRounding(v, v.odds, 33352, 'RUB')).toBeNull()
    expect(repeatRounding(v, { a: 1, b: 2 }, 33351, 'RUB')).toBeNull()
    expect(repeatRounding(v, { a: 2, b: 3 }, 33351, 'RUB')).toBeNull()
    expect(repeatRounding(v, { a: NaN, b: 3 }, 33351, 'RUB')).toBeNull()
    expect(plain(repeatRounding(v, { a: 1, b: 3 }, 33351, 'RUB'))).toBe(note)
    // Валюта без копеек
    expect(plain(repeatRounding(v, v.odds, 33351, 'PTS'))).toBe('В прошлый раз было 100 055 очков — разница ушла в округление.')
    for (const me of ['B', 'G']) {
      const f = repeatForm(room(me), o, LATER)
      expect(f).toMatchObject({ amount: 100055, odds: { a: 3, b: 1 }, rivalWas: 33351 })
      expect(repeatRounding(f, f.odds, 100055, 'RUB')).toBeNull()
    }
  })

  it('копейки в округлении: нецелое деление в обе стороны — 2 к 3; делится нацело — подписи нет', () => {
    // 1,01 против 1,51 (151,5 вниз); обратно 151 × 2 / 3 = 100,67 → 1,00
    const v = repeatForm(room('V'), taken({ odds: { a: 2, b: 3 }, amount: 101, takerAmount: 151 }), LATER)
    expect(v).toMatchObject({ amount: 151, odds: { a: 3, b: 2 }, rivalWas: 101 })
    expect(plain(repeatRounding(v, v.odds, 151, 'RUB'))).toBe('В прошлый раз было 1,01 ₽ — копейки ушли в округление.')
    const even = repeatForm(room('V'), taken(), LATER)
    expect(repeatRounding(even, even.odds, 10000, 'RUB')).toBeNull()
    // 1 к 3: 333,51 против 1 000,53 — туда и обратно нацело
    const back = repeatForm(room('V'), taken({ odds: { a: 1, b: 3 }, amount: 33351, takerAmount: 100053 }), LATER)
    expect(repeatRounding(back, back.odds, 100053, 'RUB')).toBeNull()
  })

  it('на обещание и у торга подписи о копейках нет', () => {
    const p = repeatForm(room('V'), promised({ accepted: { by: 'V', at: T0 + MINUTE } }), LATER)
    const a = repeatForm(room('V'), auction({ bids: [bid('b1', 'V', 400000)] }), LATER)
    expect([p.rivalWas, a.rivalWas]).toEqual([null, null])
    expect(repeatRounding(a, a.odds, 400000, 'RUB')).toBeNull()
  })

  it('третий участник: сторона, сумма и кэф автора, открытое', () => {
    expect(repeatForm(room('G'), taken(), LATER)).toMatchObject({ side: 'yes', odds: { a: 3, b: 1 }, amount: 30000, to: '' })
  })

  it('на обещание: у принявшего обещания крест-накрест, суммы нет', () => {
    const o = promised({ accepted: { by: 'V', at: T0 + MINUTE } })
    expect(repeatForm(room('B'), o, LATER)).toMatchObject({ amount: null, auction: null, promise: { mine: 'везёт шашлык', theirs: 'моет машину' } })
    expect(repeatForm(room('V'), o, LATER)).toMatchObject({ side: 'no', amount: null, promise: { mine: 'моет машину', theirs: 'везёт шашлык' }, to: 'B' })
  })

  it('торг остаётся торгом без адресата: автору и третьему — как был, принявшему — его сумма против суммы автора', () => {
    expect(repeatForm(room('B'), auction(), LATER)).toMatchObject({ side: 'yes', amount: 30000, auction: { start: 100000, step: 10000 }, to: '' })
    // Конец торга между опросами: лучшее принято само, Вера — соперник
    const o = auction({ bids: [bid('b1', 'G', 100000), bid('b2', 'V', 400000)] })
    expect(repeatForm(room('V'), o, LATER)).toMatchObject({ side: 'no', amount: 400000, auction: { start: 30000, step: null }, to: '' })
    expect(repeatForm(room('G'), o, LATER)).toMatchObject({ side: 'yes', amount: 30000, auction: { start: 100000, step: 10000 }, to: '' })
  })

  it('соперник вышел или «выбыл» — открытое', () => {
    expect(repeatForm(without('B', 'V', { left: true }), taken(), LATER).to).toBe('')
    expect(repeatForm(without('V', 'B', { dropped: true }), taken(), LATER).to).toBe('')
  })

  it('гарант: прежний, если его разрешают правила; стал стороной или вышел — как в новой форме', () => {
    expect(repeatForm(room('B'), taken({ guarantorId: 'G' }), LATER).guarantor).toBe('G')
    expect(repeatForm(room('B'), taken(), LATER).guarantor).toBe('') // ведущий — по умолчанию
    // Гарант стал адресатом
    expect(repeatForm(room('B'), simple({ to: 'G', guarantorId: 'G' }), LATER)).toMatchObject({ to: 'G', guarantor: '', none: false })
    // Повторяет сам гарант
    expect(repeatForm(room('G'), taken({ guarantorId: 'G' }), LATER).guarantor).toBe('')
    expect(repeatForm(without('B', 'G', { left: true }), taken({ guarantorId: 'G' }), LATER).guarantor).toBe('')
  })

  it('«без гаранта» — если судить есть кому, иначе как в новой форме', () => {
    expect(repeatForm(room('B'), taken({ guarantorId: null }), LATER)).toMatchObject({ guarantor: '', none: true })
    const two: SavedRoom = { ...room('B'), members: room('B').members.filter((m) => m.id === 'B' || m.id === 'V') }
    expect(repeatForm(two, taken({ guarantorId: null }), LATER)).toMatchObject({ guarantor: '', none: false })
  })

  it('предмет спора — прежний, если он в игре и сторона по правилам', () => {
    const o = taken({ side: 'no', subjectId: 'V' }) // Вера приняла: спор о ней, она за «сбудется»
    expect(repeatForm(room('B'), o, LATER)).toMatchObject({ side: 'no', to: 'V', subject: 'V' })
    expect(repeatForm(room('V'), o, LATER)).toMatchObject({ side: 'yes', to: 'B', subject: 'V' })
    expect(repeatForm(room('B'), taken({ side: 'no', subjectId: 'G' }), LATER).subject).toBe('G')
    // Гена повторяет сторону автора — «не сбудется», а спор о нём: предмет снимается
    expect(repeatForm(room('G'), taken({ side: 'no', subjectId: 'G' }), LATER)).toMatchObject({ side: 'no', subject: '' })
    expect(repeatForm(without('B', 'G', { left: true }), taken({ side: 'no', subjectId: 'G' }), LATER).subject).toBe('')
  })

  // Местное время телефона: сдвиг — по календарю, время суток прежнее
  const local = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime()

  it('сроки: приём 24 ч — сдвиг сутками, до «приём до» не меньше часа', () => {
    const o = { at: local(1, 20), closesAt: local(2, 20), expectedAt: local(3, 21, 30) }
    expect(repeatTimes(o, local(5, 12))).toEqual({ closesAt: local(5, 20), expectedAt: local(6, 21, 30) })
    expect(repeatTimes(o, local(5, 19))).toEqual({ closesAt: local(5, 20), expectedAt: local(6, 21, 30) })
    expect(repeatTimes(o, local(5, 19, 1))).toEqual({ closesAt: local(6, 20), expectedAt: local(7, 21, 30) })
  })

  it('сроки: приём 5 дней — сдвиг неделями, день недели прежний', () => {
    const o = { at: local(1, 18), closesAt: local(6, 18), expectedAt: local(6, 22) }
    expect(repeatTimes(o, local(7, 12))).toEqual({ closesAt: local(13, 18), expectedAt: local(13, 22) })
    expect(repeatTimes(o, local(13, 17, 30))).toEqual({ closesAt: local(20, 18), expectedAt: local(20, 22) })
  })

  it('сроки: приём 30 минут — хватает половины', () => {
    const o = { at: local(1, 12), closesAt: local(1, 12, 30), expectedAt: local(1, 14) }
    expect(repeatTimes(o, local(2, 12, 15))).toEqual({ closesAt: local(2, 12, 30), expectedAt: local(2, 14) })
    expect(repeatTimes(o, local(2, 12, 16))).toEqual({ closesAt: local(3, 12, 30), expectedAt: local(3, 14) })
  })

  it('сроки: «приём до» ещё впереди — без сдвига', () => {
    const o = { at: local(1, 20), closesAt: local(2, 20), expectedAt: local(3, 20) }
    expect(repeatTimes(o, local(2, 10))).toEqual({ closesAt: o.closesAt, expectedAt: o.expectedAt })
  })

  it('сроки торга: та же длительность вверх до минуты, но от 15 минут до 3 дней', () => {
    const now = local(5, 12) + 30 * 1000
    const span = (ms: number) => repeatAuctionTimes({ at: T0, closesAt: T0 + ms, expectedAt: T0 + ms + HOUR }, now)
    expect(span(2 * HOUR)).toEqual({ closesAt: local(5, 14, 1), expectedAt: local(5, 15, 1) })
    expect(span(10 * MINUTE)).toEqual({ closesAt: local(5, 12, 16), expectedAt: local(5, 13, 16) })
    // 3 дня — вниз до минуты: иначе правила откажут «не дольше 3 дней»
    const long = span(72 * HOUR)
    expect(long).toEqual({ closesAt: local(8, 12), expectedAt: local(8, 13) })
    expect(checkOfferTimes({ ...long, auction: { start: 1, step: 1 } }, now)).toBeNull()
  })

  it('форма берёт сроки своего вида', () => {
    const now = local(5, 12)
    const times = { at: local(1, 20), closesAt: local(2, 20), expectedAt: local(3, 20) }
    expect(repeatForm(room('B'), taken(times), now)).toMatchObject({ closesAt: local(5, 20), expectedAt: local(6, 20) })
    expect(repeatForm(room('B'), auction({}, times), now)).toMatchObject({ closesAt: local(6, 12), expectedAt: local(7, 12) })
  })
})
