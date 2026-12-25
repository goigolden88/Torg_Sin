// Текст экрана «Расчёт» (этап 5, Р-32): числа с основанием, «вы должны / вам должны», состояние и
// кнопки переводов, строка режима «кто кому», обещания (Р-44). Считает сервер (свод в ответе комнаты, settle.ts), права
// на кнопки — те же проверки правил (checkAnswer, checkRevoke, checkSettleMode); здесь — только показ.
// Чистые функции без DOM — с тестами (settleParts.test.ts)
import { currency as currencyOf, formatAmount, isCurrencyCode, plural } from '../rules/currency'
import type {
  EventView,
  OfferView,
  PromiseStatusView,
  PromiseView,
  SettlementView,
  SettleModeView,
  SettleSumView,
  TransferStatusView,
  TransferView,
} from '../rules/protocol'
import { checkAnswer, checkKept, checkPromiseAnswer, checkRevoke, checkSettleMode, MODE_LOCKED } from '../rules/settle'

// Комната на очки — «Таблица очков»: без переводов и подсказки
export const POINTS = 'PTS'

export function isPoints(currency: string): boolean {
  return currency === POINTS
}

// Адрес экрана «Расчёт» комнаты
export function settleHref(roomId: string): string {
  return `#/room/${roomId}/settle`
}

// «1 200 ₽»; валюта не из таблицы (сервер новее сайта) — число и код
export function sumText(units: number, currency: string): string {
  return isCurrencyCode(currency) ? formatAmount(units, currency) : `${units} ${currency}`
}

// Итог со знаком: «+1 200 ₽», «−300 ₽», «0 ₽»
export function signedSum(units: number, currency: string): string {
  return (units > 0 ? '+' : '') + sumText(units, currency)
}

// Из чего сложено число: «по 1 событию», «по 3 событиям», «по 2 пари», «по 5 событиям и пари»; лоты (Р-38) —
// «по 1 лоту», «по 3 событиям и 2 лотам», «по 5 событиям и пари, 1 лоту»; выборы (Р-39) — «по 1 выбору»,
// «по 2 лотам и 1 выбору», «по 3 событиям, 2 лотам и 1 выбору», «по 5 событиям и пари, 2 выборам»; ни из
// чего — ''
export function basisText(sum: SettleSumView): string {
  const { events, offers } = sum
  const lots = sum.lots ?? 0
  const choices = sum.choices ?? 0
  const base =
    events > 0 && offers > 0
      ? `${events + offers} событиям и пари`
      : events > 0
        ? `${events} ${plural(BigInt(events), ['событию', 'событиям', 'событиям'])}`
        : offers > 0
          ? `${offers} пари`
          : ''
  const lot = lots > 0 ? `${lots} ${plural(BigInt(lots), ['лоту', 'лотам', 'лотам'])}` : ''
  const choice = choices > 0 ? `${choices} ${plural(BigInt(choices), ['выбору', 'выборам', 'выборам'])}` : ''
  const parts = [base, lot, choice].filter(Boolean)
  if (parts.length === 0) return ''
  if (parts.length === 1) return `по ${parts[0]}`
  // «и» уже внутри («событиям и пари») — дальше через запятую; иначе последнее — через «и»
  if (base.includes(' и ')) return `по ${parts.join(', ')}`
  return `по ${parts.slice(0, -1).join(', ')} и ${parts[parts.length - 1]}`
}

function withBasis(amount: string, sum: SettleSumView): string {
  const basis = basisText(sum)
  return basis ? `${amount} ${basis}` : amount
}

// Три числа участника: «итог +1 200 ₽ по 5 событиям и пари», «ждёт окончательности +300 ₽ по 2 пари»,
// «в игре 500 ₽ по 3 событиям» (в игре — свои ставки, без знака)
export type MemberNumbers = { total: string; pending: string; inPlay: string }

export function memberNumbers(m: Pick<SettlementView['members'][number], 'total' | 'pending' | 'inPlay'>, currency: string): MemberNumbers {
  return {
    total: withBasis(signedSum(m.total.amount, currency), m.total),
    pending: withBasis(signedSum(m.pending.amount, currency), m.pending),
    inPlay: withBasis(sumText(m.inPlay.amount, currency), m.inPlay),
  }
}

// Верх «Расчёта» — «портфель» (Р-50, #174): сумма и основание порознь — сумма крупно, основание подписью;
// цвет — по знаку (в игре — свои ставки, без цвета)
export type NumberPart = { sum: string; basis: string; tone: 'win' | 'loss' | '' }

function tone(amount: number): NumberPart['tone'] {
  return amount > 0 ? 'win' : amount < 0 ? 'loss' : ''
}

// Итог со знаком, основанием и цветом — одно число (список мест Leaders: «Расчёт» и «История»)
export function signedPart(sum: SettleSumView, currency: string): NumberPart {
  return { sum: signedSum(sum.amount, currency), basis: basisText(sum), tone: tone(sum.amount) }
}

export function portfolio(
  m: Pick<SettlementView['members'][number], 'total' | 'pending' | 'inPlay'>,
  currency: string,
): { total: NumberPart; pending: NumberPart; inPlay: NumberPart } {
  return {
    total: signedPart(m.total, currency),
    pending: signedPart(m.pending, currency),
    inPlay: { sum: sumText(m.inPlay.amount, currency), basis: basisText(m.inPlay), tone: '' },
  }
}

// Строка в блоке комнаты: «Ваш итог: +1 200 ₽ по 5 событиям и пари»
export function myTotalLine(settlement: SettlementView, me: string, currency: string): string {
  const m = settlement.members.find((x) => x.memberId === me)
  return 'Ваш итог: ' + (m ? memberNumbers(m, currency).total : sumText(0, currency))
}

// Считать нечего: ни у кого нет окончательного события, пари, полученного лота или решённого выбора и
// переводов нет
export function nothingFinal(settlement: SettlementView): boolean {
  return (
    settlement.transfers.length === 0 &&
    settlement.members.every((m) => m.total.events === 0 && m.total.offers === 0 && !m.total.lots && !m.total.choices)
  )
}

// Сколько споров ждут окончательности: утверждённые, ещё не окончательные (как «ждёт окончательности»
// свода): событие — исход «утверждён», не «без игры»; пари — исход «утверждён»
export function pendingDisputes(events: readonly EventView[], offers: readonly OfferView[]): number {
  const e = events.filter((x) => !x.cancelled && x.outcome?.status === 'approved' && !x.outcome.void).length
  const o = offers.filter((x) => x.outcome?.phase === 'approved').length
  return e + o
}

// Долг из подсказки «кто кому» для окна «Перевёл» / «Получил»: с кем и сколько
export type Debt = { other: string; amount: number }

// Переплата в окне «Перевёл» (send) / «Получил» (receive), Р-66: сумма больше подсказки «кто кому» — на сколько и
// что будет дальше; не больше — null. «По ставкам» долг пары станет обратным; в «Меньше переводов» долги
// раскладываются заново между всеми — обратного долга может и не быть, пересчитается «Кто кому» (Р-67). Не
// запрет: правила расчёта переплату принимают (Р-32)
export function overpayText(kind: 'send' | 'receive', units: number, debt: number, currency: string, mode: SettleModeView): string | null {
  if (units <= debt) return null
  const next =
    mode === 'fewest'
      ? '«Кто кому» пересчитается между всеми'
      : `Долг станет обратным: ${kind === 'send' ? 'должны будут уже вам' : 'должны будете уже вы'}`
  return `Это на ${sumText(units - debt, currency)} больше, чем по подсказке. ${next}. Проверьте, нет ли лишнего нуля.`
}

// «Кто кому» карточками (Р-50, #174): по человеку и направлению — «Вы → Боря» (out), «Вера → вам» (in).
// debt — остаток по подсказке «кто кому» (0 — его нет), pending — переводы «ждёт подтверждения» между нами
// в ту же сторону: перевёл всё — подсказка пуста, а карточка с «Получил» у получателя остаётся.
// Сначала «вы →», потом «→ вам»; внутри — по порядку подсказки, затем переводов
export type PartyCard = { dir: 'out' | 'in'; other: string; debt: number; pending: TransferView[] }

export function partyCards(settlement: SettlementView, me: string): PartyCard[] {
  const cards: PartyCard[] = []
  const card = (dir: PartyCard['dir'], other: string): PartyCard => {
    let c = cards.find((x) => x.dir === dir && x.other === other)
    if (!c) cards.push((c = { dir, other, debt: 0, pending: [] }))
    return c
  }
  for (const s of settlement.suggestions) {
    if (s.from === me) card('out', s.to).debt += s.amount
    else if (s.to === me) card('in', s.from).debt += s.amount
  }
  for (const t of settlement.transfers) {
    if (!inCard(t, me)) continue
    if (t.from === me) card('out', t.to).pending.push(t)
    else card('in', t.from).pending.push(t)
  }
  return [...cards.filter((c) => c.dir === 'out'), ...cards.filter((c) => c.dir === 'in')]
}

// Кнопка долга в карточке: должнику — «Перевёл» на остаток; получателю — «Получил» (отметка сам), но
// пока ждёт ответа его «Перевёл» — сначала «Получил» / «Не получал» на него (кнопки перевода)
export function partyAction(card: PartyCard): 'send' | 'receive' | null {
  if (card.debt <= 0) return null
  if (card.dir === 'out') return 'send'
  return card.pending.length === 0 ? 'receive' : null
}

// Строка перевода в карточке: «Вера отметил(а) «Перевёл» 400 ₽» / «Вы отметили «Перевёл» 100 ₽ — ждёт «Получил»»
export function pendingText(card: PartyCard, t: TransferView, name: string, currency: string): string {
  const sum = sumText(t.amount, currency)
  return card.dir === 'in' ? `${name} отметил(а) «Перевёл» ${sum}` : `Вы отметили «Перевёл» ${sum} — ждёт «Получил»`
}

// Карточка комнаты в «Моих комнатах»: «вы должны 300 ₽» / «вам должны 900 ₽»; баланс ноль, свода нет,
// комната на очки — ничего
export function balanceNote(settlement: SettlementView | null, me: string, currency: string): string | null {
  if (!settlement || isPoints(currency)) return null
  const m = settlement.members.find((x) => x.memberId === me)
  if (!m || m.balance === 0) return null
  return m.balance < 0 ? `вы должны ${sumText(-m.balance, currency)}` : `вам должны ${sumText(m.balance, currency)}`
}

// Таблица очков: по убыванию итога; при равенстве — по порядку входа
export function byTotal<T extends { total: SettleSumView }>(members: readonly T[]): T[] {
  return members.map((m, i) => ({ m, i })).sort((a, b) => b.m.total.amount - a.m.total.amount || a.i - b.i).map((x) => x.m)
}

export const TRANSFER_STATUS: Record<TransferStatusView, string> = {
  pending: 'ждёт подтверждения',
  received: 'получен',
  rejected: 'отклонён',
  cancelled: 'отменён',
}

// Кнопки перевода для участника me — только те, что разрешают правила: получателю у «ждёт
// подтверждения» — «Получил» и «Не получал»; должнику у своего «Перевёл» — «Отозвать»; получателю у
// «получен» — «Отменить отметку»
export type TransferButton = { act: 'receive' | 'reject' | 'cancel'; label: string }

export function transferButtons(t: TransferView, me: string, room: { currency: string; members: readonly string[] }): TransferButton[] {
  const out: TransferButton[] = []
  if (checkAnswer(room, t, me) === null) out.push({ act: 'receive', label: 'Получил' }, { act: 'reject', label: 'Не получал' })
  if (checkRevoke(room, t, me) === null) out.push({ act: 'cancel', label: me === t.to ? 'Отменить отметку' : 'Отозвать' })
  return out
}

// Кнопки перевода в «Переводах» (#195) — журнал: перевод «ждёт подтверждения» между мной и другим стоит в
// карточке «Кто кому» (partyCards) с теми же кнопками — здесь без них, действие одно и в одном месте; прочие —
// по правам, как transferButtons (получателю у «получен» — «Отменить отметку», в карточках её нет)
export function journalButtons(t: TransferView, me: string, room: { currency: string; members: readonly string[] }): TransferButton[] {
  if (inCard(t, me)) return []
  return transferButtons(t, me, room)
}

// Перевод стоит в карточке «Кто кому» у me — то же условие, что у partyCards
function inCard(t: TransferView, me: string): boolean {
  return t.status === 'pending' && (t.from === me || t.to === me)
}

// Обещания (Р-44): «Вы обещали» — где я проиграл, «Вам обещали» — где выиграл, по порядку пари; поля
// promises нет (сервер старше) — оба пусто
export function myPromises(settlement: SettlementView, me: string): { mine: PromiseView[]; owed: PromiseView[] } {
  const all = settlement.promises ?? []
  return { mine: all.filter((p) => p.from === me), owed: all.filter((p) => p.to === me) }
}

export const PROMISE_STATUS: Record<PromiseStatusView, string> = {
  waiting: 'ждёт исполнения',
  kept: '«Исполнил» — ждёт ответа',
  received: 'получено',
  rejected: 'не получено',
}

// Кнопки обещания для me — только те, что разрешают правила: проигравшему — «Исполнил» (checkKept);
// выигравшему — «Получил» и, на «Исполнил», «Не получил» (checkPromiseAnswer)
export type PromiseButton = { act: 'kept' | 'received' | 'rejected'; label: string }

export function promiseButtons(p: PromiseView, me: string): PromiseButton[] {
  const out: PromiseButton[] = []
  if (checkKept(p, me) === null) out.push({ act: 'kept', label: 'Исполнил' })
  if (checkPromiseAnswer(p, me, 'received') === null) out.push({ act: 'received', label: 'Получил' })
  if (checkPromiseAnswer(p, me, 'rejected') === null) out.push({ act: 'rejected', label: 'Не получил' })
  return out
}

// Режим «кто кому» (Р-32): название и пояснение
export const MODE_TITLE: Record<SettleModeView, string> = {
  stakes: 'По ставкам',
  fewest: 'Меньше переводов',
}
export const MODE_ABOUT: Record<SettleModeView, string> = {
  stakes: 'каждый платит тому, кому проиграл',
  fewest: 'долги сводятся через всех',
}
export const MODES: readonly SettleModeView[] = ['stakes', 'fewest']

// «По ставкам — каждый платит тому, кому проиграл»
export function modeLabel(mode: SettleModeView): string {
  return `${MODE_TITLE[mode]} — ${MODE_ABOUT[mode]}`
}

export const MODE_LOCKED_NOTE = 'Режим меняется, когда все в расчёте'

// Может ли me сменить режим сейчас (checkSettleMode на другой режим): «можно» — кнопка «Изменить»;
// «закрыто переводами» — пояснение; не ведущий или комната на очки — ничего
export function modeChange(
  settlement: SettlementView,
  room: { hostId: string; currency: string },
  me: string,
): 'can' | 'locked' | 'none' {
  const other: SettleModeView = settlement.mode === 'stakes' ? 'fewest' : 'stakes'
  const refusal = checkSettleMode(settlement, room, me, other)
  if (refusal === null) return 'can'
  return refusal === MODE_LOCKED ? 'locked' : 'none'
}

// Сумма в поле: минимальные единицы → «300» или «300,5» (подсказка в окне «Перевёл» / «Получил»)
export function amountText(units: number, currency: string): string {
  if (!isCurrencyCode(currency)) return String(units)
  const digits = currencyOf(currency).digits
  if (digits === 0) return String(units)
  const s = String(units).padStart(digits + 1, '0')
  const frac = s.slice(-digits).replace(/0+$/, '')
  return s.slice(0, -digits) + (frac ? ',' + frac : '')
}
