// Заявки в «Моих комнатах» (Р-65, #233). Свой запасной сервер, три комнаты; Боря просится по ссылке и
// закрывает приложение (перезагрузка): заявка — строкой в списке, «Комнат пока нет» нет, строка ведёт на
// экран ожидания, список спрашивает сервер один раз, а не опросом. Отклонили — «ведущий отклонил заявку»;
// впустили, пока приложение было закрыто, — комната в списке без ссылки; «Убрать» у отклонённой — строки нет и
// после перезагрузки; у ждущей (Р-67) — вопрос, «Оставить», «Убрать»; ответ сервера об убранной опоздал — ни
// строки, ни комнаты; сервер пропал — ждущая заявка на месте, ошибки нет, убирается так же. Замер (правила вёрстки, п. 11) — с
// названием и именем без пробелов; на телефоне — и на 320 и 360 px
import { api, Device, PASSWORD, SITE, sleep, type Cdp, type ServerModule, type Size } from './common.ts'
import { measure } from './settings.ts'

const PARTS = '.join-item, .join-item .room-item, .join-item .room-name, .join-item .hint, .join-status, .join-item .button'
const LONG_ROOM = 'Преферансвысокоинтеллектуальногосообщества'
const LONG_HOST = 'Константинопольскийалександр'

type Room = { roomId: string; invite: string; key: string }

export async function joins(cdp: Cdp, size: Size, startServer: ServerModule['startServer']) {
  console.log(`Заявки в «Моих комнатах», ${size.width} px`)
  const server = await startServer({ file: ':memory:', password: PASSWORD, port: 0 })
  let closed = false
  try {
    const create = (name: string, hostName: string) => api<Room>(server, '/rooms', '', { password: PASSWORD, name, currency: 'RUB', hostName })
    const dacha = await create('Дача 2026', 'Аня')
    const football = await create('Футбол по средам', 'Олег')
    const long = await create(LONG_ROOM, LONG_HOST)
    const requestOf = async (room: Room) => {
      const res = await fetch(`${server.url}/rooms/${room.roomId}/requests`, { headers: { Authorization: 'Bearer ' + room.key } })
      return ((await res.json()) as { requests: { id: string }[] }).requests[0].id
    }
    const decide = async (room: Room, act: 'admit' | 'reject') => api(server, `/rooms/${room.roomId}/${act}`, room.key, { request: await requestOf(room) })

    const phone = await Device.open(cdp, size, 'Боря')
    const ask = async (room: Room, name: string) => {
      await phone.goto(`${SITE}#/join/${room.roomId}/${room.invite}?server=${encodeURIComponent(server.url)}`)
      await phone.waitText(`Вход в комнату „${name}“`)
      await phone.fill('Ваше имя в комнате', 'Боря')
      await phone.press('Попроситься')
      await phone.waitText('Ждём, пока ведущий впустит')
    }
    // Закрыли приложение и открыли значком: главный экран, страница загружена заново
    const reopen = async () => {
      await phone.goto('about:blank')
      await phone.goto(SITE + '#/')
      await phone.waitText('Вставить ссылку')
    }
    const text = () => phone.eval<string>('document.body.innerText')
    const without = async (what: string, where: string) => {
      if ((await text()).includes(what)) throw new Error(`${where}: на экране «${what}»`)
    }

    // 1. Заявка ждёт
    await ask(dacha, 'Дача 2026')
    await reopen()
    await phone.waitIn('.join-item', 'ждём, пока ведущий впустит')
    await phone.waitIn('.join-item', 'Дача 2026')
    await phone.waitIn('.join-item', 'ведущий — Аня')
    await without('Комнат пока нет', 'Заявка ждёт')
    if ((await phone.eval<number>(`document.querySelectorAll('.nav-rooms > li').length`)) !== 0) throw new Error('Заявка попала в комнаты меню')
    await sleep(6000) // опрос экрана ожидания — раз в 5 с: список спрашивает один раз
    const asked = await phone.eval<number>(`performance.getEntriesByType('resource').filter((e) => e.name.endsWith('/rooms/${dacha.roomId}')).length`)
    if (asked !== 1) throw new Error(`Список спросил о заявке раз: ${asked}, а нужно один`)
    await measure(phone, 'Заявка ждёт', PARTS, size)
    await phone.shot('J1-zayavka-zhdyot')

    // Строка — тот же экран ожидания
    await phone.press('Дача 2026')
    await phone.waitText('Ждём, пока ведущий впустит')
    await phone.waitText('Вы попросились как Боря')

    // 2. Отклонили, пока приложение было закрыто
    await phone.goto('about:blank')
    await decide(dacha, 'reject')
    await reopen()
    await phone.waitIn('.join-item', 'ведущий отклонил заявку')
    await without('Комнат пока нет', 'Заявка отклонена')
    await measure(phone, 'Заявка отклонена', PARTS, size)
    await phone.shot('J2-zayavka-otklonena')
    await phone.press('Дача 2026')
    await phone.waitText('Попроситься снова')

    // 3. Впустили, пока приложение было закрыто: комната — в списке без ссылки, рядом с заявками
    await ask(long, LONG_ROOM)
    await ask(football, 'Футбол по средам')
    await phone.goto('about:blank')
    await decide(football, 'admit')
    await reopen()
    await phone.waitCount('.room-list a[href^="#/room/"]', 1)
    await phone.waitIn('.room-list a[href^="#/room/"]', 'Футбол по средам')
    await phone.waitCount('.join-item', 2)
    await measure(phone, 'Заявки рядом с комнатой', PARTS, size)
    await phone.shot('J3-zayavki-i-komnata')

    // 4. «Убрать» у отклонённой — без вопроса, запись ушла с телефона
    const inRow = async (name: string, button: string) => {
      const done = await phone.eval<boolean>(`(() => {
        const row = [...document.querySelectorAll('.join-item')].find((r) => r.querySelector('.room-name').innerText.trim() === ${JSON.stringify(name)})
        const b = [...(row?.querySelectorAll('button') ?? [])].find((x) => x.innerText.trim() === ${JSON.stringify(button)})
        b?.click()
        return !!b
      })()`)
      if (!done) throw new Error(`У заявки «${name}» нет кнопки «${button}»`)
    }
    await inRow('Дача 2026', 'Убрать')
    await phone.waitCount('.join-item', 1)
    await reopen()
    await phone.waitCount('.join-item', 1)
    await without('Дача 2026', 'Заявку убрали')

    // 5. «Убрать» у ждущей (Р-67) — сначала вопрос; «Оставить» — строка на месте
    await inRow(LONG_ROOM, 'Убрать')
    await phone.waitIn('.join-item .confirm', 'Если ведущий потом впустит, комнату она уже не откроет — проситься придётся заново')
    await measure(phone, 'Вопрос «Убрать»', PARTS + ', .join-item .confirm, .join-item .confirm p', size)
    await phone.shot('J4-ubrat-zhdushchuyu')
    await inRow(LONG_ROOM, 'Оставить')
    await phone.waitCount('.join-item .confirm', 0)
    await phone.waitCount('.join-item', 1)

    // 6. Убрали, пока ответ сервера «впустили» в пути (4 с): ни опрос экрана ожидания, ни проверка списка не
    // возвращают строку и не заводят комнату
    const late = await create('Рыбалка на Вуоксе', 'Гена')
    await ask(late, 'Рыбалка на Вуоксе')
    await phone.goto('about:blank')
    await decide(late, 'admit')
    await phone.onNewDocument(`(() => {
      const real = window.fetch
      window.fetch = async (...args) => {
        const res = await real(...args)
        if (String(args[0]?.url ?? args[0]).includes(${JSON.stringify(late.roomId)})) await new Promise((r) => setTimeout(r, 4000))
        return res
      }
    })()`)
    await reopen()
    await phone.waitCount('.join-item', 2)
    await phone.press('Рыбалка на Вуоксе')
    await phone.waitText('Вы попросились как Боря')
    await phone.eval(`location.hash = '#/'`)
    await phone.waitCount('.join-item', 2)
    await inRow('Рыбалка на Вуоксе', 'Убрать')
    await phone.waitCount('.join-item .confirm', 1)
    await inRow('Рыбалка на Вуоксе', 'Убрать')
    await phone.waitCount('.join-item', 1)
    await sleep(5000)
    await without('Рыбалка на Вуоксе', 'Поздний ответ об убранной заявке')
    if ((await phone.eval<string>('location.hash')) !== '#/') throw new Error('Поздний ответ об убранной заявке увёл с «Моих комнат»')
    await reopen()
    await phone.waitCount('.join-item', 1)
    await phone.waitCount('.room-list a[href^="#/room/"]', 1)
    await without('Рыбалка на Вуоксе', 'Убранная заявка после перезагрузки')

    // 7. Нет связи — ждущая заявка на месте, ошибки на экране нет; убрать её можно и так — строки нет и после
    // перезагрузки
    await server.close()
    closed = true
    await reopen()
    await phone.waitIn('.join-item', 'ждём, пока ведущий впустит')
    await sleep(500)
    await phone.waitCount('.join-item', 1)
    await without('Нет связи', 'Нет связи с сервером')
    await inRow(LONG_ROOM, 'Убрать')
    await phone.waitCount('.join-item .confirm', 1)
    await inRow(LONG_ROOM, 'Убрать')
    await phone.waitCount('.join-item', 0)
    await reopen()
    await phone.waitIn('.room-list', 'Футбол по средам')
    await phone.waitCount('.join-item', 0)
    await without(LONG_ROOM, 'Ждущую заявку убрали')
  } finally {
    if (!closed) await server.close()
  }
}
