// «Сообщить об ошибке или идее» (#203, Ш-243 Штаба): форма отзыва — вид («Ошибка», «Пожелание», «Идея»),
// текст до 2000 знаков со счётчиком, подпись по желанию, невидимое поле-ловушка для ботов, свёрнутое «Что
// приложится» (сведения о сайте и устройстве, как уйдут). Отзыв уходит только по «Отправить» — общему
// Воркеру отзывов (FEEDBACK_URL); ответа нет 15 с — отмена, как нет сети. Отправлено — текст и подпись
// стираются; иначе набранное остаётся. Черновик живёт, пока открыт экран.
// Экран `#/feedback` (из «Настроек») и `#/feedback/help/<раздел>` (из «Справки») — FeedbackScreen;
// на экране сбоя форма раскрывается на месте (ErrorBoundary). Правила формы — feedbackParts.ts
import { useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { shownTheme } from '../theme'
import { buildStamp } from './buildStamp'
import { latestVersion } from './changes'
import {
  canSend,
  cleanMeta,
  FEEDBACK_URL,
  feedbackBody,
  feedbackResult,
  KINDS,
  META_FIELDS,
  NAME_MAX,
  SENT,
  TEXT_MAX,
  TIMEOUT_MS,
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

type Props = {
  start: FeedbackKind // какой вид выбран сначала
  screen: string // откуда пришли: settings, help/<раздел>, адрес упавшего экрана
  error?: string // текст ошибки экрана сбоя
}

export function FeedbackForm({ start, screen, error }: Props) {
  const [kind, setKind] = useState<FeedbackKind>(start)
  const [text, setText] = useState('')
  const [name, setName] = useState('')
  const [trap, setTrap] = useState('')
  const [sending, setSending] = useState(false)
  const [result, setResult] = useState<FeedbackResult | null>(null)
  // Двойное касание — один отзыв: флаг ставится сразу, до перерисовки с закрытой кнопкой
  const sendingRef = useRef(false)

  async function send(e: FormEvent) {
    e.preventDefault()
    if (sendingRef.current || !canSend(text)) return
    sendingRef.current = true
    setSending(true)
    setResult(null)
    const body = feedbackBody({ kind, text, name, trap, meta: currentMeta(screen, error) })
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
    const done = feedbackResult(status, answer)
    if (done.state === 'sent') {
      setText('')
      setName('')
    }
    setResult(done)
    setSending(false)
    sendingRef.current = false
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
          <button key={k.value} className="seg-button" type="button" aria-pressed={kind === k.value} onClick={() => setKind(k.value)}>
            {k.label}
          </button>
        ))}
      </div>
      <label className="field">
        <span>Что случилось или чего хочется</span>
        <textarea
          className="input textarea feedback-text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onTextKey}
          maxLength={TEXT_MAX}
          rows={5}
        />
        <span className="hint feedback-count" aria-live="polite">
          {text.length} / {TEXT_MAX}
        </span>
      </label>
      <label className="field">
        <span>Как вас подписать (по желанию)</span>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={NAME_MAX} autoComplete="nickname" />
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
