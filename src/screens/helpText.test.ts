import { describe, expect, it } from 'vitest'
import { poolOdds, settlePool, type PoolBet } from '../rules/pool'
import { HELP, helpHref, helpSection } from './helpText'

describe('справка: разделы', () => {
  it('девять разделов по порядку, номера не повторяются', () => {
    expect(HELP.map((s) => s.chip)).toEqual(['Комната', 'Пул', 'Пари', 'Торг', 'Лот', 'Выбор', 'Гарант', 'Суд', 'Расчёт'])
    expect(new Set(HELP.map((s) => s.id)).size).toBe(HELP.length)
  })

  it('устройство одно: заголовок, «что это», 3–5 шагов, пример, подразделы без пустых строк', () => {
    for (const s of HELP) {
      expect(s.title.trim(), s.id).not.toBe('')
      expect(s.about.trim(), s.id).not.toBe('')
      expect(s.example.trim(), s.id).not.toBe('')
      expect(s.steps.length, s.id).toBeGreaterThanOrEqual(3)
      expect(s.steps.length, s.id).toBeLessThanOrEqual(5)
      for (const step of s.steps) expect(step.trim(), s.id).not.toBe('')
      for (const m of s.more) {
        expect(m.title.trim(), s.id).not.toBe('')
        expect(m.text.trim(), s.id).not.toBe('')
      }
    }
  })

  it('адрес раздела; неизвестный и пустой — «Комната»', () => {
    expect(helpHref('offer')).toBe('#/help/offer')
    expect(helpSection('offer').chip).toBe('Пари')
    expect(helpSection('nope').id).toBe('room')
    expect(helpSection(null).id).toBe('room')
  })
})

// Числа примеров — по правилам комнаты (Р-10: число — с основанием). Суммы — в копейках
describe('справка: числа примеров', () => {
  const R = 100
  const bets: PoolBet[] = [
    { memberId: 'Аня', outcome: 'Да', amount: 400 * R, at: 1 },
    { memberId: 'Вера', outcome: 'Да', amount: 200 * R, at: 2 },
    { memberId: 'Боря', outcome: 'Нет', amount: 300 * R, at: 3 },
  ]

  it('пул: банк 900, на «Да» 600 — коэффициент 1,5; выплаты 600 и 300, Боря −300', () => {
    const odds = poolOdds(['Да', 'Нет'], bets)
    expect(odds.bank).toBe(900 * R)
    expect(odds.outcomes[0]).toMatchObject({ stake: 600 * R, odds: 1.5 })
    const s = settlePool(bets, 'Да')
    expect(s.payouts).toEqual([
      { memberId: 'Аня', staked: 400 * R, payout: 600 * R, net: 200 * R },
      { memberId: 'Вера', staked: 200 * R, payout: 300 * R, net: 100 * R },
      { memberId: 'Боря', staked: 300 * R, payout: 0, net: -300 * R },
    ])
    const pool = helpSection('pool').example
    for (const text of ['Банк 900 ₽', 'на «Да» 600 ₽', 'коэффициент 1,5', 'Аня получает 600 ₽ (+200)', 'Вера 300 ₽ (+100)', 'Боря теряет 300 ₽']) {
      expect(pool).toContain(text)
    }
  })

  it('пари: 3 к 1 и 300 у автора — соперник 100, банк 400', () => {
    const author = 300
    const [a, b] = [3, 1]
    const rival = (author * b) / a
    expect(rival).toBe(100)
    const offer = helpSection('offer').example
    expect(offer).toContain('кэф 3 к 1 — Боря ставит против 100 ₽')
    expect(offer).toContain(`Банк ${author + rival} ₽`)
  })

  it('расчёт: «меньше переводов» — из балансов того же примера', () => {
    // Пул: Аня +200, Вера +100, Боря −300; лот: Гена должен Боре 1 500
    const balance = { Аня: 200, Вера: 100, Боря: -300 + 1500, Гена: -1500 }
    expect(Object.values(balance).reduce((s, x) => s + x, 0)).toBe(0)
    expect(balance.Боря).toBe(1200)
    const more = helpSection('settle').more[0].text
    expect(more).toContain('Боря в плюсе на 1 200 ₽')
    expect(more).toContain('Гена → Боря 1 200 ₽, Гена → Аня 200 ₽, Гена → Вера 100 ₽')
  })
})
