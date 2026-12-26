import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SERVER } from './rules/address'
import { restoreFormerServers, setFormerServers } from './rules/testing'
import { getServer, setServer } from './settings'

const OLD = 'https://staryy.example.com'
const SPARE = 'https://zapasnoy.example.com'
const KEY = 'torgsin.server'

describe('«Свой адрес» в «Настройках» и переезд сервера (Р-68)', () => {
  const saved = new Map<string, string>()
  beforeEach(() => {
    saved.clear()
    setFormerServers(OLD)
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => void saved.set(key, value),
      removeItem: (key: string) => void saved.delete(key),
    })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    restoreFormerServers()
  })

  it('записан прежний адрес сайта — значит нынешний', () => {
    saved.set(KEY, OLD)
    expect(getServer()).toBe(DEFAULT_SERVER)
  })
  it('ввели прежний — как «по умолчанию»: своё забыто', () => {
    saved.set(KEY, SPARE)
    expect(setServer(OLD + '/')).toBe(true)
    expect(saved.has(KEY)).toBe(false)
    expect(getServer()).toBe(DEFAULT_SERVER)
  })
  it('запасной — остаётся своим', () => {
    expect(setServer(SPARE)).toBe(true)
    expect(getServer()).toBe(SPARE)
  })
})
