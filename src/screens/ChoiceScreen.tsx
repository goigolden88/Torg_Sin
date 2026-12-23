// Экран выбора (этап 7, Р-09, Р-39; вид — устройством пула, Р-50, #171). Сверху — строка статуса (фаза и
// сколько осталось), вопрос, варианты полосами с суммой и долей, лидер (choiceBars), строка основания
// «Всего вложено … · лидер „…“ — …». Ниже — вкладки «Вклады · Условия · Исход»: вклады (видны всем, Р-11) с
// фильтром «Все · <варианты> · Мои» и порядком новые / старые / больше / меньше (betParts.ts, как у пула);
// условия — фаза, сроки («варианты до», «вклады до» с продлениями и «не позже …»), кто начал и кто предложил
// варианты; исход — получатель (подпись «касса»), победитель, «ничья — решил жребий», кто сколько должен
// получателю (choiceDebts), как это работает. Вкладку не выбирали — пока выбор идёт, «Вклады», потом
// «Исход». Действия — по правам из правил (choice.ts) на часах сервера, без своих проверок, билетом внизу:
// в фазе вариантов — «Добавить вариант» (checkChoiceOption), в фазе вкладов — вариант и вклад
// (checkChoiceStake: только в один вариант — докладывать в свой). Каждое действие — окном подтверждения с
// синхронным замком и номером запроса (Р-13). Состояние — с сервера раз в 5 с (useRoom); нет связи —
// последнее известное, действия закрыты. Ниже (до 1280 px) — список выборов комнаты (ChoiceList). Прошедший
// выбор — «Назад» в «Историю» и «Повторить» (Р-58) любому, кому можно начинать новое: форма с теми же условиями
import { useCallback, useRef, useState, type FormEvent, type MutableRefObject } from 'react'
import { addChoiceOption, stakeChoice, type Result } from '../api'
import type { ChatNews } from '../rules/chat'
import {
  checkChoiceOption,
  checkChoiceStake,
  choiceDebts,
  checkOptionTitle,
  MAX_CHOICE_OPTION,
  MAX_CHOICE_OPTIONS,
  NEED_OPTION,
  type ChoiceOutcome,
} from '../rules/choice'
import { currency as currencyOf, isCurrencyCode, parseAmount } from '../rules/currency'
import { formatDateTime } from '../rules/date'
import { formatChance } from '../rules/pool'
import type { ChoiceView } from '../rules/protocol'
import { formKey, requestFor, type PendingRequest } from '../rules/request'
import { ulid } from '../rules/ulid'
import { savedChoices, type SavedRoom } from '../store/db'
import { BackLink, useEscape } from './BackLink'
import { BetFilterBar } from './BetFilterBar'
import { addToAmount, outcomeTone, QUICK_SUMS, toneClass, type BetFilter, type BetSort } from './betParts'
import { ChoiceList, ChoiceStatusLine } from './ChoiceList'
import {
  choiceBars,
  choiceBasisLine,
  choiceHowLines,
  choiceOutcomeOf,
  choicePastNow,
  choiceRoomOf,
  choiceState,
  debtLine,
  myOption,
  optionTitle,
  phaseText,
  recipientLine,
  stakeAskText,
  stakeChips,
  stakeRows,
  stakesEmptyText,
  winnerLine,
} from './choiceParts'
import { ChatButton } from './ChatButton'
import { repeatChoiceHref } from './disputeParts'
import { money, nameOf } from './eventParts'
import { historyHref } from './historyParts'
import { mayCallChat, mayStartNew } from './memberParts'
import { who } from './offerParts'
import { choiceSteps } from './stepParts'
import { StepsBar } from './StepsBar'
import { serverTime, useRoom, useServerNow, type Clock } from './useRoom'

const pending = new Map<string, PendingRequest>() // по выбору: окно закрыли и открыли — тот же номер

// Окно подтверждения: вопрос, основание строками, кнопка и запрос
type Ask = {
  question: string
  body: string[]
  button: string
  busyLabel: string
  form: string
  run: (requestId: string) => Promise<Result<{ v: number }>>
}

type Tab = 'stakes' | 'terms' | 'outcome'

const TABS: readonly { key: Tab; label: string }[] = [
  { key: 'stakes', label: 'Вклады' },
  { key: 'terms', label: 'Условия' },
  { key: 'outcome', label: 'Исход' },
]

export function ChoiceScreen({ room, choiceId, onUpdate }: { room: SavedRoom; choiceId: string; onUpdate: (room: SavedRoom) => void }) {
  const { sync, clock, refresh } = useRoom(room, onUpdate)
  const choice = savedChoices(room).find((c) => c.id === choiceId)
  const now = useServerNow(clock, !!choice)
  const [ask, setAsk] = useState<Ask | null>(null)
  const [round, setRound] = useState(0) // действие удалось — формы снова пустые
  const [tab, setTab] = useState<Tab | null>(null) // null — не выбирали: по фазе
  const [filter, setFilter] = useState<BetFilter>('all')
  const [sort, setSort] = useState<BetSort>('new')
  const busy = useRef(false) // идёт запрос — окно не закрывается
  // Прошедший выбор живёт в «Истории» — «Назад» туда; идущий — в комнату
  const past = !!choice && choicePastNow(choice, now) !== null
  const back = past ?historyHref(room.id) : '#/room/' + room.id

  useEscape(
    useCallback(() => {
      if (busy.current) return
      if (ask) setAsk(null)
      else location.hash = back
    }, [ask, back]),
  )

  if (!choice) {
    return (
      <div className="card">
        <BackLink href={back} />
        {sync.state === 'fail' && <p className="error">{sync.text}</p>}
        <p className="hint">{sync.state === 'busy' ? 'Загружаю…' : 'Нет такого выбора.'}</p>
      </div>
    )
  }

  const c: ChoiceView = choice // для действий ниже: выбор уже найден
  const state = choiceState(c)
  const me = room.memberId
  const online = sync.state === 'ok'
  const out = choiceOutcomeOf(c, now)
  const croom = choiceRoomOf(room)
  // Правила: с пустым названием отказ — «нужно название», значит, остальное разрешено
  // Помеченный «выбыл» (Р-41) вариантов не добавляет, не вкладывает и не повторяет; в закрытой комнате (Р-43) — никто
  const dropped = !mayStartNew(room)
  // «Повторить» (Р-58) — переход к форме: связь ему не нужна
  const mayRepeat = past && !dropped
  const mayAdd = !dropped && checkChoiceOption(state, me, null, croom, now) === NEED_OPTION && c.options.length < MAX_CHOICE_OPTIONS
  const stakeable = dropped ? [] : c.options.filter((o) => checkChoiceStake(state, me, o.id, 1, croom, now) === null)
  const mine = myOption(c, me)
  const winner = winnerLine(room, c, out)
  const debts = choiceDebts(state, now) // у решённого — и между опросами, как у сервера
  const going = out.status === 'options' || out.status === 'open'
  // Вкладку не выбирали — пока выбор идёт, «Вклады», после — «Исход»
  const shown: Tab = tab ?? (going ? 'stakes' : 'outcome')

  // Как у пула (#170): сверху «выбор крупно» (.event-main), ниже вкладки и действия (.event-side), билет
  // вклада (в фазе вариантов — «Добавить вариант») — последним, прижат к низу экрана (styles.css)
  return (
    <div className="card event choice">
      <div className="event-main">
        <BackLink href={back} />
        <p className="event-step">
          <ChoiceStatusLine choice={c} now={now} />
        </p>
        <h2 className="event-title">{c.question}</h2>
        <StepsBar steps={choiceSteps(out)} help="choice" />
        <Bars room={room} choice={c} out={out} />
        <p className="event-basis">{choiceBasisLine(room, c, out)}</p>
        {sync.state === 'fail' && <p className="error">{sync.text}</p>}
      </div>

      <div className="event-side">
        <div className="event-tabs" role="tablist" aria-label="О выборе">
          {TABS.map((t) => (
            <button
              key={t.key}
              id={'choice-tab-' + t.key}
              className="event-tab"
              type="button"
              role="tab"
              aria-selected={shown === t.key}
              aria-controls="choice-panel"
              onClick={() => setTab(t.key)}
            >
              {t.label}
              {t.key === 'stakes' && c.stakes.length > 0 && <span className="event-tab-count"> {c.stakes.length}</span>}
            </button>
          ))}
        </div>
        <div className="event-panel" id="choice-panel" role="tabpanel" aria-labelledby={'choice-tab-' + shown}>
          {shown === 'stakes' && <Stakes room={room} choice={c} status={out.status} filter={filter} sort={sort} onFilter={setFilter} onSort={setSort} />}
          {shown === 'terms' && <Terms room={room} choice={c} endsAt={out.endsAt} status={out.status} />}
          {shown === 'outcome' && (
            <section className="tab-outcome" aria-label="Исход выбора">
              <p>
                <span className="hint">Получатель — </span>
                {recipientLine(room, c)}
              </p>
              {winner && (
                <section className="auction-result choice-result" aria-label="Итог выбора">
                  <p className="outcome-head approved">{winner}.</p>
                  {out.how === 'draw' && c.draw && (
                    <p className="hint">
                      В конце — ничья между {c.draw.options.map((o) => optionTitle(c, o)).join(' и ')}: решил жребий сервера {formatDateTime(c.draw.at)}.
                    </p>
                  )}
                  {debts.length > 0 ? (
                    <>
                      <p>Должны получателю — {nameOf(room, c.recipientId)}:</p>
                      <ul className="choice-debts">
                        {debts.map((d) => (
                          <li key={d.from} className={d.from === me || d.to === me ? 'mine' : undefined}>
                            {debtLine(room, d)}
                          </li>
                        ))}
                      </ul>
                      <p className="hint">Долги — уже в «Расчёте». Вложившиеся в другие варианты не платят.</p>
                    </>
                  ) : (
                    <p className="hint">Никто никому не должен: в победивший вариант вложил только получатель.</p>
                  )}
                </section>
              )}
              {out.status === 'failed' && (
                <p className="hint">
                  {out.failed === 'options' ? 'К «варианты до» было меньше двух вариантов' : 'Никто не вложил'} — выбор не состоялся, никто никому не должен.
                </p>
              )}
              {out.status === 'draw' && <p className="hint">Вклады закончились ничьей и продления исчерпаны — победителя выберет жребий сервера.</p>}
              {going && <p className="hint">Итог — когда закончатся вклады: {formatDateTime(out.endsAt)}, не позже {formatDateTime(c.latestEnd)}.</p>}
              <div className="offer-summary" aria-label="Как это работает">
                {choiceHowLines(nameOf(room, c.recipientId) + (c.cashbox ? ' — касса' : '')).map((line) => (
                  <p key={line}>{line}</p>
                ))}
              </div>
            </section>
          )}
        </div>

        {mayRepeat && (
          <div className="row">
            <a className="button" href={repeatChoiceHref(room.id, c.id)}>
              Повторить
            </a>
          </div>
        )}
        {mayCallChat(room) && <ChatButton room={room} screen={{ kind: 'choice', id: c.id }} news={choiceNews(c, out.status, out.winner)} />}
        <ChoiceList room={room} clock={clock} current={c.id} />
      </div>

      {mayAdd && <OptionPanel key={'o' + round} room={room} choice={c} clock={clock} busy={busy} online={online} onAsk={setAsk} />}
      {stakeable.length > 0 && (
        <StakeTicket key={'s' + round} room={room} choice={c} options={stakeable.map((o) => o.id)} mine={mine} clock={clock} busy={busy} online={online} onAsk={setAsk} />
      )}

      {ask && (
        <ConfirmAct
          ask={ask}
          choiceId={c.id}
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

// Сообщение «Позвать в чат»: всего вложено и вариант — победивший у решённого, иначе с наибольшей суммой
// (вкладов нет — никакой)
function choiceNews(c: ChoiceView, status: ChoiceNewsState, winner: string | null): ChatNews {
  const total = c.options.reduce((s, o) => s + o.total, 0)
  const top = c.options.reduce<ChoiceView['options'][number] | null>((best, o) => (o.total > (best?.total ?? 0) ? o : best), null)
  const lead = status === 'decided' ? (c.options.find((o) => o.id === winner) ?? null) : top
  return { kind: 'choice', question: c.question, state: status, total, lead: lead && { title: lead.title, total: lead.total } }
}

type ChoiceNewsState = Extract<ChatNews, { kind: 'choice' }>['state']

// Варианты полосами (choiceBars): название, сумма и доля от всего вложенного, полоса цветом варианта; у
// лидера — «лидер», при равных наверху — «поровну», у решённого — «победил»; мой — «ваш». Фаза вариантов —
// без сумм: название и кто предложил
function Bars({ room, choice, out }: { room: SavedRoom; choice: ChoiceView; out: ChoiceOutcome }) {
  if (choice.options.length === 0) return <p className="hint">Вариантов пока нет.</p>
  const sums = out.status !== 'options'
  const MARK = { lead: 'лидер', tie: 'поровну', won: 'победил' } as const
  return (
    <ul className="choice-bars" aria-label="Варианты">
      {choiceBars(choice, room.memberId, out).map((b, i) => (
        <li key={b.id} className={'choice-bar ' + toneClass(b.tone) + (b.mark ? ' ' + b.mark : '') + (b.mine ? ' mine' : '')}>
          <span className="choice-bar-title">
            {b.title}
            {b.mark && <span className={'badge' + (b.mark === 'tie' ? ' muted' : '')}>{MARK[b.mark]}</span>}
            {b.mine && <span className="badge muted">ваш</span>}
          </span>
          {sums ? (
            <span className="choice-bar-sum">
              {money(b.total, room.currency)}
              {b.percent !== null && <span className="hint"> · {formatChance(b.share, b.percent)}</span>}
            </span>
          ) : (
            <span className="hint">предложил(а) {who(room, choice.options[i].by)}</span>
          )}
          {sums && (
            <span className="choice-bar-track" aria-hidden="true">
              <span className="choice-bar-fill" style={{ width: `${b.share * 100}%` }} />
            </span>
          )}
        </li>
      ))}
    </ul>
  )
}

// Вкладка «Вклады»: фильтр «Все · <варианты> · Мои» и порядок (как у пула, betParts.ts); кто, сколько во что,
// когда
function Stakes({
  room,
  choice,
  status,
  filter,
  sort,
  onFilter,
  onSort,
}: {
  room: SavedRoom
  choice: ChoiceView
  status: ChoiceOutcome['status']
  filter: BetFilter
  sort: BetSort
  onFilter: (filter: BetFilter) => void
  onSort: (sort: BetSort) => void
}) {
  const rows = stakeRows(choice, room.memberId, filter, sort)
  return (
    <section aria-label="Вклады" className="bets">
      {choice.stakes.length > 0 && (
        <BetFilterBar chips={stakeChips(choice, room.memberId)} filter={filter} sort={sort} label="Какие вклады показать" onFilter={onFilter} onSort={onSort} />
      )}
      {rows.length === 0 ? (
        <p className="hint">{stakesEmptyText(filter, choice.stakes.length, status)}</p>
      ) : (
        <ul className="feed">
          {rows.map((s) => (
            <li key={s.id} className="feed-row">
              <span className="feed-who">{who(room, s.by)}</span>
              <span>
                {money(s.amount, room.currency)} в {optionTitle(choice, s.option)}
              </span>
              <span className="hint">{formatDateTime(s.at)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

// Вкладка «Условия»: фаза, сроки вариантов и вкладов (продлены — с какого, «не позже …»), кто начал, варианты
// и кто их предложил
function Terms({ room, choice, endsAt, status }: { room: SavedRoom; choice: ChoiceView; endsAt: number; status: ChoiceOutcome['status'] }) {
  return (
    <section aria-label="Условия" className="terms">
      <ul className="offer-facts" aria-label="Условия выбора">
        <li>
          <span className="hint">Фаза</span>
          <span>{phaseText(status)}</span>
        </li>
        <li>
          <span className="hint">Варианты до</span>
          <span>{formatDateTime(choice.optionsUntil)}</span>
        </li>
        <li>
          <span className="hint">Вклады до</span>
          <span>
            {formatDateTime(endsAt)}
            {endsAt > choice.closesAt ? ` (продлены с ${formatDateTime(choice.closesAt)})` : ''}, не позже {formatDateTime(choice.latestEnd)}
          </span>
        </li>
        <li>
          <span className="hint">Предложил(а)</span>
          <span>
            {who(room, choice.authorId)}, {formatDateTime(choice.at)}
          </span>
        </li>
      </ul>
      {choice.options.length > 0 && (
        <ul className="clarifications" aria-label="Кто предложил варианты">
          {choice.options.map((o) => (
            <li key={o.id}>
              „{o.title}“ <span className="hint">— предложил(а) {who(room, o.by)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

// «Добавить вариант» в фазе вариантов: название; проверка — checkChoiceOption на часах сервера; окно
// подтверждения («вариант не удалить»)
function OptionPanel({
  room,
  choice,
  clock,
  busy,
  online,
  onAsk,
}: {
  room: SavedRoom
  choice: ChoiceView
  clock: Clock | null
  busy: MutableRefObject<boolean>
  online: boolean
  onAsk: (ask: Ask) => void
}) {
  const [title, setTitle] = useState('')
  const [error, setError] = useState('')

  function submit(e: FormEvent) {
    e.preventDefault()
    if (busy.current) return
    const refusal = checkChoiceOption(choiceState(choice), room.memberId, title, choiceRoomOf(room), serverTime(clock))
    if (refusal) return setError(refusal)
    const t = checkOptionTitle(title)
    if (!t.ok) return setError(t.error)
    setError('')
    const value = t.value
    onAsk({
      question: 'Добавить вариант?',
      body: [`„${value}“ — в выбор „${choice.question}“.`, `Вклады — с ${formatDateTime(choice.optionsUntil)}. Вариант не удалить.`],
      button: 'Добавить',
      busyLabel: 'Добавляю…',
      form: formKey(room.id, choice.id, 'option', value),
      run: (requestId) => addChoiceOption(room.server, room.id, room.key, choice.id, { title: value, requestId }),
    })
  }

  return (
    <form className="form ticket" onSubmit={submit} aria-label="Добавить вариант">
      <label className="field">
        <span>Ваш вариант</span>
        <input
          className="input"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={MAX_CHOICE_OPTION * 2}
          placeholder="Например: Выборг"
          autoComplete="off"
        />
      </label>
      <span className="hint">
        Любой участник, до {formatDateTime(choice.optionsUntil)}; не больше {MAX_CHOICE_OPTIONS} вариантов, без повторов.
      </span>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!online && <p className="hint">Добавить вариант можно, когда есть связь с сервером.</p>}
      <button className="button ticket-go" type="submit" disabled={!online}>
        Добавить вариант
      </button>
    </form>
  )
}

// Билет вклада (#171, как у пула) в фазе вкладов: вариант (уже вкладывал — только свой) и сумма с быстрыми
// +100 / +500 / +1 000; по ходу ввода — основание (stakeAskText); кнопка — «Вложить 500 ₽ в „…“»; проверка —
// checkChoiceStake на часах сервера; окно подтверждения
function StakeTicket({
  room,
  choice,
  options,
  mine,
  clock,
  busy,
  online,
  onAsk,
}: {
  room: SavedRoom
  choice: ChoiceView
  options: string[]
  mine: string | null
  clock: Clock | null
  busy: MutableRefObject<boolean>
  online: boolean
  onAsk: (ask: Ask) => void
}) {
  const code = isCurrencyCode(room.currency) ? room.currency : null
  const sign = code ? currencyOf(code).sign || code : room.currency
  const [picked, setOption] = useState<string | null>(options.length === 1 ? options[0] : null)
  // Уже вкладывал — только свой вариант (и когда вклад пришёл с сервера после открытия формы)
  const option = mine ?? picked
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const parsed = code && text.trim() ? parseAmount(text, code) : null

  function submit(e: FormEvent) {
    e.preventDefault()
    if (busy.current) return
    if (!code) return setError('Валюта комнаты незнакома этой версии сайта — обновите страницу')
    if (option === null) return setError('Выберите вариант')
    const units = parseAmount(text, code)
    if (!units.ok) return setError(units.error)
    const refusal = checkChoiceStake(choiceState(choice), room.memberId, option, units.units, choiceRoomOf(room), serverTime(clock))
    if (refusal) return setError(refusal)
    setError('')
    const o = option
    onAsk({
      question: 'Вложить?',
      body: [stakeAskText(room, choice, o, units.units), mine === null ? `Дальше докладывать можно только в ${optionTitle(choice, o)}.` : ''].filter(Boolean),
      button: 'Вложить',
      busyLabel: 'Отправляю…',
      form: formKey(room.id, choice.id, 'stake', o, String(units.units)),
      run: (requestId) => stakeChoice(room.server, room.id, room.key, choice.id, { option: o, amount: units.units, requestId }),
    })
  }

  return (
    <form className="form ticket" onSubmit={submit} aria-label="Ваш вклад">
      {mine === null ? (
        <fieldset className="field">
          <legend>Ваш вариант</legend>
          <div className="ticket-sides">
            {options.map((id) => {
              const i = choice.options.findIndex((o) => o.id === id)
              const title = choice.options[i]?.title ?? id
              return (
                <label key={id} className={'ticket-side ' + toneClass(outcomeTone(title, i))}>
                  <input type="radio" name="choice-option" value={id} checked={option === id} onChange={() => setOption(id)} />
                  <span>
                    <span className="ticket-side-title">{title}</span>
                  </span>
                </label>
              )
            })}
          </div>
          <span className="hint">Вкладывают только в один вариант — выбрать другой потом нельзя.</span>
        </fieldset>
      ) : (
        <p className="hint">Докладывать — только в свой вариант: {optionTitle(choice, mine)}.</p>
      )}
      <label className="field">
        <span>Вклад, {sign}</span>
        <input className="input" inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} placeholder="Например: 500" autoComplete="off" />
      </label>
      {code && (
        <div className="ticket-quick" role="group" aria-label="Прибавить к сумме">
          {QUICK_SUMS.map((n) => (
            <button key={n} className="button secondary" type="button" onClick={() => setText(addToAmount(text, n, code))}>
              +{n.toLocaleString('ru-RU')}
            </button>
          ))}
        </div>
      )}
      <p className="ticket-win" aria-live="polite">
        {option !== null && parsed?.ok ? (
          stakeAskText(room, choice, option, parsed.units)
        ) : (
          <span className="hint">{option === null ? 'Выберите вариант и сумму.' : parsed && !parsed.ok ? parsed.error : 'Введите сумму вклада.'}</span>
        )}
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!online && <p className="hint">Вкладывать можно, когда есть связь с сервером.</p>}
      <button className="button ticket-go" type="submit" disabled={!online}>
        {option !== null && parsed?.ok ? `Вложить ${money(parsed.units, room.currency)} в ${optionTitle(choice, option)}` : 'Вложить'}
      </button>
    </form>
  )
}

// Окно подтверждения действия. Повтор того же действия (двойное нажатие, ещё раз после «нет связи») —
// тот же номер запроса: сервер запишет одно (Р-13). Удалось — номер забыт
function ConfirmAct({
  ask,
  choiceId,
  busy,
  onClose,
  onDone,
}: {
  ask: Ask
  choiceId: string
  busy: MutableRefObject<boolean>
  onClose: () => void
  onDone: () => Promise<void>
}) {
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')

  async function confirm() {
    if (busy.current) return // синхронный замок: второе нажатие раньше перерисовки
    const request = requestFor(pending.get(choiceId) ?? null, ask.form, ulid)
    pending.set(choiceId, request)
    busy.current = true
    setSending(true)
    setError('')
    try {
      const res = await ask.run(request.requestId)
      if (!res.ok) return setError(res.error)
      pending.delete(choiceId)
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
        <p className="modal-question">{ask.question}</p>
        {ask.body.map((line, i) => (
          <p key={i}>{line}</p>
        ))}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="row">
          <button className="button" type="button" onClick={confirm} disabled={sending} autoFocus>
            {sending ? ask.busyLabel : ask.button}
          </button>
          <button className="button secondary" type="button" onClick={onClose} disabled={sending}>
            Отмена
          </button>
        </div>
      </div>
    </div>
  )
}
