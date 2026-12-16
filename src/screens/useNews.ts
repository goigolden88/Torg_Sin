// «Что нового» (#175): есть ли новое после обновления и какие записи новые. Механика — копия Я-06
// (changes.ts), прочитанное — localStorage (`torgsin.newsSeen`). Ждёт, пока прочитаны комнаты устройства:
// по ним свежая установка (комнат нет — всё прочитано сразу, без отметки) отличается от обновившейся.
// Открыт экран «Что нового» (`open`) — всё отмечено прочитанным; записи, которые были новыми в этот миг,
// помнятся до перезагрузки — экран помечает их «новое»
import { useEffect, useState } from 'react'
import { getNewsSeen, setNewsSeen } from '../settings'
import { latestChange, unseenChanges } from './changes'
import { CHANGES } from './newsText'

export type News = {
  fresh: boolean // есть непрочитанное — точка у «Что нового»
  marked: ReadonlySet<number> // записи, новые на миг открытия экрана
}

export function useNews(rooms: readonly unknown[] | null, open: boolean): News {
  // undefined — localStorage не читается: отметок нет
  const [seen, setSeen] = useState(getNewsSeen)
  const [marked, setMarked] = useState<ReadonlySet<number>>(() => new Set())

  const plan = seen === undefined || rooms === null ? null : unseenChanges(CHANGES, seen, rooms.length === 0)
  const mark = plan?.markSeen ?? null
  const shown = plan?.show.map((c) => c.id).join() ?? ''

  // Свежая установка: всё прочитано сразу, без отметки
  useEffect(() => {
    if (mark === null) return
    setNewsSeen(mark)
    setSeen(mark)
  }, [mark])

  // Открыли «Что нового» — прочитано всё
  useEffect(() => {
    if (!open || !shown) return
    setMarked(new Set(shown.split(',').map(Number)))
    const latest = latestChange(CHANGES)
    setNewsSeen(latest)
    setSeen(latest)
  }, [open, shown])

  return { fresh: shown !== '', marked }
}
