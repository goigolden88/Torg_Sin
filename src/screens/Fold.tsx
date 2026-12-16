// Свёрнутый блок (#173): строка-кнопка с заголовком и знаком «▾», раскрывается на месте (aria-expanded) —
// жребий суда («проверить») и «Выплаты при „Да“ и при „Нет“». Вид — как «Ещё условия» пари (.more-toggle)
import { useId, useState, type ReactNode } from 'react'

export function Fold({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <div className="fold">
      <button className="more-toggle" type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <span className="more-toggle-text">{title}</span>
        <span className="more-toggle-mark" aria-hidden="true">
          {open ? '▴' : '▾'}
        </span>
      </button>
      {open && (
        <div className="fold-body" id={id}>
          {children}
        </div>
      )}
    </div>
  )
}
