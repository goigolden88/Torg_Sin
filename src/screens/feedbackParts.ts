// Отзыв из приложения (#203, Ш-243 Штаба): форма «Сообщить об ошибке или идее» шлёт текст общему Воркеру
// отзывов, тот заводит issue в приватном репо владельца. Здесь — чистые функции формы: адрес Воркера
// (единственное место в коде), тело запроса по контракту Воркера, разбор ответа, можно ли отправить, черновик.
// Данных комнат в отзыве нет: сведения (meta) — только о сайте и устройстве. Экран — FeedbackForm.tsx

// Адрес Воркера отзывов. Принимает только с https://goigolden88.github.io (CORS): с локальной сборки — отказ
export const FEEDBACK_URL = 'https://otzyv.goigolden88.workers.dev/feedback'

export const TEXT_MIN = 3 // знаков без пробелов по краям — меньше Воркер не примет
export const TEXT_MAX = 2000
export const NAME_MAX = 60
export const META_MAX = 200 // каждое поле сведений
export const ERROR_MAX = 1000 // текст ошибки экрана сбоя
export const TIMEOUT_MS = 15_000 // ответа нет — отмена, как нет сети

export type FeedbackKind = 'bug' | 'wish' | 'idea'

// Кнопки вида — по порядку; из «Настроек» и «Справки» сначала «Пожелание», с экрана сбоя — «Ошибка»
export const KINDS: readonly { value: FeedbackKind; label: string }[] = [
  { value: 'bug', label: 'Ошибка' },
  { value: 'wish', label: 'Пожелание' },
  { value: 'idea', label: 'Идея' },
]

// Сведения, которые прикладываются сами; пустое не отправляется
export type FeedbackMeta = {
  version?: string // версия «Что нового»
  build?: string // строка «Сборка»
  screen?: string // откуда пришли: settings, help/<раздел> или адрес упавшего экрана
  width?: string // ширина окна
  theme?: string // dark / light — какая на экране
  browser?: string // navigator.userAgent
  error?: string // текст ошибки экрана сбоя
}

// Порядок и подписи «Что приложится»
export const META_FIELDS: readonly { key: keyof FeedbackMeta; label: string }[] = [
  { key: 'version', label: 'Версия' },
  { key: 'build', label: 'Сборка' },
  { key: 'screen', label: 'Экран' },
  { key: 'width', label: 'Ширина окна' },
  { key: 'theme', label: 'Тема' },
  { key: 'browser', label: 'Браузер' },
  { key: 'error', label: 'Ошибка' },
]

export type FeedbackBody = {
  app: 'torgsin'
  kind: FeedbackKind
  text: string
  name?: string
  meta?: FeedbackMeta
  trap: string
}

// «Отправить» доступна: в тексте не меньше трёх знаков без пробелов по краям
export function canSend(text: string): boolean {
  return text.trim().length >= TEXT_MIN
}

// Набранное в форме — черновик на устройстве (#219, Р-61): строка JSON в localStorage (src/settings.ts).
// Сведений и ловушки в нём нет: сведения берутся в миг отправки
export type FeedbackDraft = { kind: FeedbackKind; text: string; name: string }

// Что сохранить; текст пустой или из одних пробелов — null: черновика нет
export function draftToSave({ kind, text, name }: FeedbackDraft): string | null {
  return text.trim() ? JSON.stringify({ kind, text, name }) : null
}

// Сохранённое → черновик; нет, мусор или пустой текст — null. Текст и подпись — не длиннее полей формы;
// незнакомый вид — start (вид по месту входа): текст из-за него не теряется
export function parseDraft(raw: string | null, start: FeedbackKind): FeedbackDraft | null {
  if (raw === null) return null
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return null
  }
  if (typeof value !== 'object' || value === null) return null
  const { kind, text, name } = value as Record<string, unknown>
  if (typeof text !== 'string') return null
  const cut = text.slice(0, TEXT_MAX)
  if (!cut.trim()) return null
  return {
    kind: KINDS.find((k) => k.value === kind)?.value ?? start,
    text: cut,
    name: typeof name === 'string' ? name.slice(0, NAME_MAX) : '',
  }
}

// После отправки черновик стирается, только если сохранён отправленный текст: набрали новый, пока шла
// отправка (или во второй вкладке), — новый остаётся
export function draftWasSent(raw: string | null, sent: string): boolean {
  return parseDraft(raw, 'wish')?.text === sent
}

// Адрес экрана для отзыва: без «?…» (в ссылках входа там адрес сервера); у ссылок входа
// (#/join/<номер>/<токен>, #/device/<номер>/<токен>) — без номера и токена: ключ комнаты в отзыв не идёт
export function screenOf(hash: string): string {
  const path = hash.split('?')[0]
  const entry = /^#\/(join|device)(\/|$)/.exec(path)
  return entry ? `#/${entry[1]}` : path
}

// Сведения, как они уйдут: каждое — строкой не длиннее предела, пустые — прочь
export function cleanMeta(meta: FeedbackMeta): FeedbackMeta {
  const out: FeedbackMeta = {}
  for (const { key } of META_FIELDS) {
    const value = meta[key]
    if (value === undefined || value === null) continue
    const text = String(value).slice(0, key === 'error' ? ERROR_MAX : META_MAX)
    if (text.trim()) out[key] = text
  }
  return out
}

// Тело запроса по контракту Воркера: текст — без пробелов по краям и до 2000; подпись — до 60, пустая не
// идёт; сведения — cleanMeta, пустые не идут; ловушка — как есть (у человека всегда пустая)
export function feedbackBody(input: { kind: FeedbackKind; text: string; name: string; trap: string; meta: FeedbackMeta }): FeedbackBody {
  const body: FeedbackBody = { app: 'torgsin', kind: input.kind, text: input.text.trim().slice(0, TEXT_MAX), trap: input.trap }
  const name = input.name.trim().slice(0, NAME_MAX)
  if (name) body.name = name
  const meta = cleanMeta(input.meta)
  if (Object.keys(meta).length) body.meta = meta
  return body
}

export const LATER = 'Не получилось — попробуйте позже'
export const SENT = 'Спасибо, отправлено'

// Итог отправки: отправлено — поля текста и подписи очищаются; иначе — текст ошибки, а набранное остаётся
export type FeedbackResult = { state: 'sent' } | { state: 'failed'; text: string }

// Ответ Воркера → итог. status null — ответа нет (нет сети, отмена по времени). 400 и 413 — текст из
// поля error ответа (нет — «попробуйте позже»); 429, 502, 503 и прочее — «попробуйте позже»
export function feedbackResult(status: number | null, body: unknown): FeedbackResult {
  if (status === 201) return { state: 'sent' }
  if (status === 400 || status === 413) {
    const error = typeof body === 'object' && body !== null ? (body as { error?: unknown }).error : undefined
    if (typeof error === 'string' && error.trim()) return { state: 'failed', text: error.trim() }
  }
  return { state: 'failed', text: LATER }
}
