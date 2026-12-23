// «Сообщить об ошибке или идее» (#203, Ш-243 Штаба): форма отзыва — вид («Ошибка», «Пожелание», «Идея»),
// текст до 2000 знаков со счётчиком, подпись по желанию, невидимое поле-ловушка для ботов, свёрнутое «Что
// приложится» (сведения о сайте и устройстве, как уйдут). Отзыв уходит только по «Отправить» — общему
// Воркеру отзывов (FEEDBACK_URL); ответа нет 15 с — отмена, как нет сети. Отправлено — текст и подпись
// стираются; иначе набранное остаётся. Набранное (вид, текст, подпись) — черновиком на устройстве (#219, Р-61):
// ушли с экрана или обновили страницу — вернётся; у формы на экране сбоя черновик свой.
// Экран `#/feedback` (из «Настроек») и `#/feedback/help/<раздел>` (из «Справки») — FeedbackScreen;
// на экране сбоя форма раскрывается на месте (ErrorBoundary). Правила формы — feedbackParts.ts
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { getFeedbackDraft, setFeedbackDraft } from '../settings'
import { shownTheme } from '../theme'
import { buildStamp } from './buildStamp'
import { latestVersion } from './changes'
import {
  canSend,
  cleanMeta,
  draftToSave,
  draftWasSent,
  FEEDBACK_URL,
  feedbackBody,
  feedbackResult,
  KINDS,
  META_FIELDS,
  NAME_MAX,
  parseDraft,
  SENT,
  TEXT_MAX,
  TIMEOUT_MS,
  type FeedbackBody,
  type FeedbackDraft,
  type FeedbackKind,
  type FeedbackMeta,
  type FeedbackResult,
} from './feedbackParts'
import { Fold } from './Fold'
import { helpHref, helpSection } from './helpText'
import { CHANGES } from './newsText'

// Сведения о сайте и устройстве на этот миг; данных комнат здесь нет
function currentMeta(screen: string, error?: string): FeedbackMeta {
  return cleanMeta({
    version: latestVersion(CHANGES),
    build: buildStamp(__BUILD_TIME__, __BUILD_COMMIT__),
    screen,
    width: String(window.innerWidth),
    theme: shownTheme(),
    browser: navigator.userAgent,
    error,
  })
}

// Отзыв — Воркеру; ошибки не бросает: нет сети или отмена по времени — тоже итог
async function deliver(body: FeedbackBody): Promise<FeedbackResult> {
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS)
  let status: number | null = null
  let answer: unknown = null
  try {
    const r = await fetch(FEEDBACK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: abort.signal,
    })
    status = r.status
    answer = await r.json().catch(() => null)
  } catch {
    status = null // нет сети или отмена по времени
  } finally {
    clearTimeout(timer)
  }
  return feedbackResult(status, answer)
}

// Отправка, которая идёт сейчас, — вне формы: форму закрыли — черновик всё равно сотрётся; открыли снова,
// пока идёт, — та же «Отправляю…», и вернувшийся из черновика текст не уйдёт вторым отзывом
type Delivery = { text: string; done: Promise<FeedbackResult> }
const deliveries = new Map<boolean, Delivery>() // ключ — форма на экране сбоя или нет, как у черновика

function startDelivery(crash: boolean, text: string, body: FeedbackBody): Delivery {
  const done = deliver(body).then((result) => {
    deliveries.delete(crash)
    if (result.state === 'sent' && draftWasSent(getFeedbackDraft(crash), text)) setFeedbackDraft(crash, null)
    return result
  })
  const delivery = { text, done }
  deliveries.set(crash, delivery)
  return delivery
}

type Props = {
  start: FeedbackKind // какой вид выбран сначала
  screen: string // откуда пришли: settings, help/<раздел>, адрес упавшего экрана
  error?: string // текст ошибки экрана сбоя
}

export function FeedbackForm({ start, screen, error }: Props) {
  const crash = error !== undefined
  const [saved] = useState(() => parseDraft(getFeedbackDraft(crash), start))
  const [draft, setDraft] = useState<FeedbackDraft>(saved ?? { kind: start, text: '', name: '' })
  const { kind, text, name } = draft
  // Последнее набранное — для итога отправки: он приходит позже отрисовки, в которой нажали «Отправить»
  const draftRef = useRef(draft)
  const [restored, setRestored] = useState(saved !== null)
  const [trap, setTrap] = useState('')
  const [sending, setSending] = useState(false)
  const [result, setResult] = useState<FeedbackResult | null>(null)
  // Двойное касание — один отзыв: флаг ставится сразу, до перерисовки с закрытой кнопкой
  const sendingRef = useRef(false)

  function show(next: FeedbackDraft) {
    draftRef.current = next
    setDraft(next)
    if (!next.text.trim()) setRestored(false)
  }

  // Правка человека — сразу и в черновик. Текста не было и нет — хранилище не трогаем: выбор вида в
  // пустой форме не сотрёт черновик, набранный в другой вкладке
  function change(patch: Partial<FeedbackDraft>) {
    const prev = draftRef.current
    const next = { ...prev, ...patch }
    show(next)
    if (prev.text.trim() || next.text.trim()) setFeedbackDraft(crash, draftToSave(next))
  }

  // Дождаться итога отправки. Отправлено — текст и подпись стираются, если за это время не набрали новое
  async function follow(delivery: Delivery) {
    sendingRef.current = true
    setSending(true)
    setResult(null)
    const done = await delivery.done
    if (done.state === 'sent' && draftRef.current.text === delivery.text) show({ ...draftRef.current, text: '', name: '' })
    setResult(done)
    setSending(false)
    sendingRef.current = false
  }

  // Форму закрыли и открыли снова, пока отзыв ещё уходит. Только при открытии
  useEffect(() => {
    const delivery = deliveries.get(crash)
    if (delivery) void follow(delivery)
  }, [])

  function send(e: FormEvent) {
    e.preventDefault()
    if (sendingRef.current || !canSend(text)) return
    void follow(startDelivery(crash, text, feedbackBody({ kind, text, name, trap, meta: currentMeta(screen, error) })))
  }

  // В многострочном поле Enter — перенос строки; отправка — кнопкой или Ctrl+Enter
  function onTextKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      e.currentTarget.form?.requestSubmit()
    }
  }

  const meta = currentMeta(screen, error)
  return (
    <form className="feedback" onSubmit={send}>
      <div className="seg feedback-kinds" role="group" aria-label="Вид отзыва">
        {KINDS.map((k) => (
          <button key={k.value} className="seg-button" type="button" aria-pressed={kind === k.value} onClick={() => change({ kind: k.value })}>
            {k.label}
          </button>
        ))}
      </div>
      <label className="field">
        <span>Что случилось или чего хочется</span>
        <textarea
          className="input textarea feedback-text"
          value={text}
          onChange={(e) => change({ text: e.target.value })}
          onKeyDown={onTextKey}
          maxLength={TEXT_MAX}
          rows={5}
        />
        <span className="hint feedback-count" aria-live="polite">
          {text.length} / {TEXT_MAX}
        </span>
      </label>
      {restored && <p className="hint feedback-restored">Текст сохранён с прошлого раза</p>}
      <label className="field">
        <span>Как вас подписать (по желанию)</span>
        <input className="input" value={name} onChange={(e) => change({ name: e.target.value })} maxLength={NAME_MAX} autoComplete="nickname" />
      </label>
      {/* Ловушка для ботов: человек её не видит и не попадает в неё с клавиатуры — у него всегда пусто */}
      <input
        className="feedback-trap"
        name="website"
        value={trap}
        onChange={(e) => setTrap(e.target.value)}
        tabIndex={-1}
        aria-hidden="true"
        autoComplete="off"
      />
      <div className="row feedback-actions">
        <button className="button" type="submit" disabled={sending || !canSend(text)}>
          {sending ? 'Отправляю…' : 'Отправить'}
        </button>
      </div>
      {result?.state === 'sent' && (
        <p className="ok feedback-result" role="status">
          {SENT}
        </p>
      )}
      {result?.state === 'failed' && (
        <p className="error feedback-result" role="alert">
          {result.text}
        </p>
      )}
      <p className="hint feedback-note">Отзыв увидит только разработчик. Не пишите паролей и личного.</p>
      <Fold title="Что приложится">
        <dl className="feedback-meta">
          {META_FIELDS.filter((f) => meta[f.key] !== undefined).map((f) => (
            <div key={f.key} className="feedback-meta-row">
              <dt>{f.label}</dt>
              <dd>{meta[f.key]}</dd>
            </div>
          ))}
        </dl>
      </Fold>
    </form>
  )
}

// Экран формы: из «Настроек» (`#/feedback`) — «← Настройки»; из «Справки» (`#/feedback/help/<раздел>`) —
// «← Назад» в тот раздел, откуда — help/<раздел>
export function FeedbackScreen({ from }: { from: string | null }) {
  const help = from === null ? null : helpSection(from)
  const back = help ? { href: helpHref(help.id), label: '← Назад' } : { href: '#/settings', label: '← Настройки' }
  return (
    <div className="screen page">
      <a className="page-back" href={back.href}>
        {back.label}
      </a>
      <h1 className="page-title">Сообщить об ошибке или идее</h1>
      <FeedbackForm start="wish" screen={help ? 'help/' + help.id : 'settings'} />
    </div>
  )
}
