import { afterEach, describe, expect, it } from 'vitest'
import { currentServer, DEFAULT_SERVER, FORMER_SERVERS, healthUrl, isFormerServer, normalizeServer } from './address'
import { restoreFormerServers, setFormerServers } from './testing'

const OLD = 'https://staryy.example.com'
const OLDER = 'https://pervyy.example.com/api'
const SPARE = 'https://zapasnoy.example.com'

describe('прежние адреса сайта (Р-68)', () => {
  afterEach(restoreFormerServers)

  it('список в коде: нынешнего DEFAULT_SERVER в нём нет, каждая строка — адрес', () => {
    expect(isFormerServer(DEFAULT_SERVER)).toBe(false)
    for (const former of FORMER_SERVERS) expect(isFormerServer(former)).toBe(true)
  })
  it('нынешний адрес попал в список — проверка выше это видит, со слэшем тоже', () => {
    setFormerServers(DEFAULT_SERVER + '/')
    expect(isFormerServer(DEFAULT_SERVER)).toBe(true)
  })
  it('адрес из списка, со слэшем и без, — нынешний', () => {
    setFormerServers(OLDER, OLD + '/')
    for (const server of [OLD, OLD + '/', OLDER, OLDER + '//']) {
      expect(isFormerServer(server)).toBe(true)
      expect(currentServer(server)).toBe(DEFAULT_SERVER)
      expect(normalizeServer(server)).toBe(DEFAULT_SERVER)
    }
    expect(normalizeServer(' staryy.example.com ')).toBe(DEFAULT_SERVER)
  })
  it('не из списка — как был: нынешний, запасной, свой, похожий', () => {
    setFormerServers(OLD)
    for (const server of [DEFAULT_SERVER, SPARE, 'http://localhost:8787', OLD + '/api', 'не адрес']) {
      expect(isFormerServer(server)).toBe(false)
      expect(currentServer(server)).toBe(server)
    }
    expect(normalizeServer(SPARE + '/')).toBe(SPARE)
  })
  it('пустой список ничего не меняет', () => {
    setFormerServers()
    for (const server of [DEFAULT_SERVER, OLD, SPARE]) {
      expect(currentServer(server)).toBe(server)
      expect(normalizeServer(server)).toBe(server)
    }
  })
})

describe('normalizeServer', () => {
  it('оставляет адрес по умолчанию как есть', () => {
    expect(normalizeServer(DEFAULT_SERVER)).toBe(DEFAULT_SERVER)
  })
  it('убирает пробелы и слэш в конце, дописывает https', () => {
    expect(normalizeServer('  torg.example.com/ ')).toBe('https://torg.example.com')
    expect(normalizeServer('https://torg.example.com/api//')).toBe('https://torg.example.com/api')
  })
  it('http — только для своего компьютера', () => {
    expect(normalizeServer('http://localhost:8787')).toBe('http://localhost:8787')
    expect(normalizeServer('http://torg.example.com')).toBeNull()
  })
  it('не адрес — null', () => {
    expect(normalizeServer('')).toBeNull()
    expect(normalizeServer('просто слово')).toBeNull()
    expect(normalizeServer('ftp://torg.example.com')).toBeNull()
    expect(normalizeServer('https://torg.example.com/?x=1')).toBeNull()
  })
  it('адрес проверки связи', () => {
    expect(healthUrl('https://torg.example.com')).toBe('https://torg.example.com/health')
  })
})
