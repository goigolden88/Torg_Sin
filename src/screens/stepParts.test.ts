import { describe, expect, it } from 'vitest'
import type { CourtView, EventView, OutcomeView } from '../rules/protocol'
import { choiceSteps, disputeSteps, eventSteps, lotSteps, offerSteps } from './stepParts'

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const NOW = Date.UTC(2026, 11, 1, 12, 0)

// Суд из трёх мест, собран час назад; decided — решил
function court(decided = false): CourtView {
  const seat = { member: 'G', since: NOW - HOUR, until: NOW + 2 * DAY, replaced: null, vote: null }
  return {
    seed: '5eed0063',
    drawnAt: NOW - HOUR,
    candidates: ['A', 'G', 'D'],
    seats: [seat, { ...seat, member: 'A' }, { ...seat, member: 'D' }],
    decision: decided ? { at: NOW - 1, majority: true, verdict: 'keep' } : null,
  }
}

// Пул «Пройдём маршрут за два дня»: приём закрылся вчера, Боря предложил «Да»
function outcome(extra: Partial<OutcomeView> = {}): OutcomeView {
  return {
    status: 'proposed',
    proposal: { id: 'p', at: NOW - DAY, by: 'B', outcome: 'yes' },
    objectionUntil: NOW + 1,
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
    at: 0,
    authorId: 'B',
    condition: 'Пройдём весь маршрут за два дня',
    check: 'Трек похода',
    outcomes: [
      { id: 'yes', title: 'Да' },
      { id: 'no', title: 'Нет' },
    ],
    closesAt: NOW - 2 * DAY,
    expectedAt: NOW - DAY,
    subjectId: null,
    subjectRule: true,
    status: 'closed',
    clarifications: [],
    bets: [],
    cancelled: null,
    refunds: [],
    outcome: null,
    ...extra,
  }
}

const approved = { outcome: 'yes', at: NOW - HOUR, how: 'unopposed' as const, by: null }
const current = (s: ReturnType<typeof disputeSteps>) => (s ? s.steps[s.current] : null)

describe('disputeSteps: какие шаги у вида', () => {
  it('пул и пари — с апелляцией; суд — только собранный', () => {
    expect(disputeSteps({ kind: 'event', stage: 'intake' })?.steps).toEqual(['Приём', 'Исход', 'Апелляция', 'Окончательно'])
    expect(disputeSteps({ kind: 'offer', stage: 'court', appeal: true, court: true })?.steps).toEqual(['Приём', 'Исход', 'Апелляция', 'Суд', 'Окончательно'])
    expect(disputeSteps({ kind: 'offer', stage: 'intake', auction: true })?.steps[0]).toBe('Торг')
  })

  it('суд без апелляции («ждёт суда», молчание без гаранта) — шага апелляции нет', () => {
    expect(disputeSteps({ kind: 'event', stage: 'court', court: true })?.steps).toEqual(['Приём', 'Исход', 'Суд', 'Окончательно'])
  })

  it('лот — «Торг», без апелляции; суд — когда собран', () => {
    expect(disputeSteps({ kind: 'lot', stage: 'outcome' })?.steps).toEqual(['Торг', 'Исход', 'Окончательно'])
    expect(disputeSteps({ kind: 'lot', stage: 'court', court: true })?.steps).toEqual(['Торг', 'Исход', 'Суд', 'Окончательно'])
  })

  it('выбор — ни апелляции, ни суда', () => {
    expect(disputeSteps({ kind: 'choice', stage: 'intake', court: true, appeal: true })?.steps).toEqual(['Приём', 'Исход', 'Окончательно'])
  })

  it('текущий и пройденные: окончательно — пройдено всё; шага нет у вида — «Исход»; не состоялось — полосы нет', () => {
    expect(disputeSteps({ kind: 'event', stage: 'appeal' })).toEqual({ steps: ['Приём', 'Исход', 'Апелляция', 'Окончательно'], current: 2, done: false })
    expect(disputeSteps({ kind: 'event', stage: 'final', appeal: true, court: true })).toMatchObject({ current: 4, done: true })
    expect(current(disputeSteps({ kind: 'lot', stage: 'appeal' }))).toBe('Исход')
    expect(current(disputeSteps({ kind: 'offer', stage: 'court' }))).toBe('Исход')
    expect(disputeSteps({ kind: 'event', stage: null })).toBeNull()
  })
})

describe('eventSteps: пул по ответу на часах сервера', () => {
  it('приём идёт — «Приём»; закрыт, исхода нет или он идёт — «Исход»', () => {
    expect(current(eventSteps(event({ closesAt: NOW + HOUR, status: 'open' }), NOW))).toBe('Приём')
    expect(current(eventSteps(event(), NOW))).toBe('Исход')
    expect(current(eventSteps(event({ outcome: outcome({ status: 'disputed' }) }), NOW))).toBe('Исход')
  })

  it('утверждён, срок апелляции идёт — «Апелляция»; прошёл между опросами — окончательно', () => {
    const e = event({ outcome: outcome({ status: 'approved', approved, finalAt: NOW + DAY }) })
    expect(current(eventSteps(e, NOW))).toBe('Апелляция')
    expect(eventSteps(e, NOW + DAY)).toMatchObject({ done: true })
  })

  it('подать апелляцию некому (#193) — шага «Апелляция» нет, спор на «Исходе»; срок прошёл — окончательно', () => {
    const e = event({ outcome: outcome({ status: 'approved', approved, finalAt: NOW + DAY }) })
    expect(eventSteps(e, NOW, false)).toEqual({ steps: ['Приём', 'Исход', 'Окончательно'], current: 1, done: false })
    expect(eventSteps(e, NOW + DAY, false)).toMatchObject({ steps: ['Приём', 'Исход', 'Апелляция', 'Окончательно'], done: true })
    // До утверждения ответ не спрашивается — полоса как всегда
    expect(eventSteps(event(), NOW, false)?.steps).toEqual(['Приём', 'Исход', 'Апелляция', 'Окончательно'])
  })

  it('апелляция подана — «Суд» после пройденной «Апелляции»; суд решил — окончательно', () => {
    const appeal = { id: 'a', at: NOW - HOUR, by: 'V', reason: 'Срезали', joined: [] }
    const e = event({ outcome: outcome({ status: 'approved', approved, appeal, court: court() }) })
    expect(eventSteps(e, NOW)).toEqual({ steps: ['Приём', 'Исход', 'Апелляция', 'Суд', 'Окончательно'], current: 3, done: false })
    const decided = event({ outcome: outcome({ status: 'final', approved, appeal, court: court(true) }) })
    expect(eventSteps(decided, NOW)).toMatchObject({ current: 4, done: true })
  })

  it('«ждёт суда» с судом — «Суд» без «Апелляции»; судить некому — «Исход»', () => {
    expect(eventSteps(event({ outcome: outcome({ status: 'court', appeal: null, court: court() }) }), NOW)).toEqual({
      steps: ['Приём', 'Исход', 'Суд', 'Окончательно'],
      current: 2,
      done: false,
    })
    expect(current(eventSteps(event({ outcome: outcome({ status: 'court' }) }), NOW))).toBe('Исход')
  })

  it('отменено судом — окончательно; событие отменено — полосы нет', () => {
    expect(eventSteps(event({ outcome: outcome({ status: 'cancelled', court: court(true), appeal: null }) }), NOW)).toMatchObject({ done: true })
    expect(eventSteps(event({ status: 'cancelled', cancelled: { by: 'B', at: NOW - HOUR, reason: null } }), NOW)).toBeNull()
  })
})

describe('offerSteps: пари по статусу и фазе исхода', () => {
  const none = { outcome: null }
  it('открыто — «Приём» (у торга — «Торг»); не состоялось — полосы нет', () => {
    expect(offerSteps(none, 'open', null, false)).toEqual({ steps: ['Приём', 'Исход', 'Апелляция', 'Окончательно'], current: 0, done: false })
    expect(offerSteps(none, 'open', null, true)?.steps[0]).toBe('Торг')
    for (const s of ['expired', 'withdrawn', 'countered', 'failed'] as const) expect(offerSteps(none, s, null, false)).toBeNull()
  })

  it('принято: отметки, гарант — «Исход»; утверждено гарантом — «Апелляция»; окончательно и отменено судом — всё пройдено', () => {
    for (const p of ['marking', 'guarantor', 'need-guarantor'] as const) expect(current(offerSteps(none, 'accepted', p, false))).toBe('Исход')
    expect(current(offerSteps(none, 'accepted', 'approved', false))).toBe('Апелляция')
    expect(offerSteps(none, 'accepted', 'final', false)).toMatchObject({ current: 3, done: true })
    expect(offerSteps(none, 'accepted', 'cancelled', false)).toMatchObject({ done: true })
  })

  it('подать апелляцию некому (#193) — шага «Апелляция» нет, текущий «Исход»; окончательно — как всегда', () => {
    expect(offerSteps(none, 'accepted', 'approved', false, false)).toEqual({ steps: ['Приём', 'Исход', 'Окончательно'], current: 1, done: false })
    expect(offerSteps(none, 'accepted', 'final', false, false)).toMatchObject({ current: 3, done: true })
    expect(offerSteps(none, 'accepted', 'marking', false, false)?.steps).toContain('Апелляция')
  })

  it('суд по апелляции — «Суд»; без гаранта или по молчанию — «Суд» без «Апелляции»; суд ещё не собран — «Исход»', () => {
    const appeal = { id: 'a', at: NOW, by: 'V', reason: 'Ветер боковой', joined: [] }
    expect(offerSteps({ outcome: { appeal, court: court() } }, 'accepted', 'approved', false)).toMatchObject({ current: 3 })
    expect(offerSteps({ outcome: { appeal: null, court: court() } }, 'accepted', 'court', false)).toEqual({
      steps: ['Приём', 'Исход', 'Суд', 'Окончательно'],
      current: 2,
      done: false,
    })
    expect(current(offerSteps(none, 'accepted', 'court', false))).toBe('Исход')
  })
})

describe('lotSteps и choiceSteps', () => {
  it('лот: торг, передача, суд, итог; снят, не продан, не состоялся — полосы нет', () => {
    expect(current(lotSteps({ status: 'open' }))).toBe('Торг')
    for (const s of ['awaiting', 'handed', 'dispute'] as const) expect(current(lotSteps({ status: s }))).toBe('Исход')
    expect(lotSteps({ status: 'court', court: court() })).toEqual({ steps: ['Торг', 'Исход', 'Суд', 'Окончательно'], current: 2, done: false })
    expect(lotSteps({ status: 'received' })).toMatchObject({ done: true })
    expect(lotSteps({ status: 'undelivered', court: court(true) })).toMatchObject({ current: 3, done: true })
    for (const s of ['withdrawn', 'unsold', 'failed'] as const) expect(lotSteps({ status: s })).toBeNull()
  })

  it('выбор: варианты и вклады — «Приём», ждёт жребия — «Исход», решён — окончательно, не состоялся — полосы нет', () => {
    expect(current(choiceSteps({ status: 'options' }))).toBe('Приём')
    expect(current(choiceSteps({ status: 'open' }))).toBe('Приём')
    expect(current(choiceSteps({ status: 'draw' }))).toBe('Исход')
    expect(choiceSteps({ status: 'decided' })).toEqual({ steps: ['Приём', 'Исход', 'Окончательно'], current: 2, done: true })
    expect(choiceSteps({ status: 'failed' })).toBeNull()
  })
})
