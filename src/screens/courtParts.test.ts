// Порядок голосов члена суда (#194): в порядке исходов спора, «оставить» — на месте утверждённого
import { describe, expect, it } from 'vitest'
import { NO_KEEP, SAME_CHANGE } from '../rules/appeal'
import type { CourtVerdict } from '../rules/protocol'
import { courtVoteOrder } from './courtParts'

// Проверка как у правил (checkCourtVote): «оставить» — только при утверждённом по апелляции, «изменить»
// на утверждённый — нельзя
function rules(approved: string | null) {
  return (v: CourtVerdict): string | null => {
    if (v.verdict === 'keep') return approved === null ? NO_KEEP : null
    if (v.verdict === 'change') return ('outcome' in v ? v.outcome : v.winner) === approved ? SAME_CHANGE : null
    return null
  }
}

// Подписи кнопок — как у экранов: пул — «Было „…“», пари — «Сбылось» / «Не сбылось», лот — «Передано»
function names(vs: CourtVerdict[], approvedName: string, name: (v: CourtVerdict) => string): string[] {
  return vs.map((v) => (v.verdict === 'keep' ? approvedName : name(v)))
}

describe('courtVoteOrder', () => {
  const pool: CourtVerdict[] = [
    { verdict: 'change', outcome: 'yes' },
    { verdict: 'change', outcome: 'no' },
  ]
  const poolName = (v: CourtVerdict) => (v.verdict === 'cancel' ? 'Отменить' : 'outcome' in v ? `Было „${v.outcome === 'yes' ? 'Да' : 'Нет'}“` : '?')

  it('пул с утверждённым «Нет»: «Было „Да“», «Было „Нет“» (оставить), отменить — последним', () => {
    const order = courtVoteOrder(pool, rules('no'))
    expect(order).toEqual([{ verdict: 'change', outcome: 'yes' }, { verdict: 'keep' }, { verdict: 'cancel' }])
    expect(names(order, 'Было „Нет“', poolName)).toEqual(['Было „Да“', 'Было „Нет“', 'Отменить'])
  })

  it('пул с утверждённым «Да»: «оставить» первым — на месте «Да»', () => {
    expect(courtVoteOrder(pool, rules('yes'))).toEqual([{ verdict: 'keep' }, { verdict: 'change', outcome: 'no' }, { verdict: 'cancel' }])
  })

  it('пул из трёх исходов, утверждён средний — «оставить» посередине', () => {
    const three: CourtVerdict[] = [...pool, { verdict: 'change', outcome: 'draw' }]
    expect(courtVoteOrder(three, rules('no')).map((v) => v.verdict)).toEqual(['change', 'keep', 'change', 'cancel'])
  })

  it('пари с утверждённым «Не сбылось»: «Сбылось», «Не сбылось»', () => {
    // Автор — «сбудется»: «Сбылось» — победил автор, «Не сбылось» — принявший
    const offer: CourtVerdict[] = [
      { verdict: 'change', winner: 'author' },
      { verdict: 'change', winner: 'taker' },
    ]
    const offerName = (v: CourtVerdict) => ('winner' in v ? (v.winner === 'author' ? 'Сбылось' : 'Не сбылось') : 'Отменить')
    const order = courtVoteOrder(offer, rules('taker'))
    expect(order).toEqual([{ verdict: 'change', winner: 'author' }, { verdict: 'keep' }, { verdict: 'cancel' }])
    expect(names(order, 'Не сбылось', offerName)).toEqual(['Сбылось', 'Не сбылось', 'Отменить'])
  })

  it('лот: «Передано», «Не передано» — «оставить» нет', () => {
    const lot: CourtVerdict[] = [{ verdict: 'delivered' }, { verdict: 'undelivered' }]
    const lotRules = (v: CourtVerdict) => (v.verdict === 'keep' ? NO_KEEP : v.verdict === 'cancel' ? 'нельзя' : null)
    expect(courtVoteOrder(lot, lotRules)).toEqual([{ verdict: 'delivered' }, { verdict: 'undelivered' }])
  })

  it('суд без апелляции: «оставить» нет, все исходы по порядку', () => {
    expect(courtVoteOrder(pool, rules(null))).toEqual([...pool, { verdict: 'cancel' }])
  })

  it('голосовать нельзя (не член суда, уже голосовал) — пусто', () => {
    expect(courtVoteOrder(pool, () => 'нельзя')).toEqual([])
  })

  it('утверждённого среди исходов нет — «оставить» первым, как раньше', () => {
    expect(courtVoteOrder(pool, rules('other')).map((v) => v.verdict)).toEqual(['keep', 'change', 'change', 'cancel'])
  })
})
