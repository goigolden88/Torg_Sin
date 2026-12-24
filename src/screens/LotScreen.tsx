// Экран лота (этап 7, Р-09, Р-38; вид — устройством пула, Р-50, #171). Сверху — строка статуса с отсчётом по
// времени сервера, название, лучшая ставка крупно и кто (lotBest), строка основания «Старт · шаг · ставок ·
// следующая — от …» и «Вас перебили». Ниже — вкладки «Ставки · Условия · Исход»: ставки (видны всем, Р-11) с
// фильтром «Все · Мои» и порядком новые / старые / больше / меньше (betParts.ts, как у пула); условия —
// описание, продавец, старт и шаг, конец торга с продлениями и «не позже …»; исход — победитель, итог,
// отметки сторон и суд. Вкладку не выбирали — пока торг идёт, «Ставки», потом «Исход». Действия — по
// правам из правил (lot.ts) на часах сервера, без своих проверок: билет ставки внизу — «Перебить: N»
// (checkLotBid; подставлено лучшая + шаг, вдвое больше — второе подтверждение), продавцу «Снять лот»
// (checkLotWithdraw, пока ставок нет); после торга на «Исходе» продавцу — «Передал» (checkHanded) и «Не
// смогу передать» (checkDeclined), победителю — «Получил» (checkReceived) и «Не получил» (checkDisputed) со
// сроком «если промолчите до …, считается получено». Суд по «Не получил» — блоком суда, как у пари
// (CourtBlock: голоса «передано» / «не передано»). Каждое действие — окном подтверждения с синхронным
// замком и номером запроса (Р-13). Состояние — с сервера раз в 5 с (useRoom); нет связи — последнее
// известное, действия закрыты. Ниже (до 1280 px) — список лотов комнаты (LotList). Прошедший лот — «Назад»
// в «Историю», продавцу — «Повторить» (Р-58): форма нового лота с теми же условиями
import { useCallback, useRef, useState, type FormEvent, type MutableRefObject } from 'react'
import { bidLot, markLot, type LotMarkAction, type Result } from '../api'
import { auctionLatestEnd } from '../rules/auction'
import { currency as currencyOf, isCurrencyCode, parseAmount } from '../rules/currency'
import { formatDateTime } from '../rules/date'
import { checkDeclined, checkDisputed, checkHanded, checkLotBid, checkLotWithdraw, checkReceived } from '../rules/lot'
import type { LotView } from '../rules/protocol'
import { formKey, requestFor, type PendingRequest } from '../rules/request'
import { ulid } from '../rules/ulid'
import { savedLots, type SavedRoom } from '../store/db'
import { BackLink, useEscape } from './BackLink'
import { BetFilterBar } from './BetFilterBar'
import type { BetFilter, BetSort } from './betParts'
import { ChatButton } from './ChatButton'
import { CourtBlock } from './CourtBlock'
import { disputeNews } from './courtParts'
import { repeatLotHref } from './disputeParts'
import { money, nameOf } from './eventParts'
import { historyHref } from './historyParts'
import { LotList, LotStatusLine } from './LotList'
import { mayCallChat, mayStartNew } from './memberParts'
import { lotSteps } from './stepParts'
import { StepsBar } from './StepsBar'
import {
  afterLine,
  LOT_COURT_WHY,
  LOT_VERDICTS,
  lotBasisLine,
  lotBest,
  lotBidAskText,
  lotBidButton,
  lotBidChips,
  lotBidHint,
  lotBidRows,
  lotBidsEmptyText,
  lotCourt,
  lotOutbid,
  lotOutcomeOf,
  lotPastNow,
  lotRoomOf,
  lotState,
  lotVerdictLabel,
  nextLotBid,
  receivedHow,
} from './lotParts'
import { unitsText, who } from './offerParts'
import { spanText } from './paceParts'
import { serverTime, useRoom, useServerNow, type Clock } from './useRoom'

const pending = new Map<string, PendingRequest>() // по лоту: окно закрыли и открыли — тот же номер

// Окно подтверждения: вопрос, основание строками, кнопка и запрос; twice — второе подтверждение
type Ask = {
  question: string
  body: string[]
  button: string
  busyLabel: string
  form: string
  run: (requestId: string) => Promise<Result<{ v: number }>>
  twice?: string
}

type Tab = 'bets' | 'terms' | 'outcome'

const TABS: readonly { key: Tab; label: string }[] = [
  { key: 'bets', label: 'Ставки' },
  { key: 'terms', label: 'Условия' },
  { key: 'outcome', label: 'Исход' },
]

export function LotScreen({ room, lotId, onUpdate }: { room: SavedRoom; lotId: string; onUpdate: (room: SavedRoom) => void }) {
  const { sync, clock, refresh } = useRoom(room, onUpdate)
  const lot = savedLots(room).find((l) => l.id === lotId)
  const now = useServerNow(clock, !!lot)
  const [ask, setAsk] = useState<Ask | null>(null)
  const [round, setRound] = useState(0) // действие удалось — поле ставки снова с подставленной суммой
  const [tab, setTab] = useState<Tab | null>(null) // null — не выбирали: по статусу
  const [filter, setFilter] = useState<BetFilter>('all')
  const [sort, setSort] = useState<BetSort>('new')
  const busy = useRef(false) // идёт запрос — окно не закрывается
  // Прошедший лот живёт в «Истории» — «Назад» туда; идущий — в комнату
  const past = !!lot && lotPastNow(room, lot, now) !== null
  const back = past ?historyHref(room.id) : '#/room/' + room.id

  useEscape(
    useCallback(() => {
      if (busy.current) return
      if (ask) setAsk(null)
      else location.hash = back
    }, [ask, back]),
  )

  if (!lot) {
    return (
      <div className="card">
        <BackLink href={back} />
        {sync.state === 'fail' && <p className="error">{sync.text}</p>}
        <p className="hint">{sync.state === 'busy' ? 'Загружаю…' : 'Нет такого лота.'}</p>
      </div>
    )
  }

  const l: LotView = lot // для действий ниже: лот уже найден
  const state = lotState(l)
  const me = room.memberId
  const online = sync.state === 'ok'
  const out = lotOutcomeOf(room, l, now)
  const sum = (n: number) => money(n, room.currency)
  const best = l.bids[l.bids.length - 1] ?? null
  const winner = out.winner
  const open = out.status === 'open'
  // Помеченный «выбыл» (Р-41) не ставит; передать, получить и снять своё — как раньше; в закрытой (Р-43) — никто
  const mayBid = mayStartNew(room) && checkLotBid(state, me, nextLotBid(l), lotRoomOf(room), now) === null
  const mayWithdraw = checkLotWithdraw(state, me, now) === null
  const mayHand = checkHanded(state, me, now) === null
  const mayDecline = checkDeclined(state, me, now) === null
  const mayReceive = checkReceived(state, me, now) === null
  const mayDispute = checkDisputed(state, me, now) === null
  // «Повторить» (Р-58) — только продавцу: чужую вещь не выставить; переход к форме — связь ему не нужна
  const mayRepeat = past && l.sellerId === me && mayStartNew(room)
  const c = lotCourt(room, l)
  const after = afterLine(room, l, now)
  const seller = nameOf(room, l.sellerId)

  function mark(action: LotMarkAction, a: Omit<Ask, 'form' | 'run'>) {
    setAsk({ ...a, form: formKey(room.id, l.id, action), run: (requestId) => markLot(room.server, room.id, room.key, l.id, action, { requestId }) })
  }

  const w = winner ? `${nameOf(room, winner.by)}, ${sum(winner.amount)}` : ''

  function askWithdraw() {
    mark('withdraw', {
      question: 'Снять лот?',
      body: ['Торг закончится: ставок больше не будет. Снятие не вернуть — захотите снова, выставьте лот заново.'],
      button: 'Снять лот',
      busyLabel: 'Снимаю…',
    })
  }

  function askHanded() {
    mark('handed', {
      question: 'Вы передали лот?',
      body: [
        `Победитель — ${w}.`,
        winner
          ? `Отметит «Получил» или промолчит ${spanText(l.times.silence)} — лот получен: долг ${nameOf(room, winner.by)} вам — ${sum(winner.amount)}, в «Расчёте». Отметит «Не получил» — решит суд.`
          : '',
        'Отметку не отменить.',
      ].filter(Boolean),
      button: 'Передал',
      busyLabel: 'Отмечаю…',
    })
  }

  function askDecline() {
    mark('cannot', {
      question: 'Не сможете передать?',
      body: [`Лот не состоится: никто никому не должен${winner ? `, ставка ${nameOf(room, winner.by)} не в счёт` : ''}.`, 'Отметку не отменить.'],
      button: 'Не смогу передать',
      busyLabel: 'Отмечаю…',
    })
  }

  function askReceived() {
    mark('received', {
      question: 'Вы получили лот?',
      body: [winner ? `Лот получен: вы должны продавцу — ${seller} — ${sum(winner.amount)}, долг — в «Расчёте».` : '', 'Отметку не отменить.'].filter(Boolean),
      button: 'Получил',
      busyLabel: 'Отмечаю…',
    })
  }

  function askDisputed() {
    mark('not-received', {
      question: 'Вы не получили лот?',
      body: [
        'Решит суд: участники по жребию, кроме вас и продавца; решение окончательное. Судить некому — лот будет «в споре», пока одна из сторон не уступит.',
        'До решения суда долга нет. Отметку не отменить.',
      ],
      button: 'Не получил',
      busyLabel: 'Отмечаю…',
    })
  }

  const top = lotBest(room, l, out)
  const marks = mayHand || mayDecline || mayReceive || mayDispute
  // Вкладку не выбирали — пока торг идёт, «Ставки», после — «Исход»
  const shown: Tab = tab ?? (open ? 'bets' : 'outcome')

  // Как у пула (#170): сверху «лот крупно» (.event-main), ниже вкладки и действия (.event-side), билет
  // ставки — последним, прижат к низу экрана (styles.css)
  return (
    <div className="card event lot">
      <div className="event-main">
        <BackLink href={back} />
        <p className="event-step">
          <LotStatusLine room={room} lot={l} now={now} />
        </p>
        <h2 className="event-title">{l.title}</h2>
        <StepsBar steps={lotSteps({ status: out.status, court: l.court })} help="lot" />
        <p className="lot-best">
          <span className="lot-best-value">{sum(top.amount)}</span>
          <span className="lot-best-who">{top.label}</span>
        </p>
        <p className="event-basis">{lotBasisLine(l, room.currency, open)}</p>
        {lotOutbid(room, l, now) && best && (
          <p className="outbid" role="status">
            Вас перебили: лучшая ставка — {who(room, best.by)}, {sum(best.amount)}. Можете перебить снова.
          </p>
        )}
        {sync.state === 'fail' && <p className="error">{sync.text}</p>}
      </div>

      <div className="event-side">
        <div className="event-tabs" role="tablist" aria-label="О лоте">
          {TABS.map((t) => (
            <button
              key={t.key}
              id={'lot-tab-' + t.key}
              className="event-tab"
              type="button"
              role="tab"
              aria-selected={shown === t.key}
              aria-controls="lot-panel"
              onClick={() => setTab(t.key)}
            >
              {t.label}
              {t.key === 'bets' && l.bids.length > 0 && <span className="event-tab-count"> {l.bids.length}</span>}
            </button>
          ))}
        </div>
        <div className="event-panel" id="lot-panel" role="tabpanel" aria-labelledby={'lot-tab-' + shown}>
          {shown === 'bets' && <Bids room={room} lot={l} open={open} winnerId={winner ? (best?.id ?? null) : null} filter={filter} sort={sort} onFilter={setFilter} onSort={setSort} />}
          {shown === 'terms' && <Terms room={room} lot={l} endsAt={state.endsAt} />}
          {shown === 'outcome' && (
            <section className="tab-outcome" aria-label="Исход лота">
              {winner ? (
                <p>
                  <span className="hint">Победитель — </span>
                  {who(room, winner.by)}, {sum(winner.amount)}
                </p>
              ) : (
                open && <p className="hint">Торг идёт до {formatDateTime(state.endsAt)}: чья ставка будет лучшей к концу торга, тот и покупает.</p>
              )}
              {out.status === 'received' && out.received && winner && (
                <p className="auction-result">
                  Получен {receivedHow(out.received.how)} {formatDateTime(out.received.at)}: {nameOf(room, winner.by)} → {seller}, {sum(winner.amount)} — в «Расчёте».
                </p>
              )}
              {out.status === 'unsold' && <p className="hint">Не продан — ставок не было, никто никому не должен.</p>}
              {l.withdrawnAt !== null && <p className="hint">Продавец снял лот {formatDateTime(l.withdrawnAt)}.</p>}
              {l.declinedAt !== null && <p className="hint">Продавец отметил «Не смогу передать» {formatDateTime(l.declinedAt)} — лот не состоялся, никто никому не должен.</p>}
              {l.handedAt !== null && out.status !== 'handed' && <p className="hint">Продавец отметил «Передал» {formatDateTime(l.handedAt)}.</p>}
              {l.disputedAt !== null && winner && (
                <p className="hint">
                  {nameOf(room, winner.by)} отметил(а) «Не получил» {formatDateTime(l.disputedAt)}.
                </p>
              )}
              {after && <p className="ok">{after}</p>}
              {marks && (
                <>
                  <div className="row">
                    {mayHand && (
                      <button className="button" type="button" onClick={askHanded} disabled={!online}>
                        Передал
                      </button>
                    )}
                    {mayReceive && (
                      <button className="button" type="button" onClick={askReceived} disabled={!online}>
                        Получил
                      </button>
                    )}
                    {mayDispute && (
                      <button className="button secondary" type="button" onClick={askDisputed} disabled={!online}>
                        Не получил
                      </button>
                    )}
                    {mayDecline && (
                      <button className="button secondary" type="button" onClick={askDecline} disabled={!online}>
                        Не смогу передать
                      </button>
                    )}
                  </div>
                  {!online && <p className="hint">Отметки — когда есть связь с сервером.</p>}
                </>
              )}
              {c && (
                <section className="outcome" aria-label="Суд по лоту">
                  <CourtBlock
                    room={room}
                    kind="lot"
                    target={l.id}
                    dispute={{ kind: 'lot', lot: state }}
                    c={c}
                    now={now}
                    online={online}
                    changes={LOT_VERDICTS}
                    label={lotVerdictLabel}
                    why={LOT_COURT_WHY}
                    onAsk={setAsk}
                  />
                </section>
              )}
            </section>
          )}
        </div>

        {mayRepeat && (
          <div className="row">
            <a className="button" href={repeatLotHref(room.id, l.id)}>
              Повторить
            </a>
          </div>
        )}
        {mayWithdraw && (
          <>
            <div className="row">
              <button className="button secondary" type="button" onClick={askWithdraw} disabled={!online}>
                Снять лот
              </button>
            </div>
            {!online && <p className="hint">Снять лот — когда есть связь с сервером.</p>}
          </>
        )}
        {mayCallChat(room) && (
          <ChatButton
            room={room}
            screen={{ kind: 'lot', id: l.id }}
            news={disputeNews(c, now, 'lot', l.title, {
              kind: 'lot',
              seller,
              title: l.title,
              // Продан — победитель есть и лот не сорвался («Не смогу передать», суд «не передано»)
              state: open ? 'open' : winner && out.status !== 'failed' && out.status !== 'undelivered' ? 'sold' : 'other',
              start: l.start,
              best: winner ? winner.amount : (best?.amount ?? null),
            })}
          />
        )}
        <LotList room={room} clock={clock} current={l.id} />
      </div>

      {mayBid && <BidTicket key={round} room={room} lot={l} clock={clock} busy={busy} online={online} onAsk={setAsk} />}

      {ask && (
        <ConfirmAct
          ask={ask}
          lotId={l.id}
          busy={busy}
          onClose={() => setAsk(null)}
          onDone={async () => {
            setAsk(null)
            setRound((r) => r + 1)
            await refresh()
          }}
        />
      )}
    </div>
  )
}

// Вкладка «Ставки»: фильтр «Все · Мои» и порядок (как у пула, betParts.ts); кто, сколько, когда; у лучшей —
// «лучшая», после торга у победившей — «выиграла»
function Bids({
  room,
  lot,
  open,
  winnerId,
  filter,
  sort,
  onFilter,
  onSort,
}: {
  room: SavedRoom
  lot: LotView
  open: boolean
  winnerId: string | null
  filter: BetFilter
  sort: BetSort
  onFilter: (filter: BetFilter) => void
  onSort: (sort: BetSort) => void
}) {
  const rows = lotBidRows(lot, room.memberId, filter, sort)
  const bestId = open ? (lot.bids[lot.bids.length - 1]?.id ?? null) : winnerId
  return (
    <section aria-label="Ставки" className="bets">
      {lot.bids.length > 0 && (
        <BetFilterBar chips={lotBidChips(lot, room.memberId)} filter={filter} sort={sort} label="Какие ставки показать" onFilter={onFilter} onSort={onSort} />
      )}
      {rows.length === 0 ? (
        <p className="hint">{lotBidsEmptyText(lot.bids.length, open)}</p>
      ) : (
        <ul className="feed">
          {rows.map((b) => (
            <li key={b.id} className={b.id === bestId ? 'feed-row best' : 'feed-row'}>
              <span className="feed-who">
                {who(room, b.by)}
                {b.id === bestId && <span className="badge">{open ? 'лучшая' : 'выиграла'}</span>}
              </span>
              <span>{money(b.amount, room.currency)}</span>
              <span className="hint">{formatDateTime(b.at)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

// Вкладка «Условия»: описание, продавец, старт и шаг, конец торга с продлениями и «не позже …»
function Terms({ room, lot, endsAt }: { room: SavedRoom; lot: LotView; endsAt: number }) {
  const sum = (n: number) => money(n, room.currency)
  return (
    <section aria-label="Условия" className="terms">
      {lot.description && <p className="event-check">{lot.description}</p>}
      <ul className="offer-facts" aria-label="Условия лота">
        <li>
          <span className="hint">Продавец</span>
          <span>{who(room, lot.sellerId)}</span>
        </li>
        <li>
          <span className="hint">Торг</span>
          <span>
            старт — {sum(lot.start)}, шаг — {sum(lot.step)}: ставка больше лучшей хотя бы на шаг
          </span>
        </li>
        <li>
          <span className="hint">Конец торга</span>
          <span>
            {formatDateTime(endsAt)}
            {endsAt > lot.closesAt ? ` (продлён с ${formatDateTime(lot.closesAt)})` : ''}, не позже {formatDateTime(auctionLatestEnd(lot))}
          </span>
        </li>
      </ul>
    </section>
  )
}

// Билет ставки (#171, как у пула): подставлено лучшая + шаг (ставок нет — старт), по ходу ввода — основание;
// кнопка — «Перебить: 1 600 ₽» (lotBidButton); проверка — checkLotBid на часах сервера; окно подтверждения,
// вдвое больше лучшей — второе подтверждение
function BidTicket({
  room,
  lot,
  clock,
  busy,
  online,
  onAsk,
}: {
  room: SavedRoom
  lot: LotView
  clock: Clock | null
  busy: MutableRefObject<boolean>
  online: boolean
  onAsk: (ask: Ask) => void
}) {
  const code = isCurrencyCode(room.currency) ? room.currency : null
  const sign = code ? currencyOf(code).sign || code : room.currency
  const [text, setText] = useState<string | null>(null) // null — подставленное
  const [error, setError] = useState('')
  const shown = text ?? (code ? unitsText(nextLotBid(lot), code) : '')
  const parsed = code && shown.trim() ? parseAmount(shown, code) : null

  function submit(e: FormEvent) {
    e.preventDefault()
    if (busy.current) return
    if (!code) return setError('Валюта комнаты незнакома этой версии сайта — обновите страницу')
    const units = parseAmount(shown, code)
    if (!units.ok) return setError(units.error)
    const refusal = checkLotBid(lotState(lot), room.memberId, units.units, lotRoomOf(room), serverTime(clock))
    if (refusal) return setError(refusal)
    setError('')
    const t = lotBidAskText(room, lot, units.units)
    onAsk({
      question: 'Сделать ставку?',
      body: [
        t.body,
        'Останется лучшей к концу торга — вы покупаете: долг продавцу появится в «Расчёте», когда отметите «Получил». Перебьют — вы свободны.',
        'Ставка не отзывается.',
      ],
      button: 'Сделать ставку',
      busyLabel: 'Отправляю…',
      form: formKey(room.id, lot.id, 'bid', String(units.units)),
      run: (requestId) => bidLot(room.server, room.id, room.key, lot.id, { amount: units.units, requestId }),
      ...(t.twice && { twice: t.twice }),
    })
  }

  return (
    <form className="form ticket" onSubmit={submit} aria-label="Ваша ставка">
      <label className="field">
        <span>Ваша ставка, {sign}</span>
        <input className="input" inputMode="decimal" value={shown} onChange={(e) => setText(e.target.value)} autoComplete="off" />
      </label>
      <span className="hint">{lotBidHint(lot, room.currency)}</span>
      <p className="ticket-win" aria-live="polite">
        {parsed?.ok ? lotBidAskText(room, lot, parsed.units).body : <span className="hint">{parsed ? parsed.error : 'Введите сумму ставки.'}</span>}
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!online && <p className="hint">Ставить можно, когда есть связь с сервером.</p>}
      <button className="button ticket-go" type="submit" disabled={!online}>
        {lotBidButton(lot, room.memberId, parsed?.ok ? parsed.units : null, room.currency)}
      </button>
    </form>
  )
}

// Окно подтверждения действия. Повтор того же действия (двойное нажатие, ещё раз после «нет связи») —
// тот же номер запроса: сервер запишет одно (Р-13). Удалось — номер забыт. twice — второе подтверждение:
// первое нажатие только переводит окно ко второму вопросу (двойное нажатие его не проскочит)
function ConfirmAct({
  ask,
  lotId,
  busy,
  onClose,
  onDone,
}: {
  ask: Ask
  lotId: string
  busy: MutableRefObject<boolean>
  onClose: () => void
  onDone: () => Promise<void>
}) {
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [second, setSecond] = useState(false)

  async function confirm() {
    if (busy.current) return // синхронный замок: второе нажатие раньше перерисовки
    if (ask.twice && !second) return setSecond(true)
    const request = requestFor(pending.get(lotId) ?? null, ask.form, ulid)
    pending.set(lotId, request)
    busy.current = true
    setSending(true)
    setError('')
    try {
      const res = await ask.run(request.requestId)
      if (!res.ok) return setError(res.error)
      pending.delete(lotId)
      busy.current = false
      await onDone()
    } finally {
      busy.current = false
      setSending(false)
    }
  }

  return (
    <div className="modal-backdrop" onClick={() => !busy.current && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={ask.question} onClick={(e) => e.stopPropagation()}>
        <p className="modal-question">{second ? 'Точно столько?' : ask.question}</p>
        {ask.body.map((line, i) => (
          <p key={i}>{line}</p>
        ))}
        {second && ask.twice && (
          <p className="warn" role="alert">
            {ask.twice}
          </p>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="row">
          <button className="button" type="button" onClick={confirm} disabled={sending} autoFocus>
            {sending ? ask.busyLabel : second ? 'Да, ' + ask.button.toLowerCase() : ask.button}
          </button>
          <button className="button secondary" type="button" onClick={onClose} disabled={sending}>
            Отмена
          </button>
        </div>
      </div>
    </div>
  )
}
