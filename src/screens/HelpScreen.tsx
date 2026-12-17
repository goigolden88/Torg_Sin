// «Справка» (#175, `#/help`, `#/help/<раздел>`): разделы чипами вверху (ссылки, открытый — aria-current),
// ниже — раздел одного устройства: заголовок, «что это», шаги нумерованным списком, «Пример» из комнаты
// «Шашлыки на даче», подразделы — свёрнутыми строками (Fold). Тексты — helpText.ts; адрес без раздела и
// неизвестный — «Комната». Внизу — абзац и строка «Сообщить об ошибке или идее» (#203): форма отзыва,
// откуда — этот раздел
import { Fold } from './Fold'
import { HELP, helpHref, helpSection } from './helpText'

export function HelpScreen({ section }: { section: string | null }) {
  const s = helpSection(section)
  return (
    <div className="screen page">
      <h1 className="page-title">Справка</h1>
      <nav className="help-chips" aria-label="Разделы справки">
        {HELP.map((h) => (
          <a key={h.id} className="help-chip" href={helpHref(h.id)} aria-current={h.id === s.id ? 'page' : undefined}>
            {h.chip}
          </a>
        ))}
      </nav>
      <article className="card help-card" aria-labelledby="help-title">
        <h2 id="help-title">{s.title}</h2>
        <p className="help-about">{s.about}</p>
        <ol className="help-steps">
          {s.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <div className="help-example">
          <b>Пример</b>
          <p>{s.example}</p>
        </div>
      </article>
      {s.more.length > 0 && (
        <div className="help-more">
          {s.more.map((m) => (
            <Fold key={s.id + m.title} title={m.title}>
              <p>{m.text}</p>
            </Fold>
          ))}
        </div>
      )}
      <section className="help-feedback" aria-label="Отзыв">
        <p className="hint">Нашли ошибку или есть идея — напишите, отзыв увидит только разработчик.</p>
        <div className="set-body">
          <a className="set-row set-link" href={'#/feedback/help/' + s.id}>
            <span className="set-label">Сообщить об ошибке или идее</span>
            <span className="set-value" aria-hidden="true">
              ›
            </span>
          </a>
        </div>
      </section>
    </div>
  )
}
