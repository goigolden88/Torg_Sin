// Лента комнаты (Р-50, #169): все споры комнаты одной лентой — пул, пари, лот, выбор. Порядок — «ждут вас»
// сверху, дальше по ближайшему сроку, окончательные (прошедшее, как в «Истории») — вниз, новые выше.
// Фильтры чипами «Все · Ждут вас · Пул · Пари · Лот · Выбор»; «ждут вас» — дела «Сводки» (roomTasks, #168)
// по этой комнате. У карточки — вид и шаг («Пул · приём до 28.11 · 3 дн»), условие, главное число (пул —
// доля «Да» или ведущего исхода, лот — лучшая ставка, выбор — лидер, пари — суммы сторон), строка основания
// (банк, ставки), ваша позиция и действие: «Да / Нет» — на экран события с выбранным исходом (ставка — там,
// с подтверждением), «Принять» — на экран пари, «Перебить» — на лот, дело «Сводки» («Голосовать» — на суд
// спора). Права на действие — те же проверки правил, что у кнопок на экранах (betOutcomes, checkAccept,
// checkLotBid). Чистые функции без DOM — с тестами (feedParts.test.ts); время — сервера (now)
import { betOutcomes, closingAt, eventStatus } from '../rules/event'
import { checkLotBid } from '../rules/lot'
import { checkAccept, offerStatus } from '../rules/offer'
import { chancePercents, formatChance, formatOdds, poolOdds } from '../rules/pool'
import type { ChoiceView, EventView, LotView, OfferView } from '../rules/protocol'
import { savedChoices, savedEvents, savedLots, savedOffers, savedSettlement, type SavedRoom } from '../store/db'
import { choiceHref, choiceOutcomeOf, choicePastNow, myOption, myStake, optionTitle, phaseText, recipientLine } from './choiceParts'
import { eventHref, money, nameOf, subjectFlagText } from './eventParts'
import { eventPastAt, historyItems, myResultText, offerPastNow, type HistoryItem } from './historyParts'
import { lotHref, lotOutcomeOf, lotPastNow, lotState, lotStatusText, lotRoomOf, nextLotBid } from './lotParts'
import { iAmDropped, roomClosed } from './memberParts'
import { offerHref, offerOutcomeOf, offerState, offerSubjectFlagText, roomRolesOf, stakesLine, stakesOf, who } from './offerParts'
import { deadlineText, roomTasks, type Task } from './summaryParts'

export type FeedKind = 'event' | 'offer' | 'lot' | 'choice'
export type FeedFilter = 'all' | 'waiting' | FeedKind

// Вид спора словом — в шаге карточки и на чипе фильтра
export const KIND_TITLE: Record<FeedKind, string> = { event: 'Пул', offer: 'Пари', lot: 'Лот', choice: 'Выбор' }

export const FEED_FILTERS: readonly { key: FeedFilter; label: string }[] = [
  { key: 'all', label: 'Все' },
  { key: 'waiting', label: 'Ждут вас' },
  { key: 'event', label: KIND_TITLE.event },
  { key: 'offer', label: KIND_TITLE.offer },
  { key: 'lot', label: KIND_TITLE.lot },
  { key: 'choice', label: KIND_TITLE.choice },
]

// Действие в карточке: подпись, куда ведёт, вид кнопки (yes / no — исходы «Да» и «Нет», main — главное, alt — прочее)
export type FeedAction = { label: string; href: string; tone: 'yes' | 'no' | 'main' | 'alt' }

// Главное число: «40 %» и подпись «Да»; tone — цвет числа
export type FeedBig = { value: string; label: string; tone: 'yes' | 'no' | 'plain' }

export type FeedCard = {
  kind: FeedKind
  id: string
  href: string // экран спора
  title: string
  step: string // «Пул · приём до 28.11 · 3 дн», «Пари · итог: Сбылось»
  big: FeedBig | null
  basis: string // основание числа: «банк 750 ₽, на „Да“ 300 ₽ — коэффициент 2,5 · ставок: 2»
  mine: string | null // ваша позиция: «вы: 300 ₽ на „Да“»; не участвуете — null
  flag: string | null // пометка Р-26: «⚑ Аня — предмет спора — ставит на себя: 300 ₽ на „Да“»; нет — null
  waiting: string | null // ждёт вас — что (дело «Сводки»): «вы в суде — ваш голос»; иначе null
  actions: FeedAction[]
  deadline: number | null // ближайший срок; у окончательного — когда стал прошедшим
  final: boolean
}

const MAX_OUTCOME_BUTTONS = 3 // больше исходов — одна кнопка «Поставить»

const isYes = (title: string) => title.trim().toLowerCase() === 'да'
const isNo = (title: string) => title.trim().toLowerCase() === 'нет'

// Шаг со сроком: «Пул · приём до 28.11 · 3 дн»; срока нет — без него
function stepText(kind: FeedKind, what: string, deadline: number | null, now: number, timeZone?: string): string {
  const due = deadlineText(deadline, now, timeZone)
  return `${KIND_TITLE[kind]} · ${what}${due ? ' ' + due : ''}`
}

// Что с исходом события после приёма — словом
const EVENT_PHASE: Partial<Record<string, string>> = {
  proposed: 'исход предложен',
  disputed: 'есть возражение',
  voting: 'голосование по возражению',
  approved: 'исход утверждён',
  court: 'ждёт суда',
}

function eventCard(room: SavedRoom, e: EventView, now: number, may: boolean, timeZone?: string): FeedCard {
  const me = room.memberId
  const sum = (n: number) => money(n, room.currency)
  const odds = poolOdds(
    e.outcomes.map((o) => o.id),
    e.bets,
  )
  const percents = chancePercents(odds.outcomes.map((x) => x.chance))
  // Главное число — доля «Да»; «Да» нет — ведущего исхода (больше поставлено; поровну — первого)
  let at = e.outcomes.findIndex((o) => isYes(o.title))
  if (at < 0) at = odds.outcomes.reduce((best, x, i) => (x.stake > odds.outcomes[best].stake ? i : best), 0)
  const lead = e.outcomes[at]
  const x = odds.outcomes[at]
  const big: FeedBig | null =
    odds.bank > 0 && lead && x ? { value: formatChance(x.chance, percents[at]), label: lead.title, tone: isYes(lead.title) ? 'yes' : 'plain' } : null
  const n = e.bets.length
  const basis =
    odds.bank > 0 && lead && x
      ? `банк ${sum(odds.bank)}, на „${lead.title}“ ${sum(x.stake)} — коэффициент ${formatOdds(x.odds)} · ставок: ${n}`
      : 'ставок пока нет'
  const mine = e.outcomes
    .map((o) => ({ title: o.title, amount: e.bets.filter((b) => b.memberId === me && b.outcome === o.id).reduce((s, b) => s + b.amount, 0) }))
    .filter((m) => m.amount > 0)
    .map((m) => `${sum(m.amount)} на „${m.title}“`)
  const open = eventStatus(e, now) === 'open'
  const deadline = open ? closingAt(e) : e.expectedAt > now ? e.expectedAt : null
  const what = open ? 'приём' : (EVENT_PHASE[e.outcome?.status ?? ''] ?? 'приём закрыт — ждём исхода')
  // «Да / Нет» — исходы, на которые можно ставить (betOutcomes, Р-26): экран события с выбранным исходом
  const href = eventHref(room.id, e.id)
  const allowed = open && may ? betOutcomes(e, me) : []
  const actions: FeedAction[] =
    allowed.length > MAX_OUTCOME_BUTTONS
      ? [{ label: 'Поставить', href, tone: 'main' }]
      : allowed.map((o) => ({ label: o.title, href: `${href}?side=${encodeURIComponent(o.id)}`, tone: isYes(o.title) ? 'yes' : isNo(o.title) ? 'no' : 'alt' }))
  return {
    kind: 'event',
    id: e.id,
    href,
    title: e.condition,
    step: stepText('event', what, open ? deadline : null, now, timeZone),
    big,
    basis,
    mine: mine.length > 0 ? 'вы: ' + mine.join(', ') : null,
    flag: subjectFlagText(room, e),
    waiting: null,
    actions,
    deadline,
    final: false,
  }
}

// Что с принятым пари — словом (фаза исхода, offerOutcome)
const OFFER_PHASE: Partial<Record<string, string>> = {
  marking: 'принято — ждём отметок',
  guarantor: 'решает гарант',
  'need-guarantor': 'нужен гарант',
  court: 'ждёт суда',
  approved: 'исход утверждён',
}

function offerCard(room: SavedRoom, o: OfferView, now: number, may: boolean, timeZone?: string): FeedCard {
  const me = room.memberId
  const sum = (n: number) => money(n, room.currency)
  const state = offerState(o)
  const status = offerStatus(state, now)
  const href = offerHref(room.id, o.id)
  const auction = state.auction ?? null
  const s = stakesOf(o)
  // Главное число — суммы сторон: «300 ₽ к 100 ₽»; торг до конца — лучшее встречное или старт; на обещание —
  // без денег
  let big: FeedBig | null
  if (o.promise) big = { value: 'на обещание', label: 'без денег', tone: 'plain' }
  else if (auction && status === 'open') {
    const best = o.bidding?.best ?? null
    big = best ? { value: sum(best.amount), label: `лучшее встречное · ${who(room, best.by)}`, tone: 'plain' } : { value: sum(auction.start), label: 'старт торга', tone: 'plain' }
  } else big = s ? { value: `${sum(s.author)} к ${sum(s.taker)}`, label: `банк ${sum(s.bank)}`, tone: 'plain' } : null
  const to = o.to === null ? 'всем' : o.to === me ? 'вам' : nameOf(room, o.to)
  const from = o.authorId === me ? 'вы' : nameOf(room, o.authorId)
  const open = status === 'open'
  const ends = auction ? auction.endsAt : o.closesAt
  const deadline = open ? ends : o.expectedAt > now ? o.expectedAt : null
  const phase = open ? (auction ? 'торг' : 'приём') : (OFFER_PHASE[offerOutcomeOf(room, o, now)?.phase ?? ''] ?? 'принято')
  // Встречное в торге: лучшее ли оно — как у лота («вас перебили»)
  const myBid = (o.bidding?.bids ?? []).some((b) => b.by === me)
  const mine =
    o.authorId === me
      ? 'ваше пари'
      : o.accepted?.by === me
        ? 'вы приняли'
        : myBid
          ? o.bidding?.best?.by === me
            ? 'ваше встречное — лучшее'
            : 'ваше встречное — вас перебили'
          : null
  const actions: FeedAction[] = []
  if (may && open && !auction && checkAccept(state, me, roomRolesOf(room), now) === null) {
    actions.push({ label: s ? `Принять ${sum(s.taker)}` : 'Принять', href, tone: 'main' })
  }
  return {
    kind: 'offer',
    id: o.id,
    href,
    title: o.condition,
    step: `${KIND_TITLE.offer} · ${from} → ${to} · ${phase}${open ? ' ' + (deadlineText(deadline, now, timeZone) ?? '') : ''}`.trimEnd(),
    big,
    basis: stakesLine(room, o, now),
    mine,
    flag: offerSubjectFlagText(room, o),
    waiting: null,
    actions,
    deadline,
    final: false,
  }
}

function lotCard(room: SavedRoom, l: LotView, now: number, may: boolean, timeZone?: string): FeedCard {
  const me = room.memberId
  const sum = (n: number) => money(n, room.currency)
  const href = lotHref(room.id, l.id)
  const out = lotOutcomeOf(room, l, now)
  const open = out.status === 'open'
  const best = l.bids[l.bids.length - 1] ?? null
  // Главное число — лучшая ставка; ставок нет — старт
  const big: FeedBig = best ? { value: sum(best.amount), label: `лучшая · ${who(room, best.by)}`, tone: 'plain' } : { value: sum(l.start), label: 'старт', tone: 'plain' }
  const n = l.bids.length
  const basis = `продавец — ${who(room, l.sellerId)} · ставок: ${n}, шаг ${sum(l.step)}`
  const myBids = l.bids.filter((b) => b.by === me)
  const top = myBids.length > 0 ? Math.max(...myBids.map((b) => b.amount)) : null
  const mine = l.sellerId === me ? 'вы продаёте' : top === null ? null : `ваша ставка ${sum(top)}${best?.by === me ? ' — лучшая' : ' — вас перебили'}`
  const endsAt = lotState(l).endsAt
  const deadline = open ? endsAt : (l.silenceUntil ?? l.disputeFrom ?? null)
  const next = nextLotBid(l)
  const actions: FeedAction[] = []
  if (may && open && best?.by !== me && checkLotBid(lotState(l), me, next, lotRoomOf(room), now) === null) {
    actions.push({ label: best ? `Перебить: ${sum(next)}` : `Ставка: ${sum(next)}`, href, tone: 'alt' })
  }
  return {
    kind: 'lot',
    id: l.id,
    href,
    title: l.title,
    step: open ? stepText('lot', 'торг', endsAt, now, timeZone) : `${KIND_TITLE.lot} · ${lotStatusText(room, l, now).text}`,
    big,
    basis,
    mine,
    flag: null,
    waiting: null,
    actions,
    deadline,
    final: false,
  }
}

function choiceCard(room: SavedRoom, c: ChoiceView, now: number, timeZone?: string): FeedCard {
  const me = room.memberId
  const sum = (n: number) => money(n, room.currency)
  const out = choiceOutcomeOf(c, now)
  // Главное число — лидер: вариант с большей суммой (поровну — первый); вкладов нет — числа нет
  const totals = c.options.map((o) => ({ o, total: c.stakes.filter((s) => s.option === o.id).reduce((n, s) => n + s.amount, 0) }))
  const lead = totals.reduce<(typeof totals)[number] | null>((best, x) => (x.total > 0 && (!best || x.total > best.total) ? x : best), null)
  const all = totals.reduce((n, x) => n + x.total, 0)
  const big: FeedBig | null = lead ? { value: sum(lead.total), label: `лидер · ${optionTitle(c, lead.o.id)}`, tone: 'plain' } : null
  const n = c.options.length
  const basis = all > 0 ? `всего вложено ${sum(all)} · вариантов: ${n} · получатель — ${recipientLine(room, c)}` : `вариантов: ${n} · получатель — ${recipientLine(room, c)}`
  const option = myOption(c, me)
  const mine = option === null ? null : `вы вложили ${sum(myStake(c, me))} в ${optionTitle(c, option)}`
  const deadline = out.status === 'options' ? c.optionsUntil : out.status === 'open' ? out.endsAt : null
  return {
    kind: 'choice',
    id: c.id,
    href: choiceHref(room.id, c.id),
    title: c.question,
    step: stepText('choice', phaseText(out.status), deadline, now, timeZone),
    big,
    basis,
    mine,
    flag: null,
    waiting: null,
    actions: [],
    deadline,
    final: false,
  }
}

// Окончательное (прошедшее, historyItems): итог словом и мой результат; действий нет
function finalCard(room: SavedRoom, item: HistoryItem): FeedCard {
  const href =
    item.kind === 'event'
      ? eventHref(room.id, item.id)
      : item.kind === 'offer'
        ? offerHref(room.id, item.id)
        : item.kind === 'lot'
          ? lotHref(room.id, item.id)
          : choiceHref(room.id, item.id)
  return {
    kind: item.kind,
    id: item.id,
    href,
    title: item.condition,
    step: `${KIND_TITLE[item.kind]} · итог: ${item.outcome}`,
    big: null,
    basis: '',
    mine: item.mine.kind === 'none' ? null : myResultText(item.mine, room.currency),
    flag: null,
    waiting: null,
    actions: [],
    deadline: item.at,
    final: true,
  }
}

// «Ждут вас»: дело «Сводки» по экрану спора — текст и срок на карточку; карточке без своих действий —
// действие дела («Голосовать», «Отметить исход», «Ответить»)
function withTask(card: FeedCard, tasks: readonly Task[]): FeedCard {
  const mine = tasks.filter((t) => t.href === card.href)
  if (mine.length === 0) return card
  const first = mine[0] // дела комнаты — по сроку: первое — ближайшее
  const actions = card.actions.length > 0 ? card.actions : [{ label: first.action, href: first.href, tone: 'main' as const }]
  const deadline = first.deadline ?? card.deadline
  return { ...card, waiting: mine.map((t) => t.text).join('; '), actions, deadline }
}

// Порядок: «ждут вас» — сверху, по сроку; дальше идущие по ближайшему сроку (без срока — ниже);
// окончательные — вниз, новые выше. Равные — как были
export function orderFeed(cards: readonly FeedCard[]): FeedCard[] {
  const tier = (c: FeedCard) => (c.waiting !== null ? 0 : c.final ? 2 : 1)
  const key = (c: FeedCard) => (c.final ? -(c.deadline ?? 0) : (c.deadline ?? Infinity))
  return cards
    .map((c, i) => ({ c, i }))
    .sort((a, b) => tier(a.c) - tier(b.c) || key(a.c) - key(b.c) || a.i - b.i)
    .map((p) => p.c)
}

// Вся лента комнаты на время сервера now: идущие споры с действиями и окончательные (прошедшие).
// Помеченному «выбыл» (Р-41) и в закрытой комнате (Р-43) действий «Да / Нет», «Принять», «Перебить» нет
export function feedCards(room: SavedRoom, now: number, timeZone?: string): FeedCard[] {
  const may = !iAmDropped(room) && !roomClosed(room)
  const events = savedEvents(room)
  const offers = savedOffers(room)
  const lots = savedLots(room)
  const choices = savedChoices(room)
  const going = [
    ...events.filter((e) => eventPastAt(e, now) === null).map((e) => eventCard(room, e, now, may, timeZone)),
    ...offers.filter((o) => offerPastNow(room, o, now) === null).map((o) => offerCard(room, o, now, may, timeZone)),
    ...lots.filter((l) => lotPastNow(room, l, now) === null).map((l) => lotCard(room, l, now, may, timeZone)),
    ...choices.filter((c) => choicePastNow(c, now) === null).map((c) => choiceCard(room, c, now, timeZone)),
  ]
  const tasks = roomTasks(room, now)
  const past = historyItems(room, events, offers, now, lots, choices, savedSettlement(room)?.promises ?? []).map((item) => finalCard(room, item))
  return orderFeed([...going.map((c) => withTask(c, tasks)), ...past])
}

export function filterFeed(cards: readonly FeedCard[], filter: FeedFilter): FeedCard[] {
  if (filter === 'all') return [...cards]
  if (filter === 'waiting') return cards.filter((c) => c.waiting !== null)
  return cards.filter((c) => c.kind === filter)
}

// Сколько карточек у каждого фильтра — число на чипе
export function feedCounts(cards: readonly FeedCard[]): Record<FeedFilter, number> {
  const counts: Record<FeedFilter, number> = { all: 0, waiting: 0, event: 0, offer: 0, lot: 0, choice: 0 }
  for (const c of cards) {
    counts.all++
    counts[c.kind]++
    if (c.waiting !== null) counts.waiting++
  }
  return counts
}

// Пусто под фильтром — словами
export function emptyText(filter: FeedFilter, total: number): string {
  if (total === 0) return 'Споров пока нет — начните первый: «+ Спор»'
  if (filter === 'waiting') return 'Сейчас ничего не ждёт вас'
  return 'Здесь пока пусто'
}
