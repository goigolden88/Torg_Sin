import { describe, expect, it } from 'vitest'
import type { EventView, OfferView, SettlementView, TransferView } from '../rules/protocol'
import {
  amountText,
  balanceNote,
  basisText,
  byTotal,
  journalButtons,
  memberNumbers,
  modeChange,
  modeLabel,
  MODES,
  myPromises,
  myTotalLine,
  nothingFinal,
  overpayText,
  partyAction,
  partyCards,
  pendingDisputes,
  pendingText,
  portfolio,
  PROMISE_STATUS,
  promiseButtons,
  signedSum,
  transferButtons,
} from './settleParts'
import type { PromiseView } from '../rules/protocol'

// Обещание (Р-44): Боря (B) проиграл Вере (V) — везёт шашлык
function promise(extra: Partial<PromiseView> = {}): PromiseView {
  return { offer: 'O1', at: 10, from: 'B', to: 'V', text: 'везёт шашлык', status: 'waiting', changedAt: 10, ...extra }
}

describe('обещания (Р-44)', () => {
  it('«Вы обещали» — где я проиграл, «Вам обещали» — где выиграл; поля нет — пусто', () => {
    const s: SettlementView = { mode: 'stakes', members: [], transfers: [], suggestions: [], promises: [promise(), promise({ offer: 'O2', from: 'V', to: 'G' })] }
    expect(myPromises(s, 'B')).toEqual({ mine: [promise()], owed: [] })
    expect(myPromises(s, 'V')).toEqual({ mine: [promise({ offer: 'O2', from: 'V', to: 'G' })], owed: [promise()] })
    expect(myPromises(s, 'A')).toEqual({ mine: [], owed: [] })
    expect(myPromises({ ...s, promises: undefined }, 'B')).toEqual({ mine: [], owed: [] })
  })

  it('кнопки — по правилам: проигравшему «Исполнил», выигравшему «Получил», на «Исполнил» — и «Не получил»', () => {
    expect(promiseButtons(promise(), 'B').map((b) => b.label)).toEqual(['Исполнил'])
    expect(promiseButtons(promise(), 'V').map((b) => b.label)).toEqual(['Получил'])
    expect(promiseButtons(promise(), 'A')).toEqual([])
    const kept = promise({ status: 'kept' })
    expect(promiseButtons(kept, 'B')).toEqual([])
    expect(promiseButtons(kept, 'V').map((b) => b.act)).toEqual(['received', 'rejected'])
    const rejected = promise({ status: 'rejected' })
    expect(promiseButtons(rejected, 'B').map((b) => b.act)).toEqual(['kept'])
    expect(promiseButtons(rejected, 'V').map((b) => b.act)).toEqual(['received'])
    const received = promise({ status: 'received' })
    expect(promiseButtons(received, 'B')).toEqual([])
    expect(promiseButtons(received, 'V')).toEqual([])
  })

  it('состояние словами', () => {
    expect(PROMISE_STATUS.waiting).toBe('ждёт исполнения')
    expect(PROMISE_STATUS.received).toBe('получено')
    expect(PROMISE_STATUS.rejected).toBe('не получено')
  })
})

const N = ' ' // неразрывный пробел: между разрядами и перед знаком валюты
const zero = { amount: 0, events: 0, offers: 0 }

function member(memberId: string, extra: Partial<SettlementView['members'][number]> = {}): SettlementView['members'][number] {
  return { memberId, total: zero, pending: zero, inPlay: zero, sent: 0, received: 0, balance: 0, ...extra }
}

function transfer(extra: Partial<TransferView> = {}): TransferView {
  return { id: 'T1', at: 10, from: 'A', to: 'B', amount: 30000, by: 'sender', status: 'pending', changedAt: 10, ...extra }
}

// Аня должна Пете 300 ₽, Вера должна Ане 900 ₽
const settlement: SettlementView = {
  mode: 'stakes',
  members: [
    member('A', { total: { amount: 60000, events: 3, offers: 2 }, balance: 60000 }),
    member('P', { total: { amount: 30000, events: 0, offers: 1 }, balance: 30000 }),
    member('V', { total: { amount: -90000, events: 1, offers: 0 }, balance: -90000 }),
  ],
  transfers: [],
  suggestions: [
    { from: 'A', to: 'P', amount: 30000 },
    { from: 'V', to: 'A', amount: 90000 },
  ],
}
const room = { currency: 'RUB', members: ['A', 'P', 'V'] }

describe('числа с основанием', () => {
  it('итог со знаком', () => {
    expect(signedSum(120000, 'RUB')).toBe(`+1${N}200${N}₽`)
    expect(signedSum(-30000, 'RUB')).toBe(`−300${N}₽`)
    expect(signedSum(0, 'RUB')).toBe(`0${N}₽`)
    expect(signedSum(21, 'PTS')).toBe(`+21${N}очко`)
  })

  it('из чего сложено: события, пари, вместе', () => {
    expect(basisText({ amount: 1, events: 1, offers: 0 })).toBe('по 1 событию')
    expect(basisText({ amount: 1, events: 3, offers: 0 })).toBe('по 3 событиям')
    expect(basisText({ amount: 1, events: 21, offers: 0 })).toBe('по 21 событию')
    expect(basisText({ amount: 1, events: 0, offers: 2 })).toBe('по 2 пари')
    expect(basisText({ amount: 1, events: 3, offers: 2 })).toBe('по 5 событиям и пари')
    expect(basisText(zero)).toBe('')
  })

  it('три числа участника и строка в комнате', () => {
    const m = member('A', {
      total: { amount: 120000, events: 3, offers: 2 },
      pending: { amount: 30000, events: 0, offers: 2 },
      inPlay: { amount: 50000, events: 3, offers: 0 },
    })
    expect(memberNumbers(m, 'RUB')).toEqual({
      total: `+1${N}200${N}₽ по 5 событиям и пари`,
      pending: `+300${N}₽ по 2 пари`,
      inPlay: `500${N}₽ по 3 событиям`,
    })
    expect(memberNumbers(member('B'), 'RUB')).toEqual({ total: `0${N}₽`, pending: `0${N}₽`, inPlay: `0${N}₽` })
    expect(myTotalLine(settlement, 'A', 'RUB')).toBe(`Ваш итог: +600${N}₽ по 5 событиям и пари`)
    expect(myTotalLine(settlement, 'чужой', 'RUB')).toBe(`Ваш итог: 0${N}₽`)
  })

  it('«портфель»: сумма и основание порознь, цвет по знаку; в игре — без цвета', () => {
    const m = member('A', {
      total: { amount: 60000, events: 0, offers: 2 },
      pending: { amount: -20000, events: 0, offers: 1 },
      inPlay: { amount: 50000, events: 1, offers: 0 },
    })
    expect(portfolio(m, 'RUB')).toEqual({
      total: { sum: `+600${N}₽`, basis: 'по 2 пари', tone: 'win' },
      pending: { sum: `−200${N}₽`, basis: 'по 1 пари', tone: 'loss' },
      inPlay: { sum: `500${N}₽`, basis: 'по 1 событию', tone: '' },
    })
    expect(portfolio(member('B'), 'RUB').total).toEqual({ sum: `0${N}₽`, basis: '', tone: '' })
  })
})

describe('долги и карточка комнаты', () => {
  it('«кто кому» карточками: из подсказки, сначала «вы →», потом «→ вам»', () => {
    expect(partyCards(settlement, 'A')).toEqual([
      { dir: 'out', other: 'P', debt: 30000, pending: [] },
      { dir: 'in', other: 'V', debt: 90000, pending: [] },
    ])
    expect(partyCards(settlement, 'P')).toEqual([{ dir: 'in', other: 'A', debt: 30000, pending: [] }])
    expect(partyCards({ ...settlement, suggestions: [] }, 'A')).toEqual([])
  })

  it('«кто кому»: перевод «ждёт подтверждения» — в карточку той же пары; перевёл всё — карточка остаётся', () => {
    const sent = transfer({ id: 'T2', from: 'V', to: 'A', amount: 40000 })
    const s = {
      ...settlement,
      suggestions: [{ from: 'V', to: 'A', amount: 50000 }],
      transfers: [sent, transfer({ id: 'T3', from: 'V', to: 'A', status: 'received' }), transfer({ id: 'T4', from: 'P', to: 'V' })],
    }
    expect(partyCards(s, 'A')).toEqual([{ dir: 'in', other: 'V', debt: 50000, pending: [sent] }])
    expect(partyCards(s, 'V')).toEqual([
      { dir: 'out', other: 'A', debt: 50000, pending: [sent] },
      { dir: 'in', other: 'P', debt: 0, pending: [s.transfers[2]] },
    ])
    const all = { ...s, suggestions: [] }
    expect(partyCards(all, 'A')).toEqual([{ dir: 'in', other: 'V', debt: 0, pending: [sent] }])
  })

  it('кнопка долга: должнику «Перевёл»; получателю «Получил», пока нет ждущего ответа перевода', () => {
    const t = transfer({ from: 'V', to: 'A' })
    expect(partyAction({ dir: 'out', other: 'P', debt: 30000, pending: [] })).toBe('send')
    expect(partyAction({ dir: 'out', other: 'P', debt: 30000, pending: [t] })).toBe('send')
    expect(partyAction({ dir: 'out', other: 'P', debt: 0, pending: [t] })).toBeNull()
    expect(partyAction({ dir: 'in', other: 'V', debt: 90000, pending: [] })).toBe('receive')
    expect(partyAction({ dir: 'in', other: 'V', debt: 50000, pending: [t] })).toBeNull()
  })

  it('строка перевода в карточке', () => {
    const t = transfer({ from: 'V', to: 'A', amount: 40000 })
    expect(pendingText({ dir: 'in', other: 'V', debt: 0, pending: [t] }, t, 'Вера', 'RUB')).toBe(`Вера отметил(а) «Перевёл» 400${N}₽`)
    expect(pendingText({ dir: 'out', other: 'A', debt: 0, pending: [t] }, t, 'Аня', 'RUB')).toBe(`Вы отметили «Перевёл» 400${N}₽ — ждёт «Получил»`)
  })

  it('карточка: по балансу; ноль, нет свода, очки — ничего', () => {
    expect(balanceNote(settlement, 'V', 'RUB')).toBe(`вы должны 900${N}₽`)
    expect(balanceNote(settlement, 'P', 'RUB')).toBe(`вам должны 300${N}₽`)
    expect(balanceNote({ ...settlement, members: [member('A')] }, 'A', 'RUB')).toBeNull()
    expect(balanceNote(null, 'A', 'RUB')).toBeNull()
    expect(balanceNote(settlement, 'V', 'PTS')).toBeNull()
  })

  it('считать нечего: нет окончательных и переводов', () => {
    expect(nothingFinal(settlement)).toBe(false)
    const empty = { ...settlement, members: [member('A', { pending: { amount: 100, events: 1, offers: 0 } })], suggestions: [] }
    expect(nothingFinal(empty)).toBe(true)
    expect(nothingFinal({ ...empty, transfers: [transfer()] })).toBe(false)
  })

  it('ждут окончательности: утверждённые события (не «без игры») и пари', () => {
    const ev = (status: string, extra: object = {}) => ({ cancelled: null, outcome: { status, void: false }, ...extra }) as unknown as EventView
    const of = (phase: string) => ({ outcome: { phase } }) as unknown as OfferView
    const events = [ev('approved'), ev('final'), ev('approved', { outcome: { status: 'approved', void: true } }), ev('proposed'), { cancelled: null, outcome: null } as unknown as EventView]
    expect(pendingDisputes(events, [of('approved'), of('final'), of('marking'), { outcome: null } as unknown as OfferView])).toBe(2)
  })

  it('таблица очков — по убыванию итога, равные — по порядку входа', () => {
    const list = [member('A', { total: { amount: 5, events: 1, offers: 0 } }), member('B', { total: { amount: 9, events: 1, offers: 0 } }), member('C', { total: { amount: 5, events: 1, offers: 0 } })]
    expect(byTotal(list).map((m) => m.memberId)).toEqual(['B', 'A', 'C'])
  })
})

describe('кнопки перевода — по правилам', () => {
  it('ждёт подтверждения: получателю «Получил» и «Не получал», должнику «Отозвать», прочим — ничего', () => {
    const t = transfer()
    expect(transferButtons(t, 'B', room).map((b) => b.label)).toEqual(['Получил', 'Не получал'])
    expect(transferButtons(t, 'A', room).map((b) => b.label)).toEqual(['Отозвать'])
    expect(transferButtons(t, 'V', room)).toEqual([])
  })

  it('получен: получателю «Отменить отметку»; отклонён и отменён — ничего', () => {
    expect(transferButtons(transfer({ status: 'received' }), 'B', room)).toEqual([{ act: 'cancel', label: 'Отменить отметку' }])
    expect(transferButtons(transfer({ status: 'received' }), 'A', room)).toEqual([])
    expect(transferButtons(transfer({ status: 'received', by: 'receiver' }), 'B', room)).toEqual([{ act: 'cancel', label: 'Отменить отметку' }])
    expect(transferButtons(transfer({ status: 'rejected' }), 'B', room)).toEqual([])
    expect(transferButtons(transfer({ status: 'cancelled' }), 'A', room)).toEqual([])
  })
})

describe('кнопки в «Переводах» — журнал (#195)', () => {
  it('ждёт подтверждения и стоит в карточке «Кто кому» — без кнопок и получателю, и отправителю', () => {
    const t = transfer()
    const s: SettlementView = { ...settlement, transfers: [t] }
    expect(partyCards(s, 'B').some((c) => c.pending.includes(t))).toBe(true)
    expect(partyCards(s, 'A').some((c) => c.pending.includes(t))).toBe(true)
    expect(journalButtons(t, 'B', room)).toEqual([])
    expect(journalButtons(t, 'A', room)).toEqual([])
    expect(journalButtons(t, 'V', room)).toEqual([])
  })

  it('принят — по правам, как transferButtons: получателю «Отменить отметку», отправителю ничего', () => {
    for (const by of ['sender', 'receiver'] as const) {
      const t = transfer({ status: 'received', by })
      expect(journalButtons(t, 'B', room)).toEqual([{ act: 'cancel', label: 'Отменить отметку' }])
      expect(journalButtons(t, 'B', room)).toEqual(transferButtons(t, 'B', room))
      expect(journalButtons(t, 'A', room)).toEqual([])
    }
  })

  it('отклонён и отменён — без кнопок', () => {
    expect(journalButtons(transfer({ status: 'rejected' }), 'B', room)).toEqual([])
    expect(journalButtons(transfer({ status: 'cancelled' }), 'A', room)).toEqual([])
  })
})

describe('режим «кто кому»', () => {
  const host = { hostId: 'A', currency: 'RUB' }

  it('строка режима', () => {
    expect(modeLabel('stakes')).toBe('По ставкам — каждый платит тому, кому проиграл')
    expect(modeLabel('fewest')).toBe('Меньше переводов — долги сводятся через всех')
  })

  it('ведущему без переводов — можно; после перевода — закрыто, пока не все в расчёте; прочим и в очках — ничего', () => {
    expect(modeChange(settlement, host, 'A')).toBe('can')
    expect(modeChange(settlement, host, 'P')).toBe('none')
    expect(modeChange(settlement, { hostId: 'A', currency: 'PTS' }, 'A')).toBe('none')
    const sent = { ...settlement, transfers: [transfer({ from: 'V', to: 'A', amount: 10000 })] }
    expect(modeChange(sent, host, 'A')).toBe('locked')
    const settled = { ...sent, members: settlement.members.map((m) => ({ ...m, balance: 0 })), transfers: [transfer({ status: 'received' })] }
    expect(modeChange(settled, host, 'A')).toBe('can')
  })
})

describe('переплата в окне «Перевёл» / «Получил» (Р-66)', () => {
  it('меньше подсказки и ровно — слов нет', () => {
    for (const mode of MODES) {
      for (const kind of ['send', 'receive'] as const) {
        expect(overpayText(kind, 10000, 20000, 'RUB', mode)).toBeNull()
        expect(overpayText(kind, 20000, 20000, 'RUB', mode)).toBeNull()
      }
    }
  })

  it('«По ставкам»: больше, хоть на копейку, — на сколько и чей станет долг', () => {
    expect(overpayText('send', 20000000, 30000, 'RUB', 'stakes')).toBe(
      `Это на 199${N}700${N}₽ больше, чем по подсказке. Долг станет обратным: должны будут уже вам. Проверьте, нет ли лишнего нуля.`,
    )
    expect(overpayText('receive', 60000, 50000, 'RUB', 'stakes')).toBe(
      `Это на 100${N}₽ больше, чем по подсказке. Долг станет обратным: должны будете уже вы. Проверьте, нет ли лишнего нуля.`,
    )
    expect(overpayText('send', 30001, 30000, 'RUB', 'stakes')).toContain(`Это на 0,01${N}₽ больше`)
  })

  it('«Меньше переводов»: на сколько и что «Кто кому» пересчитается — про обратный долг ни слова (Р-67)', () => {
    for (const kind of ['send', 'receive'] as const) {
      expect(overpayText(kind, 30000, 20000, 'RUB', 'fewest')).toBe(
        `Это на 100${N}₽ больше, чем по подсказке. «Кто кому» пересчитается между всеми. Проверьте, нет ли лишнего нуля.`,
      )
    }
  })
})

describe('сумма в поле', () => {
  it('единицы → текст поля', () => {
    expect(amountText(30000, 'RUB')).toBe('300')
    expect(amountText(30050, 'RUB')).toBe('300,5')
    expect(amountText(5, 'RUB')).toBe('0,05')
    expect(amountText(15, 'PTS')).toBe('15')
    expect(amountText(15, 'XXX')).toBe('15')
  })
})
