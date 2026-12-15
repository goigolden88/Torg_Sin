// Фильтр и порядок ставок (#170, #171) — общие у пула, лота и выбора: чипы «Все · <исходы> · Мои» с числом
// у каждого (исход — его цветом) и «Сначала: Новые · Старые · Больше · Меньше». Считает betParts.ts
import { BET_SORTS, sameFilter, toneClass, type BetFilter, type BetSort, type FilterChip } from './betParts'

export function BetFilterBar({
  chips,
  filter,
  sort,
  label,
  onFilter,
  onSort,
}: {
  chips: readonly FilterChip[]
  filter: BetFilter
  sort: BetSort
  label: string // «Какие ставки показать» / «Какие вклады показать»
  onFilter: (filter: BetFilter) => void
  onSort: (sort: BetSort) => void
}) {
  return (
    <>
      <div className="feed-chips" role="group" aria-label={label}>
        {chips.map((c) => (
          <button
            key={typeof c.filter === 'string' ? c.filter : 'o-' + c.filter.outcome}
            className={'feed-chip bet-chip' + (c.tone ? ' ' + toneClass(c.tone) : '')}
            type="button"
            aria-pressed={sameFilter(c.filter, filter)}
            onClick={() => onFilter(c.filter)}
          >
            {c.label} <span className="feed-count">{c.count}</span>
          </button>
        ))}
      </div>
      <div className="feed-chips bet-sort" role="group" aria-label="Порядок">
        <span className="hint" aria-hidden="true">
          Сначала:
        </span>
        {BET_SORTS.map((s) => (
          <button key={s.key} className="feed-chip bet-chip" type="button" aria-pressed={sort === s.key} onClick={() => onSort(s.key)}>
            {s.label}
          </button>
        ))}
      </div>
    </>
  )
}
