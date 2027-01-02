// «Новый спор» (Р-50, #172): одна кнопка «+ Спор» в комнате ведёт сюда; вид — переключателем «Пул · Пари ·
// Лот · Выбор» вверху формы, под ним — строка, что это за вид. Поля вида — его форма (NewEvent, NewOffer,
// NewLot, NewChoice): шапку ей отдаём готовой (head). Смена вида — другая форма: введённое в прежней
// не переносится, но ждёт черновиком (Р-69): у каждого вида свой, useDraft. «+ Спор» (адрес без вида) открывает
// вид, в котором набирали последним. «Очистить» у черновика — та же форма с нуля (round). Черновик оказался уже
// заведённым спором (ответ на отправку потерялся) — он стёрт, в шапке — ссылка на спор. «Закрыть» и Esc — в комнату
import { useState } from 'react'
import { getDisputeDraft } from '../settings'
import type { SavedRoom } from '../store/db'
import { DISPUTE_KINDS, disputeKindHref, newDisputeHref, type DisputeKind } from './disputeParts'
import { latestDraftKind } from './draftParts'
import { NewChoice } from './NewChoice'
import { NewEvent } from './NewEvent'
import { NewLot } from './NewLot'
import { NewOffer } from './NewOffer'

export function NewDispute({
  room,
  dispute,
  repeat,
  onUpdate,
}: {
  room: SavedRoom
  dispute: DisputeKind
  repeat?: string
  onUpdate: (room: SavedRoom) => void
}) {
  const [kind, setKind] = useState(() => (location.hash === newDisputeHref(room.id) ? latestDraftKind((k) => getDisputeDraft(room.id, k)) : null) ?? dispute)
  const [start] = useState(location.hash)
  const [round, setRound] = useState(0)
  const [delivered, setDelivered] = useState<string | null>(null)
  // Вид — и в адрес, без шага «назад»: после перезагрузки откроется он же. У «Повторить» — прежний адрес с номером
  const choose = (next: DisputeKind) => {
    setKind(next)
    setDelivered(null)
    history.replaceState(null, '', repeat && next === dispute ? start : disputeKindHref(room.id, next))
  }
  const reset = (href: string | null) => {
    setDelivered(href)
    setRound((n) => n + 1)
  }
  const head = (
    <>
      <DisputeHead roomId={room.id} kind={kind} onKind={choose} />
      {delivered && (
        <p className="draft-note" role="status">
          <span className="draft-note-text">Прошлая отправка дошла: этот спор уже в комнате, черновик стёрт.</span>
          <a className="button secondary" href={delivered}>
            Открыть спор
          </a>
        </p>
      )}
    </>
  )
  // «Повторить» (Р-58) — номер спора того вида, с которого открыли: другому виду он ни к чему
  const again = kind === dispute ? repeat : undefined
  const form = { room, repeat: again, head, onUpdate, onReset: reset }
  if (kind === 'offer') return <NewOffer key={round} {...form} />
  if (kind === 'lot') return <NewLot key={round} {...form} />
  if (kind === 'choice') return <NewChoice key={round} {...form} />
  return <NewEvent key={round} {...form} />
}

// Шапка формы: «Новый спор» и «Закрыть», переключатель видов (видимые кнопки, выбранная — aria-pressed),
// строка о виде
function DisputeHead({ roomId, kind, onKind }: { roomId: string; kind: DisputeKind; onKind: (kind: DisputeKind) => void }) {
  const about = DISPUTE_KINDS.find((k) => k.kind === kind)?.about ?? ''
  return (
    <div className="dispute-head">
      <div className="dispute-head-row">
        <h2>Новый спор</h2>
        <a className="dispute-close" href={'#/room/' + roomId}>
          Закрыть
        </a>
      </div>
      <div className="seg dispute-kinds" role="group" aria-label="Вид спора">
        {DISPUTE_KINDS.map((k) => (
          <button key={k.kind} className="seg-button" type="button" aria-pressed={k.kind === kind} onClick={() => onKind(k.kind)}>
            {k.label}
          </button>
        ))}
      </div>
      <p className="hint dispute-about">{about}</p>
    </div>
  )
}
