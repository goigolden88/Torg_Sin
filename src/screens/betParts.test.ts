import { describe, expect, it } from 'vitest'
import type { EventView } from '../rules/protocol'
import { addToAmount, basisLine, betFilterChips, betRows, betsEmptyText, filterBets, outcomeTone, sameFilter, sortBets } from './betParts'

// Суммы — с неразрывными пробелами; в проверках — обычные
const plain = (s: string) => s.replace(/[  ]/g, ' ')

// Пул «В субботу будет дождь»: Аня (A) — 300 ₽ на «Да», Боря (B) — 450 ₽ на «Нет», Аня — ещё 100 ₽ на «Нет»,
// Вера (V) — 300 ₽ на «Да» в ту же миллисекунду, что и Аня
function event(extra: Partial<EventView> = {}): EventView {
  return {
    id: 'E1',
    at: 0,
    authorId: 'V',
    condition: 'В субботу будет дождь',
    check: 'Смотрим в окно',
    outcomes: [
      { id: 'yes', title: 'Да' },
      { id: 'no', title: 'Нет' },
    ],
    closesAt: 1000,
    expectedAt: 2000,
    subjectId: null,
    subjectRule: true,
    status: 'open',
    clarifications: [],
    bets: [
      { id: 'b1', memberId: 'A', outcome: 'yes', amount: 30000, at: 10 },
      { id: 'b2', memberId: 'B', outcome: 'no', amount: 45000, at: 20 },
      { id: 'b3', memberId: 'A', outcome: 'no', amount: 10000, at: 30 },
      { id: 'b4', memberId: 'V', outcome: 'yes', amount: 30000, at: 30 },
    ],
    cancelled: null,
    refunds: [],
    outcome: null,
    ...extra,
  }
}

const ids = (bets: { id: string }[]) => bets.map((b) => b.id)

describe('ставки: фильтр', () => {
  const bets = event().bets

  it('«Все» — все; по исходу — только на него; «Мои» — только свои', () => {
    expect(ids(filterBets(bets, 'all', 'A'))).toEqual(['b1', 'b2', 'b3', 'b4'])
    expect(ids(filterBets(bets, { outcome: 'no' }, 'A'))).toEqual(['b2', 'b3'])
    expect(ids(filterBets(bets, { outcome: 'yes' }, 'A'))).toEqual(['b1', 'b4'])
    expect(ids(filterBets(bets, 'mine', 'A'))).toEqual(['b1', 'b3'])
    expect(filterBets(bets, 'mine', 'G')).toEqual([])
  })

  it('чипы: «Все», исходы своим цветом, «Мои» — с числом ставок', () => {
    expect(betFilterChips(event(), 'B')).toEqual([
      { filter: 'all', label: 'Все', count: 4, tone: null },
      { filter: { outcome: 'yes' }, label: 'Да', count: 2, tone: 'yes' },
      { filter: { outcome: 'no' }, label: 'Нет', count: 2, tone: 'no' },
      { filter: 'mine', label: 'Мои', count: 1, tone: null },
    ])
  })

  it('свои исходы — чип на каждый, цвет графика по месту', () => {
    const own = event({
      outcomes: [
        { id: '1', title: 'Окунь' },
        { id: '2', title: 'Щука' },
        { id: '3', title: 'Другое (ничего из перечисленного)' },
      ],
      bets: [{ id: 'b1', memberId: 'A', outcome: '2', amount: 100, at: 1 }],
    })
    expect(betFilterChips(own, 'A').map((c) => [c.label, c.count, c.tone])).toEqual([
      ['Все', 1, null],
      ['Окунь', 0, 'series-1'],
      ['Щука', 1, 'series-2'],
      ['Другое (ничего из перечисленного)', 0, 'series-3'],
      ['Мои', 1, null],
    ])
  })

  it('выбранный чип узнаётся по исходу, а не по ссылке', () => {
    expect(sameFilter({ outcome: 'no' }, { outcome: 'no' })).toBe(true)
    expect(sameFilter({ outcome: 'no' }, { outcome: 'yes' })).toBe(false)
    expect(sameFilter('all', 'all')).toBe(true)
    expect(sameFilter('mine', { outcome: 'mine' })).toBe(false)
  })

  it('пусто — словами', () => {
    expect(betsEmptyText('all', 0)).toBe('Ставок пока нет.')
    expect(betsEmptyText({ outcome: 'yes' }, 0)).toBe('Ставок пока нет.')
    expect(betsEmptyText('mine', 3)).toBe('Вы ещё не ставили.')
    expect(betsEmptyText({ outcome: 'yes' }, 3)).toBe('На этот исход ставок нет.')
  })
})

describe('ставки: порядок', () => {
  const bets = event().bets

  it('по времени: новые сверху — в одну миллисекунду позже принятая выше; старые — наоборот', () => {
    expect(ids(sortBets(bets, 'new'))).toEqual(['b4', 'b3', 'b2', 'b1'])
    expect(ids(sortBets(bets, 'old'))).toEqual(['b1', 'b2', 'b3', 'b4'])
  })

  it('по сумме: больше сверху — у равных новее выше; меньше сверху', () => {
    expect(ids(sortBets(bets, 'big'))).toEqual(['b2', 'b4', 'b1', 'b3'])
    expect(ids(sortBets(bets, 'small'))).toEqual(['b3', 'b4', 'b1', 'b2'])
  })

  it('время сервера, а не место в списке: ставка с меньшим временем ниже среди новых', () => {
    const shuffled = [bets[2], bets[0], bets[1]]
    expect(ids(sortBets(shuffled, 'new'))).toEqual(['b3', 'b2', 'b1'])
  })

  it('фильтр и порядок вместе; исходный список не меняется', () => {
    const e = event()
    expect(ids(betRows(e, 'A', { outcome: 'no' }, 'big'))).toEqual(['b2', 'b3'])
    expect(ids(betRows(e, 'A', 'mine', 'new'))).toEqual(['b3', 'b1'])
    expect(ids(e.bets)).toEqual(['b1', 'b2', 'b3', 'b4'])
  })
})

describe('цвет исхода', () => {
  it('«Да» и «Нет» — свои цвета, без учёта регистра и пробелов; прочие — по месту, по кругу из семи', () => {
    expect(outcomeTone('Да', 0)).toBe('yes')
    expect(outcomeTone(' нет ', 1)).toBe('no')
    expect(outcomeTone('Окунь', 0)).toBe('series-1')
    expect(outcomeTone('Другое (ничего из перечисленного)', 6)).toBe('series-7')
    expect(outcomeTone('Восьмой', 7)).toBe('series-1')
  })
})

describe('строка основания', () => {
  it('банк, ставки на каждый исход и коэффициенты', () => {
    expect(plain(basisLine(event(), 'RUB'))).toBe('Банк 1 150 ₽ · на „Да“ 600 ₽ — коэф 1,92 · на „Нет“ 550 ₽ — коэф 2,09')
  })

  it('исход без ставок и пустой банк', () => {
    expect(plain(basisLine(event({ bets: [{ id: 'b1', memberId: 'A', outcome: 'yes', amount: 30000, at: 1 }] }), 'RUB'))).toBe(
      'Банк 300 ₽ · на „Да“ 300 ₽ — коэф 1 · на „Нет“ ставок нет',
    )
    expect(basisLine(event({ bets: [] }), 'RUB')).toBe('Банк пока пуст')
  })

  it('в очках', () => {
    expect(plain(basisLine(event({ bets: [{ id: 'b1', memberId: 'A', outcome: 'no', amount: 800, at: 1 }] }), 'PTS'))).toBe(
      'Банк 800 очков · на „Да“ ставок нет · на „Нет“ 800 очков — коэф 1',
    )
  })
})

describe('быстрые суммы билета', () => {
  it('прибавляют целые единицы валюты к введённому', () => {
    expect(plain(addToAmount('', 100, 'RUB'))).toBe('100')
    expect(plain(addToAmount('300', 500, 'RUB'))).toBe('800')
    expect(plain(addToAmount('800', 1000, 'RUB'))).toBe('1 800')
    expect(plain(addToAmount('1 200,50', 100, 'RUB'))).toBe('1 300,50')
    expect(plain(addToAmount('15', 100, 'PTS'))).toBe('115')
  })

  it('в поле ошибка — с нуля', () => {
    expect(addToAmount('abc', 500, 'RUB')).toBe('500')
    expect(addToAmount('-5', 100, 'RUB')).toBe('100')
  })
})
