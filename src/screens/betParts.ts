// Экран события-пула (Р-50, #170): вкладка «Ставки» — фильтр «Все · по исходу · Мои» и порядок «новые /
// старые / больше / меньше»; цвет исхода (крупная вероятность, график, чипы, билет): «Да» и «Нет» — своими
// цветами, свои исходы — --series-N по месту в событии; быстрые суммы билета «+100 / +500 / +1 000».
// Чистые функции без DOM — с тестами (betParts.test.ts); деньги и вероятности считает pool.ts
import { currency, formatAmount, parseAmount, type CurrencyCode } from '../rules/currency'
import { formatOdds, poolOdds } from '../rules/pool'
import type { EventView } from '../rules/protocol'
import { money } from './eventParts'

type Bet = EventView['bets'][number]

// Фильтр ставок: все, мои или на исход (номер исхода)
export type BetFilter = 'all' | 'mine' | { outcome: string }
// Порядок: по времени — новые / старые сверху; по сумме — больше / меньше сверху
export type BetSort = 'new' | 'old' | 'big' | 'small'

export const BET_SORTS: readonly { key: BetSort; label: string }[] = [
  { key: 'new', label: 'Новые' },
  { key: 'old', label: 'Старые' },
  { key: 'big', label: 'Больше' },
  { key: 'small', label: 'Меньше' },
]

// Цвет исхода: «Да» / «Нет» — yes / no; свои исходы — series-1…7 по месту (как линии графика)
export type Tone = 'yes' | 'no' | `series-${number}`

const isTitle = (title: string, word: string) => title.trim().toLowerCase() === word

export function outcomeTone(title: string, index: number): Tone {
  if (isTitle(title, 'да')) return 'yes'
  if (isTitle(title, 'нет')) return 'no'
  return `series-${(index % 7) + 1}`
}

// Класс CSS цвета: tone-yes, tone-no или series-N — у каждого своя переменная --c (styles.css)
export function toneClass(tone: Tone): string {
  return tone === 'yes' || tone === 'no' ? 'tone-' + tone : tone
}

export function sameFilter(a: BetFilter, b: BetFilter): boolean {
  return typeof a === 'string' || typeof b === 'string' ? a === b : a.outcome === b.outcome
}

export function filterBets(bets: readonly Bet[], filter: BetFilter, me: string): Bet[] {
  if (filter === 'all') return [...bets]
  if (filter === 'mine') return bets.filter((b) => b.memberId === me)
  return bets.filter((b) => b.outcome === filter.outcome)
}

// Ставки приходят в порядке приёма сервером: место в списке — второй ключ времени (ставки в одну
// миллисекунду), у равных сумм — новее выше
export function sortBets(bets: readonly Bet[], sort: BetSort): Bet[] {
  const rows = bets.map((b, i) => ({ b, i }))
  const newer = (x: { b: Bet; i: number }, y: { b: Bet; i: number }) => y.b.at - x.b.at || y.i - x.i
  const order: Record<BetSort, (x: { b: Bet; i: number }, y: { b: Bet; i: number }) => number> = {
    new: newer,
    old: (x, y) => -newer(x, y),
    big: (x, y) => y.b.amount - x.b.amount || newer(x, y),
    small: (x, y) => x.b.amount - y.b.amount || newer(x, y),
  }
  return rows.sort(order[sort]).map((r) => r.b)
}

// Ставки вкладки: отфильтрованные и по порядку
export function betRows(event: EventView, me: string, filter: BetFilter, sort: BetSort): Bet[] {
  return sortBets(filterBets(event.bets, filter, me), sort)
}

// Чипы фильтра с числом ставок: «Все 4 · Да 2 · Нет 2 · Мои 1»; у исхода — его цвет
export type FilterChip = { filter: BetFilter; label: string; count: number; tone: Tone | null }

export function betFilterChips(event: EventView, me: string): FilterChip[] {
  return [
    { filter: 'all', label: 'Все', count: event.bets.length, tone: null },
    ...event.outcomes.map((o, i) => ({
      filter: { outcome: o.id },
      label: o.title,
      count: event.bets.filter((b) => b.outcome === o.id).length,
      tone: outcomeTone(o.title, i),
    })),
    { filter: 'mine', label: 'Мои', count: event.bets.filter((b) => b.memberId === me).length, tone: null },
  ]
}

// Строка основания под вероятностью: «Банк 750 ₽ · на „Да“ 300 ₽ — коэф 2,5 · на „Нет“ 450 ₽ — коэф 1,67»;
// на исход без ставок — «на „…“ ставок нет»; банк пуст — «Банк пока пуст»
export function basisLine(event: EventView, currency: string): string {
  const odds = poolOdds(
    event.outcomes.map((o) => o.id),
    event.bets,
  )
  if (odds.bank === 0) return 'Банк пока пуст'
  const sum = (n: number) => money(n, currency)
  const parts = event.outcomes.map((o, i) => {
    const x = odds.outcomes[i]
    return x.stake > 0 ? `на „${o.title}“ ${sum(x.stake)} — коэф ${formatOdds(x.odds)}` : `на „${o.title}“ ставок нет`
  })
  return [`Банк ${sum(odds.bank)}`, ...parts].join(' · ')
}

// Пусто под фильтром — словами
export function betsEmptyText(filter: BetFilter, total: number): string {
  if (total === 0) return 'Ставок пока нет.'
  if (filter === 'mine') return 'Вы ещё не ставили.'
  return 'На этот исход ставок нет.'
}

// Быстрые суммы билета — в целых единицах валюты: +100, +500, +1 000
export const QUICK_SUMS = [100, 500, 1000] as const

// Сумма в поле после «+N»: к введённому прибавить N целых единиц; поле пустое или с ошибкой — с нуля.
// Ответ — как вводят: «1 300», «1 300,5» (без знака валюты), parseAmount его понимает
export function addToAmount(text: string, add: number, code: CurrencyCode): string {
  const parsed = parseAmount(text, code)
  const now = parsed.ok ? parsed.units : 0
  const shown = formatAmount(now + add * 10 ** currency(code).digits, code)
  return shown.slice(0, shown.lastIndexOf(' '))
}
