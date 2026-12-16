// «Что нового» (#175): записи «версия · дата · строки»; точка «новое» у пункта меню и в «Настройках», пока
// экран не открыт после обновления; прочитанное — localStorage `torgsin.newsSeen` (Я-06 копией). Свежая
// установка (комнат нет) — всё прочитано сразу, точки нет; обновившаяся (комнаты есть, ключа нет) — точка у
// последней записи. Без сервера: комната — выдуманная копия (summary.ts, withRooms). Замер — settings.ts
import { Device, SITE, type Cdp, type Size } from './common.ts'
import { LATEST, measure } from './settings.ts'
import { busy, withRooms } from './summary.ts'

const SEEN = `localStorage.getItem('torgsin.newsSeen')`
// Последняя запись «Что нового» — из списка (settings.ts, LATEST): номер прочитанного и версия на экране
const VERSION = `версия ${LATEST.version}`
const LAST = String(LATEST.id)
const DOTS = `[...document.querySelectorAll('.news-dot')].filter((d) => d.offsetParent !== null).length`

export async function news(cdp: Cdp, size: Size) {
  console.log(`Что нового, ${size.width} px`)
  const phone = size.width < 1024

  // 1. Свежая установка: точки нет, всё отмечено прочитанным
  const fresh = await Device.open(cdp, size, 'свежая установка')
  await fresh.goto(SITE + '#/settings')
  await fresh.waitText('Комнат на этом устройстве пока нет.')
  await fresh.waitText(VERSION)
  if ((await fresh.eval<string | null>(SEEN)) !== LAST) throw new Error(`Свежая установка: torgsin.newsSeen ${await fresh.eval(SEEN)}, ждали ${LAST}`)
  if ((await fresh.eval<number>(DOTS)) !== 0) throw new Error('Свежая установка: точка «новое» есть')

  // 2. Обновившийся сайт: комнаты есть, ключа нет — точка у «Что нового» в меню и в «Настройках»
  const device = await withRooms(cdp, size, 'после обновления', (now) => [busy(now)])
  await device.eval(`localStorage.removeItem('torgsin.newsSeen')`)
  await device.goto(SITE + '#/settings')
  await device.waitText('Это устройство')
  await device.reload()
  await device.waitIn('.set-group:nth-child(3)', 'Шашлыки на даче')
  await device.waitIn('.set-group:last-child', VERSION)
  const inSettings = await device.eval<number>(`document.querySelectorAll('.set-link[href="#/news"] .news-dot').length`)
  if (inSettings !== 1) throw new Error('В «Настройках» нет точки «новое» у «Что нового»')
  if (phone) await device.press('☰')
  await device.waitIn('.nav-foot', 'Что нового')
  const inMenu = await device.eval<boolean>(
    `(() => { const d = document.querySelector('.nav-foot a[href="#/news"] .nav-dot'); return !!d && d.offsetParent !== null })()`,
  )
  if (!inMenu) throw new Error('В меню нет точки «новое» у «Что нового»')
  const foot = await device.eval<string[]>(`[...document.querySelectorAll('.nav-foot .nav-label')].map((s) => s.innerText.trim())`)
  if (foot.join() !== 'Настройки,Справка,Что нового') throw new Error(`Низ меню: ${foot.join(', ')}`)
  await device.shot('W1-menyu-novoe')

  // 3. Открыли «Что нового» — запись помечена «новое», точек больше нет, прочитано
  await device.eval(`document.querySelector('.nav-foot a[href="#/news"]').click()`)
  await device.waitIn('.news-list', VERSION)
  await device.waitIn('.news-list', 'новое')
  await device.waitIn('.news-list', LATEST.lines[0])
  if ((await device.eval<number>(DOTS)) !== 0) throw new Error('После открытия «Что нового» точка осталась')
  if ((await device.eval<string | null>(SEEN)) !== LAST) throw new Error(`После открытия torgsin.newsSeen ${await device.eval(SEEN)}, ждали ${LAST}`)
  await measure(device, '«Что нового»', '.news-item, .news-head, .news-new, .news-lines li', size)
  await device.shot('W2-chto-novogo')

  // 4. После перезагрузки — прочитано: ни точки, ни пометки
  await device.reload()
  await device.waitIn('.news-list', VERSION)
  if ((await device.eval<number>(DOTS)) !== 0) throw new Error('После перезагрузки точка «новое» вернулась')
  if (await device.eval<boolean>(`!!document.querySelector('.news-new')`)) throw new Error('После перезагрузки запись всё ещё «новое»')
}
