import { describe, expect, it } from 'vitest'
import { changeDate, latestChange, latestVersion, unseenChanges, type Change } from './changes'
import { CHANGES } from './newsText'

// Копия тестов механики из FamilyCore@d9e5ec6 (Я-06), правится здесь; плюс — свой список CHANGES

describe('что новое после обновления', () => {
  const list: Change[] = [
    { id: 1, version: '1.0', date: '2026-09-11', lines: ['первое'] },
    { id: 2, version: '1.1', date: '2026-09-20', lines: ['второе'] },
    { id: 3, version: '1.2', date: '2026-10-01', lines: ['третье'] },
  ]

  it('свежая установка: ничего не новое, всё отметить прочитанным', () => {
    expect(unseenChanges(list, null, true)).toEqual({ show: [], markSeen: 3 })
  })

  it('обновилась копия без ключа, комнаты есть: только последняя запись', () => {
    expect(unseenChanges(list, null, false)).toEqual({ show: [list[2]], markSeen: null })
  })

  it('ключ есть: всё новее прочитанного', () => {
    expect(unseenChanges(list, 1, false).show.map((change) => change.id)).toEqual([2, 3])
    expect(unseenChanges(list, 1, true).show.map((change) => change.id)).toEqual([2, 3])
  })

  it('всё прочитано — ничего', () => {
    expect(unseenChanges(list, 3, false)).toEqual({ show: [], markSeen: null })
  })

  it('открытие пишет последний id; пустой список — ноль', () => {
    expect(latestChange(list)).toBe(3)
    expect(latestChange([])).toBe(0)
  })

  it('последняя версия и дата записи', () => {
    expect(latestVersion(list)).toBe('1.2')
    expect(latestVersion([])).toBe('')
    expect(changeDate('2026-12-16')).toBe('16.12.2026')
    expect(changeDate('не дата')).toBe('не дата')
  })
})

describe('список «Что нового»', () => {
  it('id подряд с 1, версии не повторяются, даты не убывают, пустых строк нет', () => {
    expect(CHANGES.map((c) => c.id)).toEqual(CHANGES.map((_, i) => i + 1))
    expect(new Set(CHANGES.map((c) => c.version)).size).toBe(CHANGES.length)
    for (let i = 1; i < CHANGES.length; i++) expect(CHANGES[i].date >= CHANGES[i - 1].date).toBe(true)
    for (const c of CHANGES) {
      expect(c.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(c.version.trim()).not.toBe('')
      expect(c.lines.length).toBeGreaterThan(0)
      for (const line of c.lines) expect(line.trim()).not.toBe('')
    }
  })

  it('первая запись — «Новый вид» этапа «Внешний вид»', () => {
    expect(CHANGES[0].lines[0].startsWith('Новый вид: ')).toBe(true)
  })
})
