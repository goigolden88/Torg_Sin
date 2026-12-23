// Участники по итогу (#174, #195; макет Р-50 — «Участники» экрана «Расчёт»): место, имя (свой — пометкой «вы»),
// итог с основанием («+300 ₽ по 2 пари», Р-10); по убыванию итога, равные — по порядку входа (byTotal). Один
// список на «Расчёт» («Участники по итогу», «Таблица очков») и «Историю» («Итоги» — за всё время из свода, за
// квартал и год — из точек графика, Р-59)
import type { SettleSumView } from '../rules/protocol'
import type { SavedRoom } from '../store/db'
import { nameOf } from './eventParts'
import { byTotal, signedPart } from './settleParts'

export function Leaders({ room, members }: { room: SavedRoom; members: readonly { memberId: string; total: SettleSumView }[] }) {
  return (
    <ol className="lead">
      {byTotal(members).map((m, i) => {
        const n = signedPart(m.total, room.currency)
        return (
          <li key={m.memberId} className={'lead-row' + (m.memberId === room.memberId ? ' mine' : '')}>
            <span className="lead-rank hint">{i + 1}</span>
            <span className="lead-name">
              {nameOf(room, m.memberId)}
              {m.memberId === room.memberId && <span className="pill">вы</span>}
            </span>
            <span className="lead-total">
              <strong className={n.tone}>{n.sum}</strong>
              {n.basis && <span className="hint"> {n.basis}</span>}
            </span>
          </li>
        )
      })}
    </ol>
  )
}
