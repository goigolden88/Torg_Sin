// Заявки этого телефона (Р-65): чистая часть экрана ожидания (JoinRoom) и строк в «Моих комнатах»
// (useSavedJoins) — впущенная заявка как комната, разовая проверка заявки, ссылка и слова строки
import type { Result } from '../api'
import { inviteLink } from '../rules/link'
import type { RoomStateResponse } from '../rules/protocol'
import { withState, type SavedJoin, type SavedRoom, type Store } from '../store/db'

// Впустили: заявка и ответ сервера о комнате → комната на устройстве; ключ заявки — ключ телефона
export function admittedRoom(join: SavedJoin, state: RoomStateResponse, now: number): SavedRoom {
  const base: SavedRoom = {
    id: join.roomId,
    server: join.server,
    memberId: state.me,
    key: join.key,
    invite: null,
    name: join.roomName,
    currency: '',
    hostId: '',
    createdAt: 0,
    members: [],
    savedAt: now,
    syncedAt: null,
  }
  return withState(base, state, now)
}

// Что стало с заявкой после проверки; same — осталась как есть: ждём, нет связи, другой отказ сервера
export type JoinCheck = { kind: 'admitted'; room: SavedRoom } | { kind: 'rejected'; join: SavedJoin } | { kind: 'same' }

// Одна проверка ждущей заявки (не опрос). Пока шёл запрос, ту же заявку могли решить на экране ожидания,
// подать новую поверх или убрать (Р-67) — тогда ответ о старой ничего не меняет: записанный ключ не теряется,
// убранная не возвращается и комнату не заводит
export async function checkJoin(
  join: SavedJoin,
  db: Pick<Store, 'getRoom' | 'getJoin' | 'saveJoin' | 'admitJoin'>,
  ask: (server: string, roomId: string, key: string) => Promise<Result<RoomStateResponse>>,
  now: () => number,
): Promise<JoinCheck> {
  const same: JoinCheck = { kind: 'same' }
  // Комната уже на устройстве (открыта ссылкой для другого устройства) — заявка её не заменит
  if (join.status !== 'waiting' || (await db.getRoom(join.roomId))) return same
  const res = await ask(join.server, join.roomId, join.key)
  if (!res.ok && res.join !== 'rejected') return same
  const saved = await db.getJoin(join.roomId)
  if (saved?.key !== join.key || (await db.getRoom(join.roomId))) return same
  if (res.ok) {
    const room = admittedRoom(join, res.value, now())
    await db.admitJoin(room)
    return { kind: 'admitted', room }
  }
  const rejected: SavedJoin = { ...join, status: 'rejected' }
  await db.saveJoin(rejected)
  return { kind: 'rejected', join: rejected }
}

// Заявки для списка: комната уже на устройстве — её заявку не показываем
export function pendingJoins(joins: readonly SavedJoin[], rooms: readonly SavedRoom[]): SavedJoin[] {
  return joins.filter((j) => !rooms.some((r) => r.id === j.roomId))
}

// Экран ожидания заявки — тот же, что по ссылке-приглашению
export function joinHref(join: SavedJoin): string {
  return inviteLink('', join)
}

// Вопрос «Убрать» у ждущей заявки (Р-67): ключ заявки уходит с телефона, а сама заявка у ведущего остаётся
export const FORGET_CONFIRM = 'Убрать заявку? Если ведущий потом впустит, комнату она уже не откроет — проситься придётся заново.'

export function joinStatusText(join: SavedJoin): string {
  return join.status === 'rejected' ? 'ведущий отклонил заявку' : 'ждём, пока ведущий впустит'
}
