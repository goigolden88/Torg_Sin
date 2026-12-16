// «Что нового» (#175, `#/news`): записи «версия · дата» и строки изменений, новые — сверху. Новые на миг
// открытия — пометкой «новое» (useNews); открытие отмечает всё прочитанным — точка у пункта меню и в
// «Настройках» пропадает. Список — newsText.ts
import { changeDate } from './changes'
import { CHANGES } from './newsText'

export function NewsScreen({ marked }: { marked: ReadonlySet<number> }) {
  return (
    <div className="screen page">
      <h1 className="page-title">Что нового</h1>
      <ol className="news-list">
        {[...CHANGES].reverse().map((c) => (
          <li key={c.id} className={'card news-item' + (marked.has(c.id) ? ' marked' : '')}>
            <p className="news-head">
              <b>версия {c.version}</b>
              <span className="hint">{changeDate(c.date)}</span>
              {marked.has(c.id) && <span className="news-new">новое</span>}
            </p>
            <ul className="news-lines">
              {c.lines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </div>
  )
}
