// «Настройки» по группам (#175; макет — экран «Настройки»): «Внешний вид», «Это устройство», «Сервер»
// (свёрнут), «О приложении» — «Что нового», «Справка», «Сообщить об ошибке или идее» (#203) и «Сборка» (#192). Без сервера: комната — выдуманная копия в хранилище устройства (summary.ts,
// withRooms). Замер (правила вёрстки, п. 11): надписи строк, подписей групп и кнопок не вылезают и не за краем
// окна, строки и кнопки — не ниже 44 px, прокрутки вбок нет; на телефоне — и на 320 и 360 px
import { Device, fits, SITE, type Cdp, type Size } from './common.ts'
import { busy, withRooms } from './summary.ts'
import { DEFAULT_SERVER } from '../../src/rules/address.ts'
import { CHANGES } from '../../src/screens/newsText.ts'

// Последняя запись «Что нового» — из списка, а не числом в тексте: следующая запись не роняет части
// settings и news
export const LATEST = CHANGES[CHANGES.length - 1]

const GROUPS = ['Внешний вид', 'Это устройство', 'Сервер', 'О приложении']
const PARTS = '.set-row, .set-head, .set-label, .set-value, .seg-button, .more-toggle'

export async function measure(device: Device, where: string, parts: string, size: Size): Promise<void> {
  const widths = size.width < 600 ? [320, 360, size.width] : [size.width]
  for (const width of widths) {
    if (width !== size.width) await device.resize({ ...size, width })
    const seen = await device.eval<{ scroll: number; low: string[]; bad: string[] }>(`(() => ({
      scroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      low: [...document.querySelectorAll('.main a.set-row, .main button, .help-chip, .how-link a')]
        .filter((el) => el.offsetParent !== null && el.getBoundingClientRect().height < 43.5)
        .map((el) => el.innerText.trim().slice(0, 40) + ' — ' + Math.round(el.getBoundingClientRect().height) + ' px'),
      bad: ${fits(parts, '.set-row')},
    }))()`)
    if (width !== size.width) await device.resize(size)
    if (seen.scroll > 0) throw new Error(`${where} на ${width} px: прокрутка вбок ${seen.scroll} px`)
    if (seen.low.length) throw new Error(`${where} на ${width} px: ниже 44 px — ${seen.low.join('; ')}`)
    if (seen.bad.length) throw new Error(`${where} на ${width} px: ${seen.bad.join('; ')}`)
  }
}

export async function settings(cdp: Cdp, size: Size) {
  console.log(`Настройки, ${size.width} px`)

  // 1. Пустое устройство: группы по порядку, сервер свёрнут, комнат нет, «Что нового» с версией
  const empty = await Device.open(cdp, size, 'настройки')
  await empty.goto(SITE + '#/settings')
  await empty.waitText('Комнат на этом устройстве пока нет.')
  const heads = await empty.eval<string[]>(`[...document.querySelectorAll('.set-head')].map((h) => h.innerText.trim())`)
  if (heads.join() !== GROUPS.join()) throw new Error(`Группы «Настроек»: ${heads.join(', ')}`)
  if (await empty.eval<boolean>(`document.body.innerText.includes('Сейчас: ')`)) throw new Error('«Сервер» не свёрнут: адрес виден сразу')
  await empty.waitIn('.set-group:last-child', `версия ${LATEST.version}`)
  const links = await empty.eval<string[]>(`[...document.querySelectorAll('.set-group:last-child a')].map((a) => a.getAttribute('href'))`)
  if (links.join() !== '#/news,#/help,#/feedback') throw new Error(`«О приложении» ведёт: ${links.join(', ')}`)
  // «Сборка» (#192): «ДД.ММ ЧЧ:ММ · <7 знаков коммита>» или «· локальная»; точное значение — у каждой сборки своё
  const build = await empty.eval<string>(
    `[...document.querySelectorAll('.set-group:last-child .set-row')].map((r) => r.innerText.replace(/\\s+/g, ' ').trim()).find((t) => t.startsWith('Сборка')) ?? ''`,
  )
  if (!/^Сборка \d{2}\.\d{2} \d{2}:\d{2} · ([0-9a-f]{7}|локальная)$/.test(build)) throw new Error(`Строка «Сборка»: «${build}»`)
  await measure(empty, '«Настройки»', PARTS, size)
  await empty.shot('G1-nastroyki')

  // 2. «Адрес и пароль компании» раскрыты — прежние адрес, проверка связи и пароль
  await empty.press('Адрес и пароль компании')
  await empty.waitText('Сейчас: ' + DEFAULT_SERVER)
  await empty.waitText('Пароль компании')
  await empty.waitText('Проверить связь')
  await measure(empty, '«Настройки», сервер раскрыт', PARTS + ', .set-block .button', size)
  await empty.shot('G2-nastroyki-server')

  // 3. Комната на устройстве — строкой «Это устройство» ведёт во вкладку «Участники» комнаты
  const withRoom = await withRooms(cdp, size, 'настройки с комнатой', (now) => [busy(now)])
  await withRoom.goto(SITE + '#/settings')
  await withRoom.waitIn('.set-group:nth-child(3)', 'Шашлыки на даче')
  const href = await withRoom.eval<string>(`[...document.querySelectorAll('.set-link')].find((a) => a.innerText.includes('Шашлыки на даче')).getAttribute('href')`)
  if (href !== '#/room/R1/members') throw new Error(`Комната в «Это устройство» ведёт на ${href}`)
  await measure(withRoom, '«Настройки» с комнатой', PARTS, size)
  await withRoom.shot('G3-nastroyki-komnata')
  await withRoom.eval(`document.querySelector('.set-link[href="#/room/R1/members"]').click()`)
  await withRoom.waitText('Ссылка для другого устройства')
  await withRoom.waitText('Скачать копию комнаты')
}
