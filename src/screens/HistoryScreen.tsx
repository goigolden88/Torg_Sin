// Экран «История» комнаты (Р-11, этап 5): сверху выбор «Квартал · Год · Всё время» (Р-59, Seasons) и «Итоги» —
// участники по убыванию итога по окончательным событиям и пари (за всё время — свод расчёта из ответа комнаты,
// свода нет — блока нет; за квартал и год — из точек графика); под ними — свёрнутыми строками «График итогов»
// (Р-57, TotalsChart; меньше двух окончательных споров — строки нет) и «Победители кварталов и лет»; под «Итогами» и под
// победителями — «Позвать в чат» с местами (Р-62); ниже — прошедшие события, пари,
// лоты и выборы, новое сверху: условие, исход, мой результат, дата. Переключатель «Все / С моим участием».
// Нажатие — тот же экран события, пари, лота или выбора; «Назад» с него ведёт сюда. Что прошедшее — historyParts (с тестами).
// Состояние — с сервера раз в 5 с (useRoom); нет связи — последнее известное. В самом низу — «Участники:
// вышел, «выбыл», ведение, закрытие комнаты» (Life, Р-40, Р-41, Р-42, Р-43): строки «вышел», «пометил „выбыл“», «снял
// „выбыл“», «передал ведение», «взял ведение», «закрыл комнату», «открыл комнату снова» по журналу комнаты.
// Пари на обещание (Р-44) — исход с проигравшим, его обещанием и исполнением из «Расчёта»
import { useCallback, useEffect, useState } from 'react'
import { fetchBackup } from '../api'
import { formatDate, formatDateTime } from '../rules/date'
import type { ChatNews } from '../rules/chat'
import type { LogEntry } from '../rules/room'
import { savedChoices, savedEvents, savedLots, savedOffers, savedSettlement, type SavedRoom } from '../store/db'
import { BackLink, useEscape } from './BackLink'
import { ChatButton } from './ChatButton'
import { choiceHref } from './choiceParts'
import { eventHref } from './eventParts'
import { historyItems, KIND_LABEL, myResultText, onlyMine, totalsSeries, type HistoryItem, type TotalsPoint } from './historyParts'
import { Leaders } from './Leaders'
import { lotHref } from './lotParts'
import { lifeItems, mayCallChat } from './memberParts'
import { offerHref } from './offerParts'
import {
  chosenNews,
  emptyText,
  finishedNews,
  openingPeriod,
  PERIOD_KINDS,
  periodPoints,
  periodText,
  periodTotals,
  quarterOf,
  seasonResults,
  seasonsCount,
  winnersText,
  yearOf,
  type MemberTotal,
  type PeriodKind,
  type SeasonResult,
} from './seasonParts'
import { TotalsChart } from './TotalsChart'
import { useRoom, useServerNow } from './useRoom'

export function HistoryScreen({ room, onUpdate }: { room: SavedRoom; onUpdate: (room: SavedRoom) => void }) {
  const { sync, clock } = useRoom(room, onUpdate)
  const now = useServerNow(clock)
  const [mine, setMine] = useState(false)
  const back = '#/room/' + room.id

  useEscape(
    useCallback(() => {
      location.hash = back
    }, [back]),
  )

  const all = historyItems(room, savedEvents(room), savedOffers(room), now, savedLots(room), savedChoices(room), savedSettlement(room)?.promises ?? [])
  const shown = onlyMine(all, mine)

  return (
    <div className="card room history">
      <BackLink href={back} />
      <h2 className="room-title">История — {room.name}</h2>
      {sync.state === 'fail' && <p className="error">{sync.text}</p>}
      <Seasons room={room} past={all} now={now} fresh={clock !== null} offline={sync.state === 'fail'} />
      <section className="history-list" aria-label="Прошедшее">
        <h3>Прошедшие события, пари, лоты и выборы</h3>
        {all.length === 0 ? (
          <p className="empty">{sync.state === 'busy' ? 'Загружаю…' : 'Прошедших событий, пари, лотов и выборов пока нет'}</p>
        ) : (
          <>
            <div className="chips history-filter" role="radiogroup" aria-label="Показать">
              <label className="chip">
                <input type="radio" name="history-filter" checked={!mine} onChange={() => setMine(false)} />
                <span>Все · {all.length}</span>
              </label>
              <label className="chip">
                <input type="radio" name="history-filter" checked={mine} onChange={() => setMine(true)} />
                <span>С моим участием · {onlyMine(all, true).length}</span>
              </label>
            </div>
            {shown.length === 0 ? (
              <p className="empty">С вашим участием прошедших пока нет</p>
            ) : (
              <ul className="history-rows">
                {shown.map((x) => (
                  <HistoryRow key={x.kind + x.id} room={room} item={x} />
                ))}
              </ul>
            )}
          </>
        )}
      </section>
      <Life room={room} />
    </div>
  )
}

// «Участники»: кто вышел, кого ведущий пометил «выбыл» и с кого снял (Р-40, Р-41), кто передал и кто взял
// ведение (Р-42) — по журналу комнаты (копия
// участника, один раз при открытии: в ответе комнаты времени нет). Строк нет или журнал не пришёл — блока нет
function Life({ room }: { room: SavedRoom }) {
  const [log, setLog] = useState<LogEntry[]>([])
  const { server, id, key } = room
  useEffect(() => {
    let live = true
    void fetchBackup(server, id, key).then((res) => {
      if (live && res.ok) setLog(res.value.log)
    })
    return () => {
      live = false
    }
  }, [server, id, key])
  const items = lifeItems(room, log)
  if (items.length === 0) return null
  return (
    <section className="history-list history-life" aria-label="Участники">
      <h3>Участники: вышел, «выбыл», ведение, закрытие комнаты</h3>
      <ul className="members">
        {items.map((x) => (
          <li key={x.id} className="member">
            <span>{x.text}</span>
            <span className="hint">{formatDateTime(x.at)}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

// Строка прошедшего карточкой (Р-50, #174 — как окончательная в ленте): сверху «Пари · исход: Не сбылось» и
// дата, ниже условие, справа «ваш результат» числом его цветом («−300 ₽», «вы не участвовали»). Она же — в
// «Пари между вами» карточки участника (MemberScreen, Р-60)
export function HistoryRow({ room, item }: { room: SavedRoom; item: HistoryItem }) {
  const href =
    item.kind === 'event'
      ? eventHref(room.id, item.id)
      : item.kind === 'lot'
        ? lotHref(room.id, item.id)
        : item.kind === 'choice'
          ? choiceHref(room.id, item.id)
          : offerHref(room.id, item.id)
  const result = myResultText(item.mine, room.currency)
  const m = item.mine
  const won = m.kind === 'net' ? (m.amount > 0 ? true : m.amount < 0 ? false : null) : m.kind === 'promise' ? m.won : null
  const tone = won === true ? 'win' : won === false ? 'loss' : 'hint'
  return (
    <li>
      <a className="history-row" href={href}>
        <span className="history-outcome">
          {KIND_LABEL[item.kind]} · исход: {item.outcome}
        </span>
        <span className="history-date hint">{formatDate(item.at)}</span>
        <span className="history-name">{item.condition}</span>
        <span className="history-result">
          <span className="hint">Ваш результат: </span>
          <strong className={tone}>{result}</strong>
        </span>
      </a>
    </li>
  )
}

// Сезоны (Р-59): выбор «Квартал · Год · Всё время» (окончательных споров в комнате нет — без него), «Итоги» и
// график за выбранное, победители законченных кварталов и лет. Выбор при открытии — openingPeriod, один раз по ответу
// сервера; дальше меняет только человек. fresh — время сервера известно: до первого ответа часы телефона и
// старая копия могли бы выбрать не тот период, поэтому вместо «Итогов» — «Загружаю итоги…»; offline — связи нет:
// период по копии показан, но не закреплён. past — прошедшее
// комнаты: словам пустого периода. Вышедшему и «выбывшему» «Позвать в чат» нет (mayCallChat)
function Seasons({ room, past, now, fresh, offline }: { room: SavedRoom; past: readonly HistoryItem[]; now: number; fresh: boolean; offline: boolean }) {
  const [chosen, setChosen] = useState<PeriodKind | null>(null)
  const points = totalsSeries(room, savedEvents(room), savedOffers(room), now, savedLots(room), savedChoices(room))
  const settlement = savedSettlement(room)
  const total = settlement?.members ?? null
  if (points.length === 0) return total && <Totals room={room} members={total} />
  if (chosen === null && !fresh && !offline) return <p className="hint">Загружаю итоги…</p>
  const { kind, keep } = openingPeriod(chosen, points, now, fresh)
  if (keep !== chosen) setChosen(keep)

  const period = kind === 'quarter' ? quarterOf(now) : kind === 'year' ? yearOf(now) : null
  const shown = period ? periodPoints(room, points, period) : points
  const members = period ? periodTotals(shown) : total
  const call = mayCallChat(room)
  return (
    <>
      <div className="season-pick">
        <div className="seg" role="group" aria-label="Итоги за">
          {PERIOD_KINDS.map((p) => (
            <button key={p.kind} className="seg-button" type="button" aria-pressed={p.kind === kind} onClick={() => setChosen(p.kind)}>
              {p.label}
            </button>
          ))}
        </div>
        <p className="hint">{periodText(kind, now)}</p>
      </div>
      {members && (
        <Totals
          key={kind} // сменили период — «Скопировано» от прошлого не остаётся
          room={room}
          members={members}
          none={kind === 'all' ? undefined : emptyText(kind, past, now)}
          news={call ? chosenNews(room, period, shown, members) : null}
        />
      )}
      <TotalsFold room={room} points={shown} period={period ? period.title : 'all'} />
      <Winners room={room} results={seasonResults(room, points, now)} news={call ? finishedNews(room, points, now) : null} />
    </>
  )
}

// «Итоги»: участники по убыванию итога — общий список с «Расчётом» (Leaders, #195): место, имя (свой —
// пометкой «вы»), итог с основанием. За всё время — из свода (свода нет — блока нет), за квартал и год — из
// точек графика; споров за период нет — вместо списка none. news — сообщение с местами для «Позвать в чат» (Р-62;
// звать не с чем — кнопки нет)
function Totals({ room, members, none, news }: { room: SavedRoom; members: readonly MemberTotal[]; none?: string; news?: ChatNews | null }) {
  return (
    <section className="history-totals" aria-label="Итоги">
      <h3>Итоги</h3>
      {members.length === 0 && none ? (
        <p className="empty">{none}</p>
      ) : (
        <>
          <p className="hint">По окончательным событиям и пари</p>
          <Leaders room={room} members={members} from="history" />
          {news && <ChatButton room={room} screen={{ kind: 'history' }} news={news} />}
        </>
      )}
    </section>
  )
}

// «Победители кварталов и лет» (Р-59, Р-62): свёрнутой строкой под графиком — законченные кварталы и годы, новые
// сверху; нет ни одного со спорами — строки нет. Под списком — «Позвать в чат» за последний законченный (news)
function Winners({ room, results, news }: { room: SavedRoom; results: readonly SeasonResult[]; news: ChatNews | null }) {
  const [open, setOpen] = useState(false)
  if (results.length === 0) return null
  return (
    <details className="totals-fold season-winners" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="more-toggle">
        <span className="more-toggle-text">
          Победители кварталов и лет
          <span className="hint">{seasonsCount(results)}</span>
        </span>
        <span className="more-toggle-mark" aria-hidden="true">
          {open ? '▴' : '▾'}
        </span>
      </summary>
      <ul className="season-list">
        {results.map((r) => (
          <li key={r.period.title}>
            <strong>{r.period.title}</strong> — {winnersText(room, r.winners)}
          </li>
        ))}
      </ul>
      {news && <ChatButton room={room} screen={{ kind: 'history' }} news={news} />}
    </details>
  )
}

// Шире телефона (ступень 600 px) «График итогов» открыт сразу
const WIDE = '(min-width: 600px)'

// «График итогов» (Р-57): свёрнутой строкой под «Итогами» — на телефоне свёрнут, шире развёрнут; меньше
// двух окончательных споров, изменивших итоги, за период — строки нет. Точки — totalsSeries (historyParts), за
// квартал и год — periodPoints (seasonParts). period — что выбрано: сменили — график начат заново
function TotalsFold({ room, points, period }: { room: SavedRoom; points: readonly TotalsPoint[]; period: string }) {
  const [open, setOpen] = useState(() => window.matchMedia(WIDE).matches)
  if (points.length < 2) return null
  return (
    <details className="totals-fold" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="more-toggle">
        <span className="more-toggle-text">
          График итогов
          <span className="hint">окончательных споров — {points.length}</span>
        </span>
        <span className="more-toggle-mark" aria-hidden="true">
          {open ? '▴' : '▾'}
        </span>
      </summary>
      {/* Свёрнут — рисунка нет: подписи меряются только на видимом */}
      {open && <TotalsChart key={period} room={room} points={points} />}
    </details>
  )
}
