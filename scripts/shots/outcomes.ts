import { api, confirmTwice, Device, EVENT_WIDTHS, fits, oneChatCall, PASSWORD, SITE, type Cdp, type ServerModule, type Size } from './common.ts'

// Исход события. Свой запасной сервер с подставными часами: сдвигаем их вперёд — приём закрыт,
// сутки на возражение прошли, 7 дней до «окончательно» — без ожидания; отсчёт на сайте — от now
// сервера. Комната «Рыбалка»: Аня — ведущая, Боря, Вера; на устройства — ссылкой для другого
// устройства. Три события: ведущая не ставила — решает она; ставила — голосует Вера; все на один
// исход — «без игры». Прошли — «Повторить» (Р-58): «Да / Нет» и пул со своими исходами, заведённый другим
export async function outcomes(cdp: Cdp, size: Size, startServer: ServerModule['startServer']) {
  console.log(`Исход события, ${size.width} px`)
  const HOUR = 60 * 60 * 1000
  let shift = 0
  const server = await startServer({ file: ':memory:', password: PASSWORD, port: 0, now: () => Date.now() + shift })
  try {
    const room = await api<{ roomId: string; invite: string; key: string; memberId: string }>(server, '/rooms', '', {
      password: PASSWORD,
      name: 'Рыбалка',
      currency: 'RUB',
      hostName: 'Аня',
    })
    const rooms = `/rooms/${room.roomId}`
    const join = async (name: string) => {
      const j = await api<{ memberId: string; key: string }>(server, `${rooms}/join`, '', { invite: room.invite, name })
      await api(server, `${rooms}/admit`, room.key, { request: j.memberId })
      return j.key
    }
    const hostKey = room.key
    const boryaKey = await join('Боря')
    const veraKey = await join('Вера')
    const open = async (name: string, key: string) => {
      const { token } = await api<{ token: string }>(server, `${rooms}/device`, key, {})
      const device = await Device.open(cdp, size, name)
      await device.goto(`${SITE}#/device/${room.roomId}/${token}?server=${encodeURIComponent(server.url)}`)
      await device.waitText('Открыть комнату здесь')
      await device.press('Открыть комнату здесь')
      await device.waitText('Участники')
      return device
    }
    const host = await open('Аня', hostKey)
    const borya = await open('Боря', boryaKey)
    const vera = await open('Вера', veraKey)

    // «Ваша позиция» после утверждения (#39): итог из строки выплат, без прикидки «если выиграет».
    // Снимки позиции на компьютере — ещё и на 1440 px
    const POSITION = 'section[aria-label="Ваша позиция"]'
    const position = async (device: Device, text: string) => {
      const seen = await device.waitIn(POSITION, text)
      if (seen.includes('если выиграет')) throw new Error(`После утверждения в «Вашей позиции» осталась прикидка:\n${seen}`)
    }
    const shotWide = async (device: Device, file: string) => {
      await device.shot(file)
      if (size.width >= 1024) await device.shotAt(EVENT_WIDTHS[2], file)
    }

    // «Повторить» (Р-58, #214) — только у прошедшего
    const REPEAT = `[...document.querySelectorAll('a.button')].find((b) => b.offsetParent !== null && b.innerText.trim() === 'Повторить')`
    const hasRepeat = (device: Device) => device.eval<boolean>(`!!${REPEAT}`)

    // Событие с приёмом на 3 секунды по часам сервера и ставками
    const event = async (key: string, condition: string, check: string, bets: [string, string, number][]) => {
      const closesAt = Date.now() + shift + 3000
      const { event } = await api<{ event: { id: string } }>(server, `${rooms}/events`, key, { condition, check, closesAt, expectedAt: closesAt + HOUR })
      for (const [k, outcome, amount] of bets) await api(server, `${rooms}/events/${event.id}/bets`, k, { outcome, amount })
      return { id: event.id, href: `${SITE}#/room/${room.roomId}/event/${event.id}` }
    }
    const pike = await event(boryaKey, 'Боря поймает щуку больше двух килограммов', 'Весы на причале, фото в общий чат', [
      [boryaKey, '1', 30000],
      [veraKey, '2', 50000],
    ])
    // Аня ставит на оба исхода — в позиции общая сумма и ставки по исходам
    const ten = await event(hostKey, 'К обеду клюнет хотя бы десять рыб', 'Считаем улов в ведре в 14:00', [
      [hostKey, '1', 40000],
      [boryaKey, '2', 60000],
      [hostKey, '2', 10000],
    ])
    const boat = await event(hostKey, 'Лодку на базе дадут без очереди', 'Кто первым придёт на базу — пишет в чат', [
      [boryaKey, '1', 20000],
      [veraKey, '1', 30000],
    ])
    shift += HOUR // приём закрыт у всех трёх

    // Автор (Боря) предлагает «Да» — выбор, подтверждение
    await borya.goto(pike.href)
    await borya.waitText('Исход ещё не предложен')
    if (await hasRepeat(borya)) throw new Error('«Повторить» у пула, который ждёт исхода')
    await borya.press('Да')
    await borya.press('Предложить исход')
    await borya.waitText('На согласие или возражение у ставивших — сутки')
    await borya.shot('24-predlozhit-iskhod')
    await confirmTwice(borya, 'возразить до')
    await borya.waitIn(POSITION, 'если выиграет — получите') // не утверждён — прикидка, как прежде
    await borya.waitIn('.steps [aria-current="step"]', 'Исход') // полоса шагов (#173): приём пройден
    await borya.shot('25-iskhod-predlozhen')

    // Вера ставила на «Нет» — возражает с причиной; у Бори появляется само (опрос раз в 5 с)
    await vera.goto(pike.href)
    await vera.waitText('возразить до')
    await vera.press('Возразить')
    await vera.press('Возразить')
    await vera.waitText('Нужна причина возражения')
    await vera.fill('Причина возражения', 'Взвешивали вместе с садком')
    await vera.press('Возразить')
    await vera.waitText('Возразить против „Да“?')
    await vera.waitIn('.modal', 'Возражение не отозвать; исход решит ведущий.')
    await confirmTwice(vera, 'Возражение: Вера (вы), Взвешивали вместе с садком')
    await vera.shot('26-vozrazhenie')
    await borya.waitText('Возражение: Вера, Взвешивали вместе с садком')

    // Ведущая не ставила — решает она
    await host.goto(pike.href)
    await host.waitText('решает ведущий')
    await host.press('Нет')
    await host.shot('27-reshenie-vedushchego')
    await host.press('Решить')
    await host.waitText('Утвердить „Нет“ решением ведущего?')
    await confirmTwice(host, 'Утверждён „Нет“ — ведущим')
    await position(host, 'Вы не ставили.')
    // Боря ставил 300 ₽ на «Да» — проиграл; Вера 500 ₽ на «Нет» — забрала банк
    await borya.waitText('Утверждён „Нет“ — ведущим')
    await position(borya, 'Утверждён „Нет“: вы поставили 300 ₽, получите 0 ₽ — итог −300 ₽')
    // Апелляции (#63): в «Рыбалке» судить некому — ставили Боря и Вера, ведущая решила возражение. Подать
    // её некому (#193, Р-53): шага «Апелляция» в полосе нет, спор на «Исходе», срок — без оговорки
    await borya.waitText('Апелляции нет: все участники заинтересованы.')
    await borya.waitIn('.steps [aria-current="step"]', 'Исход')
    const steps = await borya.waitIn('.steps', 'Окончательно')
    if (steps.includes('Апелляция')) throw new Error('«Рыбалка»: подать апелляцию некому, а в полосе шаг «Апелляция»:\n' + steps)
    const deadline = await borya.waitIn('.outcome', 'Окончательно ')
    if (deadline.includes('если до неё нет апелляции')) throw new Error('«Рыбалка»: подать апелляцию некому, а срок — с оговоркой:\n' + deadline)
    if (await hasRepeat(borya)) throw new Error('«Повторить» у пула, где ещё идёт неделя апелляции')
    await shotWide(borya, '28-utverzhden-vyplaty')
    await oneChatCall(borya, 'Пул без суда', ['Ставки', 'Условия', 'Исход']) // Р-64
    await vera.waitText('Утверждён „Нет“ — ведущим')
    await position(vera, 'Утверждён „Нет“: вы поставили 500 ₽, получите 800 ₽ — итог +300 ₽')
    await shotWide(vera, '28a-pozitsiya-vyigral')
    const objections = await borya.eval<number>(`[...document.querySelectorAll('.outcome-log > li')].filter((li) => li.innerText.startsWith('Возражение')).length`)
    if (objections !== 1) throw new Error('Двойное нажатие дало возражений: ' + objections)

    // Ведущая ставила — после возражения Бори голосует не ставившая Вера
    await api(server, `${rooms}/events/${ten.id}/propose`, hostKey, { outcome: '1' })
    await api(server, `${rooms}/events/${ten.id}/object`, boryaKey, { reason: 'Мальков не считаем' })
    await vera.goto(ten.href)
    await vera.waitText('голосуют не ставившие')
    await vera.waitText('проголосовали 0 из 1')
    await vera.press('Да')
    await vera.shot('29-golosovanie')
    await vera.press('Голосовать')
    await vera.waitText('Голосовать за „Да“?')
    await confirmTwice(vera, 'Утверждён „Да“ — голосованием')
    await vera.shot('30-utverzhden-golosovaniem')
    // Аня: 400 ₽ на «Да» и 100 ₽ на «Нет» — банк 1 100 ₽ целиком её
    await host.goto(ten.href)
    await host.waitText('Утверждён „Да“ — голосованием')
    await position(host, 'Утверждён „Да“: вы поставили 500 ₽, получите 1 100 ₽ — итог +600 ₽')
    await position(host, 'ваши ставки: „Да“ 400 ₽, „Нет“ 100 ₽')
    await shotWide(host, '30a-pozitsiya-neskolko-iskhodov')

    // Все ставили на «Да», «Да» и утверждён — сутки без возражений: без игры
    await api(server, `${rooms}/events/${boat.id}/propose`, hostKey, { outcome: '1' })
    shift += 25 * HOUR
    await vera.goto(boat.href)
    await vera.waitText('Утверждён „Да“ — без возражений')
    await vera.waitText('Без игры: ставки возвращены')
    await position(vera, 'Без игры — вам вернётся 300 ₽.')
    await shotWide(vera, '31-bez-igry')

    // Через 7 дней после утверждения — «Окончательно»: «получили», «вернулось»
    shift += 7 * 24 * HOUR
    await borya.waitText('Окончательно.')
    await position(borya, 'Утверждён „Нет“: вы поставили 300 ₽, получили 0 ₽ — итог −300 ₽')
    await shotWide(borya, '32-okonchatelno')
    await position(vera, 'Без игры — вам вернулось 300 ₽.')

    // «Повторить» прошедший пул (Р-58, #214). Боря — автор «Да / Нет»: кнопка рядом с «Уточнить», одной высоты
    const NOTE = 'Повтор: условия прежние, сроки сдвинуты. Проверьте условие — даты в тексте сами не меняются.'
    const repeatTall = async (device: Device, where: string) => {
      const heights = await device.eval<number[]>(
        `[...(${REPEAT}?.closest('.row').querySelectorAll('.button') ?? [])].map((b) => Math.round(b.getBoundingClientRect().height))`,
      )
      if (heights.length === 0 || heights.some((h) => h < 44 || h !== heights[0])) throw new Error(`${where} на ${size.width} px: ряд «Повторить» — ${heights.join(', ') || 'нет кнопки'}, а нужно не ниже 44 px и поровну`)
    }
    const noScroll = async (device: Device, where: string, width: number) => {
      const scroll = await device.eval<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')
      if (scroll > 0) throw new Error(`${where} на ${width} px: прокрутка вбок ${scroll} px`)
    }
    type Repeated = { condition: string; check: string; mode: string; own: string[]; subject: string }
    const repeated = async (device: Device, want: Repeated, closesAt?: number) => {
      await device.waitText(NOTE)
      const { closes, ...got } = await device.eval<Repeated & { closes: string }>(`(() => {
        const chosen = (name) => document.querySelector('input[name="' + name + '"]:checked')?.closest('label').innerText.trim() ?? ''
        const field = (label) => [...document.querySelectorAll('label')].find((l) => l.querySelector('span')?.textContent.trim() === label)?.querySelector('input, textarea')?.value ?? ''
        return {
          condition: field('Условие'),
          check: field('Как проверяем'),
          mode: chosen('mode'),
          own: [...document.querySelectorAll('.outcome-edit input')].map((i) => i.value),
          subject: chosen('subject'),
          closes: field('Приём ставок до'),
        }
      })()`)
      if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`«Повторить», ${device.name}: ${JSON.stringify(got)}, а ждали ${JSON.stringify(want)}`)
      const at = new Date(closes).getTime()
      if (!(at > Date.now() + shift)) throw new Error(`«Повторить», ${device.name}: «приём до» не впереди — ${closes}`)
      if (closesAt !== undefined && at !== Math.floor(closesAt / 60000) * 60000) throw new Error(`«Повторить», ${device.name}: «приём до» — ${closes}, а ждали ${new Date(closesAt).toString()}`)
      await noScroll(device, 'Форма «Повторить»', size.width)
    }
    await repeatTall(borya, 'Окончательный пул')
    await borya.press('Повторить')
    await repeated(borya, {
      condition: 'Боря поймает щуку больше двух килограммов',
      check: 'Весы на причале, фото в общий чат',
      mode: 'Да / Нет',
      own: [],
      subject: 'Никто',
    })

    // Свои исходы, приём — пять суток, предмет спора — Аня; завёл Боря, повторяет Вера: сроки — через неделю
    const DAY = 24 * HOUR
    const first = { condition: 'На новую удочку Ани первой клюнет…', check: 'Фото улова в общий чат до вечера', outcomes: ['Щука', 'Окунь', 'Карась или другая мирная рыба'] }
    const rodCloses = Date.now() + shift + 5 * DAY
    const { event: rod } = await api<{ event: { id: string } }>(server, `${rooms}/events`, boryaKey, {
      ...first,
      closesAt: rodCloses,
      expectedAt: rodCloses + 2 * HOUR,
      subject: room.memberId,
    })
    const rodHref = `${SITE}#/room/${room.roomId}/event/${rod.id}`
    await api(server, `${rooms}/events/${rod.id}/bets`, boryaKey, { outcome: '1', amount: 20000 })
    await api(server, `${rooms}/events/${rod.id}/bets`, veraKey, { outcome: '2', amount: 30000 })
    await vera.goto(rodHref)
    await vera.waitText('Приём ставок до')
    if (await hasRepeat(vera)) throw new Error('«Повторить» у пула, где идёт приём')
    shift += 5 * DAY + HOUR
    await api(server, `${rooms}/events/${rod.id}/propose`, boryaKey, { outcome: '2' })
    await api(server, `${rooms}/events/${rod.id}/agree`, veraKey, {})
    await vera.waitText('Окончательно.')
    await repeatTall(vera, 'Окончательный пул со своими исходами')
    await noScroll(vera, 'Пул с «Повторить»', size.width)
    await vera.shot('32a-povtorit-knopka')
    const again: Repeated = { condition: first.condition, check: first.check, mode: 'Свои варианты', own: first.outcomes, subject: 'Аня' }
    await vera.press('Повторить')
    await repeated(vera, again, rodCloses + 7 * DAY)
    // Переключили вид и вернулись — форма снова с повтором
    await vera.press('Лот')
    await vera.waitText('Лот — торг: кто даст больше к концу')
    if (await vera.eval<boolean>(`document.body.innerText.includes(${JSON.stringify(NOTE)})`)) throw new Error('Подсказка повтора пула — в форме лота')
    await vera.press('Пул')
    await repeated(vera, again, rodCloses + 7 * DAY)
    await vera.shot('32b-povtorit-forma')
    // Телефон — ещё и на 320 px: форма и экран пула с «Повторить» — без прокрутки вбок, надписи влезают
    if (size.width < 600) {
      const narrow = async (where: string) => {
        await noScroll(vera, where, 320)
        const bad = await vera.eval<string[]>(fits('.event .button, .event-form .button, .event-form > .hint, .outcome-edit .field > span', '.event-form .row'))
        if (bad.length > 0) throw new Error(`${where} на 320 px: ${bad.join('; ')}`)
      }
      await vera.resize({ name: '320', width: 320, height: 700 })
      await narrow('Форма «Повторить»')
      await vera.goto(rodHref)
      await vera.waitText('Повторить')
      await narrow('Пул с «Повторить»')
      await vera.press('Повторить')
      await vera.waitText(NOTE)
      await vera.resize(size)
    }
    // Отправить — новый пул: приём идёт, ставок нет, «Другое» — одно и последнее
    await vera.press('Завести событие')
    await vera.waitIn('.event-basis', 'Банк пока пуст')
    const sides = await vera.eval<string[]>(`[...document.querySelectorAll('.ticket-side-title')].map((s) => s.innerText.trim())`)
    if (sides.join('|') !== [...first.outcomes, 'Другое (ничего из перечисленного)'].join('|')) throw new Error('Повторённый пул: исходы ' + sides.join(', '))
    if (await hasRepeat(vera)) throw new Error('«Повторить» у только что заведённого пула')

    // Отменённый автором — тоже прошедший: «Повторить» есть. Событие на устройстве не нашлось — форма пустая
    const dropped = await event(hostKey, 'К вечеру распогодится', 'Смотрим на небо в 18:00', [])
    await api(server, `${rooms}/events/${dropped.id}/cancel`, hostKey, {})
    await borya.goto(dropped.href)
    await borya.waitText('отменено — ставки возвращены')
    await repeatTall(borya, 'Отменённый пул')
    await borya.goto(`${SITE}#/room/${room.roomId}/event/new?repeat=net-takogo`)
    await borya.waitText('Новый спор')
    if ((await borya.value('.event-form textarea')) !== '' || (await borya.eval<boolean>(`document.body.innerText.includes(${JSON.stringify(NOTE)})`))) {
      throw new Error('Повтор события, которого нет: форма не пустая')
    }

    // Согласие с исходом (Р-21). «Костёр»: ставили Боря и Вера, Боря предложил — у Веры «Согласны
    // 1 из 2» и кнопка; согласилась — все согласны, окончательно сразу. «Палатка»: ставили трое,
    // Аня предложила, Боря согласился, Вера молчит — у Бори «Вы согласны с исходом»
    const fire = await event(boryaKey, 'Костёр разведём с одной спички', 'Смотрим все вместе у мангала', [
      [boryaKey, '1', 20000],
      [veraKey, '2', 10000],
    ])
    const tent = await event(hostKey, 'Палатку поставим за десять минут', 'Засекаем на телефоне Ани', [
      [hostKey, '1', 10000],
      [boryaKey, '1', 10000],
      [veraKey, '2', 20000],
    ])
    shift += HOUR // приём закрыт у обоих
    await api(server, `${rooms}/events/${fire.id}/propose`, boryaKey, { outcome: '1' })
    await vera.goto(fire.href)
    await vera.waitText('Согласны 1 из 2 ставивших: Боря')
    await vera.shot('38-soglasny-1-iz-2')
    await vera.press('Согласиться с исходом')
    await vera.waitText('Согласие не отозвать. Когда согласятся все ставившие, исход утвердится сразу и станет окончательным.')
    await vera.waitIn('.modal', 'Соглашаясь, вы отказываетесь возразить и подать апелляцию.')
    await vera.shot('38a-soglasie-podtverzhdenie')
    await confirmTwice(vera, 'Все ставившие согласны — утверждён')
    await vera.waitText('Утверждён „Да“ — все ставившие согласны')
    await vera.waitText('Окончательно.')
    await position(vera, 'Утверждён „Да“: вы поставили 100 ₽, получили 0 ₽ — итог −100 ₽')
    await shotWide(vera, '39-vse-soglasny-okonchatelno')
    const agreements = await vera.eval<number>(`[...document.querySelectorAll('.outcome-log > li')].filter((li) => li.innerText.startsWith('Согласие')).length`)
    if (agreements !== 1) throw new Error('Двойное нажатие дало согласий: ' + agreements)

    await api(server, `${rooms}/events/${tent.id}/propose`, hostKey, { outcome: '1' })
    await api(server, `${rooms}/events/${tent.id}/agree`, boryaKey, {})
    await borya.goto(tent.href)
    await borya.waitText('Вы согласны с исходом.')
    await borya.waitText('Согласны 2 из 3 ставивших: Аня, Боря (вы)')
    if (await borya.eval<boolean>(`[...document.querySelectorAll('button')].some((b) => /Согласиться|Возразить/.test(b.innerText))`)) {
      throw new Error('У согласившегося остались кнопки «Согласиться» или «Возразить»')
    }
    await borya.shot('40-vy-soglasny')

    // Старая копия на устройстве (#49): события записаны до согласий — у исхода нет agreements.
    // Экран события не падает: копию не показывает, ждёт сервер — и открывает событие с сервера.
    // Комната закрыта на время правки: опрос не перепишет копию раньше, чем откроется событие
    await borya.goto(`${SITE}#/`)
    await borya.waitText('Рыбалка')
    await borya.editRooms(`(room.events || []).forEach((e) => { if (e.outcome) delete e.outcome.agreements })`)
    await borya.reload()
    await borya.waitText('Рыбалка')
    await borya.goto(tent.href)
    await borya.waitText('Вы согласны с исходом.')
    await borya.waitText('Согласны 2 из 3 ставивших: Аня, Боря (вы)')
    if (await borya.eval<boolean>(`document.body.innerText.includes('Что-то пошло не так')`)) throw new Error('Старая копия события уронила экран')
    await borya.shot('41-staraya-kopiya-sobytiya')

    // «Палатка»: ставили все, и ведущая тоже (#242) — окно возражения не обещает голосования, а говорит, как
    // будет; возразила — так и есть. Телефон — ещё и 320 и 360 px
    await vera.goto(tent.href)
    await vera.waitText('согласны или возразите?')
    await vera.press('Возразить')
    await vera.fill('Причина возражения', 'Колышки забивали уже после десяти минут')
    await vera.press('Возразить')
    const modal = await vera.waitIn('.modal', 'Голосовать и судить некому: все ставили или предмет спора. Ведущий сможет отменить событие с причиной.')
    if (modal.includes('исход решит')) throw new Error('Голосовать некому, а окно обещает решение:\n' + modal)
    for (const width of size.width < 600 ? [320, 360, size.width] : [size.width]) {
      await vera.resize({ ...size, name: String(width), width })
      await noScroll(vera, 'Окно возражения', width)
      const bad = await vera.eval<string[]>(fits('.modal, .modal p, .modal .button', '.modal .row'))
      if (bad.length > 0) throw new Error(`Окно возражения на ${width} px: ${bad.join('; ')}`)
    }
    await vera.resize(size)
    await vera.shot('42-vozrazit-golosovat-nekomu')
    await confirmTwice(vera, 'Голосовать некому: все ставили или предмет спора.')
    await vera.waitText('Судить некому')
  } finally {
    await server.close()
  }
}
