// Черновик формы «Нового спора» (Р-69) на устройстве: прочитать при открытии (useStoredDraft), записывать каждую
// правку, стереть после удачной отправки (useDraft). Правила — что хранится и что из сохранённого ещё годно — в
// draftParts.ts. off — «Повторить» (Р-58): форма заполнена прошлым спором, черновик её не трогает и ею не
// затирается
import { useEffect, useRef, useState } from 'react'
import { requestFor, type PendingRequest } from '../rules/request'
import { ulid } from '../rules/ulid'
import { getDisputeDraft, setDisputeDraft } from '../settings'
import type { SavedRoom } from '../store/db'
import { deliveredHref, draftIsSent, draftToSave, draftTyped, parseDispute, type DraftFields, type StoredDraft } from './draftParts'
import type { DisputeKind } from './disputeParts'

// Сохранённое с прошлого раза; читается один раз, при открытии формы
export function useStoredDraft(roomId: string, kind: DisputeKind, off: boolean): StoredDraft | null {
  const [stored] = useState(() => (off ? null : parseDispute(kind, getDisputeDraft(roomId, kind))))
  return stored
}

export type Draft = {
  restored: boolean // на экране — сохранённое с прошлого раза: показать строку и «Очистить»
  clear: () => void
  request: (form: string) => PendingRequest // номер запроса этой формы (Р-13); помнится и после перезагрузки
  sent: () => void // сервер принял — стереть отправленное
}

export function useDraft({
  room,
  kind,
  off,
  stored,
  fields,
  busy,
  onReset,
}: {
  room: SavedRoom
  kind: DisputeKind
  off: boolean
  stored: StoredDraft | null
  fields: DraftFields // всё, что на экране: правка любого — запись
  busy: boolean // отправка идёт: спор, появившийся в комнате, — от неё
  onReset: (delivered: string | null) => void // форма — с нуля; delivered — адрес спора, который уже заведён
}): Draft {
  const raw = JSON.stringify(fields)
  const last = useRef(raw) // записанное или то, с чем форма открылась: нетронутое не пишем
  const pending = useRef<PendingRequest | null>(stored?.pending ?? null)
  const sending = useRef<DraftFields | null>(null)
  const touched = useRef(false)
  const over = useRef(false) // отправлено или сброшено: форма доживает, в черновик больше не пишет

  const write = (next: DraftFields) => {
    if (!off) setDisputeDraft(room.id, kind, draftToSave(kind, { at: Date.now(), fields: next, pending: pending.current }))
  }

  const reset = (delivered: string | null) => {
    over.current = true
    setDisputeDraft(room.id, kind, null)
    onReset(delivered)
  }

  // Ответ на отправку потерялся, а спор заведён: он уже в комнате — отправлять его второй раз незачем
  useEffect(() => {
    if (!stored || busy || touched.current || over.current) return
    const href = deliveredHref(kind, stored.fields, room)
    if (href) reset(href)
  }, [room, busy])

  useEffect(() => {
    if (raw === last.current || over.current) return
    const typed = draftTyped(kind, fields) || draftTyped(kind, JSON.parse(last.current) as DraftFields)
    last.current = raw
    touched.current = true
    // Пусто было и осталось — хранилище не трогаем: выбор кнопкой в пустой форме не сотрёт черновик другой вкладки
    if (typed) write(fields)
  }, [raw])

  return {
    restored: stored !== null && draftTyped(kind, fields),
    clear: () => reset(null),
    request(form) {
      pending.current = requestFor(pending.current, form, ulid)
      sending.current = fields
      write(fields) // номер — на устройство до отправки: страницу закроют раньше ответа — он понадобится
      return pending.current
    },
    sent() {
      pending.current = null
      if (off) return
      over.current = true
      if (sending.current && draftIsSent(kind, getDisputeDraft(room.id, kind), sending.current)) setDisputeDraft(room.id, kind, null)
    },
  }
}
