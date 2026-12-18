// График итогов на экране «История» (Р-57): как менялся итог каждого участника от спора к спору. По
// горизонтали — миг, когда спор стал окончательным (от чуть раньше первого до последнего), по вертикали —
// накопленный итог в валюте комнаты, ось нуля видна. Линия на участника: своя — цветом акцента и толще,
// подписанные — --series-N, при участниках больше 6 — подписаны три первых, три последних и своя, остальные —
// серые тонкие без подписи (totalsLines). Подпись в конце линии — имя и итог; не наезжают — сдвиг по высоте
// (spreadLabels: высоты подписей и рисунка меряются в браузере). Точки — totalsSeries (historyParts, с
// тестами), здесь не считаем. Подсказка — под графиком: по нажатию на телефоне, по наведению на компьютере,
// стрелками с клавиатуры; выбирается ближайший по времени спор: дата, спор (условие обрезано), изменения
// итогов в нём. Рисунок — свой SVG (Р-12, как ChanceChart): в рамке 0…100 растягивается по ширине
// контейнера, толщина линий и точек — в пикселях экрана (vector-effect), подписи — обычным текстом рядом
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { formatDate, formatDateTime } from '../rules/date'
import type { SavedRoom } from '../store/db'
import { nameOf } from './eventParts'
import { KIND_LABEL, shortCondition, spreadLabels, totalsLines, type TotalsLine, type TotalsPoint } from './historyParts'
import { signedSum } from './settleParts'

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
const LABEL_GAP = 4 // зазор между подписями, px

export function TotalsChart({ room, points }: { room: SavedRoom; points: readonly TotalsPoint[] }) {
  const [picked, setPicked] = useState<number | null>(null)
  // Раскладка подписей после замера: верх и высота каждой, px
  const [layout, setLayout] = useState<{ tops: number[]; heights: number[] }>({ tops: [], heights: [] })
  const plotRef = useRef<HTMLDivElement>(null)
  const endsRef = useRef<HTMLDivElement>(null)

  const first = points[0]
  const last = points[points.length - 1]
  const me = room.memberId
  const lines = totalsLines(last.nets, me)
  const named = lines.filter((l) => l.role !== 'rest')

  // Ось времени: начало — на средний шаг между спорами раньше первого (там все на нуле), конец — последний
  const step = Math.max((last.at - first.at) / Math.max(points.length - 1, 1), MINUTE)
  const start = first.at - step
  const span = last.at - start
  const x = (at: number) => ((at - start) / span) * 100
  // Высота: от наименьшего итога до наибольшего, ноль — всегда внутри, с запасом сверху и снизу
  const values = [0, ...points.flatMap((p) => Object.values(p.nets))]
  const min = Math.min(...values)
  const max = Math.max(...values)
  const pad = (max - min) * 0.08 || 1
  const top = max + pad
  const bottom = min - pad
  const y = (v: number) => ((top - v) / (top - bottom)) * 100

  // Подписи в конце линий: меряем высоту рисунка и подписей, раскладываем без наезда; ширина окна
  // поменялась — заново
  const key = named.map((l) => `${l.memberId}:${l.total}`).join(',') + `|${min}|${max}`
  useLayoutEffect(() => {
    const plot = plotRef.current
    const ends = endsRef.current
    if (!plot || !ends) return
    const place = () => {
      const height = plot.clientHeight
      const labels = [...ends.children] as HTMLElement[]
      const heights = labels.map((el) => el.offsetHeight)
      const centers = named.map((l) => (y(l.total) / 100) * height)
      // Вниз не округляем: подпись не ниже низа рисунка, иначе столбец подписей растянул бы рисунок
      const tops = spreadLabels(centers, heights, height, LABEL_GAP).map((t) => Math.floor(t))
      const same = (a: number[], b: number[]) => a.length === b.length && a.every((t, i) => t === b[i])
      setLayout((prev) => (same(prev.tops, tops) && same(prev.heights, heights) ? prev : { tops, heights }))
    }
    place()
    const watch = new ResizeObserver(place)
    watch.observe(plot)
    watch.observe(ends)
    return () => watch.disconnect()
  }, [key]) // named и y зависят только от key

  // Сколько нужно по высоте всем подписям подряд: не помещаются в рисунок — рисунок выше. От мест подписей
  // не зависит — рисунок и подписи не раскачивают друг друга
  const needed = layout.heights.length ? layout.heights.reduce((s, h) => s + h, 0) + LABEL_GAP * (layout.heights.length - 1) : 0

  const selected = picked !== null && picked < points.length ? picked : null
  const point = selected !== null ? points[selected] : null

  // Ближайший по времени спор к точке касания
  function nearest(e: { currentTarget: HTMLDivElement; clientX: number }): number {
    const box = e.currentTarget.getBoundingClientRect()
    const at = start + ((e.clientX - box.left) / Math.max(box.width, 1)) * span
    let best = 0
    points.forEach((p, i) => {
      if (Math.abs(p.at - at) < Math.abs(points[best].at - at)) best = i
    })
    return best
  }

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!dir) return
    e.preventDefault()
    const from = selected ?? (dir > 0 ? -1 : points.length)
    setPicked(Math.min(points.length - 1, Math.max(0, from + dir)))
  }

  // Цвет линии: своя — акцент, подписанные — по порядку --series-2…7 (--series-1 синий, как акцент; чужих
  // подписанных не больше шести), остальные — серые
  const tone = new Map<string, string>()
  let n = 0
  for (const l of lines) tone.set(l.memberId, l.role === 'mine' ? 'totals-mine' : l.role === 'rest' ? 'totals-rest' : `series-${(n++ % 6) + 2}`)
  const who = (id: string) => nameOf(room, id) + (id === me ? ' (вы)' : '')
  // Ломаная участника: от нуля в начале оси через каждый спор
  const path = (id: string) => [`0,${y(0)}`, ...points.map((p) => `${x(p.at)},${y(p.nets[id] ?? 0)}`)].join(' ')
  // Рисуем снизу вверх: серые, подписанные, своя — поверх всех
  const order: TotalsLine['role'][] = ['rest', 'named', 'mine']
  const drawn = order.flatMap((role) => lines.filter((l) => l.role === role))
  // Подписи осей высоты: наибольший и наименьший итог и ноль; близкие к нулю (ближе 12 %) — без подписи
  const ticks = [max, 0, min].filter((v, i) => i === 1 || (v !== 0 && Math.abs(y(v) - y(0)) >= 12))
  const money = (v: number) => signedSum(v, room.currency)
  // Подпись оси времени: споры в пределах пары суток — с часами и минутами, дольше — дата
  const axisTime = (ms: number) => (span < 2 * DAY ? formatDateTime(ms) : formatDate(ms))
  const widest = ticks.map(money).reduce((a, b) => (b.length > a.length ? b : a), '')

  return (
    <section aria-label="График итогов" className="chart totals-chart">
      <div className="chart-frame totals-frame" style={needed > 0 ? { gridTemplateRows: `max(var(--totals-h), ${needed}px) auto` } : undefined}>
        <div className="chart-y totals-y" aria-hidden="true">
          {ticks.map((v) => (
            <span key={v} style={{ top: `${y(v)}%` }}>
              {money(v)}
            </span>
          ))}
          <div className="totals-y-size">{widest}</div>
        </div>
        <div
          ref={plotRef}
          className="chart-plot"
          tabIndex={0}
          role="group"
          aria-label="График итогов: нажмите на точку — какой спор и как изменил итоги; стрелки — от спора к спору"
          onClick={(e) => setPicked(nearest(e))}
          onPointerMove={(e: PointerEvent<HTMLDivElement>) => {
            if (e.pointerType === 'mouse') setPicked(nearest(e))
          }}
          onKeyDown={onKey}
        >
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <line className="chart-grid" x1="0" x2="100" y1={y(max)} y2={y(max)} vectorEffect="non-scaling-stroke" />
            <line className="chart-grid" x1="0" x2="100" y1={y(min)} y2={y(min)} vectorEffect="non-scaling-stroke" />
            <line className="chart-base" x1="0" x2="100" y1={y(0)} y2={y(0)} vectorEffect="non-scaling-stroke" />
            {point && <line className="chart-guide" x1={x(point.at)} x2={x(point.at)} y1="0" y2="100" vectorEffect="non-scaling-stroke" />}
            {drawn.map((l) => {
              // Точка — отрезок нулевой длины с круглым концом: круглая при любом растяжении рамки
              const dots = points.map((p) => `M${x(p.at)} ${y(p.nets[l.memberId] ?? 0)}h0.001`).join('')
              return (
                <g key={l.memberId} className={`totals-line-${l.role} ${tone.get(l.memberId)}`}>
                  <polyline className="chart-line" points={path(l.memberId)} vectorEffect="non-scaling-stroke" />
                  {l.role !== 'rest' && <path className="chart-dots" d={dots} vectorEffect="non-scaling-stroke" />}
                  {point && l.role !== 'rest' && (
                    <path className="chart-dot-on" d={`M${x(point.at)} ${y(point.nets[l.memberId] ?? 0)}h0.001`} vectorEffect="non-scaling-stroke" />
                  )}
                </g>
              )
            })}
          </svg>
        </div>
        <div ref={endsRef} className="totals-ends">
          {named.map((l, i) => (
            <p key={l.memberId} className={`totals-end ${tone.get(l.memberId)}`} style={{ marginTop: gapBefore(i) }}>
              <span className="totals-end-name">{who(l.memberId)}</span>
              <strong className={l.total > 0 ? 'win' : l.total < 0 ? 'loss' : undefined}>{money(l.total)}</strong>
            </p>
          ))}
        </div>
        <div className="chart-x" aria-hidden="true">
          <span>{axisTime(start)}</span>
          <span>{axisTime(last.at)}</span>
        </div>
      </div>

      <div className="chart-tip" aria-live="polite">
        {point ? (
          <>
            <p className="chart-tip-head" title={point.condition}>
              {formatDate(point.at)} · {KIND_LABEL[point.kind]}: {shortCondition(point.condition)}
            </p>
            <p className="hint">Итоги в этом споре:</p>
            <ul className="chart-tip-list">
              {Object.entries(point.changes)
                .sort((a, b) => b[1] - a[1])
                .map(([id, change]) => (
                  <li key={id} className={`chart-key ${tone.get(id) ?? 'totals-rest'}`}>
                    <span className="chart-swatch" aria-hidden="true" />
                    <span className="chart-key-title">{who(id)}</span>
                    <span className={`chart-key-chance ${change > 0 ? 'win' : 'loss'}`}>{money(change)}</span>
                  </li>
                ))}
            </ul>
          </>
        ) : (
          <p className="hint">Нажмите на точку графика — какой спор и как изменил итоги участников.</p>
        )}
      </div>
    </section>
  )

  // Отступ подписи i сверху — от низа предыдущей (подписи идут в потоке сверху вниз, по убыванию итога, —
  // в том же порядке, что их линии по высоте); до замера — без отступа
  function gapBefore(i: number): number | undefined {
    const { tops, heights } = layout
    if (tops.length !== named.length) return undefined
    return Math.max(0, tops[i] - (i === 0 ? 0 : tops[i - 1] + heights[i - 1]))
  }
}
