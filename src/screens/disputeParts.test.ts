import { describe, expect, it } from 'vitest'
import { DISPUTE_KINDS, newDisputeHref, newDisputeRoute } from './disputeParts'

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
