import { Device, SITE, type Cdp, type Size } from './common.ts'
import { measure } from './settings.ts'

// Экран упал (#49): на устройстве — испорченная запись комнаты (участники не списком), «Мои
// комнаты» бросают ошибку при отрисовке — вместо белой страницы «Что-то пошло не так»,
// «Обновить» и «Сообщить» (форма отзыва с текстом ошибки, #203); меню на месте, «Настройки» открываются
export async function crash(cdp: Cdp, size: Size) {
  console.log(`Экран ошибки, ${size.width} px`)
  const device = await Device.open(cdp, size, 'сломанная копия')
  await device.goto(SITE + '#/')
  await device.waitText('Комнат пока нет')
  await device.eval(`new Promise((resolve, reject) => {
    const open = indexedDB.open('torgsin')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const tx = open.result.transaction('rooms', 'readwrite')
      tx.objectStore('rooms').put({ id: 'X', server: 'http://localhost:9', memberId: 'M', key: 'k', invite: null, name: 'Сломанная', currency: 'RUB', hostId: 'M', createdAt: 1, members: null, savedAt: 1, syncedAt: null })
      tx.oncomplete = () => {
        open.result.close()
        resolve(true)
      }
      tx.onerror = () => reject(tx.error)
    }
  })`)
  await device.reload()
  await device.waitText('Что-то пошло не так')
  const seen = await device.eval<{ button: boolean; report: boolean; nav: boolean }>(`({
    button: [...document.querySelectorAll('button')].some((b) => b.offsetParent !== null && b.innerText.trim() === 'Обновить'),
    report: [...document.querySelectorAll('button')].some((b) => b.offsetParent !== null && b.innerText.trim() === 'Сообщить'),
    nav: document.querySelector('.nav') !== null,
  })`)
  if (!seen.button || !seen.report || !seen.nav) throw new Error('Экран ошибки: ' + JSON.stringify(seen))
  const scroll = await device.eval<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')
  if (scroll > 0) throw new Error(`Экран ошибки на ${size.width} px: прокрутка вбок ${scroll} px`)
  await device.shot('42-oshibka-ekrana')
  // «Сообщить» (#203) — форма отзыва под карточкой, на месте: вид «Ошибка», в «Что приложится» — текст
  // ошибки и адрес упавшего экрана; адрес не меняется (перехват не сбрасывается)
  await device.press('Сообщить')
  await device.press('Что приложится')
  await device.waitIn('.feedback-meta', 'Ошибка')
  const form = await device.eval<{ pressed: string; error: string; screen: string; hash: string; crash: boolean }>(`(() => {
    const meta = Object.fromEntries([...document.querySelectorAll('.feedback-meta-row')].map((r) => [r.querySelector('dt').innerText.trim(), r.querySelector('dd').innerText.trim()]))
    return {
      pressed: [...document.querySelectorAll('.feedback-kinds .seg-button[aria-pressed="true"]')].map((b) => b.innerText.trim()).join(),
      error: meta['Ошибка'] ?? '',
      screen: meta['Экран'] ?? '',
      hash: location.hash,
      crash: document.body.innerText.includes('Что-то пошло не так'),
    }
  })()`)
  if (form.pressed !== 'Ошибка' || !/Error/.test(form.error) || form.screen !== '#/' || form.hash !== '#/' || !form.crash) {
    throw new Error('«Сообщить» на экране ошибки: ' + JSON.stringify(form))
  }
  await measure(device, 'Экран ошибки, «Сообщить»', '.crash .button, .seg-button, .more-toggle, .field > span, .feedback-note, .feedback-meta dd', size)
  await device.shot('43-oshibka-soobshchit')
  // Черновик у формы сбоя свой (#219): обновили страницу — текст на месте; в форме из «Настроек» его нет
  const text = 'Открыл главную — и вот это'
  await device.fill('Что случилось или чего хочется', text)
  await device.reload()
  await device.press('Сообщить')
  await device.waitText('Текст сохранён с прошлого раза')
  if ((await device.value('.feedback textarea')) !== text) throw new Error('Черновик на экране ошибки не вернулся')
  // Другой раздел — открывается: перехват не держит ошибку после смены адреса
  await device.goto(SITE + '#/settings')
  await device.waitText('Это устройство')
  if (await device.eval<boolean>(`document.body.innerText.includes('Что-то пошло не так')`)) throw new Error('После смены раздела осталась ошибка')
  await device.press('Сообщить об ошибке или идее')
  await device.waitText('Что приложится')
  if ((await device.value('.feedback textarea')) !== '') throw new Error('Черновик экрана ошибки пришёл в форму из «Настроек»')
}
