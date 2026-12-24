import { api, chatCall, confirmTwice, Device, FEED, fits, oneChatCall, PASSWORD, SITE, ticketInView, type Cdp, type ServerModule, type Size } from './common.ts'

// «Лот» (#120, Р-38; устройством пула — #171). Свой запасной сервер с подставными часами: конец торга — сдвигом
// часов. Комната «Чердак»: Аня — ведущая, Боря, Вера, Гена, Дима; на устройства Бори, Веры и Гены — ссылкой
// для другого устройства. Лот 1 «Велосипед» — из формы у Бори: старт 1 000 ₽, шаг подставлен (100 ₽); Вера
// даёт старт из билета, Гена (через сервер) — 1 300 ₽, Вера «Перебить: 1 400 ₽», Гена — 1 500 ₽, Веру
// перебили; ставки — с фильтром и порядком. Лот 2 «Палатка» — через сервер, Гена — 2 000 ₽. Лот 3
// «Лыжи» у Веры — без ставок. Конец торга — сдвигом часов: Боря «Передал» лот 1, Гена «Получил» — долг в
// «Расчёте»; лот 2 Боря «Передал» (через сервер), Гена «Не получил» — суд, Вера голосует; лот 3 — «не
// продан» в «Истории». «Повторить» (Р-58, #215) полученный лот 1 — у Бори (продавец), у Гены и Веры его нет: форма
// заполнена, выставлен новый лот
export async function lots(cdp: Cdp, size: Size, startServer: ServerModule['startServer']) {
  console.log(`Лоты, ${size.width} px`)
  const MINUTE = 60 * 1000
  let shift = 0
  const server = await startServer({ file: ':memory:', password: PASSWORD, port: 0, now: () => Date.now() + shift })
  try {
    const room = await api<{ roomId: string; invite: string; key: string; memberId: string }>(server, '/rooms', '', {
      password: PASSWORD,
      name: 'Чердак',
      currency: 'RUB',
      hostName: 'Аня',
    })
    const rooms = `/rooms/${room.roomId}`
    const join = async (name: string) => {
      const j = await api<{ memberId: string; key: string }>(server, `${rooms}/join`, '', { invite: room.invite, name })
      await api(server, `${rooms}/admit`, room.key, { request: j.memberId })
      return j
    }
    const borya = await join('Боря')
    const vera = await join('Вера')
    const gena = await join('Гена')
    await join('Дима')
    const open = async (name: string, key: string) => {
      const { token } = await api<{ token: string }>(server, `${rooms}/device`, key, {})
      const device = await Device.open(cdp, size, name, { clipboard: true })
      await device.goto(`${SITE}#/device/${room.roomId}/${token}?server=${encodeURIComponent(server.url)}`)
      await device.waitText('Открыть комнату здесь')
      await device.press('Открыть комнату здесь')
      await device.waitText('Участники')
      return device
    }
    const boryaPhone = await open('Боря', borya.key)
    const veraPhone = await open('Вера', vera.key)
    const genaPhone = await open('Гена', gena.key)
    const roomHref = `${SITE}#/room/${room.roomId}`
    const lotHref = (id: string) => `${SITE}#/room/${room.roomId}/lot/${id}`
    const LIST = FEED
    const FACTS = 'ul[aria-label="Условия лота"]'
    const BIDS = 'section[aria-label="Ставки"]'
    const BID_FORM = 'form[aria-label="Ваша ставка"]'
    const COURT = 'section[aria-label="Суд по лоту"]'
    const BEST = '.lot-best'
    const ROWS = `${BIDS} .feed-row`
    const MODAL = '.modal'
    // Суммы строк вкладки «Ставки» сверху вниз
    const amounts = (device: Device) => device.eval<string[]>(`[...document.querySelectorAll(${JSON.stringify(ROWS)})].map((r) => r.children[1].innerText.replace(/\\u00a0/g, ' '))`)
    // Кнопка билета — по месту, не по тексту: «Перебить: …» есть и на карточке ленты слева (от 1280 px)
    const submitTicket = (device: Device) => device.eval(`document.querySelector('form.ticket .ticket-go').click()`)
    const expectRows = (what: string, got: string[], want: string[]) => {
      if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`Лот: ${what} — ${JSON.stringify(got)}, а ждали ${JSON.stringify(want)}`)
    }
    const visible = (device: Device) =>
      device.eval<string[]>(`[...document.querySelectorAll('button, a.button')].filter((b) => b.offsetParent !== null && !b.disabled).map((b) => b.innerText.trim())`)
    const noScroll = async (device: Device, where: string) => {
      const scroll = await device.eval<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')
      if (scroll > 0) throw new Error(`${where} на ${size.width} px: прокрутка вбок ${scroll} px`)
    }
    const fieldValue = (device: Device, label: string) =>
      device.eval<string>(
        `[...document.querySelectorAll('label')].find((l) => l.querySelector('span')?.textContent.trim() === ${JSON.stringify(label)})?.querySelector('input')?.value ?? ''`,
      )
    const serverLots = async () =>
      ((await (await fetch(server.url + rooms, { headers: { Authorization: 'Bearer ' + room.key } })).json()) as { lots?: { id: string; title: string; status: string; at: number; closesAt: number }[] }).lots ?? []
    // Поле datetime-local — местное время, до минуты (часы сценария и Chrome — одни)
    const localInput = (ms: number) => {
      const d = new Date(ms)
      const p = (n: number) => String(n).padStart(2, '0')
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
    }

    // Пусто: лента комнаты без споров (#169)
    await boryaPhone.goto(roomHref)
    await boryaPhone.waitIn(LIST, 'Споров пока нет')

    // Лот 1 — из формы: шаг подставлен, «торг закончится не позже …»
    await boryaPhone.press('+ Спор')
    await boryaPhone.press('Лот') // «Новый спор» — вид переключателем (#172)
    await boryaPhone.waitText('Название')
    await boryaPhone.fill('Название', 'Велосипед «Кама»')
    await boryaPhone.fill('Описание', 'Синий, 2015 год, звонок в подарок. Забрать на даче')
    await boryaPhone.fill('Старт, ₽', '1000')
    await boryaPhone.waitText('Подставлено 10 % старта')
    const step = await fieldValue(boryaPhone, 'Шаг, ₽')
    if (step !== '100') throw new Error(`Шаг лота не подставлен: «${step}»`)
    await boryaPhone.fill('Конец торга', localInput(Math.ceil((Date.now() + 20 * MINUTE) / MINUTE) * MINUTE))
    await boryaPhone.waitText('Торг закончится не позже')
    await boryaPhone.waitIn('.offer-summary', 'Старт — 1 000 ₽, шаг — 100 ₽')
    await noScroll(boryaPhone, '«Новый лот»')
    await boryaPhone.shot('160-lot-novyi')
    await boryaPhone.press('Выставить')
    await boryaPhone.waitIn(MODAL, 'Выставить лот?')
    await boryaPhone.waitIn(MODAL, 'Снять лот можно, пока ставок нет')
    await boryaPhone.shot('160a-lot-podtverzhdenie')
    await confirmTwice(boryaPhone, 'Ставок пока нет')
    const created = await serverLots()
    if (created.length !== 1) throw new Error('Лот на сервере: ' + JSON.stringify(created))
    const bike = created[0].id
    // Лот устройством пула (#171): старт крупно, строка основания, вкладки; условия — на «Условиях»
    await boryaPhone.waitIn(BEST, 'старт · ставок нет')
    await boryaPhone.waitIn('.event-basis', 'Старт 1 000 ₽ · шаг 100 ₽ · ставок нет · следующая — от 1 000 ₽')
    await boryaPhone.waitIn(BIDS, 'Ставок пока нет.')
    await boryaPhone.press('Условия')
    await boryaPhone.waitIn(FACTS, 'старт — 1 000 ₽, шаг — 100 ₽')
    await boryaPhone.waitIn('section[aria-label="Условия"]', 'Синий, 2015 год')
    if (!(await visible(boryaPhone)).includes('Снять лот')) throw new Error('Продавцу без ставок нет «Снять лот»')
    if (await boryaPhone.eval<boolean>(`!!document.querySelector(${JSON.stringify(BID_FORM)})`)) throw new Error('Продавцу есть поле ставки')
    await noScroll(boryaPhone, 'Лот: «Условия»')
    await boryaPhone.shot('160b-lot-usloviya')

    // Вера даёт старт из билета: подставлен старт, кнопка — «Сделать ставку: 1 000 ₽», окно с основанием
    await veraPhone.goto(lotHref(bike))
    await veraPhone.waitIn(BID_FORM, 'Не меньше старта — 1 000 ₽')
    await veraPhone.waitIn(BID_FORM, 'Сделать ставку: 1 000 ₽')
    const suggested = await fieldValue(veraPhone, 'Ваша ставка, ₽')
    if (suggested !== '1000') throw new Error(`Ставка не подставлена: «${suggested}»`)
    await ticketInView(veraPhone, 'Лот: билет ставки')
    await submitTicket(veraPhone)
    await veraPhone.waitIn(MODAL, 'Вы ставите 1 000 ₽ за „Велосипед «Кама»“ — продавец Боря.')
    await confirmTwice(veraPhone, 'лучшая · Вера (вы)')
    await veraPhone.waitIn(BEST, '1 000 ₽')

    // Гена — 1 300 ₽ через сервер; Вера перебивает из билета: «Перебить: 1 400 ₽» (лучшая + шаг)
    await api(server, `${rooms}/lots/${bike}/bid`, gena.key, { amount: 130000 })
    await veraPhone.waitIn(BID_FORM, 'Перебить: 1 400 ₽')
    await veraPhone.waitIn('.event-main', 'Вас перебили: лучшая ставка — Гена, 1 300 ₽')
    await submitTicket(veraPhone)
    await veraPhone.waitIn(MODAL, 'Вы ставите 1 400 ₽ за „Велосипед «Кама»“ — продавец Боря, лучшая сейчас — 1 300 ₽.')
    await confirmTwice(veraPhone, 'лучшая · Вера (вы)')
    await veraPhone.waitIn(BEST, '1 400 ₽')
    await veraPhone.waitIn(BID_FORM, 'Поднять ставку: 1 500 ₽')

    // Гена — 1 500 ₽ через сервер: Веру перебили, в билете — лучшая + шаг
    await api(server, `${rooms}/lots/${bike}/bid`, gena.key, { amount: 150000 })
    await veraPhone.waitIn('.event-main', 'Вас перебили: лучшая ставка — Гена, 1 500 ₽')
    await veraPhone.waitIn(BID_FORM, 'Не меньше 1 600 ₽: лучшая 1 500 ₽ + шаг 100 ₽')
    await veraPhone.waitIn(BID_FORM, 'Перебить: 1 600 ₽')
    await veraPhone.waitIn(BEST, 'лучшая · Гена')
    await veraPhone.waitCount(ROWS, 4)
    await noScroll(veraPhone, 'Торг лота')
    await veraPhone.shot('161-lot-torg')

    // Ставки — фильтром и порядком пула: новые сверху; «Мои» — только Верины; «Больше» — крупные сверху
    expectRows('ставки лота, новые сверху', await amounts(veraPhone), ['1 500 ₽', '1 400 ₽', '1 300 ₽', '1 000 ₽'])
    await veraPhone.press('Мои 2')
    expectRows('мои ставки лота', await amounts(veraPhone), ['1 400 ₽', '1 000 ₽'])
    await veraPhone.press('Все 4')
    await veraPhone.press('Старые')
    expectRows('ставки лота, старые сверху', await amounts(veraPhone), ['1 000 ₽', '1 300 ₽', '1 400 ₽', '1 500 ₽'])
    await veraPhone.press('Больше')
    expectRows('ставки лота, больше сверху', await amounts(veraPhone), ['1 500 ₽', '1 400 ₽', '1 300 ₽', '1 000 ₽'])
    await veraPhone.press('Мои 2')
    await noScroll(veraPhone, 'Ставки лота с фильтром')
    await veraPhone.shot('161a-lot-stavki-filtr')

    // Лоты 2 и 3 — через сервер; конец — через 11 минут
    const closesAt = Date.now() + shift + 11 * MINUTE
    const { lot: tent } = await api<{ lot: { id: string } }>(server, `${rooms}/lots`, borya.key, { title: 'Палатка на двоих', start: 150000, closesAt })
    await api(server, `${rooms}/lots/${tent.id}/bid`, gena.key, { amount: 200000 })
    const { lot: skis } = await api<{ lot: { id: string } }>(server, `${rooms}/lots`, vera.key, { title: 'Лыжи с палками', start: 300000, closesAt })

    // Комната: идущие лоты, «вас перебили» у Веры
    await veraPhone.goto(roomHref)
    await veraPhone.waitIn(LIST, 'Лот · торг до')
    await veraPhone.waitIn(LIST, '— вас перебили')
    await veraPhone.waitIn(LIST, 'Лыжи с палками')
    await noScroll(veraPhone, 'Комната с лотами')
    await veraPhone.shot('162-komnata-loty')

    // Конец торга у всех трёх
    shift += 25 * MINUTE

    // Боря — продавец лота 1 после торга: «Передал» / «Не смогу передать»
    await boryaPhone.goto(lotHref(bike))
    await boryaPhone.waitIn('.event-main', 'торг закончен — ждёт передачи: Гена, 1 500 ₽')
    await boryaPhone.waitIn(BEST, 'выиграла · Гена')
    // Исход: победитель, подсказка стороне и отметки (#171). Экран у Бори открыт с «Условий» — выбор вкладки
    // держится, пока экран открыт; открытому заново после торга сразу — «Исход» (ниже, у Гены)
    await boryaPhone.press('Исход')
    await boryaPhone.waitIn('section[aria-label="Исход лота"]', 'Победитель — Гена, 1 500 ₽')
    await boryaPhone.waitText('Торг закончен: передайте лот победителю — Гена — и отметьте «Передал».')
    const sellerActs = await visible(boryaPhone)
    if (!sellerActs.includes('Передал') || !sellerActs.includes('Не смогу передать')) throw new Error('Продавцу после торга нет отметок: ' + sellerActs.join(', '))
    if (sellerActs.includes('Снять лот')) throw new Error('После торга со ставками есть «Снять лот»')
    if (sellerActs.includes('Повторить')) throw new Error('«Повторить» у лота, который ждёт передачи')
    await noScroll(boryaPhone, 'Лот у продавца после торга')
    await boryaPhone.shot('163-lot-prodavec')
    await boryaPhone.press('Передал')
    await boryaPhone.waitIn(MODAL, 'Вы передали лот?')
    await confirmTwice(boryaPhone, 'Ждём «Получил» от Гена')

    // Гена — победитель лота 1: срок молчания, «Получил» / «Не получил»
    await genaPhone.goto(lotHref(bike))
    await genaPhone.waitText('считается получено')
    const winnerActs = await visible(genaPhone)
    if (!winnerActs.includes('Получил') || !winnerActs.includes('Не получил')) throw new Error('Победителю нет отметок: ' + winnerActs.join(', '))
    await noScroll(genaPhone, 'Лот у победителя')
    await genaPhone.shot('164-lot-pobeditel')
    await genaPhone.press('Получил')
    await genaPhone.waitIn(MODAL, 'Лот получен: вы должны продавцу — Боря — 1 500 ₽')
    await confirmTwice(genaPhone, 'получен — долг Гена → Боря')
    await genaPhone.waitIn('.event-main', 'получен — долг Гена → Боря: 1 500 ₽')
    await noScroll(genaPhone, 'Лот получен')
    await genaPhone.shot('164a-lot-poluchen')

    // «Повторить» (Р-58, #215) — только продавцу: у покупателя (Гена) и у третьей (Вера) кнопки нет
    if ((await visible(genaPhone)).includes('Повторить')) throw new Error('«Повторить» лот — у покупателя')
    await veraPhone.goto(lotHref(bike))
    await veraPhone.waitIn('.event-main', 'получен — долг Гена → Боря: 1 500 ₽')
    if ((await visible(veraPhone)).includes('Повторить')) throw new Error('«Повторить» чужой лот — у Веры')
    // По адресу чужой лот — тоже нет: форма пустая, без подсказки
    const NOTE = 'Повтор: условия прежние, сроки сдвинуты. Проверьте условие — даты в тексте сами не меняются.'
    const hasNote = (device: Device) => device.eval<boolean>(`document.body.innerText.includes(${JSON.stringify(NOTE)})`)
    for (const id of [bike, 'net-takogo']) {
      await veraPhone.goto(`${SITE}#/room/${room.roomId}/lot/new?repeat=${id}`)
      await veraPhone.waitText('Лот — торг: кто даст больше к концу')
      if ((await fieldValue(veraPhone, 'Название')) !== '' || (await hasNote(veraPhone))) throw new Error('Повтор чужого лота или лота, которого нет: форма не пустая')
    }
    // Замер на ширинах от 320 px: без прокрутки вбок, надписи и кнопки влезают
    const widths = size.width < 600 ? [320, 360] : [768, 1024, 1920]
    const measure = async (where: string) => {
      for (const width of widths) {
        await boryaPhone.resize({ name: String(width), width, height: 800 })
        const scroll = await boryaPhone.eval<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')
        if (scroll > 0) throw new Error(`${where} на ${width} px: прокрутка вбок ${scroll} px`)
        const bad = await boryaPhone.eval<string[]>(fits('.lot .button, .event-form .button, .event-form > .hint, .event-form .field > span', '.event-form .row'))
        if (bad.length > 0) throw new Error(`${where} на ${width} px: ${bad.join('; ')}`)
      }
      await boryaPhone.resize(size)
    }
    // Продавец (Боря): кнопка не ниже 44 px; форма — прежние название, описание, старт и шаг, торг той же длины
    await boryaPhone.goto(lotHref(bike))
    await boryaPhone.waitText('Повторить')
    const height = await boryaPhone.eval<number>(
      `[...document.querySelectorAll('a.button')].find((b) => b.offsetParent !== null && b.innerText.trim() === 'Повторить')?.getBoundingClientRect().height ?? 0`,
    )
    if (height < 44) throw new Error(`«Повторить» лот на ${size.width} px: ${height} px, а нужно не ниже 44`)
    await noScroll(boryaPhone, 'Лот с «Повторить»')
    await boryaPhone.shot('164b-lot-povtorit-knopka')
    await measure('Лот с «Повторить»')
    await boryaPhone.press('Повторить')
    await boryaPhone.waitText(NOTE)
    const form = [await fieldValue(boryaPhone, 'Название'), await fieldValue(boryaPhone, 'Старт, ₽'), await fieldValue(boryaPhone, 'Шаг, ₽'), await boryaPhone.value('.lot-form textarea')]
    expectRows('форма «Повторить»', form, ['Велосипед «Кама»', '1000', '100', 'Синий, 2015 год, звонок в подарок. Забрать на даче'])
    const old = (await serverLots()).find((l) => l.id === bike)
    const span = new Date(await fieldValue(boryaPhone, 'Конец торга')).getTime() - (Date.now() + shift)
    if (!old || Math.abs(span - (old.closesAt - old.at)) > 2 * MINUTE) throw new Error(`«Повторить» лот: торг ${span / MINUTE} мин, а был ${old && (old.closesAt - old.at) / MINUTE}`)
    await noScroll(boryaPhone, 'Форма «Повторить» лота')
    await boryaPhone.shot('164c-lot-povtorit-forma')
    await measure('Форма «Повторить» лота')
    // Выставить — новый лот: торг идёт, ставок нет, «Повторить» у него нет
    await boryaPhone.press('Выставить')
    await boryaPhone.waitIn(MODAL, 'Выставить лот?')
    await confirmTwice(boryaPhone, 'Ставок пока нет')
    await boryaPhone.waitIn(BEST, 'старт · ставок нет')
    if ((await visible(boryaPhone)).includes('Повторить')) throw new Error('«Повторить» у только что выставленного лота')
    const bikes = (await serverLots()).filter((l) => l.title === 'Велосипед «Кама»')
    if (bikes.length !== 2) throw new Error('Повторённый лот на сервере: ' + JSON.stringify(bikes))

    // Лот 2: Боря «Передал» через сервер, Гена «Не получил» — суд
    await api(server, `${rooms}/lots/${tent.id}/handed`, borya.key, {})
    await genaPhone.goto(lotHref(tent.id))
    await genaPhone.press('Не получил')
    await genaPhone.waitIn(MODAL, 'Вы не получили лот?')
    await confirmTwice(genaPhone, 'ждёт суда — победитель отметил «Не получил»')

    // Вера — в суде по лоту: голос «передано» / «не передано»
    await veraPhone.goto(lotHref(tent.id))
    await veraPhone.waitIn(COURT, 'Победитель отметил «Не получил» — решает суд')
    await veraPhone.waitIn(COURT, 'Вы в суде')
    const votes = await visible(veraPhone)
    if (!votes.includes('Передано') || !votes.includes('Не передано')) throw new Error('В суде по лоту нет голосов: ' + votes.join(', '))
    if (votes.some((v) => v.startsWith('Оставить') || v.startsWith('Отменить') || v === 'Подать апелляцию')) throw new Error('У лота голоса чужого спора: ' + votes.join(', '))
    await noScroll(veraPhone, 'Суд по лоту')
    await veraPhone.shot('165-lot-sud')
    // «Позвать в чат» (Р-64) — одна на каждой вкладке, зовёт судей
    await oneChatCall(veraPhone, 'Лот в суде', ['Ставки', 'Условия', 'Исход'])
    await chatCall(veraPhone, `Нужен суд по лоту „Палатка на двоих“ — вы в составе: ${lotHref(tent.id)}`)
    await veraPhone.press('Передано')
    await veraPhone.waitIn(MODAL, 'лот получен, победитель должен продавцу свою ставку')
    await confirmTwice(veraPhone, 'голос: передано')
    await veraPhone.goto(roomHref)
    await veraPhone.waitIn(LIST, 'Лот · ждёт суда')
    await veraPhone.waitIn(LIST, 'Палатка на двоих')
    await noScroll(veraPhone, 'Комната: лот ждёт суда')
    await veraPhone.shot('165a-komnata-lot-v-sude')

    // «Расчёт»: долг по лоту с основанием — под свёрнутым «Откуда цифры» (#174)
    await genaPhone.goto(`${SITE}#/room/${room.roomId}/settle`)
    await genaPhone.press('Откуда цифры')
    await genaPhone.waitIn('section[aria-label="Долги по лотам"]', 'Гена (вы) → Боря: 1 500 ₽ — лот „Велосипед «Кама»“')
    await genaPhone.waitText('по 1 лоту')
    await noScroll(genaPhone, '«Расчёт» с лотом')
    await genaPhone.shot('166-lot-raschet')

    // «История»: проданный и не проданный
    await boryaPhone.goto(`${SITE}#/room/${room.roomId}/history`)
    await boryaPhone.waitIn('section[aria-label="Прошедшее"]', 'Лот · исход: продан — Гена, 1 500 ₽')
    await boryaPhone.waitIn('section[aria-label="Прошедшее"]', 'Лот · исход: не продан — ставок не было')
    await noScroll(boryaPhone, '«История» с лотами')
    await boryaPhone.shot('167-lot-istoriya')
    const final = await serverLots()
    const statusOf = (id: string) => final.find((l) => l.id === id)?.status
    if (statusOf(bike) !== 'received' || statusOf(tent.id) !== 'court' || statusOf(skis.id) !== 'unsold') {
      throw new Error('Лоты на сервере: ' + JSON.stringify(final))
    }
  } finally {
    await server.close()
  }
}
