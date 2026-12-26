// Апелляция и суд на сайте (этап 4, Р-05, Р-24, Р-25): вид с сервера → состояние для правил appeal.ts,
// чтобы кнопки решали те же проверки, что у сервера (checkAppeal, checkJoin, checkCourtVote,
// checkReplace), на часах сервера; «вы в суде» — член суда, который ещё не голосовал; и кто решит исход
// после возражения (objectionNote). Считают правила, здесь — только перенос полей ответа. Без разметки: её — CourtBlock
import { appealBlock, courtVerdict, SAME_CHANGE, type CourtCase, type CourtRoom } from '../rules/appeal'
import type { ChatNews } from '../rules/chat'
import { hostDecides, votersAmong, type EventState } from '../rules/event'
import type { AppealView, CourtVerdict, CourtView, EventView, LotView, OfferView, TimesView } from '../rules/protocol'
import type { SavedRoom } from '../store/db'

type WithCourt = { appeal?: AppealView | null; court?: CourtView | null } | null

// Событие с сервера → состояние для правил: предложение, возражения, согласия, решение ведущего и голоса
// — из исхода; номера запросов сайту не приходят (пусто). Участники на миг первого возражения — это
// голосующие из ответа: eventVoters из них отберёт их же. Тогда eventOutcome на часах сервера даёт то же
// утверждение, что сервер, — от него checkAppeal узнаёт, можно ли подать
export function eventState(e: EventView, hostId: string): EventState {
  const o = e.outcome
  const req = <T>(x: T) => ({ ...x, requestId: '' })
  return {
    id: e.id,
    at: e.at,
    authorId: e.authorId,
    condition: e.condition,
    check: e.check,
    outcomes: e.outcomes,
    closesAt: e.closesAt,
    expectedAt: e.expectedAt,
    subjectId: e.subjectId,
    subjectRule: e.subjectRule,
    requestId: '',
    clarifications: e.clarifications,
    bets: e.bets.map((b) => ({ ...b, event: e.id, requestId: '' })),
    cancelled: e.cancelled,
    hostId,
    closedAt: e.closedAt ?? null,
    withdrawn: [], // снятые «ещё не известно» (Р-27) правилам апелляции не нужны
    proposal: o ? req(o.proposal) : null,
    objections: o ? o.objections.map(req) : [],
    agreements: o ? o.agreements.map(req) : [],
    decision: o?.decision ? req(o.decision) : null,
    votes: o ? o.votes.map(req) : [],
    members: o ? [...o.voters] : [],
    // Сроки события (Р-35), закреплённые при создании; сервер до темпа поля не шлёт — правила берут обычные
    ...(e.times && { times: e.times }),
  }
}

// Кто решит исход, если возразить сейчас, — для окна «Возразить против…»: ведущий (hostDecides — по ведущему
// на миг создания события, Р-42), голосование или никто: ставили все или не ставил только предмет спора. До
// возражения голосующих в ответе нет — считает правило votersAmong по участникам комнаты; возражение уже есть —
// голосующие из ответа. Голосовать некому, а суд уже собран (впустили нового участника) — решит суд
export function objectionWay(room: SavedRoom, e: EventView): 'host' | 'vote' | 'court' | 'nobody' {
  const roles = { bets: e.bets, subjectId: e.subjectId, hostId: e.hostId ?? room.hostId }
  if (hostDecides(roles)) return 'host'
  const o = e.outcome
  const voters = o && o.objections.length > 0 ? o.voters : votersAmong(roles, room.members.map((m) => m.id))
  if (voters.length > 0) return 'vote'
  return o?.court ? 'court' : 'nobody'
}

// Окно «Возразить против…» — строками: причина и что будет дальше (objectionWay)
export function objectionNote(room: SavedRoom, e: EventView, reason: string): string[] {
  const way = objectionWay(room, e)
  if (way === 'nobody') {
    return [
      `Причина: ${reason}. Возражение не отозвать.`,
      'Голосовать и судить некому: все ставили или предмет спора. Ведущий сможет отменить событие с причиной.',
    ]
  }
  const who = way === 'host' ? 'ведущий' : way === 'court' ? 'суд' : 'голосование не ставивших'
  return [`Причина: ${reason}. Возражение не отозвать; исход решит ${who}.`]
}

// Дело суда из ответа (appeal и court у исхода) → CourtCase для правил: зерно, кандидаты (порядок
// жребия — drawCourt даёт его же), миг жребия, ведущий; принятые записи — голоса мест и досрочные
// замены ведущим (замены по сроку courtState считает сам), по времени; срок места — срок суда цели (times,
// Р-35; у цели до темпа поля нет — и у дела нет, как у сервера). Суда нет — null
export function courtCaseOf(target: string, out: WithCourt, hostId: string, times?: TimesView): CourtCase | null {
  const c = out?.court
  if (!c) return null
  const acts: CourtCase['acts'] = []
  for (const s of c.seats) {
    const r = s.replaced
    if (r && r.by !== null) acts.push({ type: 'replace', id: 'replace:' + r.member, at: r.at, by: r.by, member: r.member, reason: r.reason ?? '' })
    if (s.vote) acts.push({ type: 'vote', ...s.vote })
  }
  // По времени; в один миг замена — раньше голоса заменившего
  acts.sort((a, b) => a.at - b.at || (a.type === b.type ? 0 : a.type === 'replace' ? -1 : 1))
  const a = out?.appeal ?? null
  return {
    ...(times && { seatTime: times.court }),
    target,
    appeal: a && { id: a.id, at: a.at, by: a.by, reason: a.reason, joined: a.joined.map((j) => ({ id: j.id, at: j.at, by: j.by })) },
    seed: c.seed,
    candidates: [...c.candidates],
    drawnAt: c.drawnAt,
    hostId,
    acts,
  }
}

// Голоса члена суда — в порядке исходов спора (#194): changes — исходы события, стороны пари («сбылось»,
// «не сбылось»), «передано» / «не передано» у лота; check — проверка голоса правилами (checkCourtVote).
// «Оставить» встаёт на место утверждённого исхода — того, на который правила не дают «изменить»
// (SAME_CHANGE); «отменить — вернуть ставки» — последним. Чего правила не разрешают — нет
export function courtVoteOrder(changes: readonly CourtVerdict[], check: (v: CourtVerdict) => string | null): CourtVerdict[] {
  const keep: CourtVerdict = { verdict: 'keep' }
  const mayKeep = check(keep) === null
  let kept = false
  const out: CourtVerdict[] = []
  for (const v of changes) {
    const error = check(v)
    if (error === null) out.push(v)
    else if (error === SAME_CHANGE && mayKeep && !kept) {
      out.push(keep)
      kept = true
    }
  }
  if (mayKeep && !kept) out.unshift(keep) // утверждённого среди changes нет — «оставить» первым, как раньше
  const cancel: CourtVerdict = { verdict: 'cancel' }
  if (check(cancel) === null) out.push(cancel)
  return out
}

// Суд собран и ждёт голосов (решения на часах сервера ещё нет) — то же courtVerdict, что у блока суда
function courtWaits(c: CourtCase | null, now: number): boolean {
  return c !== null && courtVerdict(c, now) === null
}

// Сообщение «Позвать в чат» у события, пари и лота (Р-64): пока суд ждёт голосов — зовёт судей; суда нет или
// он решил — обычное сообщение экрана (usual). Кнопка на экране одна
export function disputeNews(c: CourtCase | null, now: number, target: CourtNews['target'], title: string, usual: ChatNews): ChatNews {
  return courtWaits(c, now) ? { kind: 'court', target, title } : usual
}
type CourtNews = Extract<ChatNews, { kind: 'court' }>

// Ведущий и участники комнаты для кандидатов в суд. Мига входа сайту не приходит: на «сейчас» впущены
// все нынешние участники — кандидатов на now (checkAppeal) это не меняет
export function courtRoomOf(room: SavedRoom): CourtRoom {
  return { hostId: room.hostId, members: room.members.map((m) => ({ id: m.id, addedAt: 0 })) }
}

// Может ли кто-нибудь подать апелляцию на событие на now (appealBlock правил, #193): по нынешним участникам
// комнаты — впустили нового, не заинтересованного, — снова может. Для полосы шагов и строки срока
export function eventMayAppeal(room: SavedRoom, e: EventView, now: number): boolean {
  return appealBlock({ kind: 'event', event: eventState(e, room.hostId) }, courtCaseOf(e.id, e.outcome, room.hostId, e.times), courtRoomOf(room), now) === null
}

// Участник — член суда, который ещё не голосовал, а суд не решил: «вы в суде». now — часы сервера
// (в комнате: срок места прошёл — уже не ждём); без now — по последнему ответу как есть («Мои комнаты»)
export function awaitsMyVote(out: WithCourt, me: string, now?: number): boolean {
  const c = out?.court
  if (!c || c.decision) return false
  return c.seats.some((s) => s.member === me && !s.vote && (now === undefined || now < s.until))
}

// В комнате на устройстве есть суд, где участник ещё не голосовал (события, пари и лоты последнего ответа;
// у лота суд — прямо в нём, Р-38)
export function roomAwaitsMyVote(room: SavedRoom, events: readonly EventView[], offers: readonly OfferView[], lots: readonly LotView[] = []): boolean {
  return myVotesAwaited(room, events, offers, lots) > 0
}

// Сколько судов комнаты ждут голоса участника — для значка «вы в суде» в «Моих комнатах» (счётчик всех дел
// «ждут вас» в меню — summaryParts, #168)
export function myVotesAwaited(room: SavedRoom, events: readonly EventView[], offers: readonly OfferView[], lots: readonly LotView[] = []): number {
  const me = room.memberId
  return (
    events.filter((e) => awaitsMyVote(e.outcome, me)).length +
    offers.filter((o) => awaitsMyVote(o.outcome, me)).length +
    lots.filter((l) => awaitsMyVote(l, me)).length
  )
}
