// Копия из FamilyCore@d9e5ec6 (Я-06), правится здесь. Ядро семьи не подключено (Р-08) — механика
// «Что нового» скопирована, как в Magic_Fishki#261. Отличия от ядра: у записи — ещё версия сайта
// (`version`, для показа); дата — строкой «ГГГГ-ММ-ДД»; прочитанное хранится не в базе ядра, а в
// localStorage (`torgsin.newsSeen`, src/settings.ts); «пустая установка» — нет комнат на устройстве.
//
// «Что нового»: механика списка изменений. Сам список — `CHANGES` в `newsText.ts`: он пишется руками
// в том же PR, что и видимое изменение. Здесь — что из него отметить новым после обновления и что
// отметить прочитанным

export type Change = {
  // Растёт на единицу с каждой записью. По нему устройство помнит прочитанное
  id: number
  version: string // «1.0» — как её видит человек
  date: string // ГГГГ-ММ-ДД
  lines: readonly string[]
}

// Что отметить новым после обновления и что отметить прочитанным.
//
// `seen` — последний прочитанный `id`, null — ключа на устройстве нет. Ключа нет у двух разных
// установок, и различает их хранилище:
//
// - пустое — свежая установка: ей всё новое, и список изменений ей ни о чём не говорит. Показываем
//   ничего, отмечаем прочитанным всё
// - с комнатами — копия, обновившаяся с версии, где «Что нового» не было: показываем последнюю
//   запись, ради неё отметка и появилась
export function unseenChanges(changes: readonly Change[], seen: number | null, empty: boolean): { show: Change[]; markSeen: number | null } {
  const latest = changes.at(-1)?.id ?? null
  if (seen === null) {
    if (empty) return { show: [], markSeen: latest }
    const last = changes.at(-1)
    return { show: last ? [last] : [], markSeen: null }
  }
  return { show: changes.filter((change) => change.id > seen), markSeen: null }
}

// Последний `id` — его пишет открытие «Что нового»
export function latestChange(changes: readonly Change[]): number {
  return changes.at(-1)?.id ?? 0
}

// Последняя версия — у «О приложении» в «Настройках»; списка нет — пусто
export function latestVersion(changes: readonly Change[]): string {
  return changes.at(-1)?.version ?? ''
}

// «2026-12-16» → «16.12.2026»: дата записи без часового пояса — как написана
export function changeDate(date: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  return m ? `${m[3]}.${m[2]}.${m[1]}` : date
}
