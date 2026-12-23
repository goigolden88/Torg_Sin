import { describe, expect, it } from 'vitest'
import type { EventView, OutcomeView } from '../rules/protocol'
import type { SavedRoom } from '../store/db'
import { totalsSeries, type TotalsPoint } from './historyParts'
import {
  defaultPeriod,
  periodPoints,
  periodText,
  periodTotals,
  quarterOf,
  seasonResults,
  winnersText,
  yearOf,
} from './seasonParts'

const DAY = 24 * 60 * 60 * 1000
const text = (s: string) => s.replace(/ /g, ' ') // неразрывный пробел перед знаком валюты

// Миг по московскому времени: год, месяц (с единицы), день, час
const msk = (year: number, month: number, day: number, hour = 12) => Date.UTC(year, month - 1, day, hour - 3)

// Аня (A) — ведущая, Боря (B), Вера (V), Гена (G)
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
    { id: 'G', name: 'Гена' },
  ],
  savedAt: 0,
  syncedAt: 0,
}

const without = (id: string, mark: { left?: true; dropped?: true } = { left: true }): SavedRoom => ({
  ...room,
  members: room.members.map((m) => (m.id === id ? { ...m, ...mark } : m)),
})

// Точки графика — как отдаёт totalsSeries: накопленное за всё время
function series(...raw: { at: number; kind?: TotalsPoint['kind']; changes: Record<string, number> }[]): TotalsPoint[] {
  const nets: Record<string, number> = { A: 0, B: 0, V: 0, G: 0 }
  return raw.map((p, i) => {
    for (const [id, net] of Object.entries(p.changes)) nets[id] += net
    return { kind: 'offer', id: 'S' + i, condition: 'Спор ' + i, ...p, nets: { ...nets } }
  })
}

const amounts = (points: readonly TotalsPoint[]) => Object.fromEntries(periodTotals(points).map((t) => [t.memberId, t.total.amount]))

describe('границы сезонов — по московскому времени', () => {
  it('новый год: 20:59:59.999 UTC — ещё старый квартал и год, 21:00 — уже новый', () => {
    const last = Date.UTC(2026, 11, 31, 20, 59, 59, 999)
    const first = Date.UTC(2026, 11, 31, 21)
    expect(quarterOf(last).title).toBe('4-й квартал 2026')
    expect(yearOf(last).title).toBe('2026 год')
    expect(quarterOf(first).title).toBe('1-й квартал 2027')
    expect(yearOf(first).title).toBe('2027 год')
    expect(quarterOf(last).to).toBe(first)
    expect(quarterOf(first).from).toBe(first)
    expect(yearOf(last)).toMatchObject({ from: Date.UTC(2025, 11, 31, 21), to: first })
  })

  it('все четыре границы года', () => {
    const borders = [Date.UTC(2025, 11, 31, 21), Date.UTC(2026, 2, 31, 21), Date.UTC(2026, 5, 30, 21), Date.UTC(2026, 8, 30, 21), Date.UTC(2026, 11, 31, 21)]
    for (let q = 0; q < 4; q++) {
      const quarter = { from: borders[q], to: borders[q + 1], title: `${q + 1}-й квартал 2026` }
      expect(quarterOf(borders[q])).toEqual(quarter)
      expect(quarterOf(borders[q + 1] - 1)).toEqual(quarter)
    }
  })

  it('строка под выбором называет период и часовой пояс', () => {
    expect(periodText('quarter', msk(2026, 12, 23))).toBe('4-й квартал 2026: 1 октября — 31 декабря, по московскому времени')
    expect(periodText('quarter', msk(2026, 2, 1))).toBe('1-й квартал 2026: 1 января — 31 марта, по московскому времени')
    expect(periodText('year', msk(2026, 12, 23))).toBe('2026 год: 1 января — 31 декабря, по московскому времени')
  })
})

describe('итоги за период', () => {
  const NOW = msk(2026, 11, 15)
  const points = series(
    { at: msk(2025, 11, 10), changes: { A: 40000, V: -40000 } },
    { at: msk(2026, 8, 10), changes: { B: 120000, A: -120000 } },
    { at: msk(2026, 8, 20), kind: 'event', changes: { B: -20000, A: 10000, G: 10000 } },
    { at: msk(2026, 10, 2), changes: { A: -30000, B: 30000 } },
    { at: msk(2026, 10, 5), kind: 'lot', changes: { A: 90000, V: -90000 } },
    { at: msk(2026, 11, 1), kind: 'choice', changes: { A: 5000, V: -5000 } },
  )

  it('квартал — с нуля, основание — споры, где итог менялся; без споров — ноль', () => {
    const own = periodPoints(room, points, quarterOf(NOW))
    expect(own.map((p) => p.id)).toEqual(['S3', 'S4', 'S5'])
    expect(own.map((p) => p.nets)).toEqual([
      { A: -30000, B: 30000, V: 0, G: 0 },
      { A: 60000, B: 30000, V: -90000, G: 0 },
      { A: 65000, B: 30000, V: -95000, G: 0 },
    ])
    expect(periodTotals(own)).toEqual([
      { memberId: 'A', total: { amount: 65000, events: 0, offers: 1, lots: 1, choices: 1 } },
      { memberId: 'B', total: { amount: 30000, events: 0, offers: 1, lots: 0, choices: 0 } },
      { memberId: 'V', total: { amount: -95000, events: 0, offers: 0, lots: 1, choices: 1 } },
      { memberId: 'G', total: { amount: 0, events: 0, offers: 0, lots: 0, choices: 0 } },
    ])
  })

  it('год — без споров прошлого года', () => {
    expect(amounts(periodPoints(room, points, yearOf(NOW)))).toEqual({ A: -45000, B: 130000, V: -95000, G: 10000 })
  })

  it('сумма всех кварталов = «Всё время» у каждого участника', () => {
    const sum: Record<string, number> = { A: 0, B: 0, V: 0, G: 0 }
    const quarters = new Map(points.map((p) => [quarterOf(p.at).from, quarterOf(p.at)]))
    expect(quarters.size).toBe(3)
    for (const quarter of quarters.values()) for (const [id, amount] of Object.entries(amounts(periodPoints(room, points, quarter)))) sum[id] += amount
    expect(sum).toEqual(points.at(-1)?.nets)
  })

  it('период пустой — ни точек, ни итогов', () => {
    const own = periodPoints(room, points, quarterOf(msk(2026, 5, 1)))
    expect(own).toEqual([])
    expect(periodTotals(own)).toEqual([])
  })

  it('вышедший и «выбывший» — только в периоде, где у них были споры', () => {
    for (const mark of [{ left: true }, { dropped: true }] as const) {
      const gone = without('G', mark)
      expect(Object.keys(amounts(periodPoints(gone, points, quarterOf(NOW))))).toEqual(['A', 'B', 'V'])
      expect(amounts(periodPoints(gone, points, quarterOf(msk(2026, 8, 1))))).toEqual({ A: -110000, B: 100000, V: 0, G: 10000 })
    }
  })

  it('выбор при открытии: текущий квартал; споров в нём нет — всё время', () => {
    expect(defaultPeriod(points, NOW)).toBe('quarter')
    expect(defaultPeriod(points, msk(2027, 1, 1, 0))).toBe('all')
    expect(defaultPeriod(points, msk(2026, 5, 1))).toBe('all')
  })
})

describe('спор — в квартале, когда исход стал окончательным', () => {
  const outcome: OutcomeView = {
    status: 'approved',
    proposal: { id: 'P1', at: msk(2026, 12, 27), by: 'A', outcome: 'yes' },
    objectionUntil: msk(2026, 12, 28),
    objections: [],
    agreements: [],
    awaiting: [],
    decision: null,
    voters: [],
    votingUntil: null,
    votes: [],
    approved: { outcome: 'yes', at: msk(2026, 12, 28), how: 'unopposed', by: null },
    finalAt: msk(2026, 12, 28) + 7 * DAY,
    void: false,
    payouts: [
      { memberId: 'A', staked: 30000, payout: 40000, net: 10000 },
      { memberId: 'B', staked: 10000, payout: 0, net: -10000 },
    ],
  }
  const event = (o: OutcomeView): EventView => ({
    id: 'E1',
    at: msk(2026, 12, 1),
    authorId: 'A',
    condition: 'В субботу будет дождь',
    check: 'Смотрим в окно',
    outcomes: [
      { id: 'yes', title: 'Да' },
      { id: 'no', title: 'Нет' },
    ],
    closesAt: msk(2026, 12, 25),
    expectedAt: msk(2026, 12, 26),
    subjectId: null,
    subjectRule: false,
    status: 'closed',
    clarifications: [],
    bets: [
      { id: 'b1', memberId: 'A', outcome: 'yes', amount: 30000, at: msk(2026, 12, 2) },
      { id: 'b2', memberId: 'B', outcome: 'no', amount: 10000, at: msk(2026, 12, 2) },
    ],
    cancelled: null,
    refunds: [],
    outcome: o,
  })
  const quartersOf = (o: OutcomeView, now: number) => totalsSeries(room, [event(o)], [], now).map((p) => quarterOf(p.at).title)

  it('утверждён 28 декабря, неделя на апелляцию кончилась 4 января — первый квартал', () => {
    expect(quartersOf(outcome, msk(2026, 12, 31))).toEqual([])
    expect(quartersOf(outcome, msk(2027, 1, 5))).toEqual(['1-й квартал 2027'])
  })

  it('апелляция переехала границу — квартал решения суда', () => {
    expect(quartersOf({ ...outcome, finalAt: null }, msk(2027, 1, 5))).toEqual([])
    expect(quartersOf({ ...outcome, status: 'final', finalAt: msk(2027, 1, 6) }, msk(2027, 1, 7))).toEqual(['1-й квартал 2027'])
  })
})

describe('победители кварталов', () => {
  const NOW = msk(2026, 11, 15)
  const lines = (r: SavedRoom, points: readonly TotalsPoint[], now = NOW) =>
    seasonResults(r, points, now).map((s) => text(`${s.quarter.title} — ${winnersText(r, s.winners)}`))

  it('новые сверху; кварталы без споров и текущий — не в списке', () => {
    const points = series(
      { at: msk(2025, 11, 10), changes: { A: 40000, V: -40000 } },
      { at: msk(2026, 8, 10), changes: { B: 70000, A: -70000 } },
      { at: msk(2026, 8, 20), changes: { B: 50000, V: -50000 } },
      { at: msk(2026, 10, 2), changes: { G: 30000, B: -30000 } },
    )
    expect(lines(room, points)).toEqual(['3-й квартал 2026 — Боря, +1 200 ₽ по 2 пари', '4-й квартал 2025 — Аня, +400 ₽ по 1 пари'])
    // Квартал кончился — и он в списке
    expect(lines(room, points, msk(2027, 1, 1, 0))[0]).toBe('4-й квартал 2026 — Гена, +300 ₽ по 1 пари')
    expect(lines(room, points.slice(3))).toEqual([])
  })

  it('поровну — все, каждый со своим основанием', () => {
    const points = series(
      { at: msk(2026, 8, 1), changes: { B: 20000, V: -20000 } },
      { at: msk(2026, 8, 2), changes: { B: 20000, V: -20000 } },
      { at: msk(2026, 8, 3), kind: 'event', changes: { A: 40000, G: -40000 } },
    )
    expect(lines(room, points)).toEqual(['3-й квартал 2026 — Аня, +400 ₽ по 1 событию; Боря, +400 ₽ по 2 пари'])
  })

  it('никто не в плюсе — «все по нулям»', () => {
    const points = series({ at: msk(2026, 8, 1), changes: { B: 20000, V: -20000 } }, { at: msk(2026, 8, 2), changes: { B: -20000, V: 20000 } })
    expect(lines(room, points)).toEqual(['3-й квартал 2026 — все по нулям'])
  })

  it('победитель, который вышел, — под своим именем', () => {
    const points = series({ at: msk(2026, 8, 1), changes: { B: 20000, V: -20000 } })
    expect(lines(without('B'), points)).toEqual(['3-й квартал 2026 — Боря, +200 ₽ по 1 пари'])
  })

  it('комната на очки — в очках', () => {
    const points = series({ at: msk(2026, 8, 1), changes: { B: 200, V: -200 } })
    expect(lines({ ...room, currency: 'PTS' }, points)[0]).toMatch(/^3-й квартал 2026 — Боря, \+200 \S+ по 1 пари$/)
  })
})
