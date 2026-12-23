// «Новый спор» (Р-50, #172): одна кнопка «+ Спор» в комнате ведёт сюда; вид — переключателем «Пул · Пари ·
// Лот · Выбор» вверху формы, под ним — строка, что это за вид. Поля вида — его форма (NewEvent, NewOffer,
// NewLot, NewChoice): шапку ей отдаём готовой (head). Смена вида — другая форма с нуля: введённое в прежней
// не переносится. «Закрыть» и Esc — в комнату
import { useState } from 'react'
import type { SavedRoom } from '../store/db'
import { DISPUTE_KINDS, type DisputeKind } from './disputeParts'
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
  const [kind, setKind] = useState(dispute)
  const head = <DisputeHead roomId={room.id} kind={kind} onKind={setKind} />
  // «Повторить» (Р-58) — номер спора того вида, с которого открыли: другому виду он ни к чему
  const again = kind === dispute ? repeat : undefined
  if (kind === 'offer') return <NewOffer room={room} repeat={again} head={head} onUpdate={onUpdate} />
  if (kind === 'lot') return <NewLot room={room} repeat={again} head={head} onUpdate={onUpdate} />
  if (kind === 'choice') return <NewChoice room={room} repeat={again} head={head} onUpdate={onUpdate} />
  return <NewEvent room={room} repeat={again} head={head} onUpdate={onUpdate} />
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
