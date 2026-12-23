import { describe, expect, it } from 'vitest'
import { OTHER } from '../rules/event'
import type { EventView } from '../rules/protocol'
import type { SavedRoom } from '../store/db'
import { DISPUTE_KINDS, newDisputeHref, newDisputeRoute, repeatEventForm, repeatEventHref } from './disputeParts'

describe('«Новый спор»: адреса', () => {
  it('свой адрес — пул', () => {
    expect(newDisputeHref('R1')).toBe('#/room/R1/new')
    expect(newDisputeRoute('#/room/R1/new')).toEqual({ id: 'R1', dispute: 'event' })
  })

  it('старые адреса видов открывают ту же форму с нужным видом', () => {
    expect(newDisputeRoute('#/room/R1/event/new')).toEqual({ id: 'R1', dispute: 'event' })
    expect(newDisputeRoute('#/room/R1/offer/new')).toEqual({ id: 'R1', dispute: 'offer' })
    expect(newDisputeRoute('#/room/R1/lot/new')).toEqual({ id: 'R1', dispute: 'lot' })
    expect(newDisputeRoute('#/room/R1/choice/new')).toEqual({ id: 'R1', dispute: 'choice' })
  })

  it('«Повторить» торг (Р-37) — пари с номером исходного', () => {
    expect(newDisputeRoute('#/room/R1/offer/new?repeat=O%201')).toEqual({ id: 'R1', dispute: 'offer', repeat: 'O 1' })
  })

  it('«Повторить» пул (Р-58) — пул с номером исходного; номер с кодированными знаками — раскодирован', () => {
    expect(repeatEventHref('R1', 'E1')).toBe('#/room/R1/event/new?repeat=E1')
    expect(newDisputeRoute('#/room/R1/event/new?repeat=E1')).toEqual({ id: 'R1', dispute: 'event', repeat: 'E1' })
    expect(newDisputeRoute(repeatEventHref('R1', 'E 1/?&я'))).toEqual({ id: 'R1', dispute: 'event', repeat: 'E 1/?&я' })
    expect(newDisputeRoute('#/room/R%201/event/new?repeat=E%201')).toEqual({ id: 'R 1', dispute: 'event', repeat: 'E 1' })
  })

  it('повтор — только у пула и пари; пустой номер — не адрес', () => {
    expect(newDisputeRoute('#/room/R1/lot/new?repeat=L1')).toBeNull()
    expect(newDisputeRoute('#/room/R1/choice/new?repeat=C1')).toBeNull()
    expect(newDisputeRoute('#/room/R1/event/new?repeat=')).toBeNull()
  })

  it('номер комнаты — раскодирован', () => {
    expect(newDisputeRoute('#/room/R%201/lot/new')?.id).toBe('R 1')
  })

  it('другие адреса — не «Новый спор»', () => {
    expect(newDisputeRoute('#/room/R1')).toBeNull()
    expect(newDisputeRoute('#/room/R1/offer/O1')).toBeNull()
    expect(newDisputeRoute('#/room/R1/event/new?side=yes')).toBeNull()
    expect(newDisputeRoute('#/room/R1/new/offer')).toBeNull()
    expect(newDisputeRoute('#/new')).toBeNull()
  })

  it('переключатель — четыре вида по порядку', () => {
    expect(DISPUTE_KINDS.map((k) => k.label)).toEqual(['Пул', 'Пари', 'Лот', 'Выбор'])
  })
})

describe('«Повторить» прошедший пул (Р-58)', () => {
  // Местное время телефона: пятница 04.12.2026, 19:00 — «приём до»
  const local = (day: number, hour: number) => new Date(2026, 11, day, hour).getTime()
  const members: SavedRoom['members'] = [
    { id: 'A', name: 'Аня' },
    { id: 'B', name: 'Боря' },
    { id: 'V', name: 'Вера' },
  ]
  const without = (id: string, mark: { left?: true; dropped?: true }) => ({ members: members.map((m) => (m.id === id ? { ...m, ...mark } : m)) })
  const outcomes = (...titles: string[]) => titles.map((title, i) => ({ id: String(i + 1), title }))
  const event = (extra: Partial<EventView> = {}): EventView => ({
    id: 'E1',
    at: local(1, 12),
    authorId: 'B',
    condition: 'Кто победит в пятницу',
    check: 'Счёт на табло',
    outcomes: outcomes('Да', 'Нет'),
    closesAt: local(4, 19),
    expectedAt: local(4, 23),
    subjectId: null,
    subjectRule: true,
    status: 'closed',
    clarifications: [{ id: 'C1', at: local(2, 12), text: 'Овертайм считается' }],
    bets: [{ id: 'S1', at: local(2, 13), memberId: 'V', outcome: '1', amount: 30000 }],
    cancelled: null,
    refunds: [],
    outcome: null,
    ...extra,
  })
  const NOW = local(12, 10)

  it('«Да / Нет»: условие и проверка на месте, сроки — через неделю в то же время; ставок и уточнений нет', () => {
    expect(repeatEventForm({ members }, event(), NOW)).toEqual({
      condition: 'Кто победит в пятницу',
      check: 'Счёт на табло',
      own: null,
      subject: '',
      closesAt: local(18, 19),
      expectedAt: local(18, 23),
    })
  })

  it('приём короче двух суток — шаг сутки', () => {
    const e = event({ at: local(3, 20) })
    expect(repeatEventForm({ members }, e, NOW)).toMatchObject({ closesAt: local(12, 19), expectedAt: local(12, 23) })
  })

  it('свои исходы — в прежнем порядке, без последнего «Другое»', () => {
    const e = event({ outcomes: outcomes('Зенит', 'Спартак', 'Ничья', OTHER) })
    expect(repeatEventForm({ members }, e, NOW).own).toEqual(['Зенит', 'Спартак', 'Ничья'])
    // «Да» и «Нет», названные своими, — тоже свои: у события есть «Другое»
    expect(repeatEventForm({ members }, event({ outcomes: outcomes('Да', 'Нет', OTHER) }), NOW).own).toEqual(['Да', 'Нет'])
  })

  it('предмет спора — если он в игре; вышел или «выбыл» — «Никто»', () => {
    const e = event({ subjectId: 'V' })
    expect(repeatEventForm({ members }, e, NOW).subject).toBe('V')
    expect(repeatEventForm(without('V', { left: true }), e, NOW).subject).toBe('')
    expect(repeatEventForm(without('V', { dropped: true }), e, NOW).subject).toBe('')
  })
})
