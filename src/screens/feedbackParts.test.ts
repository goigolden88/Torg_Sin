import { describe, expect, it } from 'vitest'
import { canSend, cleanMeta, draftToSave, draftWasSent, FEEDBACK_URL, feedbackBody, feedbackResult, KINDS, LATER, parseDraft, screenOf } from './feedbackParts'

const META = { version: '1.5', build: '17.12 10:00 · abcdef1', screen: 'settings', width: '390', theme: 'dark', browser: 'Mozilla/5.0' }

describe('отзыв: адрес и виды', () => {
  it('адрес Воркера', () => {
    expect(FEEDBACK_URL).toBe('https://otzyv.goigolden88.workers.dev/feedback')
  })

  it('три вида по порядку', () => {
    expect(KINDS.map((k) => `${k.value}:${k.label}`)).toEqual(['bug:Ошибка', 'wish:Пожелание', 'idea:Идея'])
  })
})

describe('отзыв: можно ли отправить', () => {
  it('три знака без пробелов по краям — можно', () => {
    expect(canSend('абв')).toBe(true)
    expect(canSend('  а б  ')).toBe(true)
  })

  it('меньше трёх знаков или одни пробелы — нельзя', () => {
    expect(canSend('')).toBe(false)
    expect(canSend('  аб  ')).toBe(false)
    expect(canSend('     \n  ')).toBe(false)
  })
})

describe('отзыв: тело запроса', () => {
  it('app, вид, текст без пробелов по краям, ловушка как есть', () => {
    const body = feedbackBody({ kind: 'idea', text: '  Хочу тёмную тему  \n', name: '', trap: '', meta: META })
    expect(body).toEqual({ app: 'torgsin', kind: 'idea', text: 'Хочу тёмную тему', trap: '', meta: META })
  })

  it('текст обрезается до 2000, подпись — до 60', () => {
    const body = feedbackBody({ kind: 'bug', text: 'я'.repeat(2500), name: ' ' + 'Б'.repeat(80) + ' ', trap: '', meta: {} })
    expect(body.text).toHaveLength(2000)
    expect(body.name).toBe('Б'.repeat(60))
  })

  it('пустая подпись и пустые сведения не идут', () => {
    const body = feedbackBody({ kind: 'wish', text: 'Пару строк', name: '   ', trap: '', meta: { version: '', screen: '  ' } })
    expect(body).toEqual({ app: 'torgsin', kind: 'wish', text: 'Пару строк', trap: '' })
    expect('name' in body).toBe(false)
    expect('meta' in body).toBe(false)
  })

  it('ловушку бот заполнил — уходит как есть', () => {
    expect(feedbackBody({ kind: 'wish', text: 'спам', name: '', trap: 'http://spam', meta: {} }).trap).toBe('http://spam')
  })

  it('сведения без ошибки — каждое не длиннее 200', () => {
    const meta = cleanMeta({ ...META, browser: 'x'.repeat(300) })
    expect(meta.browser).toHaveLength(200)
    expect('error' in meta).toBe(false)
  })

  it('с ошибкой экрана — ошибка до 1000, порядок полей — как в «Что приложится»', () => {
    const meta = cleanMeta({ error: 'TypeError: ' + 'e'.repeat(1500), screen: '#/room/R1', theme: 'light' })
    expect(meta.error).toHaveLength(1000)
    expect(Object.keys(meta)).toEqual(['screen', 'theme', 'error'])
    expect(feedbackBody({ kind: 'bug', text: 'упало', name: '', trap: '', meta: { error: 'TypeError: x' } }).meta).toEqual({ error: 'TypeError: x' })
  })

  it('незнакомые поля сведений не идут', () => {
    expect(cleanMeta({ version: '1.5', room: 'Шашлыки' } as never)).toEqual({ version: '1.5' })
  })
})

describe('отзыв: черновик', () => {
  it('сохранили — вернулось то же, с пробелами по краям', () => {
    const draft = { kind: 'idea', text: ' Хочу график \n', name: 'Гена' } as const
    expect(parseDraft(draftToSave(draft), 'wish')).toEqual(draft)
  })

  it('хранятся только вид, текст и подпись', () => {
    const extra = { kind: 'bug', text: 'упало', name: '', trap: 'x', meta: META } as const
    expect(JSON.parse(draftToSave(extra) ?? '')).toEqual({ kind: 'bug', text: 'упало', name: '' })
  })

  it('пустой текст или одни пробелы — черновика нет', () => {
    expect(draftToSave({ kind: 'bug', text: '', name: 'Гена' })).toBeNull()
    expect(draftToSave({ kind: 'bug', text: ' \n ', name: 'Гена' })).toBeNull()
    expect(parseDraft('{"kind":"bug","text":"  ","name":"Гена"}', 'wish')).toBeNull()
  })

  it('нет сохранённого или мусор — черновика нет', () => {
    for (const raw of [null, '', 'не JSON', '{"kind":', 'null', '5', '"текст"', '[]', '{}', '{"text":5}']) expect(parseDraft(raw, 'wish')).toBeNull()
  })

  it('незнакомый вид — по месту входа, текст остаётся; подпись не строкой — пустая', () => {
    expect(parseDraft('{"kind":"praise","text":"Спасибо","name":7}', 'bug')).toEqual({ kind: 'bug', text: 'Спасибо', name: '' })
  })

  it('текст обрезается до 2000, подпись — до 60', () => {
    const draft = parseDraft(JSON.stringify({ kind: 'bug', text: 'я'.repeat(2500), name: 'Б'.repeat(80) }), 'wish')
    expect(draft).toEqual({ kind: 'bug', text: 'я'.repeat(2000), name: 'Б'.repeat(60) })
  })

  it('стереть — только если сохранён отправленный текст', () => {
    const raw = draftToSave({ kind: 'wish', text: 'Первый отзыв ', name: '' })
    expect(draftWasSent(raw, 'Первый отзыв ')).toBe(true)
    expect(draftWasSent(raw, 'Второй отзыв')).toBe(false)
    expect(draftWasSent(null, 'Первый отзыв ')).toBe(false)
    expect(draftWasSent('мусор', 'Первый отзыв ')).toBe(false)
  })
})

describe('отзыв: откуда — адрес экрана', () => {
  it('без «?…»', () => {
    expect(screenOf('#/room/R1/event/E2?side=yes')).toBe('#/room/R1/event/E2')
    expect(screenOf('#/settings')).toBe('#/settings')
    expect(screenOf('')).toBe('')
  })

  it('ссылки входа — без номера и токена', () => {
    expect(screenOf('#/join/R1/secret-token?server=https%3A%2F%2Ftorg.example.com')).toBe('#/join')
    expect(screenOf('#/device/R1/secret-token')).toBe('#/device')
  })
})

describe('отзыв: разбор ответа', () => {
  it('201 — отправлено', () => {
    expect(feedbackResult(201, { ok: true })).toEqual({ state: 'sent' })
  })

  it('400 с текстом — текст Воркера', () => {
    expect(feedbackResult(400, { error: 'Слишком короткий текст' })).toEqual({ state: 'failed', text: 'Слишком короткий текст' })
  })

  it('400 без тела — «попробуйте позже»', () => {
    expect(feedbackResult(400, null)).toEqual({ state: 'failed', text: LATER })
    expect(feedbackResult(400, { error: '' })).toEqual({ state: 'failed', text: LATER })
  })

  it('413 — текст Воркера', () => {
    expect(feedbackResult(413, { error: 'Слишком большой отзыв' })).toEqual({ state: 'failed', text: 'Слишком большой отзыв' })
  })

  it('429, 502, 503, чужой код — «попробуйте позже», даже с текстом Воркера', () => {
    expect(feedbackResult(429, null)).toEqual({ state: 'failed', text: LATER })
    expect(feedbackResult(502, { error: 'Не получилось сохранить — попробуйте позже' })).toEqual({ state: 'failed', text: LATER })
    expect(feedbackResult(503, { error: 'Отзывы пока не настроены' })).toEqual({ state: 'failed', text: LATER })
    expect(feedbackResult(403, null)).toEqual({ state: 'failed', text: LATER })
  })

  it('нет сети или отмена по времени — «попробуйте позже»', () => {
    expect(feedbackResult(null, null)).toEqual({ state: 'failed', text: LATER })
  })
})
