// Слова об отказе сервера на экранах комнаты (useRoom) — и о переезде сервера (Р-68). Пока у комнаты
// записан прежний адрес сайта, с нового она ни разу не ответила: нет её там или этого телефона в ней —
// скорее всего, не попали в копию. Ответила — адрес в записи новый (withState), отказы — обычные
import type { Failure } from '../api'
import { isFormerServer } from '../rules/address'

export const OFFLINE_SHOWN = 'Нет связи с сервером — показано последнее известное'
export const MOVED_NO_ROOM = 'Сервер ТоргСина переехал, этой комнаты на нём пока нет — показано последнее известное. Напишите ведущему'
export const MOVED_NO_ACCESS = 'Сервер переехал: если вы вошли в последние сутки, вход мог не попасть в копию — напишите ведущему'

// server — адрес из записи комнаты на устройстве
export function roomFailText(server: string, failure: Failure): string {
  if (failure.offline) return OFFLINE_SHOWN
  if (isFormerServer(server)) {
    if (failure.status === 404) return MOVED_NO_ROOM
    // И отказ ждущей заявке (join): впустили после копии — на новом сервере заявка ещё ждёт
    if (failure.status === 403) return `${failure.error}. ${MOVED_NO_ACCESS}`
  }
  return failure.error
}
