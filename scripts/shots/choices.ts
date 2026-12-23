import { api, confirmTwice, Device, FEED, fits, PASSWORD, pickSide, SITE, ticketInView, type Cdp, type ServerModule, type Size } from './common.ts'

// «Выбор» (#123, Р-39; устройством пула — #171). Свой запасной сервер с подставными часами: фазы — сдвигом
// часов. Комната «Дача»: Аня — ведущая, Боря, Вера, Гена (выдуманные); на устройства Ани, Веры и Гены —
// ссылкой для другого устройства. Выбор 1 «Куда едем на майские?» — из формы у Ани: варианты Ладога и
// Карелия, получатель — ведущая (по умолчанию); Вера в фазе вариантов добавляет Выборг. Фаза вкладов —
// сдвигом часов: Боря 400 ₽ в Карелию (через сервер) — лидер Карелия; Вера 500 ₽ в Ладогу (из билета) —
// лидер сменился; Гена 300 ₽ в Ладогу (через сервер); вклады — с фильтром и порядком. Конец — победила Ладога:
// Вера и Гена должны Ане, Боря не платит. Выбор 2 «Что заказываем?» — через сервер у Бори: Вера и Гена
// вкладывают поровну — ничья, продления, жребий сервера. «Расчёт» — долги по выбору, «История» — итоги.
// «Повторить» (Р-58, #215) — у Веры, не автора: выбор 3 «Что берём на шашлыки?» — 10 вариантов, два добавили Вера и
// Гена, получатель — Боря, «касса», не состоялся; форма заполнена, начат новый выбор
export async function choices(cdp: Cdp, size: Size, startServer: ServerModule['startServer']) {
  console.log(`Выбор, ${size.width} px`)
  const MINUTE = 60 * 1000
  let shift = 0
  const server = await startServer({ file: ':memory:', password: PASSWORD, port: 0, now: () => Date.now() + shift })
  try {
    const room = await api<{ roomId: string; invite: string; key: string; memberId: string }>(server, '/rooms', '', {
      password: PASSWORD,
      name: 'Дача',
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
    const open = async (name: string, key: string) => {
      const { token } = await api<{ token: string }>(server, `${rooms}/device`, key, {})
      const device = await Device.open(cdp, size, name)
      await device.goto(`${SITE}#/device/${room.roomId}/${token}?server=${encodeURIComponent(server.url)}`)
      await device.waitText('Открыть комнату здесь')
      await device.press('Открыть комнату здесь')
      await device.waitText('Участники')
      return device
    }
    const anyaPhone = await open('Аня', room.key)
    const veraPhone = await open('Вера', vera.key)
    const roomHref = `${SITE}#/room/${room.roomId}`
    const choiceHref = (id: string) => `${SITE}#/room/${room.roomId}/choice/${id}`
    const LIST = FEED
    const OPTIONS = '.choice-bars'
    const ROWS = 'section[aria-label="Вклады"] .feed-row'
    const OUTCOME = 'section[aria-label="Исход выбора"]'
    const RESULT = 'section[aria-label="Итог выбора"]'
    // Строки вкладки «Вклады» сверху вниз: сумма и вариант
    const amounts = (device: Device) => device.eval<string[]>(`[...document.querySelectorAll(${JSON.stringify(ROWS)})].map((r) => r.children[1].innerText.replace(/\\u00a0/g, ' '))`)
    const expectRows = (what: string, got: string[], want: string[]) => {
      if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`Выбор: ${what} — ${JSON.stringify(got)}, а ждали ${JSON.stringify(want)}`)
    }
    const HOW = '.offer-summary[aria-label="Как это работает"]'
    const STAKE_FORM = 'form[aria-label="Ваш вклад"]'
    const OPTION_FORM = 'form[aria-label="Добавить вариант"]'
    const MODAL = '.modal'
    const visible = (device: Device) =>
      device.eval<string[]>(`[...document.querySelectorAll('button, a.button')].filter((b) => b.offsetParent !== null && !b.disabled).map((b) => b.innerText.trim())`)
    const has = (device: Device, selector: string) => device.eval<boolean>(`!!document.querySelector(${JSON.stringify(selector)})`)
    const noScroll = async (device: Device, where: string) => {
      const scroll = await device.eval<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')
      if (scroll > 0) throw new Error(`${where} на ${size.width} px: прокрутка вбок ${scroll} px`)
    }
    const serverChoices = async () =>
      ((await (await fetch(server.url + rooms, { headers: { Authorization: 'Bearer ' + room.key } })).json()) as {
        choices?: { id: string; question: string; status: string; how: string | null; options: { id: string; title: string }[] }[]
      }).choices ?? []
    // Поле datetime-local — местное время, до минуты (часы сценария и Chrome — одни)
    const localInput = (ms: number) => {
      const d = new Date(ms)
      const p = (n: number) => String(n).padStart(2, '0')
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
    }
    const minuteUp = (ms: number) => Math.ceil(ms / MINUTE) * MINUTE

    // Пусто: лента комнаты без споров (#169)
    await anyaPhone.goto(roomHref)
    await anyaPhone.waitIn(LIST, 'Споров пока нет')

    // Выбор 1 — из формы: вопрос, два варианта, получатель — ведущая, сроки; «как это работает»
    await anyaPhone.press('+ Спор')
    await anyaPhone.press('Выбор') // «Новый спор» — вид переключателем (#172)
    await anyaPhone.waitText('Вклады до')
    await anyaPhone.fill('Вопрос', 'Куда едем на майские?')
    await anyaPhone.fill('Вариант 1', 'Ладога')
    await anyaPhone.fill('Вариант 2', 'Карелия')
    await anyaPhone.fill('Варианты до', localInput(minuteUp(Date.now() + 15 * MINUTE)))
    await anyaPhone.fill('Вклады до', localInput(minuteUp(Date.now() + 40 * MINUTE)))
    await anyaPhone.waitText('Вклады закончатся не позже')
    await anyaPhone.waitIn(HOW, 'Побеждает вариант с большей суммой')
    await anyaPhone.waitIn(HOW, 'Платят только вложившиеся в победивший вариант — получателю (Аня).')
    await anyaPhone.waitIn(HOW, 'Проигравшие не платят')
    await noScroll(anyaPhone, '«Новый выбор»')
    await anyaPhone.shot('170-vybor-novyi')
    await anyaPhone.press('Начать')
    await anyaPhone.waitIn(MODAL, 'Начать выбор?')
    await anyaPhone.waitIn(MODAL, 'Варианты: „Ладога“, „Карелия“.')
    await confirmTwice(anyaPhone, 'Добавить вариант')
    const created = await serverChoices()
    if (created.length !== 1) throw new Error('Выбор на сервере: ' + JSON.stringify(created))
    const trip = created[0].id

    // Фаза вариантов: Вера добавляет Выборг; вкладывать ещё нельзя
    await veraPhone.goto(choiceHref(trip))
    await veraPhone.waitIn('.event-main', 'варианты до')
    if (await has(veraPhone, STAKE_FORM)) throw new Error('В фазе вариантов есть «Ваш вклад»')
    await veraPhone.waitIn(OPTION_FORM, 'Ваш вариант')
    await veraPhone.fill('Ваш вариант', 'Выборг')
    await veraPhone.press('Добавить вариант')
    await veraPhone.waitIn(MODAL, 'Добавить вариант?')
    await veraPhone.waitIn(MODAL, 'Вариант не удалить')
    await confirmTwice(veraPhone, 'предложил(а) Вера (вы)')
    await veraPhone.waitIn(OPTIONS, 'Выборг')
    await veraPhone.waitIn('.event-basis', 'тогда появятся суммы')
    await ticketInView(veraPhone, 'Выбор: «Добавить вариант»')
    await noScroll(veraPhone, 'Выбор: фаза вариантов')
    await veraPhone.shot('171-vybor-varianty')

    // Комната: идущий выбор — карточкой ленты (#169)
    await veraPhone.goto(roomHref)
    await veraPhone.waitIn(LIST, 'Выбор · варианты до')
    await veraPhone.waitIn(LIST, 'Куда едем на майские?')
    await veraPhone.waitIn(LIST, 'вариантов: 3')
    await noScroll(veraPhone, 'Комната с выбором')
    await veraPhone.shot('172-komnata-vybor')

    // Фаза вкладов — сдвигом часов: Боря (через сервер) — 400 ₽ в Карелию, она — лидер
    shift += 17 * MINUTE
    await api(server, `${rooms}/choices/${trip}/stake`, borya.key, { option: '2', amount: 40000 })
    await veraPhone.goto(choiceHref(trip))
    await veraPhone.waitIn('.event-basis', 'Всего вложено 400 ₽ · лидер „Карелия“ — 400 ₽')
    await veraPhone.waitIn(STAKE_FORM, 'Вкладывают только в один вариант')
    if (await has(veraPhone, OPTION_FORM)) throw new Error('В фазе вкладов есть «Добавить вариант»')
    // Билет вклада (#171): вариант и сумма — «+500», основание до нажатия
    await pickSide(veraPhone, 'Ладога')
    await veraPhone.press('+500')
    const typed = await veraPhone.value(`${STAKE_FORM} input.input`)
    if (typed !== '500') throw new Error(`Вклад после «+500»: «${typed}»`)
    await veraPhone.waitIn(STAKE_FORM, 'Вы вкладываете 500 ₽ в „Ладога“ — если он победит, заплатите получателю — Аня — 500 ₽')
    await veraPhone.waitIn(STAKE_FORM, 'Вложить 500 ₽ в „Ладога“')
    await ticketInView(veraPhone, 'Выбор: билет вклада')
    await noScroll(veraPhone, 'Выбор: билет вклада')
    await veraPhone.shot('172a-vybor-bilet')
    await veraPhone.eval(`document.querySelector('form.ticket .ticket-go').click()`)
    await veraPhone.waitIn(MODAL, 'Вложить?')
    await veraPhone.waitIn(MODAL, 'Вклад не отзывается')
    await confirmTwice(veraPhone, 'Докладывать — только в свой вариант')
    await veraPhone.waitIn(STAKE_FORM, 'Введите сумму вклада.') // свой вариант уже выбран — нужна только сумма
    // Лидер сменился: Ладога 500 ₽ против Карелии 400 ₽
    await veraPhone.waitIn('.event-basis', 'Всего вложено 900 ₽ · лидер „Ладога“ — 500 ₽')
    await api(server, `${rooms}/choices/${trip}/stake`, gena.key, { option: '1', amount: 30000 })
    await veraPhone.waitIn('.event-basis', 'Всего вложено 1 200 ₽ · лидер „Ладога“ — 800 ₽')
    await veraPhone.waitIn(OPTIONS, '800 ₽ · 67 %')
    await veraPhone.waitIn(OPTIONS, '400 ₽ · 33 %')
    await veraPhone.waitIn(OPTIONS, 'лидер')
    await veraPhone.waitIn('.event-main', 'вклады до')
    // Вклады — фильтром и порядком пула: новые сверху; «Ладога» — только в неё; «Больше» — крупные сверху
    await veraPhone.waitCount(ROWS, 3)
    expectRows('вклады, новые сверху', await amounts(veraPhone), ['300 ₽ в „Ладога“', '500 ₽ в „Ладога“', '400 ₽ в „Карелия“'])
    await veraPhone.press('Ладога 2')
    expectRows('вклады в Ладогу', await amounts(veraPhone), ['300 ₽ в „Ладога“', '500 ₽ в „Ладога“'])
    await veraPhone.press('Больше')
    expectRows('вклады в Ладогу, больше сверху', await amounts(veraPhone), ['500 ₽ в „Ладога“', '300 ₽ в „Ладога“'])
    await noScroll(veraPhone, 'Выбор: фаза вкладов')
    await veraPhone.shot('173-vybor-vklady')
    await veraPhone.press('Мои 1')
    expectRows('мои вклады', await amounts(veraPhone), ['500 ₽ в „Ладога“'])

    // Итог: победила Ладога, долги получателю — у Ани
    shift += 45 * MINUTE
    await anyaPhone.goto(choiceHref(trip))
    // После вкладов — сразу «Исход» (#171): получатель, итог, долги
    await anyaPhone.waitIn(OUTCOME, 'Получатель — Аня (вы)')
    await anyaPhone.waitIn(OPTIONS, 'победил')
    await anyaPhone.waitIn('.event-basis', 'Всего вложено 1 200 ₽ · победил „Ладога“ — 800 ₽')
    await anyaPhone.waitIn(RESULT, 'Победил „Ладога“ — 800 ₽')
    await anyaPhone.waitIn(RESULT, 'Вера → Аня (вы): 500 ₽')
    await anyaPhone.waitIn(RESULT, 'Гена → Аня (вы): 300 ₽')
    const result = await anyaPhone.waitIn(RESULT, 'Вложившиеся в другие варианты не платят')
    if (result.includes('Боря →')) throw new Error('Проигравший платит: ' + result)
    const acts = await visible(anyaPhone)
    if (acts.includes('Вложить') || acts.includes('Добавить вариант')) throw new Error('После итога есть действия: ' + acts.join(', '))
    await noScroll(anyaPhone, 'Выбор: итог')
    await anyaPhone.shot('174-vybor-itog')
    // Полосы — во всю ширину спора (на компьютере рядом с лентой колонка не сжимается по содержимому)
    const widths = await anyaPhone.eval<{ bars: number; card: number }>(
      `({ bars: document.querySelector('.choice-bars').getBoundingClientRect().width, card: document.querySelector('.event-side').getBoundingClientRect().width })`,
    )
    if (Math.abs(widths.bars - widths.card) > 1) throw new Error(`Выбор на ${size.width} px: полосы не во всю ширину спора ${JSON.stringify(widths)}`)

    // Выбор 2 — ничья: поровну, продления до +30 минут, жребий сервера
    const now = () => Date.now() + shift
    const { choice: food } = await api<{ choice: { id: string } }>(server, `${rooms}/choices`, borya.key, {
      question: 'Что заказываем?',
      options: ['Пицца', 'Суши'],
      optionsUntil: now() + 11 * MINUTE,
      closesAt: now() + 22 * MINUTE,
    })
    shift += 12 * MINUTE
    await api(server, `${rooms}/choices/${food.id}/stake`, vera.key, { option: '1', amount: 20000 })
    await api(server, `${rooms}/choices/${food.id}/stake`, gena.key, { option: '2', amount: 20000 })
    shift += 45 * MINUTE
    await veraPhone.goto(choiceHref(food.id))
    await veraPhone.waitIn(RESULT, 'ничья, решил жребий')
    await veraPhone.waitIn(RESULT, 'решил жребий сервера')
    await noScroll(veraPhone, 'Выбор: ничья и жребий')
    await veraPhone.shot('175-vybor-zhrebiy')

    // «Расчёт»: долг по выбору с основанием — под свёрнутым «Откуда цифры» (#174)
    await veraPhone.goto(`${SITE}#/room/${room.roomId}/settle`)
    await veraPhone.press('Откуда цифры')
    await veraPhone.waitIn('section[aria-label="Долги по выборам"]', 'Вера (вы) → Аня: 500 ₽ — выбор „Куда едем на майские?“')
    await veraPhone.waitText('по 1 выбору')
    await noScroll(veraPhone, '«Расчёт» с выбором')
    await veraPhone.shot('176-vybor-raschet')

    // «История»: оба выбора — итогом
    await anyaPhone.goto(`${SITE}#/room/${room.roomId}/history`)
    await anyaPhone.waitIn('section[aria-label="Прошедшее"]', 'Выбор · исход: „Ладога“ — 800 ₽')
    await anyaPhone.waitIn('section[aria-label="Прошедшее"]', 'ничья, решил жребий')
    await anyaPhone.waitIn('section[aria-label="Прошедшее"]', '+800 ₽')
    await noScroll(anyaPhone, '«История» с выбором')
    await anyaPhone.shot('177-vybor-istoriya')

    // «Повторить» прошедший выбор (Р-58, #215) — любому участнику: у Веры (не автор) на решённом
    const NOTE = 'Повтор: условия прежние, сроки сдвинуты. Проверьте условие — даты в тексте сами не меняются.'
    const repeatTall = async (where: string) => {
      await veraPhone.waitText('Повторить')
      const height = await veraPhone.eval<number>(
        `[...document.querySelectorAll('a.button')].find((b) => b.offsetParent !== null && b.innerText.trim() === 'Повторить')?.getBoundingClientRect().height ?? 0`,
      )
      if (height < 44) throw new Error(`${where} на ${size.width} px: «Повторить» — ${height} px, а нужно не ниже 44`)
    }
    // Замер на ширинах от 320 px: без прокрутки вбок, надписи и кнопки влезают
    const measure = async (where: string) => {
      for (const width of size.width < 600 ? [320, 360] : [768, 1024, 1920]) {
        await veraPhone.resize({ name: String(width), width, height: 800 })
        const scroll = await veraPhone.eval<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')
        if (scroll > 0) throw new Error(`${where} на ${width} px: прокрутка вбок ${scroll} px`)
        const bad = await veraPhone.eval<string[]>(fits('.choice .button, .event-form .button, .event-form > .hint, .event-form .field > span, .event-form .chip', '.event-form .row'))
        if (bad.length > 0) throw new Error(`${where} на ${width} px: ${bad.join('; ')}`)
      }
      await veraPhone.resize(size)
    }
    await veraPhone.goto(choiceHref(trip))
    await veraPhone.waitIn('.event-basis', 'победил „Ладога“ — 800 ₽')
    await repeatTall('Решённый выбор')
    await noScroll(veraPhone, 'Выбор с «Повторить»')
    await veraPhone.shot('178-vybor-povtorit-knopka')
    await measure('Выбор с «Повторить»')

    // Выбор 3 — 10 вариантов, из них два — от Веры и Гены; фазы — по 11 минут; вкладов нет — не состоялся
    const own = ['Шашлык из свиной шеи', 'Куриные крылья в медовом маринаде', 'Рыба', 'Овощи на решётке с травами и маслом', 'Люля-кебаб', 'Колбаски', 'Грибы', 'Картошка в углях']
    const base = now()
    const { choice: grill } = await api<{ choice: { id: string } }>(server, `${rooms}/choices`, borya.key, {
      question: 'Что берём на шашлыки?',
      options: own,
      recipient: borya.memberId,
      cashbox: true,
      optionsUntil: base + 11 * MINUTE,
      closesAt: base + 22 * MINUTE,
    })
    await api(server, `${rooms}/choices/${grill.id}/option`, vera.key, { title: 'Кукуруза' })
    await api(server, `${rooms}/choices/${grill.id}/option`, gena.key, { title: 'Стейки из мраморной говядины' })
    await veraPhone.goto(choiceHref(grill.id))
    await veraPhone.waitIn('.event-main', 'варианты до')
    if ((await visible(veraPhone)).includes('Повторить')) throw new Error('«Повторить» у выбора, который ещё идёт')
    shift += 23 * MINUTE
    await repeatTall('Не состоявшийся выбор')
    await veraPhone.press('Повторить')
    await veraPhone.waitText(NOTE)
    const form = await veraPhone.eval<{ question: string; options: string[]; recipient: string; cashbox: boolean; times: string[] }>(`({
      question: document.querySelector('.choice-form textarea').value,
      options: [...document.querySelectorAll('.choice-options-field input')].map((i) => i.value),
      recipient: document.querySelector('input[name="choice-recipient"]:checked')?.closest('label').innerText.trim() ?? '',
      cashbox: document.querySelector('.choice-form .check input').checked,
      times: [...document.querySelectorAll('.choice-form input[type="datetime-local"]')].map((i) => i.value),
    })`)
    const { times, ...rest } = form
    const want = { question: 'Что берём на шашлыки?', options: [...own, 'Кукуруза', 'Стейки из мраморной говядины'], recipient: 'Боря', cashbox: true }
    if (JSON.stringify(rest) !== JSON.stringify(want)) throw new Error(`«Повторить» выбор: ${JSON.stringify(rest)}, а ждали ${JSON.stringify(want)}`)
    // Варианты — 11 минут стали 15, вклады — те же 11
    const [until, closes] = times.map((t) => new Date(t).getTime())
    if (Math.abs(until - now() - 15 * MINUTE) > 2 * MINUTE || closes - until !== 11 * MINUTE) throw new Error('«Повторить» выбор: сроки ' + times.join(', '))
    await noScroll(veraPhone, 'Форма «Повторить» выбора')
    await veraPhone.shot('179-vybor-povtorit-forma')
    await measure('Форма «Повторить» выбора с 10 вариантами')
    // Начать — новый выбор: фаза вариантов, «Повторить» у него нет
    await veraPhone.press('Начать')
    await veraPhone.waitIn(MODAL, 'Получатель — Боря (касса)')
    await confirmTwice(veraPhone, 'тогда появятся суммы')
    if ((await visible(veraPhone)).includes('Повторить')) throw new Error('«Повторить» у только что начатого выбора')
    const grills = (await serverChoices()).filter((c) => c.question === want.question)
    if (grills.length !== 2 || grills.some((c) => c.options.length !== 10)) throw new Error('Повторённый выбор на сервере: ' + JSON.stringify(grills))
    // Выбор на устройстве не нашёлся — форма пустая
    await veraPhone.goto(`${SITE}#/room/${room.roomId}/choice/new?repeat=net-takogo`)
    await veraPhone.waitText('Выбор — вклады в варианты, побеждает большая сумма')
    if ((await veraPhone.value('.choice-form textarea')) !== '' || (await veraPhone.eval<boolean>(`document.body.innerText.includes(${JSON.stringify(NOTE)})`))) {
      throw new Error('Повтор выбора, которого нет: форма не пустая')
    }

    const final = await serverChoices()
    const of = (id: string) => final.find((c) => c.id === id)
    if (of(trip)?.status !== 'decided' || of(food.id)?.status !== 'decided' || of(food.id)?.how !== 'draw') {
      throw new Error('Выборы на сервере: ' + JSON.stringify(final))
    }
  } finally {
    await server.close()
  }
}
