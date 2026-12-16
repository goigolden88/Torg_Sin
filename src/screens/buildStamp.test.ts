import { describe, expect, it } from 'vitest'
import { buildStamp } from './buildStamp'

describe('строка «Сборка»', () => {
  const at = Date.UTC(2026, 11, 16, 15, 5) // 16.12.2026 15:05 UTC

  it('время местное, номер — 7 знаков коммита', () => {
    expect(buildStamp(at, '90384f6c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a', 'Europe/Moscow')).toBe('16.12 18:05 · 90384f6')
  })

  it('без коммита — «локальная»', () => {
    expect(buildStamp(at, '', 'Europe/Moscow')).toBe('16.12 18:05 · локальная')
  })

  it('полночь — 00:00, а не 24:00', () => {
    expect(buildStamp(Date.UTC(2026, 11, 16, 21, 0), 'abcdef1', 'Europe/Moscow')).toBe('17.12 00:00 · abcdef1')
  })

  it('один миг в разных поясах — разный день', () => {
    const late = Date.UTC(2026, 11, 31, 23, 30)
    expect(buildStamp(late, 'abcdef1', 'UTC')).toBe('31.12 23:30 · abcdef1')
    expect(buildStamp(late, 'abcdef1', 'Asia/Vladivostok')).toBe('01.01 09:30 · abcdef1')
    expect(buildStamp(late, 'abcdef1', 'America/New_York')).toBe('31.12 18:30 · abcdef1')
  })
})
