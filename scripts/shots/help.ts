// «Справка» (#175; макет — экран «Справка»): разделы чипами «Комната … Расчёт», в разделе — заголовок,
// «что это», шаги нумерованным списком, «Пример», подразделы свёрнутыми строками; «Как это работает?» у
// полосы шагов события, пари и лота ведёт в свой раздел. Без сервера: комната — выдуманная копия в
// хранилище устройства (summary.ts, busy). Замер — как у «Настроек» (settings.ts, measure)
import { Device, SITE, type Cdp, type Size } from './common.ts'
import { measure } from './settings.ts'
import { busy, withRooms } from './summary.ts'

const CHIPS = ['Комната', 'Пул', 'Пари', 'Торг', 'Лот', 'Выбор', 'Гарант', 'Суд', 'Расчёт']
const PARTS = '.help-chip, .help-card h2, .help-about, .help-steps li, .help-example, .more-toggle'

type Section = { chips: string[]; current: string[]; title: string; steps: number; example: string; folds: number }

const SECTION = `(() => ({
  chips: [...document.querySelectorAll('.help-chip')].map((a) => a.innerText.trim()),
  current: [...document.querySelectorAll('.help-chip[aria-current="page"]')].map((a) => a.innerText.trim()),
  title: document.querySelector('.help-card h2')?.innerText.trim() ?? '',
  steps: document.querySelectorAll('.help-steps li').length,
  example: document.querySelector('.help-example')?.innerText ?? '',
  folds: document.querySelectorAll('.help-more .more-toggle').length,
}))()`

async function section(device: Device, chip: string, title: string): Promise<void> {
  await device.waitIn('.help-card h2', title)
  const s = await device.eval<Section>(SECTION)
  if (s.chips.join() !== CHIPS.join()) throw new Error(`Чипы «Справки»: ${s.chips.join(', ')}`)
  if (s.current.join() !== chip) throw new Error(`Открыт чип «${s.current.join(', ')}», ждали «${chip}»`)
  if (s.steps < 3 || s.steps > 5) throw new Error(`«${chip}»: шагов ${s.steps}, нужно 3–5`)
  if (!s.example.includes('Пример')) throw new Error(`«${chip}»: нет блока «Пример»`)
  if (s.folds === 0) throw new Error(`«${chip}»: нет подразделов`)
}

export async function help(cdp: Cdp, size: Size) {
  console.log(`Справка, ${size.width} px`)
  const device = await withRooms(cdp, size, 'справка', (now) => [busy(now)])

  // 1. Без раздела — «Комната»
  await device.goto(SITE + '#/help')
  await section(device, 'Комната', 'Комната — своя компания')
  await measure(device, '«Справка»', PARTS, size)
  await device.shot('H1-spravka')

  // 2. Чип «Пари» — раздел «Пари», подраздел раскрывается на месте
  await device.press('Пари')
  await section(device, 'Пари', 'Пари — один на один')
  if (!(await device.eval<string>('location.hash')).endsWith('#/help/offer')) throw new Error('Чип «Пари» не ведёт на #/help/offer')
  await device.waitIn('.help-example', 'Банк 400 ₽')
  await device.press('Встречное')
  await device.waitText('условие и «исход к» остаются прежними')
  await measure(device, '«Справка» — «Пари»', PARTS, size)
  await device.shot('H2-spravka-pari')

  // 3. «Как это работает?» у события, пари и лота — свой раздел
  const how = [
    { hash: '#/room/R1/event/E2', want: '#/help/pool', title: 'Пул — общий банк' },
    { hash: '#/room/R1/lot/L1', want: '#/help/lot', title: 'Лот — торг за вещь' },
    { hash: '#/room/R1/offer/O1', want: '#/help/offer', title: 'Пари — один на один' },
  ]
  for (const h of how) {
    await device.goto(SITE + h.hash)
    await device.waitText('Как это работает?')
    const href = await device.eval<string>(`document.querySelector('.how-link a').getAttribute('href')`)
    if (href !== h.want) throw new Error(`«Как это работает?» на ${h.hash} ведёт на ${href}, ждали ${h.want}`)
  }
  await device.shot('H3-kak-eto-rabotaet-pari')
  await device.press('Как это работает?')
  await section(device, 'Пари', 'Пари — один на один')
}
