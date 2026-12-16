// Строка «Сборка» в «Настройках» → «О приложении» (#192): когда собран сайт и первые 7 знаков коммита —
// «16.12 18:05 · 90384f6». Время сборки хранится UTC (мс), показывается местное; timeZone — для тестов.
// Коммита нет (собрано без git) — «локальная» вместо номера
export const LOCAL_BUILD = 'локальная'

export function buildStamp(builtAt: number, commit: string, timeZone?: string): string {
  const parts = new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone,
  }).formatToParts(new Date(builtAt))
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? ''
  const hash = commit.trim().slice(0, 7)
  return `${part('day')}.${part('month')} ${part('hour')}:${part('minute')} · ${hash || LOCAL_BUILD}`
}
