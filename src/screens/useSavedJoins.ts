// Заявки этого телефона для «Моих комнат» (Р-65): читаются при каждом входе на экран, и каждая ждущая
// один раз спрашивается у сервера — впустили, пока приложение было закрыто, — заявка становится
// комнатой. Не опрос: опрашивает только экран ожидания (JoinRoom)
import { useCallback, useEffect, useState } from 'react'
import { fetchRoom } from '../api'
import { store, type SavedJoin, type SavedRoom } from '../store/db'
import { checkJoin } from './joinParts'

export type SavedJoins = {
  joins: SavedJoin[] | null // null — ещё читаются (или список закрыт)
  forget: (join: SavedJoin) => void // «Убрать»: запись уходит с телефона, на сервер — ничего
}

export function useSavedJoins(active: boolean, onAdmitted: (room: SavedRoom) => void): SavedJoins {
  const [joins, setJoins] = useState<SavedJoin[] | null>(null)

  const drop = useCallback((join: SavedJoin) => {
    setJoins((prev) => prev && prev.filter((j) => j.key !== join.key))
  }, [])

  useEffect(() => {
    if (!active) return
    let live = true
    void store()
      .listJoins()
      .then(
        (list) => {
          if (!live) return
          setJoins(list)
          for (const join of list) {
            // Не записалось на устройстве — заявка остаётся как есть
            void checkJoin(join, store(), fetchRoom, Date.now).then(
              (done) => {
                if (done.kind === 'admitted') {
                  onAdmitted(done.room)
                  drop(join)
                } else if (done.kind === 'rejected') {
                  setJoins((prev) => prev && prev.map((j) => (j.key === join.key ? done.join : j)))
                }
              },
              () => undefined,
            )
          }
        },
        // Хранилище не открылось — об этом уже сказано над списком (useSavedRooms)
        () => {
          if (live) setJoins([])
        },
      )
    return () => {
      live = false
      setJoins(null)
    }
  }, [active, onAdmitted, drop])

  const forget = useCallback(
    (join: SavedJoin) => {
      void store()
        .removeJoin(join.roomId)
        .then(
          () => drop(join),
          () => undefined,
        )
    },
    [drop],
  )

  return { joins, forget }
}
