// Порядок голосов члена суда (#194): в порядке исходов спора, «оставить» — на месте утверждённого;
// «Позвать в чат» в суде; кто решит исход после возражения
import { describe, expect, it } from 'vitest'
import { NO_KEEP, SAME_CHANGE } from '../rules/appeal'
import type { ChatNews } from '../rules/chat'
import type { CourtSeat, CourtVerdict, CourtView, EventView, OutcomeView } from '../rules/protocol'
import type { SavedRoom } from '../store/db'
import { courtCaseOf, courtVoteOrder, disputeNews, objectionNote, objectionWay } from './courtParts'

describe('disputeNews: какое сообщение у «Позвать в чат» (Р-64)', () => {
  const HOUR = 60 * 60 * 1000
  const T0 = 1_000_000
  const usual: ChatNews = { kind: 'event', condition: 'Дойдём за день', bank: 100, state: 'closed' }
  // Суд из ведущей (A), Гены и Димы, запасных нет; votes — сколько мест проголосовало
  const court = (votes: number): CourtView => ({
    hostId: 'A',
    seed: '5eed',
    drawnAt: T0,
    candidates: ['A', 'G', 'D'],
    seats: ['A', 'G', 'D'].map((member, i): CourtSeat => ({
      member,
      since: T0,
      until: T0 + 72 * HOUR,
      replaced: null,
      vote: i < votes ? { id: 'v' + i, at: T0 + HOUR + i, by: member, verdict: 'cancel' } : null,
    })),
    decision: null,
  })
  const news = (view: CourtView | null, now: number, target: 'event' | 'offer' | 'lot' = 'event') =>
    disputeNews(courtCaseOf('X', { appeal: null, court: view }, 'A'), now, target, 'Дойдём за день', usual)

  it('суда нет — обычное сообщение экрана', () => {
    expect(news(null, T0)).toBe(usual)
    expect(disputeNews(courtCaseOf('X', null, 'A'), T0, 'event', 'Дойдём за день', usual)).toBe(usual)
  })

  it('суд ждёт голосов — зовёт судей: у события, пари и лота', () => {
    for (const target of ['event', 'offer', 'lot'] as const) {
      expect(news(court(0), T0 + 2 * HOUR, target)).toEqual({ kind: 'court', target, title: 'Дойдём за день' })
    }
    expect(news(court(2), T0 + 2 * HOUR).kind).toBe('court')
  })

  it('суд решил — снова обычное: проголосовали все или сроки мест вышли между опросами', () => {
    expect(news(court(3), T0 + 2 * HOUR)).toBe(usual)
    expect(news(court(2), T0 + 72 * HOUR - 1).kind).toBe('court')
    expect(news(court(2), T0 + 72 * HOUR)).toBe(usual)
  })
})

describe('окно «Возразить против…»: кто решит исход', () => {
  const T0 = 1_000_000
  const HOST = 'Возражение не отозвать; исход решит ведущий.'
  const VOTE = 'Возражение не отозвать; исход решит голосование не ставивших.'
  const NOBODY = [
    'Причина: Не так. Возражение не отозвать.',
    'Голосовать и судить некому: все ставили или предмет спора. Ведущий сможет отменить событие с причиной.',
  ]
  // Аня (A) — ведущая, Боря (B) и Вера (V)
  const room = (extra: Partial<SavedRoom> = {}): SavedRoom => ({
    id: 'R1',
    server: 'https://example.test',
    memberId: 'B',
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
    ],
    savedAt: 0,
    syncedAt: 0,
    ...extra,
  })
  const outcome = (extra: Partial<OutcomeView> = {}): OutcomeView => ({
    status: 'proposed',
    proposal: { id: 'P1', at: T0, by: 'A', outcome: '1' },
    objectionUntil: T0 + 1000,
    objections: [],
    agreements: [],
    awaiting: ['B'],
    decision: null,
    voters: [],
    votingUntil: null,
    votes: [],
    approved: null,
    finalAt: null,
    void: false,
    payouts: [],
    ...extra,
  })
  const event = (bettors: string[], extra: Partial<EventView> = {}): EventView => ({
    id: 'E1',
    at: 0,
    authorId: 'A',
    condition: 'Дойдём за день',
    check: 'Трек',
    outcomes: [
      { id: '1', title: 'Да' },
      { id: '2', title: 'Нет' },
    ],
    closesAt: 1,
    expectedAt: 2,
    subjectId: null,
    subjectRule: false,
    status: 'closed',
    clarifications: [],
    bets: bettors.map((m) => ({ id: 'b' + m, memberId: m, outcome: '1', amount: 100, at: 0 })),
    cancelled: null,
    refunds: [],
    outcome: outcome(),
    ...extra,
  })
  const objected = { objections: [{ id: 'O1', at: T0, by: 'V', reason: 'Рано' }] }

  it('ставили все; не ставил только предмет спора — голосовать и судить некому', () => {
    expect(objectionNote(room(), event(['A', 'B', 'V']), 'Не так')).toEqual(NOBODY)
    expect(objectionNote(room(), event(['A', 'B'], { subjectId: 'V' }), 'Не так')).toEqual(NOBODY)
    // Ведущая сама — предмет спора и не ставила
    expect(objectionNote(room(), event(['B', 'V'], { subjectId: 'A' }), 'Не так')).toEqual(NOBODY)
  })

  it('есть один голосующий — голосование; единственный не ставивший вышел или «выбыл» — тоже: сервер его считает', () => {
    expect(objectionNote(room(), event(['A', 'B']), 'Не так')).toEqual([`Причина: Не так. ${VOTE}`])
    for (const mark of [{ left: true }, { dropped: true }]) {
      const members = room().members.map((m) => (m.id === 'V' ? { ...m, ...mark } : m))
      expect(objectionWay(room({ members }), event(['A', 'B']))).toBe('vote')
    }
  })

  it('ведущая не ставила и не предмет — решает ведущий; ведение сменилось — по ведущему на миг создания (Р-42)', () => {
    expect(objectionNote(room(), event(['B', 'V']), 'Не так')).toEqual([`Причина: Не так. ${HOST}`])
    expect(objectionWay(room({ hostId: 'B' }), event(['B', 'V'], { hostId: 'A' }))).toBe('host')
    expect(objectionWay(room({ hostId: 'V' }), event(['A', 'B'], { hostId: 'A' }))).toBe('vote')
  })

  it('возражение уже есть — голосующие из ответа, а не нынешние участники', () => {
    const joined = room({ members: [...room().members, { id: 'G', name: 'Гена' }] })
    const all = (extra: Partial<OutcomeView>) => event(['A', 'B', 'V'], { outcome: outcome({ ...objected, ...extra }) })
    expect(objectionWay(joined, all({ status: 'court', voters: [] }))).toBe('nobody')
    expect(objectionWay(joined, all({ status: 'voting', voters: ['G'] }))).toBe('vote')
    // Гену впустили после возражения — суд из него уже собран
    const court: CourtView = { hostId: 'A', seed: '5eed', drawnAt: T0, candidates: ['G'], seats: [], decision: null }
    expect(objectionNote(joined, all({ status: 'court', voters: [], court }), 'Не так')).toEqual(['Причина: Не так. Возражение не отозвать; исход решит суд.'])
  })
})

// Проверка как у правил (checkCourtVote): «оставить» — только при утверждённом по апелляции, «изменить»
// на утверждённый — нельзя
function rules(approved: string | null) {
  return (v: CourtVerdict): string | null => {
    if (v.verdict === 'keep') return approved === null ? NO_KEEP : null
    if (v.verdict === 'change') return ('outcome' in v ? v.outcome : v.winner) === approved ? SAME_CHANGE : null
    return null
  }
}

// Подписи кнопок — как у экранов: пул — «Было „…“», пари — «Сбылось» / «Не сбылось», лот — «Передано»
function names(vs: CourtVerdict[], approvedName: string, name: (v: CourtVerdict) => string): string[] {
  return vs.map((v) => (v.verdict === 'keep' ? approvedName : name(v)))
}

describe('courtVoteOrder', () => {
  const pool: CourtVerdict[] = [
    { verdict: 'change', outcome: 'yes' },
    { verdict: 'change', outcome: 'no' },
  ]
  const poolName = (v: CourtVerdict) => (v.verdict === 'cancel' ? 'Отменить' : 'outcome' in v ? `Было „${v.outcome === 'yes' ? 'Да' : 'Нет'}“` : '?')

  it('пул с утверждённым «Нет»: «Было „Да“», «Было „Нет“» (оставить), отменить — последним', () => {
    const order = courtVoteOrder(pool, rules('no'))
    expect(order).toEqual([{ verdict: 'change', outcome: 'yes' }, { verdict: 'keep' }, { verdict: 'cancel' }])
    expect(names(order, 'Было „Нет“', poolName)).toEqual(['Было „Да“', 'Было „Нет“', 'Отменить'])
  })

  it('пул с утверждённым «Да»: «оставить» первым — на месте «Да»', () => {
    expect(courtVoteOrder(pool, rules('yes'))).toEqual([{ verdict: 'keep' }, { verdict: 'change', outcome: 'no' }, { verdict: 'cancel' }])
  })

  it('пул из трёх исходов, утверждён средний — «оставить» посередине', () => {
    const three: CourtVerdict[] = [...pool, { verdict: 'change', outcome: 'draw' }]
    expect(courtVoteOrder(three, rules('no')).map((v) => v.verdict)).toEqual(['change', 'keep', 'change', 'cancel'])
  })

  it('пари с утверждённым «Не сбылось»: «Сбылось», «Не сбылось»', () => {
    // Автор — «сбудется»: «Сбылось» — победил автор, «Не сбылось» — принявший
    const offer: CourtVerdict[] = [
      { verdict: 'change', winner: 'author' },
      { verdict: 'change', winner: 'taker' },
    ]
    const offerName = (v: CourtVerdict) => ('winner' in v ? (v.winner === 'author' ? 'Сбылось' : 'Не сбылось') : 'Отменить')
    const order = courtVoteOrder(offer, rules('taker'))
    expect(order).toEqual([{ verdict: 'change', winner: 'author' }, { verdict: 'keep' }, { verdict: 'cancel' }])
    expect(names(order, 'Не сбылось', offerName)).toEqual(['Сбылось', 'Не сбылось', 'Отменить'])
  })

  it('лот: «Передано», «Не передано» — «оставить» нет', () => {
    const lot: CourtVerdict[] = [{ verdict: 'delivered' }, { verdict: 'undelivered' }]
    const lotRules = (v: CourtVerdict) => (v.verdict === 'keep' ? NO_KEEP : v.verdict === 'cancel' ? 'нельзя' : null)
    expect(courtVoteOrder(lot, lotRules)).toEqual([{ verdict: 'delivered' }, { verdict: 'undelivered' }])
  })

  it('суд без апелляции: «оставить» нет, все исходы по порядку', () => {
    expect(courtVoteOrder(pool, rules(null))).toEqual([...pool, { verdict: 'cancel' }])
  })

  it('голосовать нельзя (не член суда, уже голосовал) — пусто', () => {
    expect(courtVoteOrder(pool, () => 'нельзя')).toEqual([])
  })

  it('утверждённого среди исходов нет — «оставить» первым, как раньше', () => {
    expect(courtVoteOrder(pool, rules('other')).map((v) => v.verdict)).toEqual(['keep', 'change', 'change', 'cancel'])
  })
})
