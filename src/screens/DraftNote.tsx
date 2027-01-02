// Строка «Восстановлен черновик» вверху формы «Нового спора» (Р-69): что на экране — набранное раньше, что из него
// уже не годится (notes — сроки прошли, участник вышел…) и «Очистить» — форма с нуля, черновик стёрт
export function DraftNote({ notes, busy, onClear }: { notes: string[]; busy: boolean; onClear: () => void }) {
  return (
    <div className="draft-note" role="status">
      <div className="draft-note-text">
        <p>
          <b>Восстановлен черновик</b> — набранное раньше на этом устройстве.
        </p>
        {notes.map((n) => (
          <p key={n} className="draft-note-warn">
            {n}
          </p>
        ))}
      </div>
      <button className="button secondary" type="button" onClick={onClear} disabled={busy}>
        Очистить
      </button>
    </div>
  )
}
