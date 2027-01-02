import { api, Device, PASSWORD, SITE, sleep, type Cdp, type ServerModule, type Size } from './common.ts'

// Черновик «Нового спора» (Р-69). Свой запасной сервер; комнаты «Дача» (Аня — ведущая, Боря, Вера) и «Гараж»
// (Аня, Гена) — обе у Ани. Пари набрано — страница обновлена, ушли и вернулись «+ Спором» — всё на месте со
// строкой «Восстановлен черновик»; в «Гараже», в пуле и в «Повторить» его нет; пул, лот и выбор — своими
// черновиками. Сроки прошли, Боря вышел — не подставлено, а названо. «Очистить» — пусто и после перезагрузки.
// Ответ на отправку потерялся: черновик остался, после перезагрузки повтор уходит с тем же номером (сервер
// отдаёт то же пари), а когда комната обновилась — черновик стёрт и ссылка на пари. Отправлено — стёрт. Мусор в
// памяти и недоступная память — форма работает. Сеть — подменённый fetch: net в sessionStorage переживает
// перезагрузку: lose — запрос дошёл, ответ пропал; offline — чтение комнаты не отвечает
const NET = `(() => {
  const real = window.fetch.bind(window)
  window.fetch = async (input, init) => {
    const net = sessionStorage.getItem('net')
    const post = (init?.method ?? 'GET') === 'POST'
    if (net && net.includes('offline') && !post) throw new TypeError('нет сети')
    const res = await real(input, init)
    if (net && net.includes('lose') && post) throw new TypeError('ответ потерялся')
    return res
  }
})()`

export async function drafts(cdp: Cdp, size: Size, startServer: ServerModule['startServer']) {
  console.log(`Черновик «Нового спора», ${size.width} px`)
  const server = await startServer({ file: ':memory:', password: PASSWORD, port: 0 })
  try {
    type Room = { roomId: string; invite: string; key: string; memberId: string }
    const create = (name: string) => api<Room>(server, '/rooms', '', { password: PASSWORD, name, currency: 'RUB', hostName: 'Аня' })
    const join = async (room: Room, name: string) => {
      const j = await api<{ memberId: string; key: string }>(server, `/rooms/${room.roomId}/join`, '', { invite: room.invite, name })
      await api(server, `/rooms/${room.roomId}/admit`, room.key, { request: j.memberId })
      return j
    }
    const dacha = await create('Дача')
    const garage = await create('Гараж')
    const borya = await join(dacha, 'Боря')
    const vera = await join(dacha, 'Вера')
    await join(dacha, 'Дима')
    await join(garage, 'Гена')

    const phone = await Device.open(cdp, size, 'Аня')
    await phone.onNewDocument(NET)
    for (const room of [dacha, garage]) {
      const { token } = await api<{ token: string }>(server, `/rooms/${room.roomId}/device`, room.key, {})
      await phone.goto(`${SITE}#/device/${room.roomId}/${token}?server=${encodeURIComponent(server.url)}`)
      await phone.press('Открыть комнату здесь')
      await phone.waitText('Участники')
    }
    const href = (room: Room) => `${SITE}#/room/${room.roomId}`
    const stored = (room: Room, kind: string) => phone.eval<string | null>(`localStorage.getItem('torgsin.disputeDraft.${room.roomId}.${kind}')`)
    const pick = (name: string, value: string) => phone.eval(`document.querySelector('input[name="${name}"][value="${value}"]').click()`)
    const offersOnServer = async () =>
      ((await (await fetch(`${server.url}/rooms/${dacha.roomId}`, { headers: { Authorization: 'Bearer ' + dacha.key } })).json()) as { offers?: { id: string; condition: string }[] }).offers ?? []
    // Открыть адрес и (reload) обновить страницу: обновлять — когда адрес уже сменился
    const go = async (url: string, reload = false) => {
      await phone.goto(url)
      for (let i = 0; i < 50 && (await phone.eval<string>('location.href')) !== url; i++) await sleep(50)
      if (reload) await phone.reload()
    }
    const net = (mode: string) => phone.eval(`sessionStorage.setItem('net', ${JSON.stringify(mode)})`)

    // Что в форме: вид, тексты и поля по порядку, выбранное кнопками, есть ли строка о черновике. Ждать, пока
    // сойдётся: после перехода и перезагрузки форма рисуется не сразу
    type Form = { kind: string; text: string[]; restored: boolean }
    const expect = async (where: string, want: Form) => {
      const read = `(() => {
        const form = document.querySelector('.event-form')
        return form && JSON.stringify({
          kind: form.querySelector('.dispute-kinds [aria-pressed="true"]')?.innerText.trim(),
          text: [...form.querySelectorAll('textarea, input.input:not([type="datetime-local"])')].filter((e) => e.offsetParent !== null).map((e) => e.value),
          restored: [...form.querySelectorAll('.draft-note')].some((e) => e.innerText.includes('Восстановлен черновик')),
        })
      })()`
      const wanted = JSON.stringify(want)
      const started = Date.now()
      let seen: string | null = null
      while (Date.now() - started < 8000) {
        seen = await phone.eval<string | null>(read).catch(() => null)
        if (seen === wanted) return
        await sleep(100)
      }
      throw new Error(`${where}: в форме ${seen}, ждали ${wanted}`)
    }
    const empty = async (where: string, kind: 'event' | 'offer' | 'lot' | 'choice', room = dacha) => {
      if ((await stored(room, kind)) !== null) throw new Error(`${where}: черновик остался — ${await stored(room, kind)}`)
    }
    const measure = async (where: string) => {
      const m = await phone.eval<{ scroll: number; height: number }>(`(() => ({
        scroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        height: document.querySelector('.draft-note .button').getBoundingClientRect().height,
      }))()`)
      if (m.scroll > 0) throw new Error(`${where} на ${size.width} px: прокрутка вбок ${m.scroll} px`)
      if (m.height < 44) throw new Error(`${where}: кнопка у черновика — ${m.height} px, а нужно не ниже 44`)
    }

    // 1. Пари: набрали — обновили страницу — на месте; ушли «Закрыть» и вернулись «+ Спором» — тоже
    const OFFER = ['Боря подтянется 20 раз', 'видео в общий чат', '300']
    await go(href(dacha))
    await phone.press('+ Спор')
    await expect('Новый спор', { kind: 'Пул', text: ['', ''], restored: false })
    await phone.press('Пари')
    await expect('Новое пари', { kind: 'Пари', text: ['', '', ''], restored: false })
    await phone.fill('Условие', OFFER[0])
    await phone.fill('Как проверяем', OFFER[1])
    await phone.fill('Ваша сумма, ₽', OFFER[2])
    await pick('offer-to', borya.memberId)
    await phone.press('Ещё условия')
    await pick('offer-guarantor', vera.memberId)
    await expect('Набираем', { kind: 'Пари', text: [...OFFER, '1', '1'], restored: false })
    const draft = (await stored(dacha, 'offer')) ?? ''
    for (const secret of ['Вера', dacha.key, dacha.invite, PASSWORD]) if (draft.includes(secret)) throw new Error(`В черновике лишнее: ${draft}`)
    await phone.reload()
    await expect('После перезагрузки', { kind: 'Пари', text: OFFER, restored: true })
    const chosen = await phone.eval<string>(`document.querySelector('input[name="offer-to"]:checked').value`)
    if (chosen !== borya.memberId) throw new Error(`Адресат после перезагрузки: ${chosen}`)
    await phone.waitIn('.more-toggle', 'гарант Вера')
    await measure('Восстановленное пари')
    await phone.shot('D1-chernovik-pari')
    await phone.press('Закрыть')
    await phone.press('+ Спор')
    await expect('Ушли и вернулись', { kind: 'Пари', text: OFFER, restored: true })

    // 2. В другой комнате и в другом виде — пусто; у пула, лота и выбора — свои черновики
    await go(href(garage) + '/new')
    await expect('Другая комната', { kind: 'Пул', text: ['', ''], restored: false })
    await go(href(dacha) + '/event/new')
    await expect('Пул той же комнаты', { kind: 'Пул', text: ['', ''], restored: false })
    await phone.fill('Условие', 'В субботу будет дождь')
    await phone.press('Свои варианты')
    await phone.fill('Вариант 1', 'Ливень')
    await phone.press('Лот')
    await phone.fill('Название', 'Велосипед')
    await phone.fill('Старт, ₽', '1000')
    await phone.press('Выбор')
    await phone.fill('Вопрос', 'Куда едем?')
    await phone.fill('Вариант 2', 'Карелия')
    await go(href(dacha) + '/new', true)
    await expect('Последний вид', { kind: 'Выбор', text: ['Куда едем?', '', 'Карелия'], restored: true })
    await phone.press('Лот')
    await expect('Лот', { kind: 'Лот', text: ['Велосипед', '', '1000', '100'], restored: true })
    await phone.press('Пул')
    await expect('Пул', { kind: 'Пул', text: ['В субботу будет дождь', '', 'Ливень', ''], restored: true })
    await phone.reload()
    await expect('Пул после перезагрузки', { kind: 'Пул', text: ['В субботу будет дождь', '', 'Ливень', ''], restored: true })
    await phone.press('Пари')
    await expect('Пари', { kind: 'Пари', text: OFFER, restored: true })

    // 3. «Очистить» — форма с нуля, и после перезагрузки; черновики других видов на месте
    await phone.press('Пул')
    await phone.press('Очистить')
    await expect('«Очистить»', { kind: 'Пул', text: ['', ''], restored: false })
    await empty('«Очистить»', 'event')
    await go(href(dacha) + '/event/new', true)
    await expect('«Очистить» и перезагрузка', { kind: 'Пул', text: ['', ''], restored: false })
    if ((await stored(dacha, 'offer')) === null) throw new Error('«Очистить» у пула стёр черновик пари')

    // 4. Ответ потерялся: пари на сервере, черновик на месте. Комната не обновляется — повтор после перезагрузки
    // уходит с тем же номером: пари одно. Связь вернулась — черновик стёрт, ссылка на пари
    const send = async () => {
      await phone.press('Предложить пари')
      await phone.waitIn('.modal', 'Предложить пари?')
      await phone.eval(`document.querySelector('.modal .button').click()`)
    }
    await net('lose offline')
    await phone.press('Пари')
    await expect('Перед отправкой', { kind: 'Пари', text: OFFER, restored: true })
    await send()
    await phone.waitIn('.form-ticket .error', 'Нет связи')
    if ((await offersOnServer()).length !== 1) throw new Error('Пари до сервера не дошло')
    await go(href(dacha) + '/offer/new', true)
    await expect('Ответ потерялся, перезагрузка', { kind: 'Пари', text: OFFER, restored: true })
    await send()
    await phone.waitIn('.form-ticket .error', 'Нет связи')
    const once = await offersOnServer()
    if (once.length !== 1) throw new Error(`Повтор после перезагрузки: пари на сервере ${once.length}, а нужно одно`)
    await net('')
    await phone.reload()
    await phone.waitIn('.draft-note', 'Прошлая отправка дошла')
    await expect('Пари уже в комнате', { kind: 'Пари', text: ['', '', ''], restored: false })
    await empty('Пари уже в комнате', 'offer')
    await measure('Прошлая отправка дошла')
    await phone.shot('D2-chernovik-uzhe-v-komnate')
    await phone.press('Открыть спор')
    await phone.waitText(OFFER[0])

    // 5. Отправлено — черновика нет
    await go(href(dacha) + '/offer/new')
    await phone.fill('Условие', 'Вера приедет первой')
    await phone.fill('Как проверяем', 'кто на даче — видит')
    await phone.fill('Ваша сумма, ₽', '200')
    await pick('offer-to', borya.memberId)
    await phone.press('Ещё условия')
    await pick('offer-guarantor', vera.memberId)
    await phone.reload()
    await expect('Второе пари', { kind: 'Пари', text: ['Вера приедет первой', 'кто на даче — видит', '200'], restored: true })
    await send()
    await phone.waitText('Отозвать')
    await empty('Отправлено', 'offer')
    if ((await offersOnServer()).length !== 2) throw new Error('Второе пари не одно')

    // 6. «Повторить»: условия прошлого пари, черновик их не заменяет и не стирается
    await go(href(dacha) + '/offer/new')
    await expect('После отправки', { kind: 'Пари', text: ['', '', ''], restored: false })
    await phone.fill('Условие', 'Шашлык не подгорит')
    await phone.fill('Как проверяем', 'пробуем')
    await phone.fill('Ваша сумма, ₽', '500')
    await pick('offer-to', borya.memberId)
    await phone.press('Ещё условия')
    await pick('offer-guarantor', vera.memberId)
    const before = await stored(dacha, 'offer')
    await go(`${href(dacha)}/offer/new?repeat=${once[0].id}`)
    await phone.waitText('Повтор: условия прежние')
    await expect('«Повторить»', { kind: 'Пари', text: [...OFFER, '1', '1'], restored: false })
    await phone.fill('Ваша сумма, ₽', '777')
    if ((await stored(dacha, 'offer')) !== before) throw new Error('«Повторить» переписал черновик')

    // 7. Сроки прошли, Боря вышел из комнаты: не подставлено, а названо
    await phone.eval(`(() => {
      const key = 'torgsin.disputeDraft.${dacha.roomId}.offer'
      const draft = JSON.parse(localStorage.getItem(key))
      Object.assign(draft.fields, { closes: '2026-10-31T14:00', expected: '2026-11-01T14:00' })
      localStorage.setItem(key, JSON.stringify(draft))
    })()`)
    for (const o of await offersOnServer()) await api(server, `/rooms/${dacha.roomId}/offers/${o.id}/revoke`, dacha.key, {})
    await api(server, `/rooms/${dacha.roomId}/leave`, borya.key, {})
    await go(href(dacha) + '/offer/new')
    await phone.waitIn('.draft-note', 'Сроки из черновика прошли — поставлены новые')
    await phone.waitIn('.draft-note', 'Боря больше не в игре — пари теперь открытое')
    const to = await phone.eval<string>(`document.querySelector('input[name="offer-to"]:checked').value`)
    if (to !== '') throw new Error(`Вышедший Боря остался адресатом: ${to}`)
    await expect('Негодное названо', { kind: 'Пари', text: ['Шашлык не подгорит', 'пробуем', '500', '1', '1'], restored: true })
    await measure('Негодное названо')
    await phone.shot('D3-chernovik-negodnoe')

    // 8. Мусор в памяти — пустая форма
    await phone.eval(`localStorage.setItem('torgsin.disputeDraft.${dacha.roomId}.event', '{мусор')`)
    await go(href(dacha) + '/event/new', true)
    await expect('Мусор', { kind: 'Пул', text: ['', ''], restored: false })

    // 9. Память браузера недоступна — событие заводится, как раньше
    const shut = await Device.open(cdp, size, 'без памяти')
    await shut.onNewDocument(`Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('нет доступа', 'SecurityError') } })`)
    const { token } = await api<{ token: string }>(server, `/rooms/${dacha.roomId}/device`, vera.key, {})
    await shut.goto(`${SITE}#/device/${dacha.roomId}/${token}?server=${encodeURIComponent(server.url)}`)
    await shut.press('Открыть комнату здесь')
    await shut.waitText('Участники')
    await shut.press('+ Спор')
    await shut.fill('Условие', 'Без памяти браузера')
    await shut.fill('Как проверяем', 'увидим')
    await shut.press('Завести событие')
    await shut.waitText('Ставок пока нет')
  } finally {
    await server.close()
  }
}
