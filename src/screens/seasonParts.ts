// Сезоны «Истории» (Р-59, Р-62): итоги за текущий квартал, год или всё время, победители законченных кварталов и
// лет, новость для «Позвать в чат» с местами.
// Считается на сайте из точек графика итогов (totalsSeries): спор относится к кварталу, где стал
// окончательным (at точки). Границы — по московскому времени, одинаково у всех участников: в Москве
// перевода часов нет, поэтому — сдвигом UTC+3, а не часовым поясом телефона. Сезон — только вид на те же
// споры: «Расчёт», долги и список прошедшего он не меняет.
// Чистые функции без DOM — с тестами (seasonParts.test.ts)
import type { ChatNews } from '../rules/chat'
import type { SettleSumView } from '../rules/protocol'
import type { SavedRoom } from '../store/db'
import { nameOf } from './eventParts'
import type { TotalsPoint } from './historyParts'
import { inPlayMember } from './memberParts'
import { basisText, byTotal, signedSum } from './settleParts'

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

// Вместо списка мест, когда точек в текущем квартале или году нет. past — прошедшее комнаты (historyItems): что-то
// кончилось, но итогов не изменило (на обещание, «без игры», отменённое) — так и сказано (Р-62)
export function emptyText(kind: Exclude<PeriodKind, 'all'>, past: readonly { at: number }[], now: number): string {
  const period = kind === 'quarter' ? quarterOf(now) : yearOf(now)
  const where = kind === 'quarter' ? 'В этом квартале' : 'В этом году'
  return past.some((x) => x.at >= period.from && x.at < period.to) ? `${where} итоги пока не менялись` : `${where} окончательных споров пока нет`
}

function inside(points: readonly TotalsPoint[], period: Period): TotalsPoint[] {
  return points.filter((p) => p.at >= period.from && p.at < period.to)
}

// Выбор при открытии «Истории»: текущий квартал; окончательных споров в нём ещё нет — всё время
export function defaultPeriod(points: readonly TotalsPoint[], now: number): PeriodKind {
  return inside(points, quarterOf(now)).length > 0 ? 'quarter' : 'all'
}

// Что показать и что запомнить выбором: выбор человека — всегда он; иначе — выбор при открытии, и запоминается он только
// по ответу сервера (fresh). Без связи — по старой копии и часам телефона: показан, но не закреплён, связь
// вернулась — посчитан заново
export function openingPeriod(chosen: PeriodKind | null, points: readonly TotalsPoint[], now: number, fresh: boolean): { kind: PeriodKind; keep: PeriodKind | null } {
  const kind = chosen ?? defaultPeriod(points, now)
  return { kind, keep: chosen ?? (fresh ? kind : null) }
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

// Победители периода: наибольший итог больше нуля; поровну — все, по порядку входа; никто не в плюсе или
// споров нет — пусто
function winnersOf(room: SavedRoom, points: readonly TotalsPoint[], period: Period): MemberTotal[] {
  const totals = periodTotals(periodPoints(room, points, period))
  const best = Math.max(0, ...totals.map((t) => t.total.amount))
  return best > 0 ? totals.filter((t) => t.total.amount === best) : []
}

// Законченный квартал или год (Р-62) и его победители
export type SeasonResult = { kind: 'quarter' | 'year'; period: Period; winners: MemberTotal[] }

// Победители законченных кварталов и лет, новые сверху, год — над своими кварталами (и когда в четвёртом споров
// не было); периоды без споров пропущены, текущих (они ещё идут) нет
export function seasonResults(room: SavedRoom, points: readonly TotalsPoint[], now: number): SeasonResult[] {
  const seasons = new Map<string, Omit<SeasonResult, 'winners'>>()
  for (const p of points) {
    const both = [
      { kind: 'quarter', period: quarterOf(p.at) },
      { kind: 'year', period: yearOf(p.at) },
    ] as const
    for (const s of both) if (s.period.to <= now) seasons.set(s.period.title, s)
  }
  return [...seasons.values()]
    .sort((a, b) => b.period.to - a.period.to || a.period.from - b.period.from)
    .map((s) => ({ ...s, winners: winnersOf(room, points, s.period) }))
}

// Подпись строки «Победители…»: «кварталов со спорами — 2, лет — 1»; законченных лет нет — только кварталы
export function seasonsCount(results: readonly SeasonResult[]): string {
  const years = results.filter((r) => r.kind === 'year').length
  return `кварталов со спорами — ${results.length - years}` + (years > 0 ? `, лет — ${years}` : '')
}

// Места для сообщения в чат: по убыванию итога, только те, чей итог в точках периода менялся
function placesOf(room: SavedRoom, members: readonly MemberTotal[], points: readonly TotalsPoint[]): { name: string; amount: number }[] {
  const changed = new Set(points.flatMap((p) => Object.keys(p.changes)))
  return byTotal(members.filter((m) => changed.has(m.memberId))).map((m) => ({ name: nameOf(room, m.memberId), amount: m.total.amount }))
}

// «Позвать в чат» под «Итогами» (Р-62) — за выбранное: квартал и год текущие, поэтому «пока так». points и
// members — точки и «Итоги» на экране; споров в периоде нет — звать не с чем, null
export function chosenNews(room: SavedRoom, period: Period | null, points: readonly TotalsPoint[], members: readonly MemberTotal[]): ChatNews | null {
  if (points.length === 0) return null
  return { kind: 'season', room: room.name, period: period?.title ?? null, going: period !== null, totals: placesOf(room, members, points), best: [] }
}

// «Позвать в чат» под победителями (Р-62) — за последний законченный квартал; с ним кончился и год — за год, а
// четвёртый квартал — его лучшими. points — за всё время; споров в периоде не было — null
export function finishedNews(room: SavedRoom, points: readonly TotalsPoint[], now: number): ChatNews | null {
  const quarter = quarterOf(quarterOf(now).from - 1)
  const year = yearOf(quarter.from)
  const withYear = year.to === quarter.to
  const period = withYear ? year : quarter
  const own = periodPoints(room, points, period)
  if (own.length === 0) return null
  const best = withYear ? winnersOf(room, points, quarter).map((w) => nameOf(room, w.memberId)) : []
  return { kind: 'season', room: room.name, period: period.title, going: false, totals: placesOf(room, periodTotals(own), own), best }
}

// Победители словами: «Боря, +1 200 ₽ по 4 пари»; поровну — «Аня, +400 ₽ по 1 пари; Боря, +400 ₽ по 2 пари»;
// никто не в плюсе — «все по нулям»
export function winnersText(room: SavedRoom, winners: readonly MemberTotal[]): string {
  if (winners.length === 0) return 'все по нулям'
  return winners.map((w) => `${nameOf(room, w.memberId)}, ${signedSum(w.total.amount, room.currency)} ${basisText(w.total)}`).join('; ')
}
