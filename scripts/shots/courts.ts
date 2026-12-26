import { api, chatCall, confirmTwice, Device, fits, oneChatCall, PASSWORD, SITE, type Cdp, type ServerModule, type Size } from './common.ts'

// Апелляция и суд (#63). Свой запасной сервер с подставными часами и выдуманным зерном жребия; комната
// «Сплав»: Аня — ведущая, Боря, Вера, Гена, Дима, Женя, Зоя; на устройства — ссылкой для другого
// устройства. Событие: ставили Боря, Вера и Женя, Боря предложил «Да», сутки без возражений — Вера
// подаёт апелляцию (причина, окно подтверждения), Женя присоединяется; суд — Аня и двое по жребию из
// Гены, Димы и Зои. Присяжный видит «вы в суде» в «Моих комнатах» (копию старше 5 минут они спросили у
// сервера) и в комнате, голосует «изменить на „Нет“»; Аня досрочно заменяет второго; решение — новый
// исход и выплаты. Пари: гарант Гена решил в пользу Бори, Вера подаёт апелляцию, суд отменяет пари.
// «Позвать в чат» (Р-64) — одна на каждой вкладке: в суде зовёт судей, до и после — обычное сообщение.
// Пари, истёкшее на открытом экране: «Отозвать» уходит само, остаётся «Повторить». «Выиграете» нет у
// утверждённого, отменённого судом и истёкшего; «Повторить» у соперника — подпись о копейках (#242)
export async function courts(cdp: Cdp, size: Size, startServer: ServerModule['startServer']) {
  console.log(`Апелляция и суд, ${size.width} px`)
  const HOUR = 60 * 60 * 1000
  let shift = 0
  const server = await startServer({ file: ':memory:', password: PASSWORD, port: 0, now: () => Date.now() + shift, seed: () => '5eed0063a1b2c3d4' })
  try {
    const room = await api<{ roomId: string; invite: string; key: string; memberId: string }>(server, '/rooms', '', {
      password: PASSWORD,
      name: 'Сплав',
      currency: 'RUB',
      hostName: 'Аня',
    })
    const rooms = `/rooms/${room.roomId}`
    type Person = { name: string; memberId: string; key: string; device: Device | null }
    const people: Person[] = [{ name: 'Аня', memberId: room.memberId, key: room.key, device: null }]
    for (const name of ['Боря', 'Вера', 'Гена', 'Дима', 'Женя', 'Зоя']) {
      const j = await api<{ memberId: string; key: string }>(server, `${rooms}/join`, '', { invite: room.invite, name })
      await api(server, `${rooms}/admit`, room.key, { request: j.memberId })
      people.push({ name, memberId: j.memberId, key: j.key, device: null })
    }
    const person = (name: string) => people.find((p) => p.name === name) as Person
    const byId = (id: string) => people.find((p) => p.memberId === id) as Person
    const open = async (p: Person) => {
      const { token } = await api<{ token: string }>(server, `${rooms}/device`, p.key, {})
      const device = await Device.open(cdp, size, p.name, { clipboard: true })
      await device.goto(`${SITE}#/device/${room.roomId}/${token}?server=${encodeURIComponent(server.url)}`)
      await device.waitText('Открыть комнату здесь')
      await device.press('Открыть комнату здесь')
      await device.waitText('Участники')
      p.device = device
      return device
    }
    const deviceOf = (p: Person) => p.device as Device
    const [borya, vera, zhenya] = [person('Боря'), person('Вера'), person('Женя')]
    for (const p of people) if (p.name !== 'Боря') await open(p)
    const host = deviceOf(people[0])
    const COURT = 'section[aria-label="Суд"]'
    const APPEAL = 'section[aria-label="Апелляция"]'
    type Seat = { member: string | null }
    type Court = { seats: Seat[]; candidates: string[] }
    const state = async () =>
      (await (await fetch(server.url + rooms, { headers: { Authorization: 'Bearer ' + room.key } })).json()) as {
        events: { id: string; outcome: { court?: Court } | null }[]
        offers: { id: string; outcome: { court?: Court } | null }[]
      }
    const noScroll = async (device: Device, where: string) => {
      const scroll = await device.eval<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')
      if (scroll > 0) throw new Error(`${where} на ${size.width} px: прокрутка вбок ${scroll} px`)
    }
    // Кнопки исхода, апелляции и суда не ниже 44 px; без прокрутки вбок. Замер (#173, правила вёрстки п. 11):
    // шаги полосы, пилюли мест и кнопки исхода — надпись не вылезла и не за краем окна; кнопки голоса — одной высоты
    const check = async (device: Device, where: string) => {
      await noScroll(device, where)
      const low = await device.eval<number>(
        `[...document.querySelectorAll('section[aria-label="Исход"] button')].filter((b) => b.offsetParent !== null && b.getBoundingClientRect().height < 44).length`,
      )
      if (low > 0) throw new Error(`${where} на ${size.width} px: кнопок ниже 44 px — ${low}`)
      const bad = await device.eval<string[]>(`[...document.querySelectorAll('.steps li, section[aria-label="Исход"] button, section[aria-label="Исход"] .pill')]
        .filter((el) => el.offsetParent !== null)
        .filter((el) => { const r = el.getBoundingClientRect(); return el.scrollWidth > el.clientWidth + 1 || r.left < 0 || r.right > innerWidth + 0.5 })
        .map((el) => el.innerText.trim())`)
      if (bad.length > 0) throw new Error(`${where} на ${size.width} px: надпись вылезла или за краем — ${bad.join(' | ')}`)
      const heights = await device.eval<number[]>(
        `[...document.querySelectorAll('.vote-row .button')].filter((b) => b.offsetParent !== null).map((b) => Math.round(b.getBoundingClientRect().height))`,
      )
      if (new Set(heights).size > 1) throw new Error(`${where} на ${size.width} px: кнопки голоса разной высоты — ${heights.join(', ')}`)
    }
    // Выиграть уже нельзя (#242): строки «выиграете» нет, суммы сторон (own — одна из них) остаются
    const noWin = async (device: Device, where: string, own: string) => {
      const sides = await device.waitIn('.offer-sides', own)
      if (sides.includes('выиграете')) throw new Error(`${where} на ${size.width} px — осталось «выиграете»:\n${sides}`)
    }
    // Полоса шагов: текущий шаг (aria-current) и все шаги по порядку
    const step = async (device: Device, now: string, steps: string) => {
      await device.waitIn('.steps [aria-current="step"]', now)
      const all = await device.eval<string>(`[...document.querySelectorAll('.steps li')].map((li) => li.innerText.trim()).join(' · ')`)
      if (all !== steps) throw new Error(`Шаги спора на ${size.width} px: ${all}, а ждали ${steps}`)
    }

    // Событие: приём на 3 секунды по часам сервера, ставки, предложение «Да», сутки без возражений
    const closesAt = Date.now() + shift + 3000
    const { event } = await api<{ event: { id: string } }>(server, `${rooms}/events`, borya.key, {
      condition: 'Пройдём весь маршрут за два дня',
      check: 'Отметки в общем треке похода',
      closesAt,
      expectedAt: closesAt + HOUR,
    })
    await api(server, `${rooms}/events/${event.id}/bets`, borya.key, { outcome: '1', amount: 30000 })
    await api(server, `${rooms}/events/${event.id}/bets`, vera.key, { outcome: '2', amount: 50000 })
    await api(server, `${rooms}/events/${event.id}/bets`, zhenya.key, { outcome: '2', amount: 20000 })
    shift += HOUR
    await api(server, `${rooms}/events/${event.id}/propose`, borya.key, { outcome: '1' })
    shift += 25 * HOUR
    const eventHref = `${SITE}#/room/${room.roomId}/event/${event.id}`
    // Присяжные-кандидаты ждут в «Моих комнатах»: их копия свежая, сервер не спрашивается
    for (const name of ['Гена', 'Дима', 'Зоя']) {
      await deviceOf(person(name)).goto(`${SITE}#/`)
      await deviceOf(person(name)).waitText('Сплав')
    }

    // Вера ставила на «Нет» — подаёт апелляцию: причина обязательна, окно с составом суда
    const v = deviceOf(vera)
    await v.goto(eventHref)
    await v.waitText('Утверждён „Да“ — без возражений')
    await v.waitText(', если до неё нет апелляции.')
    await v.waitIn(APPEAL, 'Подать апелляцию')
    await step(v, 'Апелляция', 'Приём · Исход · Апелляция · Окончательно')
    await check(v, 'Событие: можно подать апелляцию')
    await oneChatCall(v, 'Событие до суда', ['Ставки', 'Условия', 'Исход'])
    await v.shot('80-apellyatsiya-mozhno-podat')
    await v.press('Подать апелляцию')
    await v.press('Подать апелляцию')
    await v.waitText('Нужна причина апелляции')
    await v.fill('Причина апелляции', 'Боря срезал через протоку — по треку видно')
    await v.press('Подать апелляцию')
    await v.waitIn('.modal', 'Апелляция одна на событие. Суд: ведущий и 2 присяжных по жребию, у каждого — 3 дня на голос, решение окончательное.')
    await v.shot('80a-apellyatsiya-podtverzhdenie')
    await confirmTwice(v, 'Утверждён „Да“ — Вера (вы) оспорил(а)')
    await v.waitIn(APPEAL, '«Боря срезал через протоку — по треку видно»')
    await v.waitIn(COURT, 'Суд · 3 места')
    await v.waitIn(COURT, 'голосов 0 из 3')
    await v.waitIn(COURT, 'ещё нет')
    await v.waitText('Подана апелляция — окончательно, когда решит суд.')
    await step(v, 'Суд', 'Приём · Исход · Апелляция · Суд · Окончательно')
    await check(v, 'Событие: суд идёт')
    await v.shot('81-sud-idyot')
    // Жребий свёрнут: «проверить» — зерно целиком и порядок кандидатов; выплаты при каждом исходе — тоже свёрнуты
    await v.press('Жребий: зерно 5eed0063… — проверить')
    await v.waitIn(COURT, '5eed0063a1b2c3d4')
    await v.waitIn(COURT, 'проверить может любой')
    await v.press('Выплаты при „Да“ и при „Нет“')
    await v.waitIn('section[aria-label="При „Нет“"]', 'Вера (вы)')
    await check(v, 'Событие: жребий и выплаты раскрыты')
    await v.shot('81a-zhrebiy-i-vyplaty')

    // Суд: Аня (ведущая не ставила — первая) и двое по жребию; третий кандидат — запасной
    const pool = (await state()).events.find((e) => e.id === event.id)?.outcome?.court
    if (!pool || pool.seats.length !== 3 || pool.seats[0].member !== room.memberId) throw new Error('Суд по событию: ' + JSON.stringify(pool))
    const [juror, silent] = [byId(pool.seats[1].member as string), byId(pool.seats[2].member as string)]
    const reserve = byId(pool.candidates[3])

    // Женя тоже ставил на «Нет» — присоединяется с подтверждением
    const z = deviceOf(zhenya)
    await z.goto(eventHref)
    await z.waitIn(APPEAL, 'Вера оспорил(а)')
    await z.press('Присоединиться')
    await z.waitText('Присоединиться к апелляции?')
    await confirmTwice(z, 'Присоединились: Женя (вы)')
    await z.shot('82-prisoedinilsya')
    // Суд ждёт голосов: кнопка одна на каждой вкладке, сообщение зовёт судей — и с вкладки «Ставки»
    await oneChatCall(z, 'Событие в суде', ['Условия', 'Исход', 'Ставки'])
    await z.shot('82a-sud-stavki-pozvat')
    await chatCall(z, `Нужен суд по событию „Пройдём весь маршрут за два дня“ — вы в составе: ${eventHref}`)

    // Присяжный: копия комнаты на устройстве — «старше 5 минут»; «Мои комнаты» спрашивают сервер сами
    const j = deviceOf(juror)
    await j.editRooms('room.syncedAt = Date.now() - 6 * 60 * 1000')
    await j.reload()
    await j.waitIn('.room-list', 'вы в суде')
    await j.shot('83-moi-komnaty-vy-v-sude')
    // Меню (#167, #168): у комнаты — счётчик «ждут вас» (дела по копии комнаты; у присяжного — один суд)
    const counter = await j.eval<string | null>(`document.querySelector('.nav-rooms .nav-count')?.textContent ?? null`)
    if (counter !== '1') throw new Error('В меню у комнаты нет счётчика «ждут вас»: ' + counter)
    if (size.width < 1024) {
      await j.press('☰')
      await j.waitIn('.nav', 'Сплав')
      await j.shot('83a-menu-zhdut-vas')
      await j.press('✕')
    }
    await j.press('Сплав')
    await j.waitIn('.feed-card.is-waiting', 'вы в суде — ваш голос')
    await j.waitIn('.feed-card.is-waiting', 'Голосовать')
    await j.shot('84-komnata-vy-v-sude')
    await j.goto(eventHref)
    await j.waitText('Вы в суде: голос до')
    await j.waitIn('[aria-label="Ваш голос"]', 'Как было на самом деле?')
    const jVotes = await j.eval<string[]>(`[...document.querySelectorAll('[aria-label="Ваш голос"] button')].map((b) => b.innerText.trim())`)
    if (jVotes.join('|') !== 'Было „Да“|Было „Нет“|Отменить — вернуть ставки') throw new Error('Голоса суда по событию: ' + jVotes.join(', '))
    await j.waitIn(COURT, 'до ') // своё место — со сроком
    await check(j, 'Событие: член суда')
    await j.shot('85-chlen-suda-golosuet')
    await j.press('Было „Нет“')
    await j.waitIn('.modal', 'Это голос «изменить на „Нет“».')
    await j.waitIn('.modal', 'Голос не изменить.')
    await j.shot('85a-golos-podtverzhdenie')
    await confirmTwice(j, 'голос: изменить на „Нет“')
    await j.waitIn(COURT, 'голосов 1 из 3')
    await j.waitIn(COURT, 'проголосовал(а)')

    // Ведущая не заинтересована — досрочно заменяет молчащего: причина, окно, следующий по жребию
    await host.goto(eventHref)
    await host.waitIn(COURT, 'Заменить')
    await host.press('Заменить')
    await host.fill('Причина замены', 'В походе без связи — не ответит до конца недели')
    await host.press('Заменить')
    await host.waitIn('.modal', 'Место перейдёт следующему по жребию; одна замена на место.')
    await host.waitIn('.modal', `Следующий по жребию — ${reserve.name}`)
    await host.shot('86-zamena-podtverzhdenie')
    await confirmTwice(host, `вместо ${silent.name}: заменён(а) ведущим`)
    await check(host, 'Событие: замена')
    await host.shot('86a-zamena')

    // Аня и запасной голосуют через сервер: 2 — «изменить на „Нет“», 1 — «оставить» → новый исход
    await api(server, `${rooms}/events/${event.id}/judge`, room.key, { verdict: 'change', outcome: '2' })
    await api(server, `${rooms}/events/${event.id}/judge`, reserve.key, { verdict: 'keep' })
    await v.waitText('Решение суда: изменить на „Нет“')
    await v.waitText('Утверждён „Нет“ — судом')
    await v.waitIn('section[aria-label="Ваша позиция"]', 'Утверждён „Нет“: вы поставили 500 ₽, получили')
    // Окончательно — пройдены все пять шагов, текущего нет
    const done = await v.eval<number>(`document.querySelectorAll('.steps li.done').length - document.querySelectorAll('.steps [aria-current]').length`)
    if (done !== 5) throw new Error('Решение суда: пройдено шагов ' + done + ' из 5')
    await check(v, 'Событие: решение суда')
    await v.shot('87-reshenie-suda')
    await oneChatCall(v, 'Событие после суда', ['Ставки', 'Условия', 'Исход'])
    await chatCall(v, `Событие „Пройдём весь маршрут за два дня“: банк 1 000 ₽, приём закрыт. Исход — по ссылке: ${eventHref}`)

    // Пари: Боря — «прав автор», Вера — «прав соперник»; гарант Гена решил «прав автор»
    const offerAt = Date.now() + shift + HOUR
    const { offer } = await api<{ offer: { id: string } }>(server, `${rooms}/offers`, borya.key, {
      condition: 'На второй день ветер будет попутным',
      check: 'Прогноз и флажок на корме',
      odds: { a: 3, b: 1 }, // 1 000,55 ₽ против 333,51 ₽ — для копеек в «Повторить» ниже
      amount: 100055,
      to: vera.memberId,
      guarantor: person('Гена').memberId,
      closesAt: offerAt,
      expectedAt: offerAt + HOUR,
    })
    await api(server, `${rooms}/offers/${offer.id}/accept`, vera.key, {})
    shift += 3 * HOUR
    await api(server, `${rooms}/offers/${offer.id}/mark`, borya.key, { winner: 'author' })
    await api(server, `${rooms}/offers/${offer.id}/mark`, vera.key, { winner: 'taker' })
    await api(server, `${rooms}/offers/${offer.id}/decide`, person('Гена').key, { winner: 'author' })
    const offerHref = `${SITE}#/room/${room.roomId}/offer/${offer.id}`
    await v.goto(offerHref)
    await v.waitText(', если до неё нет апелляции.')
    // Исход утверждён (#242): Вера проиграла — «выиграете» нет, стороны и суммы на месте
    await noWin(v, 'Утверждённое пари', '333,51 ₽')
    await v.press('Подать апелляцию')
    await v.fill('Причина апелляции', 'Ветер был боковой — видно на видео')
    await v.press('Подать апелляцию')
    await v.waitIn('.modal', 'Апелляция одна на пари.')
    await confirmTwice(v, 'Утверждено: прав автор — Вера (вы) оспорил(а)')
    await v.waitIn(COURT, 'ещё нет')
    await step(v, 'Суд', 'Приём · Исход · Апелляция · Суд · Окончательно')
    await check(v, 'Пари: суд идёт')
    await v.shot('88-pari-sud-idyot')
    await oneChatCall(v, 'Пари в суде')
    await chatCall(v, `Нужен суд по пари „На второй день ветер будет попутным“ — вы в составе: ${offerHref}`)

    // Член суда по пари голосует «отменить»; Аня — тоже, третий — «оставить»: пари отменено судом
    const bet = (await state()).offers.find((o) => o.id === offer.id)?.outcome?.court
    if (!bet || bet.seats.length !== 3) throw new Error('Суд по пари: ' + JSON.stringify(bet))
    const [offerJuror, offerThird] = [byId(bet.seats[1].member as string), byId(bet.seats[2].member as string)]
    const oj = deviceOf(offerJuror)
    await oj.goto(offerHref)
    await oj.waitText('Вы в суде: голос до')
    const ojVotes = await oj.eval<string[]>(`[...document.querySelectorAll('[aria-label="Ваш голос"] button')].map((b) => b.innerText.trim())`)
    if (ojVotes.join('|') !== 'Сбылось|Не сбылось|Отменить — вернуть ставки') throw new Error('Голоса суда по пари: ' + ojVotes.join(', '))
    await check(oj, 'Пари: член суда')
    await oj.shot('89-pari-chlen-suda')
    await oj.press('Отменить — вернуть ставки')
    await oj.waitIn('.modal', 'Голос не изменить.')
    await confirmTwice(oj, 'голос: отменить — вернуть ставки')
    await api(server, `${rooms}/offers/${offer.id}/judge`, room.key, { verdict: 'cancel' })
    await api(server, `${rooms}/offers/${offer.id}/judge`, offerThird.key, { verdict: 'keep' })
    await v.waitText('Пари отменено судом — ставки возвращены')
    await v.waitText('Решение суда: отменить — вернуть ставки')
    if (await v.eval<boolean>(`!!document.querySelector('section[aria-label="Итог пари"]')`)) throw new Error('У отменённого судом пари остался итог')
    await check(v, 'Пари: отменено судом')
    await noWin(v, 'Пари отменено судом', '333,51 ₽')
    await v.shot('90-pari-otmeneno-sudom')
    await oneChatCall(v, 'Пари после суда')

    // «Повторить» со стороны соперника (#242): 333,51 × 3 = 1 000,53, а было 1 000,55 — подпись под суммами;
    // поменяли сумму — подписи нет, вернули — снова есть. Телефон — ещё и 320 и 360 px
    const SUMMARY = '.offer-form .offer-summary'
    const ROUNDED = 'В прошлый раз было 1 000,55 ₽ — копейки ушли в округление.'
    await v.press('Повторить')
    await v.waitIn(SUMMARY, 'Вы ставите 333,51 ₽ на „не сбудется“, соперник — 1 000,53 ₽ на „сбудется“')
    await v.waitIn(SUMMARY, ROUNDED)
    await v.fill('Ваша сумма, ₽', '400')
    const other = await v.waitIn(SUMMARY, 'соперник — 1 200 ₽')
    if (other.includes('В прошлый раз')) throw new Error('Сумму поменяли, а подпись о копейках осталась:\n' + other)
    await v.fill('Ваша сумма, ₽', '333,51')
    await v.waitIn(SUMMARY, ROUNDED)
    for (const width of size.width < 600 ? [320, 360, size.width] : [size.width]) {
      await v.resize({ ...size, name: String(width), width })
      await noScroll(v, `«Повторить» с копейками, окно ${width} px`)
      const bad = await v.eval<string[]>(fits('.offer-form .offer-summary p, .offer-form .form-ticket .button', '.offer-form .form-ticket .row'))
      if (bad.length > 0) throw new Error(`«Повторить» с копейками на ${width} px: ${bad.join('; ')}`)
    }
    await v.resize(size)
    await v.shot('90a-povtorit-kopeyki')

    // Голоса — в порядке исходов спора (#194): утверждено «Нет» / «Не сбылось» — «оставить» на месте своего
    // исхода, вторым. Событие: Боря — «Да», Вера — «Нет», Вера предложила «Нет», сутки без возражений —
    // Боря подаёт апелляцию; пари: гарант Гена решил «прав соперник», Боря подаёт апелляцию
    const nextAt = Date.now() + shift + 3000
    const { event: noEvent } = await api<{ event: { id: string } }>(server, `${rooms}/events`, vera.key, {
      condition: 'На привале увидим лося',
      check: 'Фото в общем чате',
      closesAt: nextAt,
      expectedAt: nextAt + HOUR,
    })
    await api(server, `${rooms}/events/${noEvent.id}/bets`, borya.key, { outcome: '1', amount: 10000 })
    await api(server, `${rooms}/events/${noEvent.id}/bets`, vera.key, { outcome: '2', amount: 10000 })
    const { offer: noOffer } = await api<{ offer: { id: string } }>(server, `${rooms}/offers`, borya.key, {
      condition: 'Костёр разожжём с одной спички',
      check: 'Видео у Гены',
      odds: { a: 1, b: 1 },
      amount: 10000,
      to: vera.memberId,
      guarantor: person('Гена').memberId,
      closesAt: nextAt,
      expectedAt: nextAt + HOUR,
    })
    await api(server, `${rooms}/offers/${noOffer.id}/accept`, vera.key, {})
    shift += 2 * HOUR
    await api(server, `${rooms}/events/${noEvent.id}/propose`, vera.key, { outcome: '2' })
    await api(server, `${rooms}/offers/${noOffer.id}/mark`, borya.key, { winner: 'author' })
    await api(server, `${rooms}/offers/${noOffer.id}/mark`, vera.key, { winner: 'taker' })
    await api(server, `${rooms}/offers/${noOffer.id}/decide`, person('Гена').key, { winner: 'taker' })
    shift += 25 * HOUR
    await api(server, `${rooms}/events/${noEvent.id}/appeal`, borya.key, { reason: 'Лось был — на фото Димы' })
    await api(server, `${rooms}/offers/${noOffer.id}/appeal`, borya.key, { reason: 'Спичка была одна — видно на видео' })
    const now2 = await state()
    const noPool = now2.events.find((e) => e.id === noEvent.id)?.outcome?.court
    const noBet = now2.offers.find((o) => o.id === noOffer.id)?.outcome?.court
    if (!noPool || !noBet) throw new Error('Суд при утверждённом «Нет»: ' + JSON.stringify({ noPool, noBet }))
    const poolJuror = deviceOf(byId(noPool.seats.find((s) => s.member && byId(s.member).device)?.member as string))
    await poolJuror.goto(`${SITE}#/room/${room.roomId}/event/${noEvent.id}`)
    await poolJuror.waitText('Вы в суде: голос до')
    const noVotes = await poolJuror.eval<string[]>(`[...document.querySelectorAll('[aria-label="Ваш голос"] button')].map((b) => b.innerText.trim())`)
    if (noVotes.join('|') !== 'Было „Да“|Было „Нет“|Отменить — вернуть ставки') throw new Error('Голоса суда по событию при «Нет»: ' + noVotes.join(', '))
    await check(poolJuror, 'Событие: член суда при «Нет»')
    await poolJuror.shot('91-chlen-suda-utverzhdeno-net')
    const betJuror = deviceOf(byId(noBet.seats.find((s) => s.member && byId(s.member).device)?.member as string))
    await betJuror.goto(`${SITE}#/room/${room.roomId}/offer/${noOffer.id}`)
    await betJuror.waitText('Вы в суде: голос до')
    const notVotes = await betJuror.eval<string[]>(`[...document.querySelectorAll('[aria-label="Ваш голос"] button')].map((b) => b.innerText.trim())`)
    if (notVotes.join('|') !== 'Сбылось|Не сбылось|Отменить — вернуть ставки') throw new Error('Голоса суда по пари при «Не сбылось»: ' + notVotes.join(', '))
    await check(betJuror, 'Пари: член суда при «Не сбылось»')
    await betJuror.shot('92-pari-chlen-suda-ne-sbylos')

    // Пари никто не принял (Р-64): пока открыто — «Отозвать»; срок вышел на открытом экране — кнопка уходит
    // сама, остаётся «Повторить»
    const lateAt = Date.now() + shift + HOUR
    const { offer: late } = await api<{ offer: { id: string } }>(server, `${rooms}/offers`, room.key, {
      condition: 'Байдарку соберём без инструкции',
      check: 'Инструкция остаётся в чехле — смотрим все',
      odds: { a: 2, b: 1 },
      amount: 20000,
      guarantor: person('Гена').memberId,
      closesAt: lateAt,
      expectedAt: lateAt + HOUR,
    })
    const acts = () => host.eval<string[]>(`[...document.querySelectorAll('.offer .event-main .row > .button')].filter((b) => b.offsetParent !== null).map((b) => b.innerText.trim())`)
    await host.goto(`${SITE}#/room/${room.roomId}/offer/${late.id}`)
    await host.waitIn('.offer .event-main', 'открыто — приём до')
    const before = await acts()
    if (before.join('|') !== 'Отозвать|Позвать в чат') throw new Error('Кнопки открытого пари у автора: ' + before.join(', '))
    await host.waitIn('.offer-sides', 'выиграете — +100 ₽')
    shift += 2 * HOUR
    await host.waitIn('.offer .event-main', 'истекло — приём закрыт')
    await noWin(host, 'Истёкшее пари', '200 ₽')
    const after = await acts()
    if (after.join('|') !== 'Повторить|Позвать в чат') throw new Error('Кнопки истёкшего пари у автора: ' + after.join(', '))
    await noScroll(host, 'Истёкшее пари')
    await host.shot('93-pari-isteklo')
  } finally {
    await server.close()
  }
}
