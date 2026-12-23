// Сезоны «Истории» (Р-59): итоги за текущий квартал, год или всё время и победители законченных кварталов.
// Считается на сайте из точек графика итогов (totalsSeries): спор относится к кварталу, где стал
// окончательным (at точки). Границы — по московскому времени, одинаково у всех участников: в Москве
// перевода часов нет, поэтому — сдвигом UTC+3, а не часовым поясом телефона. Сезон — только вид на те же
// споры: «Расчёт», долги и список прошедшего он не меняет.
// Чистые функции без DOM — с тестами (seasonParts.test.ts)
import type { SettleSumView } from '../rules/protocol'
import type { SavedRoom } from '../store/db'
import { nameOf } from './eventParts'
import type { TotalsPoint } from './historyParts'
import { inPlayMember } from './memberParts'
import { basisText, signedSum } from './settleParts'

const MOSCOW = 3 * 60 * 60 * 1000 // UTC+3

export type PeriodKind = 'quarter' | 'year' | 'all'

// Выбор над «Итогами» — по порядку кнопок
export const PERIOD_KINDS: readonly { kind: PeriodKind; label: string }[] = [
  { kind: 'quarter', label: 'Квартал' },
  { kind: 'year', label: 'Год' },
  { kind: 'all', label: 'Всё время' },
]

// Отрезок времени: from — включительно, to — уже следующий; title — «4-й квартал 2026», «2026 год»
export type Period = { from: number; to: number; title: string }

// Первый и последний день квартала
const QUARTER_DAYS = ['1 января — 31 марта', '1 апреля — 30 июня', '1 июля — 30 сентября', '1 октября — 31 декабря']

// Год и квартал (0…3) по Москве
function moscowQuarter(at: number): { year: number; quarter: number } {
  const d = new Date(at + MOSCOW)
  return { year: d.getUTCFullYear(), quarter: Math.floor(d.getUTCMonth() / 3) }
}

// Начало месяца по Москве; месяц 12 — январь следующего года
function monthStart(year: number, month: number): number {
  return Date.UTC(year, month, 1) - MOSCOW
}

// Квартал, в котором миг at
export function quarterOf(at: number): Period {
  const { year, quarter } = moscowQuarter(at)
  return { from: monthStart(year, quarter * 3), to: monthStart(year, quarter * 3 + 3), title: `${quarter + 1}-й квартал ${year}` }
}

// Год, в котором миг at
export function yearOf(at: number): Period {
  const { year } = moscowQuarter(at)
  return { from: monthStart(year, 0), to: monthStart(year, 12), title: `${year} год` }
}

// Что показано — строка под выбором: «4-й квартал 2026: 1 октября — 31 декабря, по московскому времени»
export function periodText(kind: PeriodKind, now: number): string {
  if (kind === 'all') return 'Всё время: с первого окончательного спора'
  if (kind === 'year') return `${yearOf(now).title}: 1 января — 31 декабря, по московскому времени`
  return `${quarterOf(now).title}: ${QUARTER_DAYS[moscowQuarter(now).quarter]}, по московскому времени`
}

// Вместо списка мест, когда споров в текущем квартале или году нет
export const NO_SEASON: Record<Exclude<PeriodKind, 'all'>, string> = {
  quarter: 'В этом квартале окончательных споров пока нет',
  year: 'В этом году окончательных споров пока нет',
}

function inside(points: readonly TotalsPoint[], period: Period): TotalsPoint[] {
  return points.filter((p) => p.at >= period.from && p.at < period.to)
}

// Выбор при открытии «Истории»: текущий квартал; окончательных споров в нём ещё нет — всё время
export function defaultPeriod(points: readonly TotalsPoint[], now: number): PeriodKind {
  return inside(points, quarterOf(now)).length > 0 ? 'quarter' : 'all'
}

// Точки графика за период, накопленные итоги — с нуля. Участники — кто в игре и те из вышедших и «выбывших»,
// чей итог в периоде менялся; по порядку входа
export function periodPoints(room: SavedRoom, points: readonly TotalsPoint[], period: Period): TotalsPoint[] {
  const own = inside(points, period)
  const changed = new Set(own.flatMap((p) => Object.keys(p.changes)))
  const members = room.members.filter((m) => inPlayMember(m) || changed.has(m.id)).map((m) => m.id)
  for (const id of changed) if (!members.includes(id)) members.push(id)
  const nets: Record<string, number> = Object.fromEntries(members.map((id) => [id, 0]))
  return own.map((p) => {
    for (const [id, net] of Object.entries(p.changes)) nets[id] += net
    return { ...p, nets: { ...nets } }
  })
}

// Итог участника с основанием — как в своде расчёта (total)
export type MemberTotal = { memberId: string; total: SettleSumView }

const COUNTED = { event: 'events', offer: 'offers', lot: 'lots', choice: 'choices' } as const

// «Итоги» периода из его точек (periodPoints): сумма — накопленное в последней точке, основание — точки, где
// итог участника менялся (так же считает свод). Точек нет — пусто
export function periodTotals(points: readonly TotalsPoint[]): MemberTotal[] {
  const last = points[points.length - 1]
  if (!last) return []
  return Object.entries(last.nets).map(([memberId, amount]) => {
    const total = { amount, events: 0, offers: 0, lots: 0, choices: 0 }
    for (const p of points) if (memberId in p.changes) total[COUNTED[p.kind]]++
    return { memberId, total }
  })
}

// Законченный квартал и его победители: наибольший итог больше нуля; поровну — все, по порядку входа; никто
// не в плюсе — пусто
export type SeasonResult = { quarter: Period; winners: MemberTotal[] }

// Победители законченных кварталов, новые сверху; кварталы без споров пропущены, текущего (он ещё идёт) нет
export function seasonResults(room: SavedRoom, points: readonly TotalsPoint[], now: number): SeasonResult[] {
  const current = quarterOf(now).from
  const quarters = new Map<number, Period>()
  for (const p of points) {
    const quarter = quarterOf(p.at)
    if (quarter.from < current) quarters.set(quarter.from, quarter)
  }
  return [...quarters.values()]
    .sort((a, b) => b.from - a.from)
    .map((quarter) => {
      const totals = periodTotals(periodPoints(room, points, quarter))
      const best = Math.max(...totals.map((t) => t.total.amount))
      return { quarter, winners: best > 0 ? totals.filter((t) => t.total.amount === best) : [] }
    })
}

// Победители словами: «Боря, +1 200 ₽ по 4 пари»; поровну — «Аня, +400 ₽ по 1 пари; Боря, +400 ₽ по 2 пари»;
// никто не в плюсе — «все по нулям»
export function winnersText(room: SavedRoom, winners: readonly MemberTotal[]): string {
  if (winners.length === 0) return 'все по нулям'
  return winners.map((w) => `${nameOf(room, w.memberId)}, ${signedSum(w.total.amount, room.currency)} ${basisText(w.total)}`).join('; ')
}
