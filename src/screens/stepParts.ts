// Полоса шагов спора (#173, Р-50; макет — экран «Суд»): «Приём» (у лота и торга — «Торг») · «Исход» ·
// «Апелляция» · «Суд» · «Окончательно» и текущий шаг — по виду и состоянию спора из ответа, на часах
// сервера. Какие шаги есть: апелляция — у пула и пари (у лота её нет, Р-38; у суда без апелляции —
// «ждёт суда», молчание без гаранта — тоже нет: решение суда окончательное; подать её некому — нет, #193);
// суд — только когда он собран; у выбора (Р-39) нет ни апелляции, ни суда. Текущий: приём идёт — «Приём»;
// исход идёт — «Исход»; исход утверждён и срок апелляции идёт — «Апелляция» (подать некому — «Исход»);
// суд собран и не решил — «Суд»; окончательно
// (и отменено судом) — пройдены все. Не состоялось (событие отменено, пари истекло или отозвано, лот
// снят или не продан, выбор не состоялся) — полосы нет. Считают правила (eventStatus, offerOutcome, статус
// лота и выбора с сервера) — здесь только раскладка по шагам. Без разметки: её — StepsBar
import { eventStatus } from '../rules/event'
import type { ChoiceView, CourtView, EventView, LotView, OfferPhase, OfferStatus } from '../rules/protocol'

export type DisputeKind = 'event' | 'offer' | 'lot' | 'choice'
export type Stage = 'intake' | 'outcome' | 'appeal' | 'court' | 'final'

// Вид спора, шаг (null — не состоялось), торг ли (у пари), подана ли апелляция, собран ли суд и может ли
// её кто-нибудь подать (appealBlock правил, #193; не задано — может)
export type StepsOf = { kind: DisputeKind; stage: Stage | null; auction?: boolean; appeal?: boolean; court?: boolean; appealable?: boolean }

// Шаги по порядку, номер текущего и «пройдено всё» (окончательно)
export type Steps = { steps: string[]; current: number; done: boolean }

export function disputeSteps(x: StepsOf): Steps | null {
  if (x.stage === null) return null
  const court = x.kind !== 'choice' && !!x.court
  // Суд без апелляции решает окончательно — шага апелляции у такого спора нет; подать её некому (#193) —
  // тоже нет: спор на «Исходе» до окончательного
  const appeal = (x.kind === 'event' || x.kind === 'offer') && !(court && !x.appeal) && (x.appealable !== false || !!x.appeal)
  const items: [Stage, string][] = [
    ['intake', x.kind === 'lot' || x.auction ? 'Торг' : 'Приём'],
    ['outcome', 'Исход'],
    ...(appeal ? [['appeal', 'Апелляция'] as [Stage, string]] : []),
    ...(court ? [['court', 'Суд'] as [Stage, string]] : []),
    ['final', 'Окончательно'],
  ]
  const steps = items.map(([, label]) => label)
  if (x.stage === 'final') return { steps, current: steps.length - 1, done: true }
  // Шага нет у вида (апелляция у лота, суд не собран) — спор ещё на «Исходе»
  const at = items.findIndex(([stage]) => stage === x.stage)
  return { steps, current: at === -1 ? 1 : at, done: false }
}

// Суд, который ещё не решил
function courtOpen(c: CourtView | null | undefined): boolean {
  return !!c && !c.decision
}

// Пул: событие из ответа на часах сервера now. Утверждён и срок апелляции идёт — «Апелляция»; срок
// прошёл между опросами (finalAt) — окончательно
export function eventStage(e: EventView, now: number): Stage | null {
  if (e.cancelled) return null
  if (eventStatus(e, now) === 'open') return 'intake'
  const o = e.outcome
  if (!o) return 'outcome'
  if (o.status === 'final' || o.status === 'cancelled') return 'final'
  if (courtOpen(o.court)) return 'court'
  if (o.status === 'approved') return o.finalAt !== null && now >= o.finalAt ? 'final' : 'appeal'
  return 'outcome'
}

// appealable — может ли кто-нибудь подать апелляцию на now (eventMayAppeal: appealBlock правил, #193);
// спрашивается только на шаге «Апелляция»: до утверждения и после окончательного полоса — как всегда
export function eventSteps(e: EventView, now: number, appealable = true): Steps | null {
  const stage = eventStage(e, now)
  return disputeSteps({ kind: 'event', stage, appeal: !!e.outcome?.appeal, court: !!e.outcome?.court, appealable: stage !== 'appeal' || appealable })
}

// Пари: статус (offerStatus) и фаза исхода (offerOutcome с делом суда) на часах сервера; суд — из ответа
export function offerStage(status: OfferStatus, phase: OfferPhase | null, court: CourtView | null | undefined): Stage | null {
  if (status === 'open') return 'intake'
  if (status !== 'accepted') return null
  if (phase === 'final' || phase === 'cancelled') return 'final'
  if (courtOpen(court)) return 'court'
  if (phase === 'approved') return 'appeal'
  return 'outcome'
}

export function offerSteps(
  o: { outcome: { appeal?: unknown; court?: CourtView | null } | null },
  status: OfferStatus,
  phase: OfferPhase | null,
  auction: boolean,
  appealable = true, // offerMayAppeal (appealBlock правил, #193) — как у пула, только на шаге «Апелляция»
): Steps | null {
  const court = o.outcome?.court
  const stage = offerStage(status, phase, court)
  return disputeSteps({ kind: 'offer', stage, auction, appeal: !!o.outcome?.appeal, court: !!court, appealable: stage !== 'appeal' || appealable })
}

// Лот (Р-38): торг идёт — «Торг»; ждёт передачи, передан, «Не получил» без суда — «Исход»; суд —
// «Суд»; получен или не передан судом — окончательно; снят, не продан, «Не смогу передать» — полосы нет
export function lotStage(l: Pick<LotView, 'status'>): Stage | null {
  switch (l.status) {
    case 'open':
      return 'intake'
    case 'awaiting':
    case 'handed':
    case 'dispute':
      return 'outcome'
    case 'court':
      return 'court'
    case 'received':
    case 'undelivered':
      return 'final'
    default:
      return null
  }
}

export function lotSteps(l: Pick<LotView, 'status' | 'court'>): Steps | null {
  return disputeSteps({ kind: 'lot', stage: lotStage(l), court: !!l.court })
}

// Выбор (Р-39): варианты и вклады — «Приём»; ничья ждёт жребия — «Исход»; решён — окончательно (решение
// выбора не обжалуется); не состоялся — полосы нет
export function choiceStage(c: Pick<ChoiceView, 'status'>): Stage | null {
  if (c.status === 'options' || c.status === 'open') return 'intake'
  if (c.status === 'draw') return 'outcome'
  if (c.status === 'decided') return 'final'
  return null
}

export function choiceSteps(c: Pick<ChoiceView, 'status'>): Steps | null {
  return disputeSteps({ kind: 'choice', stage: choiceStage(c) })
}
