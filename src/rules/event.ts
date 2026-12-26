// События-пул (Р-04): шаблон «Условие / Как проверяем / Срок», исходы, ставки, уточнения,
// отмена. Записи — в журнале комнаты (room.ts, LogEntry); здесь — проверка формы и состояние
// событий из журнала. Деньги пула (возврат при отмене) — pool.ts. Ни DOM, ни Cloudflare
import { appealView, courtVerdict, courtView, type CourtCase } from './court'
import { settlePool, type PoolBet } from './pool'
import type {
  Agreement,
  Approval,
  BetInfo,
  Cancellation,
  Clarification,
  EventInfo,
  EventStatus,
  EventView,
  Objection,
  OutcomeMark,
  OutcomeView,
} from './protocol'
import { durationText, NORMAL_TIMES, recordTimes, timesOf, type Times } from './pace'
import { applyEntry, type LogEntry, type RoomState } from './room'

// Сроки исхода (Архитектура, «Правила» — «Исход пула», «Окончательность»; Р-17) — обычного темпа
// (Р-35). Правила берут сроки события (times — закреплённые при создании, timesOf); константы — для
// экранов, пока они не знают темпа
export const OBJECTION_TIME = NORMAL_TIMES.objection // на возражение после предложения
export const AUTHOR_SILENCE = NORMAL_TIMES.silence // после «исход ожидается к» — предложить может ведущий
export const VOTING_TIME = NORMAL_TIMES.court // голосование не ставивших
export const FINAL_TIME = NORMAL_TIMES.appeal // после утверждения без апелляции — окончательный

export const MAX_EVENT_TEXT = 300 // условие, «как проверяем», уточнение, причина отмены и возражения
export const MAX_OUTCOME = 40
export const MIN_OUTCOMES = 2
export const MAX_OUTCOMES = 6 // своих; «Другое» сверху

export const YES = 'Да'
export const NO = 'Нет'
// К своим исходам сервер добавляет последним (Р-16): список исходов полон всегда
export const OTHER = 'Другое (ничего из перечисленного)'

export const NEED_CONDITION = 'Нужно условие'
export const LONG_CONDITION = `Условие — не длиннее ${MAX_EVENT_TEXT} знаков`
export const NEED_CHECK = 'Нужно «Как проверяем»'
export const LONG_CHECK = `«Как проверяем» — не длиннее ${MAX_EVENT_TEXT} знаков`
export const BAD_OUTCOMES = `Своих исходов — от ${MIN_OUTCOMES} до ${MAX_OUTCOMES}`
export const NEED_OUTCOME = 'Исход не может быть пустым'
export const LONG_OUTCOME = `Исход — не длиннее ${MAX_OUTCOME} знаков`
export const SAME_OUTCOMES = 'Исходы повторяются — сделайте их разными'
export const NEED_TIMES = 'Нужны сроки: «приём ставок до» и «исход ожидается к»'
export const CLOSE_PASSED = 'Срок «приём ставок до» уже прошёл — выберите время позже'
export const EXPECTED_EARLY = '«Исход ожидается к» не может быть раньше, чем «приём ставок до»'
export const BAD_SUBJECT = 'Предмет спора — участник комнаты'
export const BAD_AMOUNT = 'Сумма — целое число больше нуля'
export const NEED_CLARIFICATION = 'Нужен текст уточнения'
export const LONG_CLARIFICATION = `Уточнение — не длиннее ${MAX_EVENT_TEXT} знаков`
export const NEED_REASON = 'Нужна причина отмены'
export const LONG_REASON = `Причина — не длиннее ${MAX_EVENT_TEXT} знаков`
export const NEED_OBJECTION = 'Нужна причина возражения'
export const LONG_OBJECTION = `Причина возражения — не длиннее ${MAX_EVENT_TEXT} знаков`
// Предмет спора ставит только на «сбудется» (Р-26)
export const SUBJECT_YES_ONLY = `Вы — предмет спора: ставить можно только на „${YES}“`
// Отказы со сроком — из сроков события (Р-35; durationText): в быстрой комнате — «2 ч», а не «сутки».
// Кто предлагает исход (автор; молчит срок молчания после «исход ожидается к» — ведущий) и срок
// возражения и согласия прошёл
export function proposerOnly(e: { times?: Times }): string {
  return `Исход предлагает автор события, а если он молчит ${durationText(timesOf(e).silence)} после «исход ожидается к» — ведущий`
}
export function objectionOver(e: { times?: Times }): string {
  return `Срок возражения — ${durationText(timesOf(e).objection)} — прошёл`
}
export const SUBJECT_NO_BETS = 'Вы — предмет спора: в событии со своими исходами вы не ставите'
// Отказы отмены события (checkCancel; Р-29)
export const CANCEL_DONE = 'Событие уже отменено'
export const CANCEL_FINAL = 'Исход окончательный — событие не отменить'
export const CANCEL_COURT = 'Решает суд — отменить может только суд'
export const CANCEL_COURT_DONE = 'Суд уже отменил событие — ставки возвращаются'
export const CANCEL_AUTHOR_HOST = 'Отменить может только автор события или ведущий'
export const CANCEL_OTHERS_BETS = 'Есть ставки других участников — отменить может только ведущий, с причиной'
export const CANCEL_HOST_INVOLVED =
  'Вы ставили в этом событии (или вы — предмет спора): при ставках других участников отмены нет — путь: возражение и суд'

// «Ещё не известно» (Р-27): решение ведущего или голос по возражению на досрочный исход — не исход
// события, а снятие предложения. Номера исходов — числа, это значение с ними не совпадёт
export const NOT_YET = 'not-yet'
export const NOT_YET_TITLE = 'Ещё не известно'

export type EventOutcome = EventInfo['outcomes'][number]

// Проверенная форма события: исходы — уже полным списком с номерами
export type EventInput = {
  condition: string
  check: string
  outcomes: EventOutcome[]
  closesAt: number
  expectedAt: number
  subject: string | null
}

type Checked<T> = { ok: true; value: T } | { ok: false; error: string }

// Длина — в знаках, а не в единицах UTF-16: эмодзи — один знак
function length(s: string): number {
  return [...s].length
}

// Для сравнения исходов: без учёта регистра и пробелов по краям
function outcomeKey(title: string): string {
  return title.trim().toLowerCase()
}

function text(x: unknown, need: string, long: string): Checked<string> {
  const s = typeof x === 'string' ? x.trim() : ''
  if (!s) return { ok: false, error: need }
  if (length(s) > MAX_EVENT_TEXT) return { ok: false, error: long }
  return { ok: true, value: s }
}

// Исходы: не заданы (нет или пустой список) — «Да» и «Нет»; свои — 2–6, каждый ≤ 40 знаков,
// без повторов, и последним — «Другое»
export function checkOutcomes(x: unknown): Checked<EventOutcome[]> {
  const titles = x === undefined || x === null || (Array.isArray(x) && x.length === 0) ? null : x
  const numbered = (list: string[]) => list.map((title, i) => ({ id: String(i + 1), title }))
  if (titles === null) return { ok: true, value: numbered([YES, NO]) }
  if (!Array.isArray(titles) || titles.length < MIN_OUTCOMES || titles.length > MAX_OUTCOMES) {
    return { ok: false, error: BAD_OUTCOMES }
  }
  const own: string[] = []
  for (const t of titles) {
    const title = typeof t === 'string' ? t.trim() : ''
    if (!title) return { ok: false, error: NEED_OUTCOME }
    if (length(title) > MAX_OUTCOME) return { ok: false, error: LONG_OUTCOME }
    own.push(title)
  }
  const all = [...own, OTHER]
  if (new Set(all.map(outcomeKey)).size !== all.length) return { ok: false, error: SAME_OUTCOMES }
  return { ok: true, value: numbered(all) }
}

// Проверка формы события без времени сервера (его проверяет checkEventTimes)
export function checkEventInput(x: {
  condition: unknown
  check: unknown
  outcomes: unknown
  closesAt: unknown
  expectedAt: unknown
  subject: unknown
}): Checked<EventInput> {
  const condition = text(x.condition, NEED_CONDITION, LONG_CONDITION)
  if (!condition.ok) return condition
  const check = text(x.check, NEED_CHECK, LONG_CHECK)
  if (!check.ok) return check
  const outcomes = checkOutcomes(x.outcomes)
  if (!outcomes.ok) return outcomes
  if (!Number.isSafeInteger(x.closesAt) || !Number.isSafeInteger(x.expectedAt)) return { ok: false, error: NEED_TIMES }
  if (x.subject !== undefined && x.subject !== null && (typeof x.subject !== 'string' || !x.subject)) {
    return { ok: false, error: BAD_SUBJECT }
  }
  return {
    ok: true,
    value: {
      condition: condition.value,
      check: check.value,
      outcomes: outcomes.value,
      closesAt: x.closesAt as number,
      expectedAt: x.expectedAt as number,
      subject: typeof x.subject === 'string' ? x.subject : null,
    },
  }
}

// Сроки по времени сервера: «приём до» — ещё впереди, «исход к» — не раньше него. Ошибки нет — null
export function checkEventTimes(input: { closesAt: number; expectedAt: number }, now: number): string | null {
  if (input.closesAt <= now) return CLOSE_PASSED
  if (input.expectedAt < input.closesAt) return EXPECTED_EARLY
  return null
}

// Сумма ставки: целое > 0 в минимальных единицах, не больше безопасного целого
export function checkAmount(x: unknown): Checked<number> {
  return Number.isSafeInteger(x) && (x as number) > 0 ? { ok: true, value: x as number } : { ok: false, error: BAD_AMOUNT }
}

export function checkClarification(x: unknown): Checked<string> {
  return text(x, NEED_CLARIFICATION, LONG_CLARIFICATION)
}

// Причина отмены: не задана — null; задана — не длиннее 300 знаков
export function checkReason(x: unknown): Checked<string | null> {
  if (x === undefined || x === null || (typeof x === 'string' && !x.trim())) return { ok: true, value: null }
  if (typeof x !== 'string') return { ok: false, error: NEED_REASON }
  return text(x, NEED_REASON, LONG_REASON)
}

// Причина возражения: не пустая, не длиннее 300 знаков
export function checkObjection(x: unknown): Checked<string> {
  return text(x, NEED_OBJECTION, LONG_OBJECTION)
}

type CreatedEntry = Extract<LogEntry, { type: 'event.created' }>

type Requested<T> = T & { requestId: string }

// Ход исхода по одному предложению: само предложение, возражения, согласия, решение ведущего,
// голоса; members — участники комнаты на миг первого возражения (из них — голосующие), до
// возражения — пусто
type Round = {
  proposal: Requested<OutcomeMark> | null
  objections: Requested<Objection>[]
  agreements: Requested<Agreement>[]
  decision: Requested<OutcomeMark> | null
  votes: Requested<OutcomeMark>[]
  members: string[]
}

// Событие из журнала. requestId — только для сервера (узнать повтор), наружу не идёт.
// hostId — ведущий на миг создания события (Р-42): по нему способ спора — решает ведущий или голосование
// (hostDecides) — не меняется со сменой ведения; решает нынешний ведущий (hostMayDecide). Поля хода исхода — нынешнего предложения; withdrawn — снятые
// «ещё не известно» (Р-27), по порядку. closedAt — миг досрочного закрытия приёма: первое
// предложение раньше «приём до» (Р-27); нет — null. times — сроки, закреплённые при создании (Р-35);
// нет — обычный набор (timesOf)
export type EventState = EventInfo &
  Round & {
    times?: Times
    requestId: string
    clarifications: Clarification[]
    bets: Requested<BetInfo>[]
    cancelled: Cancellation | null
    hostId: string
    closedAt: number | null
    withdrawn: Round[]
  }

function emptyRound(): Round {
  return { proposal: null, objections: [], agreements: [], decision: null, votes: [], members: [] }
}

// Все предложения события — снятые и нынешнее: для повтора запроса с тем же номером
export function eventRounds(e: EventState): Round[] {
  return [...e.withdrawn, e]
}

type OutcomeEntry = Extract<LogEntry, { type: 'outcome.proposed' | 'outcome.decided' | 'outcome.voted' }>

function markOf(e: OutcomeEntry): Requested<OutcomeMark> {
  return { id: e.id, at: e.at, by: e.memberId, outcome: e.outcome, requestId: e.requestId }
}

// События комнаты из журнала по порядку создания. Записи о неизвестном событии не действуют;
// отмена, решение ведущего — первые; предложение — первое, а после снятия «ещё не известно» —
// снова первое (Р-27); ставка после предложения не действует: приём закрыт навсегда (Р-27);
// возражение, согласие и голос — первые от участника; возражение — только после предложения и не
// от согласившегося; согласие — только после предложения и до первого возражения (Р-21); решение и
// голос — только после возражения, «ещё не известно» — только по досрочному предложению
export function roomEvents(log: readonly LogEntry[]): EventState[] {
  const events = new Map<string, EventState>()
  const members: string[] = []
  // Ведущий — нынешний на миг записи (Р-42): свёртка комнаты по тому же журналу, смена ведения — её записью
  let room: RoomState | null = null
  for (const e of log) {
    room = applyEntry(room, e)
    const hostId = room?.hostId ?? ''
    if (e.type === 'member.added' && !members.includes(e.member)) members.push(e.member)
    if (e.type === 'event.created') {
      if (!events.has(e.id)) {
        const times = recordTimes(e.times)
        events.set(e.id, {
          ...eventInfo(e),
          ...emptyRound(),
          ...(times && { times }),
          requestId: e.requestId,
          clarifications: [],
          bets: [],
          cancelled: null,
          hostId,
          closedAt: null,
          withdrawn: [],
        })
      }
      continue
    }
    if (!('event' in e)) continue
    const ev = events.get(e.event)
    if (!ev) continue
    switch (e.type) {
      case 'bet.placed':
        if (ev.proposal) break
        // Правило предмета (Р-26) — только у событий с признаком; у старых ставка действует, как была
        if (!subjectBetError(ev, e.memberId, e.outcome)) ev.bets.push({ ...betOf(e), requestId: e.requestId })
        break
      case 'event.clarified':
        ev.clarifications.push({ id: e.id, at: e.at, text: e.text })
        break
      case 'event.cancelled':
        if (!ev.cancelled) ev.cancelled = { at: e.at, by: e.memberId, reason: e.reason }
        break
      case 'outcome.proposed':
        if (ev.proposal) {
          if (withdrawnAt(ev, e.at) === null) break
          const { proposal, objections, agreements, decision, votes, members: voters } = ev
          ev.withdrawn.push({ proposal, objections, agreements, decision, votes, members: voters })
          Object.assign(ev, emptyRound())
        } else if (e.at < ev.closesAt) ev.closedAt = e.at
        ev.proposal = markOf(e)
        break
      case 'outcome.objected':
        if (!ev.proposal || ev.objections.some((o) => o.by === e.memberId)) break
        if (ev.agreements.some((a) => a.by === e.memberId)) break
        if (ev.objections.length === 0) ev.members = [...members]
        ev.objections.push({ id: e.id, at: e.at, by: e.memberId, reason: e.reason, requestId: e.requestId })
        break
      case 'outcome.agreed':
        if (!ev.proposal || ev.objections.length > 0 || ev.agreements.some((a) => a.by === e.memberId)) break
        ev.agreements.push({ id: e.id, at: e.at, by: e.memberId, requestId: e.requestId })
        break
      case 'outcome.decided':
        if (e.outcome === NOT_YET && !earlyProposal(ev)) break
        if (ev.objections.length > 0 && !ev.decision) ev.decision = markOf(e)
        break
      case 'outcome.voted':
        if (e.outcome === NOT_YET && !earlyProposal(ev)) break
        if (ev.objections.length > 0 && !ev.votes.some((v) => v.by === e.memberId)) ev.votes.push(markOf(e))
        break
    }
  }
  return [...events.values()]
}

export function eventInfo(e: CreatedEntry): EventInfo {
  return {
    id: e.id,
    at: e.at,
    authorId: e.memberId,
    condition: e.condition,
    check: e.check,
    outcomes: e.outcomes,
    closesAt: e.closesAt,
    expectedAt: e.expectedAt,
    subjectId: e.subject,
    subjectRule: e.subjectRule === 1,
  }
}

// Исходы события — «Да» и «Нет» (не заданы при создании); свои кончаются «Другое»
export function yesNoOutcomes(outcomes: readonly EventOutcome[]): boolean {
  return outcomes.length === 2 && outcomes[0].title === YES && outcomes[1].title === NO
}

type SubjectRoles = { subjectId: string | null; subjectRule: boolean; outcomes: readonly EventOutcome[] }

// Может ли участник поставить на исход по правилу предмета (Р-26): правило есть (subjectRule) и он
// предмет спора — только на «Да»; в событии со своими исходами — никак. Остальным и событиям без
// признака — без ограничений. Можно — null, иначе отказ
export function subjectBetError(e: SubjectRoles, memberId: string, outcome: string): string | null {
  if (!e.subjectRule || e.subjectId === null || memberId !== e.subjectId) return null
  if (!yesNoOutcomes(e.outcomes)) return SUBJECT_NO_BETS
  return outcome === e.outcomes[0].id ? null : SUBJECT_YES_ONLY
}

// Исходы, на которые участник может поставить (экран ставки показывает только их)
export function betOutcomes(e: SubjectRoles, memberId: string): EventOutcome[] {
  return e.outcomes.filter((o) => !subjectBetError(e, memberId, o.id))
}

// Пометка для всех (Р-26): предмет спора сам поставил — сколько и на что, по порядку исходов;
// «против себя» — в событии «Да / Нет» есть его ставка на «Нет» (так бывает только у старых событий,
// без признака правила). Предмета нет или он не ставил — null
export type SubjectStake = { stakes: { outcome: string; title: string; amount: number }[]; against: boolean }

export function subjectStake(e: { subjectId: string | null; outcomes: readonly EventOutcome[]; bets: readonly { memberId: string; outcome: string; amount: number }[] }): SubjectStake | null {
  const own = e.bets.filter((b) => e.subjectId !== null && b.memberId === e.subjectId)
  if (own.length === 0) return null
  const stakes = e.outcomes
    .map((o) => ({ outcome: o.id, title: o.title, amount: own.filter((b) => b.outcome === o.id).reduce((s, b) => s + b.amount, 0) }))
    .filter((s) => s.amount > 0)
  const against = yesNoOutcomes(e.outcomes) && stakes.some((s) => s.outcome === e.outcomes[1].id)
  return { stakes, against }
}

// Статус по времени сервера: приём закрывается в срок, даже если сервер в этот миг лежал, или в миг
// досрочного предложения исхода — навсегда (closedAt; Р-27). closedAt есть у EventState сервера и у
// EventView сайта (нет поля — не закрыт досрочно)
export function eventStatus(e: { closesAt: number; cancelled: Cancellation | null; closedAt?: number | null }, now: number): EventStatus {
  if (e.cancelled) return 'cancelled'
  return now >= closingAt(e) ? 'closed' : 'open'
}

// Когда закрылся (закроется) приём: в срок «приём до» или раньше — досрочным предложением (Р-27)
export function closingAt(e:{ closesAt: number; closedAt?: number | null }): number {
  return e.closedAt === undefined || e.closedAt === null ? e.closesAt : Math.min(e.closedAt, e.closesAt)
}

// Досрочное предложение (Р-27): сделано раньше «приём до» — по возражению можно решить «ещё не известно»
export function earlyProposal(e: { closesAt: number; proposal: { at: number } | null }): boolean {
  return e.proposal !== null && e.proposal.at < e.closesAt
}

// Ставки за сутки до досрочного предложения (Р-27 и уточнение): запрета нет, но всем видно основание
// возразить. Событие закрыто досрочно (closedAt — первое предложение раньше «приём до») — ставки с at
// в [closedAt − срок возражения, closedAt] (сутки у обычного темпа; Р-35 — срок события), по времени;
// before — за сколько мс до closedAt; proposer — ставка того, кто предложил исход (proposer — его номер,
// нет — null). Закрыто в срок или ещё идёт — пусто
export const LATE_BET_TIME = NORMAL_TIMES.objection

export type LateBet = { id: string; memberId: string; outcome: string; amount: number; at: number; before: number; proposer: boolean }

export function lateBets(
  e: { closedAt?: number | null; times?: Times; bets: readonly { id: string; memberId: string; outcome: string; amount: number; at: number }[] },
  proposer: string | null = null,
): LateBet[] {
  const closedAt = e.closedAt
  if (closedAt === undefined || closedAt === null) return []
  const window = timesOf(e).objection
  return e.bets
    .filter((b) => b.at >= closedAt - window && b.at <= closedAt)
    .sort((a, b) => a.at - b.at)
    .map((b) => ({ id: b.id, memberId: b.memberId, outcome: b.outcome, amount: b.amount, at: b.at, before: closedAt - b.at, proposer: b.memberId === proposer }))
}

export function poolBets(e: EventState): PoolBet[] {
  return e.bets.map((b) => ({ memberId: b.memberId, outcome: b.outcome, amount: b.amount, at: b.at }))
}

// Банк события — сумма ставок
export function eventBank(e: EventState): number {
  return e.bets.reduce((s, b) => s + b.amount, 0)
}

// Возврат при отмене — расчёт пула «без игры» (pool.ts): каждому его сумма. Отменено событие или
// исход (outcome — eventOutcome: «отменить» суда или «ждёт суда» без большинства, Р-24)
export function eventRefunds(e: EventState, outcome: OutcomeView | null = null): { memberId: string; amount: number }[] {
  if (!e.cancelled && outcome?.status !== 'cancelled') return []
  return settlePool(poolBets(e), null).payouts.map((p) => ({ memberId: p.memberId, amount: p.payout }))
}

// Кто есть кто в событии — поля, по которым решается, кому что можно. Есть и у EventState сервера,
// и у EventView сайта (ведущий — из комнаты): экран зовёт те же функции, что сервер
type WithBets = { bets: readonly { memberId: string }[] }
type EventRoles = WithBets & { authorId: string; subjectId: string | null; hostId: string; expectedAt: number; times?: Times }

// Ставил ли участник на событие
export function betOn(e: WithBets, memberId: string): boolean {
  return e.bets.some((b) => b.memberId === memberId)
}

// Кто ставил на событие — каждый один раз, по порядку первой ставки
export function eventBettors(e: WithBets): string[] {
  return [...new Set(e.bets.map((b) => b.memberId))]
}

// Возражение решает ведущий, если сам не ставил и не предмет спора; иначе — голосование (Р-17)
export function hostDecides(e: Pick<EventRoles, 'bets' | 'hostId' | 'subjectId'>): boolean {
  return !betOn(e, e.hostId) && e.subjectId !== e.hostId
}

// Может ли нынешний ведущий host решить возражение (Р-42): способ — «решает ведущий» (hostDecides, по
// ведущему на миг создания), и сам host не ставил и не предмет спора. Ведение сменилось на ставившего — он
// не решает: передать ведение тому, кто не ставил
export function hostMayDecide(e: Pick<EventRoles, 'bets' | 'hostId' | 'subjectId'>, host: string): boolean {
  return hostDecides(e) && !betOn(e, host) && e.subjectId !== host
}

// Есть ли на событии ставки других участников — кроме memberId (свои не в счёт)
export function othersBet(e: WithBets, memberId: string): boolean {
  return e.bets.some((b) => b.memberId !== memberId)
}

type CancelRoles = WithBets & { authorId: string; subjectId: string | null; cancelled: Cancellation | null }

// Может ли участник отменить событие (Р-29, уточняет Р-19), без причины: окончательный исход — никто;
// идёт суд (дело есть, решения нет) — никто, решает суд (Р-24); суд уже отменил — никто. Чужих ставок
// нет — автор или ведущий, в любой момент до окончательности; есть — только ведущий, если сам не ставил
// и не предмет спора. Исключение — «ждёт суда», а суда нет: судить некому (суд собирается при первом
// запросе, drawDueCourts сервера) — ведущий отменяет и ставивший, иначе событию нет выхода (Р-19).
// outcome — eventOutcome с делом суда (у сайта — EventView.outcome: дело суда в нём же, поле court).
// Можно — null, иначе отказ. Причину проверяет checkCancel
export function cancelError(e: CancelRoles, outcome: OutcomeView | null, memberId: string, hostId: string): string | null {
  if (e.cancelled) return CANCEL_DONE
  if (outcome?.status === 'final') return CANCEL_FINAL
  if (outcome?.court && outcome.court.decision === null) return CANCEL_COURT
  if (outcome?.status === 'cancelled') return CANCEL_COURT_DONE
  if (!othersBet(e, memberId)) return memberId === e.authorId || memberId === hostId ? null : CANCEL_AUTHOR_HOST
  if (memberId !== hostId) return CANCEL_OTHERS_BETS
  if (outcome?.status === 'court' && !outcome.court) return null
  if (betOn(e, hostId) || e.subjectId === hostId) return CANCEL_HOST_INVOLVED
  return null
}

// Нужна ли причина отмены: есть ставки других участников (тогда отменяет только ведущий; Р-29)
export function cancelNeedsReason(e: WithBets, memberId: string): boolean {
  return othersBet(e, memberId)
}

// Отмена события целиком (Р-29): cancelError и причина, когда она нужна (reason — уже из checkReason:
// пустая — null). Можно — null, иначе отказ. Повтор уже отменённого сервер узнаёт до этой проверки
export function checkCancel(e: CancelRoles, outcome: OutcomeView | null, memberId: string, hostId: string, reason: string | null): string | null {
  const error = cancelError(e, outcome, memberId, hostId)
  if (error) return error
  return reason === null && cancelNeedsReason(e, memberId) ? NEED_REASON : null
}

// Кто голосует по возражению из участников members: не ставившие и не предмет спора; решает ведущий —
// никто. Вышедшие и «выбывшие» — тоже участники. Сервер зовёт с участниками на миг возражения
// (eventVoters), экран до возражения — с нынешними: что будет, если возразить сейчас
export function votersAmong(e: Pick<EventRoles, 'bets' | 'hostId' | 'subjectId'>, members: readonly string[]): string[] {
  if (hostDecides(e)) return []
  return members.filter((m) => !betOn(e, m) && m !== e.subjectId)
}

// Голосующие: участники на миг первого возражения, кто не ставил и не предмет спора.
// Возражения нет или решает ведущий — никого
export function eventVoters(e: EventState): string[] {
  return e.objections.length === 0 ? [] : votersAmong(e, e.members)
}

// Может ли участник предложить исход на now — и после «приём до», и раньше («Исход уже известен»:
// приём закроется в миг предложения, Р-27); есть ли уже предложение — проверяет вызывающий:
// автор, если он не предмет спора; ведущий — если автор предмет спора или молчит после «исход
// ожидается к» срок молчания (3 дня у обычного темпа; Р-35 — срок события); предмет спора — никогда. Ведущий завёл событие о себе (он и автор, и
// предмет) — любой участник, кроме предмета спора: первое предложение — единственное (Р-19;
// снятое «ещё не известно» — не в счёт, Р-27)
// «Ведущий о себе» — ведущий на миг создания (e.hostId); предлагает за автора нынешний ведущий host (Р-42;
// не задан — тот же)
export function mayPropose(e: Omit<EventRoles, 'bets'>, memberId: string, now: number, host: string = e.hostId): boolean {
  if (memberId === e.subjectId) return false
  if (e.authorId === e.hostId && e.subjectId === e.hostId) return true
  if (memberId === e.authorId) return true
  return memberId === host && (e.authorId === e.subjectId || now >= e.expectedAt + timesOf(e).silence)
}

export function markOut(m: OutcomeMark): OutcomeMark {
  return { id: m.id, at: m.at, by: m.by, outcome: m.outcome }
}

export function objectionOut(o: Objection): Objection {
  return { id: o.id, at: o.at, by: o.by, reason: o.reason }
}

export function agreementOut(a: Agreement): Agreement {
  return { id: a.id, at: a.at, by: a.by }
}

// Победитель голосования — исход с большинством поданных голосов; ничья или голосов нет — null
export function voteWinner(votes: readonly OutcomeMark[]): string | null {
  const count = new Map<string, number>()
  for (const v of votes) count.set(v.outcome, (count.get(v.outcome) ?? 0) + 1)
  const top = Math.max(0, ...count.values())
  const leaders = [...count].filter(([, n]) => n === top)
  return top > 0 && leaders.length === 1 ? leaders[0][0] : null
}

// Голосование по возражению на now: голоса в срок, срок, конец (проголосовали все или некому —
// сразу; иначе через срок суда — 72 часа у обычного темпа, Р-35; ещё идёт — null) и победитель
// (voteWinner; не кончилось — null)
function voting(e: EventState, now: number) {
  const voters = eventVoters(e)
  const start = e.objections[0]?.at ?? 0
  const until = start + timesOf(e).court
  const votes = e.votes.filter((v) => voters.includes(v.by) && v.at < until).map(markOut)
  const end = votes.length === voters.length ? (votes.at(-1)?.at ?? start) : now >= until ? until : null
  return { voters, until, votes, end, winner: end === null ? null : voteWinner(votes) }
}

// Снято ли нынешнее предложение «ещё не известно» (Р-27) на now: только досрочное и после возражения
// — решением ведущего или большинством голосов. Миг снятия; не снято — null
export function withdrawnAt(e: EventState, now: number): number | null {
  if (!earlyProposal(e) || e.objections.length === 0) return null
  if (hostDecides(e)) return e.decision?.outcome === NOT_YET ? e.decision.at : null
  const v = voting(e, now)
  return v.winner === NOT_YET ? v.end : null
}

// Исход события на now (время сервера) — из журнала, без будильника: согласились все ставившие
// (кроме предложившего) до возражения — утверждён и окончательный в миг последнего согласия (никто,
// кроме предложившего, не ставил — в миг предложения; Р-21); иначе «утверждён сам» через срок
// возражения без возражения, голосование кончается через срок суда или когда проголосовали все,
// «окончательный» — через срок апелляции после утверждения. Сроки — события (Р-35; обычный темп:
// сутки, 72 часа, 7 дней). Не предложен — null. Отменённое событие — статус «отменено» на
// любом шаге, без выплат и без finalAt: окончательным не станет (возврат — eventRefunds; Р-19).
// Досрочное предложение снято «ещё не известно» — статус «снято», исход предложат снова (Р-27).
// court — дело суда по событию (roomAppeals в appeal.ts; Р-24), нет — null
export function eventOutcome(e: EventState, now: number, court: CourtCase | null = null): OutcomeView | null {
  const p = e.proposal
  if (!p) return null
  const times = timesOf(e)
  const objectionUntil = p.at + times.objection
  const voters = eventVoters(e)
  const early = earlyProposal(e)
  // Чьё согласие нужно: ставившие, кроме предложившего (он согласен, если ставил). Согласие —
  // ставившего и в срок на возражение; после возражения его нет в журнале (roomEvents)
  const needed = eventBettors(e).filter((m) => m !== p.by)
  const agreements = e.agreements.filter((a) => needed.includes(a.by) && a.at < objectionUntil).map(agreementOut)
  const agreed = new Set(agreements.map((a) => a.by))
  let awaiting: string[] = []
  let status: OutcomeView['status'] = 'proposed'
  let approved: Approval | null = null
  let votingUntil: number | null = null
  let votes: OutcomeMark[] = []
  if (e.objections.length === 0) {
    if (needed.every((m) => agreed.has(m))) {
      approved = { outcome: p.outcome, at: Math.max(p.at, ...agreements.map((a) => a.at)), how: 'agreed', by: null }
    } else if (now >= objectionUntil) approved = { outcome: p.outcome, at: objectionUntil, how: 'unopposed', by: null }
    else awaiting = needed.filter((m) => !agreed.has(m))
  } else if (hostDecides(e)) {
    status = 'disputed'
    if (e.decision?.outcome === NOT_YET && early) status = 'withdrawn'
    else if (e.decision) approved = { outcome: e.decision.outcome, at: e.decision.at, how: 'host', by: e.decision.by }
  } else {
    const v = voting(e, now)
    votingUntil = v.until
    votes = v.votes
    status = 'voting'
    if (v.end !== null) {
      if (v.winner === null) status = 'court'
      else if (v.winner === NOT_YET && early) status = 'withdrawn'
      else approved = { outcome: v.winner, at: v.end, how: 'vote', by: null }
    }
  }
  let settled: ReturnType<typeof settlePool> | null = null
  // Согласием всех — окончательный сразу: апелляцию подают ставившие, а они согласны (Р-21)
  let finalAt = approved ? approved.at + (approved.how === 'agreed' ? 0 : times.appeal) : null
  // Суд (Р-24): апелляция подана до окончательности — окончательный с решения суда; «изменить» —
  // утверждён судом; «отменить» — отменено с возвратом. Суд по «ждёт суда» — «изменить» или отмена
  let courtCancels = false
  const decision = court && courtVerdict(court, now)
  if (court && (court.appeal ? approved !== null : status === 'court')) {
    finalAt = null
    if (decision?.verdict === 'change' && 'outcome' in decision) {
      approved = { outcome: decision.outcome, at: decision.at, how: 'court', by: null }
      finalAt = decision.at
    } else if (decision?.verdict === 'keep' && court.appeal) finalAt = decision.at
    else if (decision) courtCancels = true
  }
  if (e.cancelled || courtCancels) status = 'cancelled'
  else if (approved) {
    status = finalAt !== null && now >= finalAt ? 'final' : 'approved'
    settled = settlePool(poolBets(e), approved.outcome)
  }
  return {
    status,
    proposal: markOut(p),
    objectionUntil,
    objections: e.objections.map(objectionOut),
    agreements,
    awaiting,
    decision: e.decision ? markOut(e.decision) : null,
    voters,
    votingUntil,
    votes,
    approved,
    finalAt: e.cancelled || courtCancels ? null : finalAt,
    void: settled?.void ?? false,
    payouts: settled?.payouts ?? [],
    // Суда нет — полей нет: ответ как до этапа 4 (всегда — с подъёмом версии протокола, задача сервера)
    ...(court && { appeal: appealView(court), court: courtView(court, now) }),
  }
}

// Неизменная часть события — без ставок, уточнений и номера запроса
export function infoOf(e: EventInfo): EventInfo {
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
  }
}

// Ставка без номера запроса
export function betOf(b: BetInfo): BetInfo {
  return { id: b.id, event: b.event, memberId: b.memberId, outcome: b.outcome, amount: b.amount, at: b.at }
}

// Событие для ответа GET /rooms/<номер>: без номеров запросов, со статусом на now; court — дело суда
// по событию (Р-24), нет — null. closedAt — только у закрытых досрочно (Р-27): у прочих ответ прежний.
// hostId — ведущий на миг создания (Р-42)
export function eventView(e: EventState, now: number, court: CourtCase | null = null): EventView {
  const outcome = eventOutcome(e, now, court)
  return {
    ...infoOf(e),
    hostId: e.hostId,
    ...(e.closedAt !== null && { closedAt: e.closedAt }),
    status: eventStatus(e, now),
    clarifications: e.clarifications,
    bets: e.bets.map((b) => ({ id: b.id, memberId: b.memberId, outcome: b.outcome, amount: b.amount, at: b.at })),
    cancelled: e.cancelled,
    refunds: eventRefunds(e, outcome),
    outcome,
  }
}

// Повтор создания: тот же автор и та же форма
export function sameEvent(e: EventState, memberId: string, input: EventInput): boolean {
  return (
    e.authorId === memberId &&
    e.condition === input.condition &&
    e.check === input.check &&
    e.closesAt === input.closesAt &&
    e.expectedAt === input.expectedAt &&
    e.subjectId === input.subject &&
    JSON.stringify(e.outcomes) === JSON.stringify(input.outcomes)
  )
}
