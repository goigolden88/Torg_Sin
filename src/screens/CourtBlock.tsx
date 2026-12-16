// Апелляция и суд в блоке «Исход» события и пари (этап 4, Р-05, Р-24, Р-25). Кто что может — правила
// appeal.ts на часах сервера (checkAppeal, checkJoin, checkCourtVote, checkReplace) по делу суда из
// ответа (courtCaseOf), без своих проверок; места, сроки и решение — courtState и courtVerdict, так что
// срок места и решение идут между опросами. Голоса видны всем сразу (Р-11). Каждое действие — окном
// подтверждения экрана (onAsk: номер запроса по спору, действию и выбору — Р-13). Esc закрывает форму
// причины здесь, не уводя с экрана. Лот (Р-38) — только суд по «Не получил»: апелляции нет, голоса —
// «передано» / «не передано» (changes), большинства нет — не передано.
// Вид (#173, Р-50; макет — экран «Суд»): апелляция — кто оспорил что и причина цитатой; суд — «Суд · 3
// места» и «голосов N из M», места карточками (вы — сроком, остальные — «проголосовал(а)» / «ещё нет»,
// голос — строкой под карточкой: голоса видны всем, Р-11; замена — пометкой), жребий свёрнут — зерно и
// «проверить»; ваш голос — «Как было на самом деле?» кнопками по исходу («Было „Да“» / «Было „Нет“»,
// pick) в порядке исходов спора, «оставить» — на месте своего исхода (courtVoteOrder, #194);
// «отменить — вернуть ставки» — вторичной кнопкой ниже: правила суда её разрешают
import { useState, type FormEvent, type KeyboardEvent } from 'react'
import { fileAppeal, joinAppeal, judgeCourt, replaceJuror, type CourtKind, type Result } from '../api'
import {
  appealBlock,
  appealReason,
  checkAppeal,
  checkCourtVote,
  checkJoin,
  checkReplace,
  COURT_SIZE,
  courtCandidates,
  courtState,
  courtVerdict,
  NO_JUDGES,
  replaceReason,
  type CourtCase,
  type CourtTarget,
} from '../rules/appeal'
import { formatCountdown, formatDateTime } from '../rules/date'
import { MAX_EVENT_TEXT } from '../rules/event'
import type { CourtSeat, CourtVerdict } from '../rules/protocol'
import { formKey } from '../rules/request'
import type { SavedRoom } from '../store/db'
import { ChatButton } from './ChatButton'
import { courtRoomOf, courtVoteOrder } from './courtParts'
import { Fold } from './Fold'
import { nameOf } from './eventParts'
import { mayCallChat } from './memberParts'
import { capital, spanText, viewTimes } from './paceParts'

// Окно подтверждения: вопрос, основание строками, кнопка и запрос с номером
export type CourtAsk = {
  question: string
  body: string[]
  button: string
  busyLabel: string
  form: string
  run: (requestId: string) => Promise<Result<{ v: number }>>
}

type Form = { kind: 'appeal' } | { kind: 'replace'; member: string } | null

export function CourtBlock({
  room,
  kind,
  target,
  title,
  dispute,
  c,
  now,
  online,
  changes,
  label,
  pick = (v) => cap(label(v)),
  kept,
  why,
  onAsk,
}: {
  room: SavedRoom
  kind: CourtKind
  target: string // номер события, пари или лота
  title: string // условие события и пари, название лота — для «Позвать в чат»
  dispute: CourtTarget // спор для правил (eventState / offerState / lotState; у лота апелляции нет — только суд)
  c: CourtCase | null // дело суда из ответа (courtCaseOf)
  now: number
  online: boolean
  changes: CourtVerdict[] // все «изменить на …» спора: исходы события / стороны пари — правила отберут
  label: (v: CourtVerdict) => string // «оставить „Да“», «изменить на „Нет“», «отменить — вернуть ставки»
  // Кнопка голоса — что было на самом деле: «Было „Да“», «Было „сбудется“»; нет — label с большой буквы
  pick?: (v: CourtVerdict) => string
  // Что утверждено до апелляции — для «Утверждён „Да“ — Вера оспорил(а)»; нет — «Исход»
  kept?: string
  // Почему суд без апелляции, если не как обычно: у пари без гаранта (Р-36) — «Стороны разошлись»,
  // «Вера промолчал(а) 3 дня»; нет — «3 дня без общего гаранта» у пари, «Исход ждал суда» у события
  why?: string
  onAsk: (ask: CourtAsk) => void
}) {
  const [form, setForm] = useState<Form>(null)
  const me = room.memberId
  const courtRoom = courtRoomOf(room)
  const what = kind === 'event' ? 'событие' : kind === 'lot' ? 'лот' : 'пари'
  const who = (id: string) => nameOf(room, id) + (id === me ? ' (вы)' : '')
  const send = { server: room.server, roomId: room.id, key: room.key }
  // Сроки спора (Р-35), закреплённые при создании; у спора до темпа — обычные
  const times = viewTimes(dispute.kind === 'event' ? dispute.event : dispute.kind === 'lot' ? dispute.lot : dispute.offer)
  const seatSpan = spanText(times.court) // на голос у места — срок суда

  const mayAppeal = checkAppeal(dispute, c, me, '-', courtRoom, now) === null
  // Подать некому, потому что судить некому (appealBlock — та же функция, что у полосы шагов и строки
  // срока, #193): «Апелляции нет» видят все, а не только ставившие
  const noJudges = appealBlock(dispute, c, courtRoom, now) === NO_JUDGES
  const mayJoin = checkJoin(dispute, c, me, now) === null
  const state = c ? courtState(c, now) : null
  const decision = c ? courtVerdict(c, now) : null
  // Голоса — в порядке исходов спора, «оставить» на месте утверждённого (#194)
  const verdicts = c ? courtVoteOrder(changes, (v) => checkCourtVote(dispute, c, me, v, now)) : []
  const mySeat = state?.seats.find((s) => s.member === me && !s.vote) ?? null
  const mayReplace = (s: CourtSeat) => !!c && s.member !== null && checkReplace(c, me, s.member, '-', now) === null
  const nextReserve = state ? (state.order[state.seats.length + state.seats.filter((s) => s.replaced).length] ?? null) : null

  function close(e: KeyboardEvent) {
    if (e.key !== 'Escape' || !form) return
    e.stopPropagation()
    setForm(null)
  }

  function askAppeal(reason: string) {
    const candidates = courtCandidates(dispute, courtRoom, now, [me])
    const n = Math.min(COURT_SIZE, candidates.length)
    const host = candidates.includes(room.hostId)
    const jurors = (k: number) => `${k} ${k === 1 ? 'присяжный' : 'присяжных'} по жребию`
    const court = host ? (n === 1 ? 'ведущий' : `ведущий и ${jurors(n - 1)}`) : jurors(n)
    onAsk({
      question: 'Подать апелляцию?',
      body: [
        `Апелляция одна на ${what}. Суд: ${court}, у каждого — ${seatSpan} на голос, решение окончательное.${n < COURT_SIZE ? ' Больше судить некому.' : ''}`,
        `Причина: ${reason}`,
        'Апелляцию не отозвать. До решения суда исход не окончательный.',
      ],
      button: 'Подать',
      busyLabel: 'Подаю…',
      form: formKey(room.id, target, 'appeal', reason),
      run: (requestId) => fileAppeal(send.server, send.roomId, send.key, kind, target, { reason, requestId }),
    })
  }

  function askJoin() {
    const a = c?.appeal
    if (!a) return
    onAsk({
      question: 'Присоединиться к апелляции?',
      body: [`Апелляцию подал(а) ${nameOf(room, a.by)}: ${a.reason}`, 'Присоединение не отозвать. Суд уже собран — решит он.'],
      button: 'Присоединиться',
      busyLabel: 'Отправляю…',
      form: formKey(room.id, target, 'appeal/join'),
      run: (requestId) => joinAppeal(send.server, send.roomId, send.key, kind, target, { requestId }),
    })
  }

  function askVote(v: CourtVerdict) {
    // Лот (Р-38): «передано» — получен, долг победителя продавцу; «не передано» — долга нет
    const effect =
      v.verdict === 'keep'
        ? 'Будет большинство за это — исход остаётся и становится окончательным.'
        : v.verdict === 'change'
          ? 'Будет большинство за это — исход меняется, итог считается по новому.'
          : v.verdict === 'delivered'
            ? 'Будет большинство за это — лот получен, победитель должен продавцу свою ставку.'
            : v.verdict === 'undelivered'
              ? 'Будет большинство за это — лот не передан, никто никому не должен.'
              : 'Будет большинство за это — ставки возвращаются, выплат нет.'
    // Кнопка — что было («Было „Нет“»); в окне — и что это значит для исхода («изменить на „Нет“»)
    const means = pick(v).toLowerCase() === label(v).toLowerCase() ? [] : [`Это голос «${label(v)}».`]
    onAsk({
      question: `Ваш голос: ${pick(v)}?`,
      body: [...means, effect, 'Суд решает большинством поданных голосов, когда проголосуют все или пройдут сроки мест.', 'Голос не изменить.'],
      button: 'Голосовать',
      busyLabel: 'Голосую…',
      form: formKey(room.id, target, 'judge', v.verdict, 'outcome' in v ? v.outcome : 'winner' in v ? v.winner : ''),
      run: (requestId) => judgeCourt(send.server, send.roomId, send.key, kind, target, { ...v, requestId }),
    })
  }

  function askReplace(member: string, reason: string) {
    onAsk({
      question: `Заменить: ${nameOf(room, member)}?`,
      body: [
        'Место перейдёт следующему по жребию; одна замена на место.',
        nextReserve ? `Следующий по жребию — ${nameOf(room, nextReserve)}: на голос — свои ${seatSpan}.` : 'Запасных нет — место останется пустым.',
        `Причина: ${reason}`,
      ],
      button: 'Заменить',
      busyLabel: 'Заменяю…',
      form: formKey(room.id, target, 'replace', member, reason),
      run: (requestId) => replaceJuror(send.server, send.roomId, send.key, kind, target, { member, reason, requestId }),
    })
  }

  const a = c?.appeal ?? null
  const showAppeal = !!a || mayAppeal || noJudges
  if (!showAppeal && !c) return null

  return (
    <div className="court" onKeyDown={close}>
      {!online && (mayAppeal || mayJoin || verdicts.length > 0) && <p className="hint">Действовать можно, когда есть связь с сервером.</p>}
      {showAppeal && (
        <section className="court-box" aria-label="Апелляция">
          {a ? (
            <>
              <p className="court-head">
                {kept ?? 'Исход'} — {who(a.by)} оспорил(а)
              </p>
              <p className="court-reason">«{a.reason}»</p>
              <p className="hint">Апелляция: {formatDateTime(a.at)}</p>
              {a.joined.length > 0 && (
                <p className="hint">Присоединились: {a.joined.map((j) => `${who(j.by)} (${formatDateTime(j.at)})`).join(', ')}</p>
              )}
              {mayJoin && (
                <div className="row">
                  <button className="button secondary" type="button" onClick={askJoin} disabled={!online}>
                    Присоединиться
                  </button>
                </div>
              )}
            </>
          ) : noJudges ? (
            <>
              <h4>Апелляция</h4>
              <p className="hint">Апелляции нет: все участники заинтересованы.</p>
            </>
          ) : form?.kind === 'appeal' ? (
            <ReasonForm
              label="Причина апелляции"
              hint={`Видно всем. Не длиннее ${MAX_EVENT_TEXT} знаков.`}
              submit="Подать апелляцию"
              cancel="Не подавать"
              check={appealReason}
              disabled={!online}
              onSubmit={askAppeal}
              onClose={() => setForm(null)}
            />
          ) : (
            <>
              <h4>Апелляция</h4>
              <p className="hint">Не согласны с исходом — подайте апелляцию с причиной: решит суд.</p>
              <div className="row">
                <button className="button secondary" type="button" onClick={() => setForm({ kind: 'appeal' })} disabled={!online}>
                  Подать апелляцию
                </button>
              </div>
            </>
          )}
        </section>
      )}

      {c && state && (
        <section className="court-box" aria-label="Суд">
          <div className="court-title">
            <h4>
              Суд · {state.seats.length} {places(state.seats.length)}
            </h4>
            <span className="hint">
              голосов {state.seats.filter((s) => s.vote).length} из {state.seats.length}
            </span>
          </div>
          <p className="hint">
            {c.appeal ? 'По апелляции' : why ? `${capital(why)} — решает суд` : kind === 'offer' ? `${capital(spanText(times.silence))} без общего гаранта — решает суд` : 'Исход ждал суда'}, собран {formatDateTime(c.drawnAt)}. У каждого места — {seatSpan}; нет голоса — место переходит
            следующему по жребию. Решает большинство поданных голосов, решение окончательное.
          </p>
          <ol className="seats" aria-label="Места суда">
            {state.seats.map((s, i) => (
              <li key={i} className={s.vote ? 'voted' : s.member === me && !decision ? 'mine' : ''}>
                <div className="seat-row">
                  <span className="seat-who">
                    {s.member === null ? 'Место пустое — запасные кончились' : who(s.member)}
                    {s.member !== null && s.member === c.hostId ? ', ведущий' : ''}
                  </span>
                  {s.member !== null && <SeatPill seat={s} me={me} over={!!decision || now >= s.until} />}
                </div>
                {s.vote && (
                  <span className="hint">
                    голос: {label(s.vote)} · {formatDateTime(s.vote.at)}
                  </span>
                )}
                {s.replaced && (
                  <span className="hint seat-replaced">
                    замена: вместо {nameOf(room, s.replaced.member)}: {s.replaced.by ? `заменён(а) ведущим — ${s.replaced.reason ?? ''}` : `молчал(а) ${seatSpan}`},{' '}
                    {formatDateTime(s.replaced.at)}
                  </span>
                )}
                {mayReplace(s) && !(form?.kind === 'replace' && form.member === s.member) && (
                  <div className="row">
                    <button className="button secondary" type="button" onClick={() => s.member && setForm({ kind: 'replace', member: s.member })} disabled={!online}>
                      Заменить
                    </button>
                  </div>
                )}
                {form?.kind === 'replace' && form.member === s.member && mayReplace(s) && (
                  <ReasonForm
                    label="Причина замены"
                    hint="Видно всем. Заменить можно один раз на место."
                    submit="Заменить"
                    cancel="Не заменять"
                    check={replaceReason}
                    disabled={!online}
                    onSubmit={(reason) => askReplace(form.member, reason)}
                    onClose={() => setForm(null)}
                  />
                )}
              </li>
            ))}
          </ol>
          <Fold title={`Жребий: зерно ${c.seed.length > 8 ? c.seed.slice(0, 8) + '…' : c.seed} — проверить`}>
            <p className="hint seed">
              Зерно жребия: <span className="seed-value">{c.seed}</span>. Кандидаты по порядку жребия: {state.order.map((m) => nameOf(room, m)).join(', ')} — первые{' '}
              {Math.min(COURT_SIZE, state.order.length)} в суде, дальше запасные. Порядок получается из зерна и списка кандидатов — проверить может любой.
            </p>
          </Fold>

          {decision && (
            <p className="outcome-head approved">
              Решение суда:{' '}
              {decision.majority
                ? label(decision)
                : `большинства нет — ${c.appeal ? 'исход остаётся' : kind === 'lot' ? 'не передано, никто никому не должен' : 'отменить — вернуть ставки'}`}
              ,{' '}
              {formatDateTime(decision.at)}, голоса: {tally(state.seats, label)}. Решение окончательное.
            </p>
          )}

          {/* Суд ждёт голосов — «Позвать в чат» (#150): сообщение без имён, ссылка на этот спор */}
          {!decision && mayCallChat(room) && <ChatButton room={room} screen={{ kind, id: target }} news={{ kind: 'court', target: kind, title }} />}

          {verdicts.length > 0 && mySeat && (
            <div className="outcome-act court-vote" role="group" aria-label="Ваш голос">
              <p className="court-head">{kind === 'lot' ? 'Лот передан?' : 'Как было на самом деле?'}</p>
              <p className="hint">
                Вы в суде: голос до {formatDateTime(mySeat.until)}, осталось {formatCountdown(mySeat.until - now)}.
              </p>
              <div className="row vote-row">
                {verdicts
                  .filter((v) => v.verdict !== 'cancel')
                  .map((v) => (
                    <button key={label(v)} className="button" type="button" onClick={() => askVote(v)} disabled={!online}>
                      {pick(v)}
                    </button>
                  ))}
              </div>
              {verdicts.some((v) => v.verdict === 'cancel') && (
                <div className="row">
                  <button className="button secondary" type="button" onClick={() => askVote({ verdict: 'cancel' })} disabled={!online}>
                    {pick({ verdict: 'cancel' })}
                  </button>
                </div>
              )}
              <p className="hint">Голос не изменить. Решает большинство; голоса видны всем сразу.</p>
            </div>
          )}
        </section>
      )}
    </div>
  )
}

function cap(s: string): string {
  return s[0].toUpperCase() + s.slice(1)
}

// «1 место», «2 места», «5 мест»
function places(n: number): string {
  return n === 1 ? 'место' : n >= 2 && n <= 4 ? 'места' : 'мест'
}

// Пилюля места: проголосовал(а) / вы — срок голоса / ещё нет / не голосовал(а) (суд решил или срок прошёл)
function SeatPill({ seat, me, over }: { seat: CourtSeat; me: string; over: boolean }) {
  if (seat.vote) return <span className="pill">проголосовал(а)</span>
  if (over) return <span className="pill">не голосовал(а)</span>
  if (seat.member === me) return <span className="pill warn">до {formatDateTime(seat.until)}</span>
  return <span className="pill">ещё нет</span>
}

// Голоса по вариантам: «2 — изменить на „Нет“, 1 — оставить „Да“»; голосов нет — «нет»
function tally(seats: readonly CourtSeat[], label: (v: CourtVerdict) => string): string {
  const count = new Map<string, number>()
  for (const s of seats) if (s.vote) count.set(label(s.vote), (count.get(label(s.vote)) ?? 0) + 1)
  return count.size === 0 ? 'нет' : [...count].map(([l, n]) => `${n} — ${l}`).join(', ')
}

// Причина (апелляции, замены) → проверка правилами → окно подтверждения
function ReasonForm({
  label,
  hint,
  submit,
  cancel,
  check,
  disabled,
  onSubmit,
  onClose,
}: {
  label: string
  hint: string
  submit: string
  cancel: string
  check: (x: unknown) => { ok: true; value: string } | { ok: false; error: string }
  disabled: boolean
  onSubmit: (reason: string) => void
  onClose: () => void
}) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')

  function send(e: FormEvent) {
    e.preventDefault()
    if (disabled) return
    const checked = check(reason)
    if (!checked.ok) return setError(checked.error)
    setError('')
    onSubmit(checked.value)
  }

  return (
    <form className="form outcome-form" onSubmit={send} aria-label={submit}>
      <label className="field">
        <span>{label}</span>
        <textarea className="input textarea" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={MAX_EVENT_TEXT * 2} rows={2} />
        <span className="hint">{hint}</span>
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="row">
        <button className="button" type="submit" disabled={disabled}>
          {submit}
        </button>
        <button className="button secondary" type="button" onClick={onClose}>
          {cancel}
        </button>
      </div>
    </form>
  )
}
