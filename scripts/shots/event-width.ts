import { api, CONTENT_MAX, Device, EVENT_WIDTHS, PASSWORD, pickSide, PLACEMENT, SITE, SIZES, sleep, type Cdp, type Placement, type ServerModule } from './common.ts'

// Событие и «Новое событие» на компьютере (#30, #38): на 1024–2560 px, меню развёрнуто и свёрнуто,
// карточка — во всю ширину области справа от меню (не шире --content-max), область — по центру;
// списка комнат нет, у события «Назад» есть, у формы — «Закрыть» (#172); график и выплаты — внутри карточки, таблицей. Событие (#169) —
// «лента + открытое»: вся раскладка во всю область, слева лента комнаты, событие — одной колонкой.
// «Новое событие» от 1280 px — две колонки: правая (исходы и сроки) — справа от левой, её верх — не
// ниже середины левой. Уже — одна под другой.
// Событие с графиком и утверждённым исходом с выплатами — на своём сервере с подставными часами
export async function eventWidth(cdp: Cdp, startServer: ServerModule['startServer']) {
  console.log('Ширина события на компьютере')
  const HOUR = 60 * 60 * 1000
  let shift = 0
  const server = await startServer({ file: ':memory:', password: PASSWORD, port: 0, now: () => Date.now() + shift })
  try {
    const room = await api<{ roomId: string; invite: string; key: string }>(server, '/rooms', '', {
      password: PASSWORD,
      name: 'Рыбалка',
      currency: 'RUB',
      hostName: 'Аня',
    })
    const rooms = `/rooms/${room.roomId}`
    const j = await api<{ memberId: string; key: string }>(server, `${rooms}/join`, '', { invite: room.invite, name: 'Боря' })
    await api(server, `${rooms}/admit`, room.key, { request: j.memberId })
    const closesAt = Date.now() + 3000
    const { event } = await api<{ event: { id: string } }>(server, `${rooms}/events`, room.key, {
      condition: 'К обеду клюнет хотя бы десять рыб',
      check: 'Считаем улов в ведре в 14:00',
      closesAt,
      expectedAt: closesAt + HOUR,
    })
    await api(server, `${rooms}/events/${event.id}/bets`, room.key, { outcome: '1', amount: 40000 })
    await sleep(700) // точки графика — порознь по времени
    await api(server, `${rooms}/events/${event.id}/bets`, j.key, { outcome: '2', amount: 60000 })
    shift += HOUR // приём закрыт
    await api(server, `${rooms}/events/${event.id}/propose`, room.key, { outcome: '1' })
    shift += 25 * HOUR // сутки без возражений — утверждён, выплаты

    const { token } = await api<{ token: string }>(server, `${rooms}/device`, room.key, {})
    const host = await Device.open(cdp, SIZES[0], 'Аня')
    await host.goto(`${SITE}#/device/${room.roomId}/${token}?server=${encodeURIComponent(server.url)}`)
    await host.waitText('Открыть комнату здесь')
    await host.press('Открыть комнату здесь')
    await host.waitText('Участники')
    const eventHref = `${SITE}#/room/${room.roomId}/event/${event.id}`
    const newHref = `${SITE}#/room/${room.roomId}/event/new`
    await host.goto(eventHref)
    await host.waitText('Утверждён „Да“ — без возражений')
    await host.waitCount('.payouts', 1)
    await host.waitCount('.chart-plot', 1)
    // Телефон — как было
    const phone = await host.eval<Placement>(PLACEMENT)
    if (phone.scroll > 0) throw new Error('Событие на 390 px: прокрутка вбок ' + JSON.stringify(phone))
    await host.shot('33-sobytie-shirina')

    const problems: string[] = []
    const check = async (where: string, width: number, event: boolean) => {
      const p = await host.eval<Placement>(PLACEMENT)
      console.log(`  ${where}: ${JSON.stringify(p)}`)
      if (Math.abs(p.card - p.room) > 1) problems.push(`${where}: ширина ${p.card}, а область ${p.room}`)
      if (p.room > CONTENT_MAX + 1) problems.push(`${where}: область ${p.room} шире ${CONTENT_MAX}`)
      if (Math.abs(p.gapLeft - p.gapRight) > 2) problems.push(`${where}: не по центру — слева ${p.gapLeft}, справа ${p.gapRight}`)
      if (p.list) problems.push(`${where}: виден список комнат`)
      // У события — «Назад», у формы «Новый спор» (#172) — «Закрыть»
      if (event && !p.back) problems.push(`${where}: нет «Назад»`)
      if (!event && !p.close) problems.push(`${where}: нет «Закрыть»`)
      if (p.scroll > 0) problems.push(`${where}: прокрутка вбок ${p.scroll} px`)
      if (!p.inside) problems.push(`${where}: условие, колонки, график или выплаты вылезают из карточки`)
      if (!p.table) problems.push(`${where}: выплаты не таблицей`)
      const { left, right, position } = p
      if (!left || !right || (event && !position)) return void problems.push(`${where}: нет колонок или «Вашей позиции»`)
      // Событие (#169) — одной колонкой; от 1280 px — «лента + открытое»: слева лента комнаты
      if (event) {
        if ((width >= 1280) !== p.feed) problems.push(`${where}: лента комнаты слева от события ${p.feed ? 'есть' : 'нет'}, а нужна от 1280 px`)
        if (right.top < left.bottom) problems.push(`${where}: рядом с лентой колонки события должны идти одна под другой`)
      } else if (width >= 1280) {
        const edge = event && position ? Math.max(left.right, position.right) : left.right
        if (right.left < edge) problems.push(`${where}: правая колонка (${right.left}) не справа от левой (${edge})`)
        if (right.top > (left.top + left.bottom) / 2) problems.push(`${where}: правая колонка начинается ниже середины левой`)
        const share = left.width / (left.width + right.width)
        if (event && Math.abs(share - 0.55) > 0.02) problems.push(`${where}: левая колонка — ${Math.round(share * 100)} %, а нужно ≈ 55 %`)
      } else if (right.top < left.bottom) problems.push(`${where}: до 1280 px колонки должны идти одна под другой`)
    }
    const nav = (collapsed: boolean) =>
      host.eval(`(() => {
        if (document.querySelector('.app').classList.contains('nav-collapsed') !== ${collapsed}) document.querySelector('.nav-toggle').click()
      })()`)
    const open = async (href: string, text: string) => {
      await host.goto(href)
      await host.waitText(text)
    }

    for (const size of EVENT_WIDTHS) {
      await host.resize(size)
      for (const collapsed of [false, true]) {
        await nav(collapsed)
        await sleep(200)
        const menu = collapsed ? 'меню свёрнуто' : 'меню развёрнуто'
        await open(eventHref, 'Утверждён „Да“ — без возражений')
        await host.waitCount('.chart-plot', 1)
        await check(`событие, ${size.width} px, ${menu}`, size.width, true)
        if (!collapsed && size.width !== 1536) await host.shot('33-sobytie-shirina')
        if (collapsed && size.width === 1440) await host.shot('34-sobytie-shirina-menu-svernuto')
        await open(newHref, 'Приём ставок до')
        await check(`новое событие, ${size.width} px, ${menu}`, size.width, false)
        if (!collapsed && size.width === 1440) await host.shot('35-novoe-sobytie-shirina')
      }
      await nav(false)
    }
    // Комната — во всю область (#167): списка комнат рядом нет, комнаты — в меню слева
    for (const size of [SIZES[1], EVENT_WIDTHS[2], EVENT_WIDTHS[5]]) {
      await host.resize(size)
      await open(`${SITE}#/room/${room.roomId}`, 'Участники')
      const split = await host.eval<{ list: boolean; menu: boolean; detail: number; room: number; scroll: number }>(`(() => {
        const detail = document.querySelector('.rooms .detail')
        const main = document.querySelector('.main')
        const style = getComputedStyle(main)
        return {
          list: document.querySelector('.rooms .list').offsetParent !== null,
          menu: [...document.querySelectorAll('.nav-rooms a')].some((a) => a.offsetParent !== null && a.getAttribute('aria-current') === 'page'),
          detail: Math.round(detail.getBoundingClientRect().width),
          room: Math.round(main.getBoundingClientRect().width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)),
          scroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        }
      })()`)
      console.log(`  комната, ${size.width} px: ${JSON.stringify(split)}`)
      if (split.list) problems.push(`комната, ${size.width} px: рядом с комнатой — список комнат`)
      if (!split.menu) problems.push(`комната, ${size.width} px: открытой комнаты нет в меню`)
      if (Math.abs(split.detail - split.room) > 1) problems.push(`комната, ${size.width} px: открытое ${split.detail}, а область ${split.room}`)
      if (split.room > CONTENT_MAX + 1) problems.push(`комната, ${size.width} px: область ${split.room} шире ${CONTENT_MAX}`)
      if (split.scroll > 0) problems.push(`комната, ${size.width} px: прокрутка вбок ${split.scroll} px`)
      if (size.width === 1440) await host.shot('37-komnata-shirina')
    }
    if (problems.length) throw new Error('Раскладка события:\n' + problems.join('\n'))

    // Пул, приём идёт (#170): вероятность крупно, строка основания, билет ставки — на телефоне у низа
    // экрана, на компьютере справа от ленты под спором; ставки с фильтром и порядком, «Условия».
    // Ставки: Боря 350 ₽ на «Нет», Аня 300 ₽ на «Да», Боря 100 ₽ на «Нет» — банк 750 ₽
    const DAY = 24 * HOUR
    const rainAt = Date.now() + shift + DAY
    const rain = await api<{ event: { id: string } }>(server, `${rooms}/events`, room.key, {
      condition: 'В субботу на даче будет дождь',
      check: 'Кто на даче — в полдень присылает фото неба в общий чат',
      closesAt: rainAt,
      expectedAt: rainAt + DAY,
    })
    const bet = (key: string, outcome: string, amount: number) => api(server, `${rooms}/events/${rain.event.id}/bets`, key, { outcome, amount })
    await bet(j.key, '2', 35000)
    await sleep(50) // время ставок — порознь
    await bet(room.key, '1', 30000)
    await sleep(50)
    await bet(j.key, '2', 10000)
    const rainHref = `${SITE}#/room/${room.roomId}/event/${rain.event.id}`
    const amounts = () => host.eval<string[]>(`[...document.querySelectorAll('.feed-row')].map((r) => r.children[1].innerText.replace(/\\u00a0/g, ' '))`)
    const expect = (what: string, got: unknown, want: unknown) => {
      if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`Пул: ${what} — ${JSON.stringify(got)}, а ждали ${JSON.stringify(want)}`)
    }
    for (const size of SIZES) {
      await host.resize(size)
      await nav(false)
      // Через комнату: тот же адрес экран не открывает заново — сумма и выбор с прошлой ширины остались бы
      await open(`${SITE}#/room/${room.roomId}`, 'Участники')
      await open(rainHref, 'В субботу на даче будет дождь')
      await host.waitIn('.event-basis', 'Банк 750 ₽ · на „Да“ 300 ₽ — коэф 2,5 · на „Нет“ 450 ₽ — коэф 1,67')
      await host.waitIn('.chances', '40 %')
      await host.waitIn('.chances', '60 %')
      // Билет — виден без прокрутки: на телефоне прижат к низу экрана, на компьютере — справа от ленты, под спором
      const ticket = await host.eval<{ top: number; bottom: number; left: number; screen: number; main: number; feed: number | null }>(`(() => {
        scrollTo(0, 0)
        const t = document.querySelector('form.ticket').getBoundingClientRect()
        const feed = document.querySelector('.room-split-feed')
        return {
          top: Math.round(t.top),
          bottom: Math.round(t.bottom),
          left: Math.round(t.left),
          screen: innerHeight,
          main: Math.round(document.querySelector('.event-main').getBoundingClientRect().top),
          feed: feed && feed.offsetParent !== null ? Math.round(feed.getBoundingClientRect().right) : null,
        }
      })()`)
      console.log(`  билет, ${size.width} px: ${JSON.stringify(ticket)}`)
      if (ticket.bottom > ticket.screen + 1 || ticket.top < 0) throw new Error(`Пул на ${size.width} px: билет не виден без прокрутки ${JSON.stringify(ticket)}`)
      if (size.width < 600 && ticket.screen - ticket.bottom > 1) throw new Error(`Пул на ${size.width} px: билет не у низа экрана ${JSON.stringify(ticket)}`)
      if (size.width >= 1280 && (ticket.feed === null || ticket.left < ticket.feed || ticket.top < ticket.main)) {
        throw new Error(`Пул на ${size.width} px: билет не справа от ленты под спором ${JSON.stringify(ticket)}`)
      }
      // Билет: «Нет», +500 — выигрыш до нажатия; +100 — пересчитался
      await pickSide(host, 'Нет')
      await host.press('+500')
      expect('сумма после +500', await host.value('form.ticket input.input'), '500')
      const win500 = await host.waitIn('.ticket-win', 'Если выиграет „Нет“ — получите ≈')
      await host.press('+100')
      expect('сумма после +100', await host.value('form.ticket input.input'), '600')
      const win600 = await host.waitIn('.ticket-win', 'Если выиграет „Нет“ — получите ≈')
      if (win500 === win600) throw new Error('Пул: выигрыш в билете не пересчитался после +100: ' + win600)
      await host.shot('33a-pul-bilet')
      // Ставки: новые сверху; «Нет» — только на «Нет»; «Больше» — крупные сверху; выбор держится между опросами
      expect('ставки, новые сверху', await amounts(), ['100 ₽ на „Нет“', '300 ₽ на „Да“', '350 ₽ на „Нет“'])
      await host.press('Нет 2')
      expect('ставки на «Нет»', await amounts(), ['100 ₽ на „Нет“', '350 ₽ на „Нет“'])
      await host.press('Больше')
      expect('ставки на «Нет», больше сверху', await amounts(), ['350 ₽ на „Нет“', '100 ₽ на „Нет“'])
      await host.shot('33b-pul-stavki-filtr')
      await sleep(6000) // опрос сервера — раз в 5 с
      expect('ставки после опроса', await amounts(), ['350 ₽ на „Нет“', '100 ₽ на „Нет“'])
      await host.press('Все 3')
      expect('все ставки, больше сверху', await amounts(), ['350 ₽ на „Нет“', '300 ₽ на „Да“', '100 ₽ на „Нет“'])
      await host.press('Мои 1')
      expect('мои ставки', await amounts(), ['300 ₽ на „Да“'])
      // «Условия»: как проверяем, автор, сроки
      await host.press('Условия')
      await host.waitText('Как проверяем')
      await host.waitIn('.terms', 'Кто на даче — в полдень присылает фото неба в общий чат')
      await host.waitIn('.terms', 'Уточнений нет.')
      await host.shot('33c-pul-usloviya')
      // 320 px: без прокрутки вбок
      if (size.width < 600) {
        await host.resize({ name: '320', width: 320, height: 700 })
        await open(rainHref, 'В субботу на даче будет дождь')
        const scroll = await host.eval<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')
        if (scroll > 0) throw new Error(`Пул на 320 px: прокрутка вбок ${scroll} px`)
      }
    }
  } finally {
    await server.close()
  }
}
