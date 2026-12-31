// «Новое событие» по шаблону «Условие / Как проверяем / Срок» (Р-04): исходы «Да / Нет» или свои
// 2–6 (сервер добавит последним «Другое», Р-16), сроки — местное время телефона, на сервер — UTC,
// предмет спора — участник или никто; под сроками — сроки комнаты (темп, Р-35). Повтор той же формы — тот же номер запроса: двойное
// нажатие и «Завести» ещё раз после «нет связи» дают одно событие (Р-13). Ошибка — текст сервера,
// введённое остаётся. Шапка — «Новый спор» с переключателем видов (head, NewDispute, #172). repeat —
// «Повторить» прошедшее событие (Р-58): условия на месте, сроки сдвинуты (repeatEventForm)
import { useCallback, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { createEvent } from '../api'
import { fromLocalInput, toLocalInput } from '../rules/date'
import { checkEventInput, MAX_EVENT_TEXT, MAX_OUTCOME, MAX_OUTCOMES, MIN_OUTCOMES, NEED_TIMES, OTHER } from '../rules/event'
import { formKey, requestFor, type PendingRequest } from '../rules/request'
import { ulid } from '../rules/ulid'
import { savedEvents, type SavedRoom } from '../store/db'
import { useEscape } from './BackLink'
import { farOutcomeNote, REPEAT_NOTE, repeatEventForm } from './disputeParts'
import { eventHref, SMALL_ROOM, SMALL_ROOM_NOTE } from './eventParts'
import { roomTimesLine } from './paceParts'
import { serverTime, useRoom } from './useRoom'

type Mode = 'yes-no' | 'own'

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

// Подсказка сроков: приём — до завтра в это же время (до ровного часа), исход — ещё через сутки
function defaultTimes(now: number): { closes: string; expected: string } {
  const closes = Math.ceil((now + DAY) / HOUR) * HOUR
  return { closes: toLocalInput(closes), expected: toLocalInput(closes + DAY) }
}

export function NewEvent({
  room,
  repeat,
  head,
  onUpdate,
}: {
  room: SavedRoom
  repeat?: string
  head: ReactNode
  onUpdate: (room: SavedRoom) => void
}) {
  const { sync, clock, pace, refresh } = useRoom(room, onUpdate)
  // «Повторить» (Р-58): условия прошедшего события, сроки сдвинуты; события на устройстве нет — пустая форма
  const [again] = useState(() => {
    const source = repeat ? savedEvents(room).find((e) => e.id === repeat) : undefined
    return source ? repeatEventForm(room, source, serverTime(clock)) : null
  })
  const [condition, setCondition] = useState(again?.condition ?? '')
  const [check, setCheck] = useState(again?.check ?? '')
  const [mode, setMode] = useState<Mode>(again?.own ? 'own' : 'yes-no')
  const [own, setOwn] = useState<string[]>(again?.own ?? ['', ''])
  const [times] = useState(() => defaultTimes(Date.now()))
  const [closes, setCloses] = useState(again ? toLocalInput(again.closesAt) : times.closes)
  const [expected, setExpected] = useState(again ? toLocalInput(again.expectedAt) : times.expected)
  const [subject, setSubject] = useState(again?.subject ?? '') // пусто — никто
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // Синхронный замок: второе нажатие приходит раньше, чем React перерисует кнопку
  const sending = useRef(false)
  const pending = useRef<PendingRequest | null>(null)
  const back = '#/room/' + room.id
  const farNote = farOutcomeNote(fromLocalInput(expected), serverTime(clock))

  useEscape(
    useCallback(() => {
      if (!sending.current) location.hash = back
    }, [back]),
  )

  function setOutcome(i: number, value: string) {
    setOwn((list) => list.map((x, j) => (j === i ? value : x)))
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (sending.current) return
    const closesAt = fromLocalInput(closes)
    const expectedAt = fromLocalInput(expected)
    if (closesAt === null || expectedAt === null) return setError(NEED_TIMES)
    const outcomes = mode === 'own' ? own : undefined
    const checked = checkEventInput({ condition, check, outcomes, closesAt, expectedAt, subject: subject || null })
    if (!checked.ok) return setError(checked.error)
    const input = checked.value
    const titles = mode === 'own' ? own.map((t) => t.trim()) : []
    const form = formKey(room.id, input.condition, input.check, mode, ...titles, String(closesAt), String(expectedAt), subject)
    const request = requestFor(pending.current, form, ulid)
    pending.current = request

    sending.current = true
    setBusy(true)
    setError('')
    try {
      const res = await createEvent(room.server, room.id, room.key, {
        condition: input.condition,
        check: input.check,
        ...(mode === 'own' ? { outcomes: titles } : {}),
        closesAt,
        expectedAt,
        ...(subject ? { subject } : {}),
        requestId: request.requestId,
      })
      if (!res.ok) return setError(res.error)
      pending.current = null
      await refresh() // событие — в комнату на устройстве; не вышло — экран события спросит сам
      location.hash = eventHref(room.id, res.value.event.id)
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  return (
    <div className="card event-form">
      {head}
      {again && <p className="hint">{REPEAT_NOTE}</p>}
      {sync.state === 'fail' && <p className="error">{sync.text}</p>}
      {/* Поля — в двух обёртках-колонках: до 1280 px одна под другой, шире — рядом (styles.css);
          порядок в разметке и переход по Tab — прежние, сверху вниз */}
      <form className="form" onSubmit={submit}>
        <div className="form-col">
          <label className="field">
            <span>Условие</span>
            <textarea
              className="input textarea"
              value={condition}
              onChange={(e) => setCondition(e.target.value)}
              maxLength={MAX_EVENT_TEXT * 2}
              rows={2}
              placeholder="Например: в субботу на даче будет дождь"
            />
          </label>
          <label className="field">
            <span>Как проверяем</span>
            <textarea
              className="input textarea"
              value={check}
              onChange={(e) => setCheck(e.target.value)}
              maxLength={MAX_EVENT_TEXT * 2}
              rows={2}
              placeholder="Например: кто на даче — присылает фото"
            />
          </label>
        </div>

        <div className="form-col">
          <fieldset className="field">
            <legend>Исходы</legend>
            <div className="chips">
              <label className="chip">
                <input type="radio" name="mode" checked={mode === 'yes-no'} onChange={() => setMode('yes-no')} />
                <span>Да / Нет</span>
              </label>
              <label className="chip">
                <input type="radio" name="mode" checked={mode === 'own'} onChange={() => setMode('own')} />
                <span>Свои варианты</span>
              </label>
            </div>
            {mode === 'own' && (
              <div className="outcomes-edit">
                {own.map((value, i) => (
                  <div key={i} className="outcome-edit">
                    <label className="field">
                      <span>Вариант {i + 1}</span>
                      <input className="input" value={value} onChange={(e) => setOutcome(i, e.target.value)} maxLength={MAX_OUTCOME * 2} autoComplete="off" />
                    </label>
                    {own.length > MIN_OUTCOMES && (
                      <button
                        className="button secondary"
                        type="button"
                        aria-label={`Убрать вариант ${i + 1}`}
                        onClick={() => setOwn((list) => list.filter((_, j) => j !== i))}
                      >
                        Убрать
                      </button>
                    )}
                  </div>
                ))}
                {own.length < MAX_OUTCOMES && (
                  <div className="row">
                    <button className="button secondary" type="button" onClick={() => setOwn((list) => [...list, ''])}>
                      Добавить вариант
                    </button>
                  </div>
                )}
                <p className="hint">
                  Последним добавится «{OTHER}» — на случай, если не сбудется ни один вариант.
                </p>
              </div>
            )}
          </fieldset>

          <div className="times">
            <label className="field">
              <span>Приём ставок до</span>
              <input className="input" type="datetime-local" value={closes} onChange={(e) => setCloses(e.target.value)} />
            </label>
            <label className="field">
              <span>Исход ожидается к</span>
              <input className="input" type="datetime-local" value={expected} onChange={(e) => setExpected(e.target.value)} />
              {farNote && <span className="hint">{farNote}</span>}
            </label>
          </div>
          <p className="hint">Время — местное, на этом устройстве. Приём закрывается по часам сервера.</p>
          {pace && <p className="hint">{roomTimesLine(pace)}</p>}

          <fieldset className="field">
            <legend>Предмет спора</legend>
            <div className="chips">
              <label className="chip">
                <input type="radio" name="subject" checked={subject === ''} onChange={() => setSubject('')} />
                <span>Никто</span>
              </label>
              {room.members.map((m) => (
                <label key={m.id} className="chip">
                  <input type="radio" name="subject" checked={subject === m.id} onChange={() => setSubject(m.id)} />
                  <span className="chip-name">{m.id === room.memberId ? `${m.name} (вы)` : m.name}</span>
                </label>
              ))}
            </div>
            <span className="hint">Если спор о ком-то из участников («Боря подтянется 20 раз»): предмет спора может ставить, но не объявляет исход.</span>
          </fieldset>
          {room.members.length < SMALL_ROOM && <p className="hint">{SMALL_ROOM_NOTE}</p>}
        </div>

        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="row">
          <button className="button" type="submit" disabled={busy}>
            {busy ? 'Завожу…' : 'Завести событие'}
          </button>
          <a className="button secondary" href={back}>
            Отмена
          </a>
        </div>
      </form>
    </div>
  )
}
