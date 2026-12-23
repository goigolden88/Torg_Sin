// Карточка участника (Р-60): личный счёт «вы против друга», «угадал(а)» и самый большой выигрыш. Считается на
// сайте за всё время, только по окончательным исходам — тем же, что в «Итогах»: пулы и суммы — из точек графика
// итогов (totalsSeries), пари — ещё и по исходу, потому что на обещание (Р-44) точек не даёт. Отменённое судом,
// отозванное и «без игры» не считаются; лоты и выбор — не угадывание, их здесь нет.
// Чистые функции без DOM — с тестами (versusParts.test.ts)
import { plural } from '../rules/currency'
import type { EventView, OfferView } from '../rules/protocol'
import type { SavedRoom } from '../store/db'
import { offerPastNow, totalsSeries, type TotalsPoint } from './historyParts'
import { offerOutcomeOf, sideMember } from './offerParts'

// Откуда открыли карточку — туда ведёт «Назад»: «История», «Расчёт», «Участники»
export type CardFrom = 'history' | 'settle' | 'members'

// Адрес карточки участника
export function memberHref(roomId: string, memberId: string, from: CardFrom): string {
  return `#/room/${roomId}/member/${encodeURIComponent(memberId)}?from=${from}`
}

// ?from= из адреса; нет или незнакомое (прямая ссылка) — «История»
export function cardFrom(value: string | undefined): CardFrom {
  return value === 'settle' || value === 'members' ? value : 'history'
}

// Счёт двоих: сколько у меня, сколько у него
export type Score = { mine: number; theirs: number }

// Угадано right из total законченных
export type Guessed = { right: number; total: number }

// Пари между нами: счёт, сами пари, сколько из них на обещание, мой итог по остальным
export type Duel = { score: Score; offers: OfferView[]; promises: number; money: number }

// Самый большой выигрыш: спор, когда стал окончательным, чистый плюс
export type BestWin = { kind: 'event' | 'offer'; id: string; condition: string; at: number; amount: number }

export type MemberCard = {
  duel: Duel | null // своя карточка — null
  pools: Score | null // пулы, где один из нас в плюсе, а другой в минусе; таких нет или карточка своя — null
  guessed: { pools: Guessed; offers: Guessed }
  best: BestWin | null
}

// Окончательное пари: кто прав и кто нет
type Decided = { offer: OfferView; winner: string; loser: string }

function decidedOffers(room: SavedRoom, offers: readonly OfferView[], now: number): Decided[] {
  return offers.flatMap((offer) => {
    if (!offer.accepted || offerPastNow(room, offer, now) === null) return []
    const out = offerOutcomeOf(room, offer, now)
    if (out?.phase !== 'final' || !out.approved) return []
    const { winner } = out.approved
    return [{ offer, winner: sideMember(offer, winner), loser: sideMember(offer, winner === 'author' ? 'taker' : 'author') }]
  })
}

// Итог участника в споре; не участвовал или остался при своих — ноль (в точке таких изменений нет)
function netIn(point: TotalsPoint, memberId: string): number {
  return point.changes[memberId] ?? 0
}

// Карточка участника memberId глазами room.memberId на now (время сервера)
export function memberCard(room: SavedRoom, memberId: string, events: readonly EventView[], offers: readonly OfferView[], now: number): MemberCard {
  const me = room.memberId
  const points = totalsSeries(room, events, offers, now)
  const pools = points.filter((p) => p.kind === 'event')
  const own = decidedOffers(room, offers, now).filter((d) => d.winner === memberId || d.loser === memberId)

  // Пул, где участник остался при своих, не считается вовсе
  const poolNets = pools.map((p) => netIn(p, memberId)).filter((n) => n !== 0)
  const guessed = {
    pools: { right: poolNets.filter((n) => n > 0).length, total: poolNets.length },
    offers: { right: own.filter((d) => d.winner === memberId).length, total: own.length },
  }
  const best = bestWin(points, memberId)
  if (memberId === me) return { duel: null, pools: null, guessed, best }

  const between = own.filter((d) => d.winner === me || d.loser === me)
  const ids = new Set(between.map((d) => d.offer.id))
  const won = between.filter((d) => d.winner === me).length
  const duel: Duel = {
    score: { mine: won, theirs: between.length - won },
    offers: between.map((d) => d.offer),
    promises: between.filter((d) => d.offer.promise).length,
    money: points.filter((p) => p.kind === 'offer' && ids.has(p.id)).reduce((sum, p) => sum + netIn(p, me), 0),
  }
  const mine = pools.filter((p) => netIn(p, me) > 0 && netIn(p, memberId) < 0).length
  const theirs = pools.filter((p) => netIn(p, me) < 0 && netIn(p, memberId) > 0).length
  return { duel, pools: mine + theirs > 0 ? { mine, theirs } : null, guessed, best }
}

// Наибольший чистый плюс в одном пуле или пари на деньги; точки — по времени: поровну — более поздний
function bestWin(points: readonly TotalsPoint[], memberId: string): BestWin | null {
  let best: BestWin | null = null
  for (const p of points) {
    const amount = netIn(p, memberId)
    if ((p.kind === 'event' || p.kind === 'offer') && amount > 0 && amount >= (best?.amount ?? 0)) {
      best = { kind: p.kind, id: p.id, condition: p.condition, at: p.at, amount }
    }
  }
  return best
}

// «Вы 5 : 3 Боря»; start — «Вы» или «В пулах — вы». Пробелы у счёта неразрывные: перенос — только перед именем
export function scoreText(start: string, score: Score, name: string): string {
  return `${start} ${score.mine} : ${score.theirs} ${name}`
}

// «8 пари между вами», с обещаниями — «8 пари между вами, 1 — на обещание»
export function duelText({ offers, promises }: Pick<Duel, 'offers' | 'promises'>): string {
  return `${offers.length} пари между вами` + (promises > 0 ? `, ${promises} — на обещание` : '')
}

// «Угадал(а) 5 из 8» и основание «3 из 5 пулов, 2 из 3 пари» (чего не было — без него); считать нечего — null
export function guessedText({ pools, offers }: MemberCard['guessed']): { head: string; basis: string } | null {
  const total = pools.total + offers.total
  if (total === 0) return null
  const parts = [
    pools.total > 0 ? `${pools.right} из ${pools.total} ${plural(BigInt(pools.total), ['пула', 'пулов', 'пулов'])}` : '',
    offers.total > 0 ? `${offers.right} из ${offers.total} пари` : '',
  ]
  return { head: `Угадал(а) ${pools.right + offers.right} из ${total}`, basis: parts.filter(Boolean).join(', ') }
}
