// Карточка участника (Р-60) — по нажатию на имя в «Итогах» «Истории», в списке «Расчёта» и в «Участниках»:
// «Пари между вами» — счёт крупно, сколько пари и мой итог по ним, сами пари — свёрнутой строкой; «В пулах» — где
// один в плюсе, другой в минусе (таких нет — блока нет); «Угадал(а) 5 из 8» с основанием; самый большой выигрыш.
// Своя карточка — без первых двух. Всё — за всё время, по окончательным исходам (versusParts, с тестами);
// периоды «Истории» сюда не действуют. «Назад» и Esc — туда, откуда пришли (from). Вышедший и «выбывший» — с той
// же пометкой, что в «Участниках». Состояние — с сервера раз в 5 с (useRoom); нет связи — последнее известное
import { useCallback } from 'react'
import { formatDate } from '../rules/date'
import { savedEvents, savedOffers, savedSettlement, type SavedRoom } from '../store/db'
import { BackLink, useEscape } from './BackLink'
import { eventHref } from './eventParts'
import { Fold } from './Fold'
import { historyHref, historyItems, KIND_LABEL } from './historyParts'
import { HistoryRow } from './HistoryScreen'
import { memberMark } from './memberParts'
import { offerHref } from './offerParts'
import { membersHref } from './RoomView'
import { settleHref, signedPart } from './settleParts'
import { useRoom, useServerNow } from './useRoom'
import { duelText, guessedText, memberCard, scoreText, type BestWin, type CardFrom, type Duel, type MemberCard, type Score } from './versusParts'

const BACK: Record<CardFrom, (roomId: string) => string> = { history: historyHref, settle: settleHref, members: membersHref }

export function MemberScreen({ room, memberId, from, onUpdate }: { room: SavedRoom; memberId: string; from: CardFrom; onUpdate: (room: SavedRoom) => void }) {
  const { sync, clock } = useRoom(room, onUpdate)
  const now = useServerNow(clock)
  const back = BACK[from](room.id)

  useEscape(
    useCallback(() => {
      location.hash = back
    }, [back]),
  )

  const member = room.members.find((m) => m.id === memberId)
  if (!member) {
    return (
      <div className="card">
        <BackLink href={back} />
        {sync.state === 'fail' && <p className="error">{sync.text}</p>}
        <p className="hint">{sync.state === 'busy' ? 'Загружаю…' : 'Нет такого участника'}</p>
      </div>
    )
  }

  const card = memberCard(room, memberId, savedEvents(room), savedOffers(room), now)
  const mark = memberMark(member)
  return (
    <div className="card room member-card">
      <BackLink href={back} />
      <h2 className="room-title">
        {member.name} {memberId === room.memberId && <span className="badge muted">вы</span>} {mark && <span className="badge muted">{mark}</span>}
      </h2>
      {sync.state === 'fail' && <p className="error">{sync.text}</p>}
      <p className="hint">За всё время, по окончательным исходам. Выбор «Квартал · Год» в «Истории» здесь не действует.</p>
      <div className="member-parts">
        {card.duel && <DuelBlock room={room} duel={card.duel} name={member.name} now={now} />}
        <div className="member-facts">
          {card.pools && <PoolsBlock score={card.pools} name={member.name} />}
          <GuessedBlock guessed={card.guessed} />
          <BestBlock room={room} best={card.best} />
        </div>
      </div>
    </div>
  )
}

// «Вы 5 : 3 Боря», «8 пари между вами, 1 — на обещание», «+300 ₽ — ваш итог по 7 пари»; список — те же строки, что
// в «Истории», новые сверху
function DuelBlock({ room, duel, name, now }: { room: SavedRoom; duel: Duel; name: string; now: number }) {
  const count = duel.offers.length
  const paid = count - duel.promises
  const money = signedPart({ amount: duel.money, events: 0, offers: paid }, room.currency)
  return (
    <section className="settle-top member-duel" aria-label="Пари между вами">
      <h3>Пари между вами</h3>
      {count === 0 ? (
        <p>Пари между вами ещё не было</p>
      ) : (
        <>
          <p className="settle-big">{scoreText('Вы', duel.score, name)}</p>
          <p className="hint">{duelText(duel)}</p>
          <p>
            <strong className={money.tone}>{money.sum}</strong> <span className="hint">— ваш итог{paid > 0 ? ' ' + money.basis : ': все пари на обещание'}</span>
          </p>
          <Fold title="Список пари">
            <ul className="history-rows">
              {historyItems(room, [], duel.offers, now, [], [], savedSettlement(room)?.promises ?? []).map((x) => (
                <HistoryRow key={x.id} room={room} item={x} />
              ))}
            </ul>
          </Fold>
        </>
      )}
    </section>
  )
}

function PoolsBlock({ score, name }: { score: Score; name: string }) {
  return (
    <section className="settle-top" aria-label="В пулах">
      <p className="member-fact">{scoreText('В пулах — вы', score, name)}</p>
      <p className="hint">пулы, где один из вас в плюсе, а другой в минусе</p>
    </section>
  )
}

function GuessedBlock({ guessed }: { guessed: MemberCard['guessed'] }) {
  const text = guessedText(guessed)
  return (
    <section className="settle-top" aria-label="Угадал(а)">
      {text ? (
        <>
          <p className="member-fact">{text.head}</p>
          <p className="hint">{text.basis}</p>
        </>
      ) : (
        <p>Законченных пулов и пари пока нет</p>
      )}
    </section>
  )
}

function BestBlock({ room, best }: { room: SavedRoom; best: BestWin | null }) {
  return (
    <section className="settle-top" aria-label="Самый большой выигрыш">
      <h3>Самый большой выигрыш</h3>
      {best ? (
        <>
          <p className="member-fact win">{signedPart({ amount: best.amount, events: 0, offers: 0 }, room.currency).sum}</p>
          <a className="member-link member-win" href={best.kind === 'event' ? eventHref(room.id, best.id) : offerHref(room.id, best.id)}>
            {best.condition}
          </a>
          <p className="hint">
            {KIND_LABEL[best.kind]} · {formatDate(best.at)}
          </p>
        </>
      ) : (
        <p>Выигрышей пока нет</p>
      )}
    </section>
  )
}
