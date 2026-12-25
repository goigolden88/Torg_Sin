// «Мои комнаты»: список своих комнат и открытое — создание или комната. Над списком — «Сводка» (Р-50,
// #168): что ждёт вас во всех комнатах, по копиям на устройстве. У комнаты, где участник —
// член суда и ещё не голосовал, — значок «вы в суде» (по последнему ответу комнаты; копии старше
// 5 минут при открытии спрашиваются у сервера один раз — useSavedRooms); время копии, копия старше недели —
// подсвечена «данные от … — откройте, чтобы обновить». Закрытая комната (Р-43) — с пометкой «закрыта»,
// внизу списка.
// Список или открытое — на любой ширине одно из двух (класс .open у .rooms): комнаты на компьютере —
// в меню слева (#167, Р-50), рядом с открытым списка нет. Под списком — «Вставить ссылку» (PasteLink):
// у приложения с экрана «Домой» адресной строки нет; она же — своим экраном #/paste из меню.
// Над комнатами — поданные, но не впущенные заявки этого телефона (Р-65, useSavedJoins): в меню и «Сводке»
// их нет — заявка ещё не комната
import { useCallback, useState, type ReactNode } from 'react'
import { currencyLabel } from '../rules/currency'
import type { DeviceLink, InviteLink } from '../rules/link'
import { savedEvents, savedLots, savedOffers, savedSettlement, type SavedJoin, type SavedRoom } from '../store/db'
import { BackLink, useEscape } from './BackLink'
import { choiceHref } from './choiceParts'
import { ChoiceScreen } from './ChoiceScreen'
import { ClaimDevice } from './ClaimDevice'
import { roomAwaitsMyVote } from './courtParts'
import { CreateRoom } from './CreateRoom'
import { eventHref } from './eventParts'
import { EventScreen } from './EventScreen'
import { HistoryScreen } from './HistoryScreen'
import { FORGET_CONFIRM, joinHref, joinStatusText, pendingJoins } from './joinParts'
import { JoinRoom } from './JoinRoom'
import { lotHref } from './lotParts'
import { LotScreen } from './LotScreen'
import { closedLast, roomClosed } from './memberParts'
import { MemberScreen } from './MemberScreen'
import type { DisputeKind } from './disputeParts'
import { NewDispute } from './NewDispute'
import { offerHref } from './offerParts'
import { OfferScreen } from './OfferScreen'
import { PasteLink } from './PasteLink'
import { RoomFeed } from './RoomFeed'
import { RoomView } from './RoomView'
import { balanceNote } from './settleParts'
import { SettleScreen } from './SettleScreen'
import { Summary } from './Summary'
import { copyNote } from './summaryParts'
import { roomClock } from './useRoom'
import { useSavedJoins } from './useSavedJoins'
import type { SavedRooms } from './useSavedRooms'
import type { CardFrom } from './versusParts'

export type RoomsView =
  | { kind: 'list' }
  | { kind: 'new' }
  | { kind: 'paste' } // «Вставить ссылку» из меню (#167)
  | { kind: 'room'; id: string; tab?: 'members' } // комната: лента; tab — вкладка «Участники» (#169)
  // «Новый спор» в комнате id (#172): dispute — вид в переключателе; repeat — «Повторить» торг (Р-37)
  | { kind: 'new-dispute'; id: string; dispute: DisputeKind; repeat?: string }
  | { kind: 'event'; id: string; event: string; side?: string } // событие комнаты id; side — исход с карточки ленты
  | { kind: 'offer'; id: string; offer: string } // пари комнаты id
  | { kind: 'lot'; id: string; lot: string } // лот комнаты id (Р-38)
  | { kind: 'choice'; id: string; choice: string } // выбор комнаты id (Р-39)
  | { kind: 'settle'; id: string } // «Расчёт» комнаты id
  | { kind: 'history'; id: string } // «История» комнаты id
  | { kind: 'member'; id: string; member: string; from: CardFrom } // карточка участника (Р-60); from — куда «Назад»
  | { kind: 'join'; link: InviteLink } // по ссылке-приглашению
  | { kind: 'device'; link: DeviceLink } // по ссылке для другого устройства
  | { kind: 'bad-link'; text: string } // ссылка не разобралась

// Открытая комната адреса (комната, её событие, пари, «Расчёт»…) — для меню и шапки; не в комнате — null
export function openRoomId(view: RoomsView): string | null {
  return 'id' in view ? view.id : null
}

export function Rooms({ view, saved }: { view: RoomsView; saved: SavedRooms }) {
  const { rooms, storeError, upsert, remove } = saved
  const { joins, forget } = useSavedJoins(view.kind === 'list', upsert)
  const pending = pendingJoins(joins ?? [], rooms ?? [])

  const wide =
    view.kind === 'event' ||
    view.kind === 'offer' ||
    view.kind === 'lot' ||
    view.kind === 'choice' ||
    view.kind === 'new-dispute' ||
    view.kind === 'settle' ||
    view.kind === 'history' ||
    view.kind === 'member'
  const inRoom = view.kind === 'room' || wide
  const openId = openRoomId(view)
  const open = rooms?.find((r) => r.id === openId)
  // Событие, пари, лот, выбор, их формы, «Расчёт», «История» и карточка участника (.wide) — «Назад» виден и на
  // компьютере и ведёт в комнату (с карточки — откуда пришли); у самой комнаты и форм входа на компьютере «Назад» не нужен — комнаты в меню слева

  // «Сейчас» устройства для «Сводки» и свежести копий: экран перерисовывается при каждом обновлении
  // комнат, отдельного опроса нет (Р-50)
  const now = Date.now()

  return (
    <div className={'screen rooms' + (view.kind === 'list' ? '' : ' open') + (wide ? ' wide' : '')}>
      {view.kind === 'list' && rooms && rooms.length > 0 && <Summary rooms={rooms} now={now} />}
      <div className="split">
        <section className="list">
          <h2 className="list-head">Мои комнаты</h2>
          {storeError && <p className="error">{storeError}</p>}
          <a className="button" href="#/new" aria-current={view.kind === 'new' ? 'page' : undefined}>
            Создать комнату
          </a>
          {rooms === null || (rooms.length === 0 && joins === null) ? (
            <p className="hint">Загружаю…</p>
          ) : rooms.length === 0 && pending.length === 0 ? (
            <div className="card">
              <p className="empty">Комнат пока нет.</p>
              <p className="hint">
                Войти в комнату — по ссылке от ведущего: откройте её или вставьте в „Вставить ссылку“ ниже. Комната уже есть в другом
                браузере — вставьте её „Ссылку для другого устройства“. Создать свою — кнопкой выше: нужен пароль компании.
              </p>
            </div>
          ) : (
            <ul className="room-list">
              {pending.map((j) => (
                <JoinRow key={j.roomId} join={j} onForget={forget} />
              ))}
              {closedLast(rooms).map((r) => {
                const copy = copyNote(r, now)
                return (
                  <li key={r.id}>
                    <a className={'room-item' + (copy.stale ? ' stale' : '')} href={'#/room/' + r.id} aria-current={r.id === openId ? 'page' : undefined}>
                      <span className="room-name">
                        {r.name}
                        {roomAwaitsMyVote(r, savedEvents(r), savedOffers(r), savedLots(r)) && <span className="badge court-badge">вы в суде</span>}
                        {roomClosed(r) && <span className="badge muted">закрыта</span>}
                      </span>
                      <span className="hint">
                        {currencyLabel(r.currency)} · {participants(r.members.length)}
                        {r.hostId === r.memberId ? ' · вы ведущий' : ''}
                        {copy.stale ? '' : ' · ' + copy.text}
                      </span>
                      <RoomBalance room={r} />
                      {copy.stale && <span className="room-stale">{copy.text}</span>}
                    </a>
                  </li>
                )
              })}
            </ul>
          )}
          {view.kind === 'list' && <PasteLink roomIds={rooms?.map((r) => r.id) ?? []} />}
        </section>
        <section className="detail">
          {view.kind === 'new' ? (
            <CreateRoom onCreated={upsert} />
          ) : view.kind === 'paste' ? (
            <>
              <BackLink />
              <PasteLink roomIds={rooms?.map((r) => r.id) ?? []} autoFocus />
            </>
          ) : view.kind === 'join' ? (
            <JoinRoom key={hashOf(view.link)} link={view.link} onJoined={upsert} />
          ) : view.kind === 'device' ? (
            <ClaimDevice key={hashOf(view.link)} link={view.link} onClaimed={upsert} />
          ) : view.kind === 'bad-link' ? (
            <div className="card">
              <BackLink />
              <p className="error">{view.text}</p>
            </div>
          ) : inRoom ? (
            !open ? (
              <div className="card">
                <BackLink />
                <p className="hint">{rooms === null ? 'Загружаю…' : 'Этой комнаты на устройстве нет.'}</p>
              </div>
            ) : view.kind === 'event' ? (
              <Split room={open} current={eventHref(open.id, view.event)}>
                <EventScreen key={open.id + '/' + view.event + '/' + (view.side ?? '')} room={open} eventId={view.event} side={view.side} onUpdate={upsert} />
              </Split>
            ) : view.kind === 'new-dispute' ? (
              <NewDispute
                key={open.id + '/' + view.dispute + '/' + (view.repeat ?? '')}
                room={open}
                dispute={view.dispute}
                repeat={view.repeat}
                onUpdate={upsert}
              />
            ) : view.kind === 'offer' ? (
              <Split room={open} current={offerHref(open.id, view.offer)}>
                <OfferScreen key={open.id + '/' + view.offer} room={open} offerId={view.offer} onUpdate={upsert} />
              </Split>
            ) : view.kind === 'lot' ? (
              <Split room={open} current={lotHref(open.id, view.lot)}>
                <LotScreen key={open.id + '/' + view.lot} room={open} lotId={view.lot} onUpdate={upsert} />
              </Split>
            ) : view.kind === 'choice' ? (
              <Split room={open} current={choiceHref(open.id, view.choice)}>
                <ChoiceScreen key={open.id + '/' + view.choice} room={open} choiceId={view.choice} onUpdate={upsert} />
              </Split>
            ) : view.kind === 'settle' ? (
              <SettleScreen key={open.id} room={open} onUpdate={upsert} />
            ) : view.kind === 'history' ? (
              <HistoryScreen key={open.id} room={open} onUpdate={upsert} />
            ) : view.kind === 'member' ? (
              <MemberScreen key={open.id + '/' + view.member} room={open} memberId={view.member} from={view.from} onUpdate={upsert} />
            ) : (
              <RoomView key={open.id} room={open} tab={view.kind === 'room' && view.tab === 'members' ? 'members' : 'feed'} onUpdate={upsert} onLeft={remove} />
            )
          ) : null}
        </section>
      </div>
    </div>
  )
}

// Заявка этого телефона (Р-65): строка ведёт на экран ожидания — там же и «Попроситься снова»;
// убрать можно любую (Р-67): отклонённую — сразу, ждущую — с вопросом: впустят — она комнату уже не откроет
function JoinRow({ join, onForget }: { join: SavedJoin; onForget: (join: SavedJoin) => void }) {
  const rejected = join.status === 'rejected'
  const [asked, setAsked] = useState(false)
  // Отклонили, пока вопрос открыт, — спрашивать больше не о чем
  const asking = asked && !rejected
  useEscape(
    useCallback(() => setAsked(false), []),
    asking,
  )
  return (
    <li className="join-item">
      <a className="room-item" href={joinHref(join)}>
        <span className="room-name">{join.roomName}</span>
        <span className="hint">ведущий — {join.hostName}</span>
        <span className={'join-status' + (rejected ? ' rejected' : '')}>{joinStatusText(join)}</span>
      </a>
      {asking ? (
        <div className="confirm" role="group" aria-label={`Убрать заявку в комнату «${join.roomName}»?`}>
          <p>{FORGET_CONFIRM}</p>
          <div className="row">
            <button className="button" type="button" onClick={() => onForget(join)}>
              Убрать
            </button>
            <button className="button secondary" type="button" onClick={() => setAsked(false)}>
              Оставить
            </button>
          </div>
        </div>
      ) : (
        <button
          className="button secondary"
          type="button"
          onClick={() => (rejected ? onForget(join) : setAsked(true))}
          aria-label={`Убрать заявку в комнату «${join.roomName}»`}
        >
          Убрать
        </button>
      )}
    </li>
  )
}

// Раскладка «лента + открытое» (Р-50, #169): на компьютере (от 1024 px) слева — лента комнаты одной
// колонкой, открытый спор отмечен; справа — экран спора. На телефоне и планшете ленты рядом нет (CSS):
// экран спора — как был. Часы — общие часы комнаты (их ведёт экран спора, useRoom)
function Split({ room, current, children }: { room: SavedRoom; current: string; children: ReactNode }) {
  return (
    // В разметке спор — первым (Tab и чтец экрана — сначала открытое), лента — второй; слева её ставит CSS
    <div className="room-split">
      <div className="room-split-open">{children}</div>
      <aside className="room-split-feed" aria-label={'Лента комнаты «' + room.name + '»'}>
        <a className="room-split-head" href={'#/room/' + room.id}>
          {room.name}
        </a>
        <RoomFeed room={room} clock={roomClock(room.id)} current={current} compact />
      </aside>
    </div>
  )
}

// «вы должны 300 ₽» / «вам должны 900 ₽» — по своду из последнего ответа комнаты; баланс ноль — ничего
function RoomBalance({ room }: { room: SavedRoom }) {
  const note = balanceNote(savedSettlement(room), room.memberId, room.currency)
  if (!note) return null
  return <span className={'room-balance ' + (note.startsWith('вы должны') ? 'loss' : 'win')}>{note}</span>
}

// Другая ссылка — экран заново, со своим состоянием
function hashOf(link: InviteLink | DeviceLink): string {
  return JSON.stringify(link)
}

function participants(n: number): string {
  const tens = n % 100
  const ones = n % 10
  const word = tens >= 11 && tens <= 14 ? 'участников' : ones === 1 ? 'участник' : ones >= 2 && ones <= 4 ? 'участника' : 'участников'
  return `${n} ${word}`
}
