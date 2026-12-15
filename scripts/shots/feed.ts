import { api, Device, PASSWORD, SITE, sleep, type Cdp, type ServerModule, type Size } from './common.ts'

// Лента комнаты (#169, Р-50). Свой запасной сервер с подставными часами: комната Ани с пулом (ставки Ани
// и Бори), пари Бори Ане (ждёт её), пари Ани Боре, лотом Бори (лучшая ставка — Вера) и выбором Веры (идут
// вклады). У Ани: лента — «ждут вас» сверху рамкой, главное число и основание у каждой карточки; чипы
// «Ждут вас» и «Пари»; «+ Спор» — «Новый спор»; вкладка «Участники»; «Нет» с карточки пула — экран события
// с выбранным «Нет», на компьютере — лента слева. Без прокрутки вбок на 320 px; кнопки, чипы, вкладки — не
// ниже 44 px
const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE

export async function feed(cdp: Cdp, size: Size, startServer: ServerModule['startServer']) {
  console.log(`Лента комнаты, ${size.width} px`)
  let shift = 0
  const now = () => Date.now() + shift
  const server = await startServer({ file: ':memory:', password: PASSWORD, port: 0, now })
  try {
    const room = await api<{ roomId: string; invite: string; key: string; memberId: string }>(server, '/rooms', '', {
      password: PASSWORD,
      name: 'Шашлыки на даче',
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
    await join('Гена')

    // Выбор Веры: варианты — 11 минут, дальше вклады
    const { choice } = await api<{ choice: { id: string } }>(server, `${rooms}/choices`, vera.key, {
      question: 'Куда едем в мае?',
      options: ['Ладога', 'Карелия'],
      optionsUntil: now() + 11 * MINUTE,
      closesAt: now() + 22 * MINUTE,
    })
    shift += 12 * MINUTE
    await api(server, `${rooms}/choices/${choice.id}/stake`, vera.key, { option: '1', amount: 80000 })
    await api(server, `${rooms}/choices/${choice.id}/stake`, borya.key, { option: '2', amount: 50000 })

    const day = now() + 24 * HOUR
    const { event } = await api<{ event: { id: string } }>(server, `${rooms}/events`, vera.key, {
      condition: 'В субботу на даче будет дождь',
      check: 'Фото неба в полдень в общий чат',
      closesAt: day,
      expectedAt: day + HOUR,
    })
    await api(server, `${rooms}/events/${event.id}/bets`, room.key, { outcome: '1', amount: 30000 })
    await api(server, `${rooms}/events/${event.id}/bets`, borya.key, { outcome: '2', amount: 45000 })
    await api(server, `${rooms}/offers`, borya.key, {
      condition: 'Гена не опоздает на электричку',
      check: 'Фото на перроне',
      odds: { a: 1, b: 1 },
      amount: 20000,
      to: room.memberId,
      guarantor: vera.memberId,
      closesAt: day,
      expectedAt: day + HOUR,
    })
    await api(server, `${rooms}/offers`, room.key, {
      condition: 'Боря подтянется 20 раз',
      check: 'Видео на турнике',
      odds: { a: 3, b: 1 },
      amount: 30000,
      to: borya.memberId,
      guarantor: vera.memberId,
      closesAt: day,
      expectedAt: day + HOUR,
    })
    const { lot } = await api<{ lot: { id: string } }>(server, `${rooms}/lots`, borya.key, { title: 'Велосипед «Кама»', start: 100000, closesAt: now() + 3 * HOUR })
    await api(server, `${rooms}/lots/${lot.id}/bid`, vera.key, { amount: 150000 })

    const { token } = await api<{ token: string }>(server, `${rooms}/device`, room.key, {})
    const anya = await Device.open(cdp, size, 'Аня')
    await anya.goto(`${SITE}#/device/${room.roomId}/${token}?server=${encodeURIComponent(server.url)}`)
    await anya.press('Открыть комнату здесь')
    await anya.waitText('Велосипед «Кама»')
    await anya.waitText('Куда едем в мае?')

    const noScroll = async (where: string) => {
      const scroll = await anya.eval<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')
      if (scroll > 0) throw new Error(`${where} на ${size.width} px: прокрутка вбок ${scroll} px`)
    }
    // Чипы, кнопки карточек и вкладки не ниже 44 px
    const tall = async (where: string) => {
      const low = await anya.eval<string[]>(
        `[...document.querySelectorAll('.feed-chip, .feed-action, .room-tab, .new-dispute')].filter((el) => el.offsetParent !== null && el.getBoundingClientRect().height < 43.5).map((el) => el.innerText)`,
      )
      if (low.length) throw new Error(`${where}: ниже 44 px — ${low.join(', ')}`)
    }
    const cards = () => anya.eval<string[]>(`[...document.querySelectorAll('.dispute-feed .feed-title')].filter((el) => el.offsetParent !== null).map((el) => el.innerText)`)
    const text = (selector: string) => anya.eval<string>(`(document.querySelector(${JSON.stringify(selector)})?.innerText ?? '').replace(/[\\u00a0\\u202f]/g, ' ')`)

    // Все споры одной лентой: пари Ане — сверху, рамкой «ждут вас»; дальше — по ближайшему сроку
    await anya.waitIn('.feed-card.is-waiting', 'Боря предлагает вам пари')
    const all = await cards()
    if (all.length !== 5) throw new Error('В ленте не 5 споров: ' + all.join(' | '))
    if (all[0] !== 'Гена не опоздает на электричку') throw new Error('Сверху не пари, которое ждёт Аню: ' + all.join(' | '))
    if (all.indexOf('Куда едем в мае?') > all.indexOf('Велосипед «Кама»')) throw new Error('Выбор (10 мин) ниже лота (3 ч): ' + all.join(' | '))
    const pool = await text('.feed-card[aria-label="В субботу на даче будет дождь"]')
    for (const want of ['40 %', 'банк 750 ₽, на „Да“ 300 ₽ — коэффициент 2,5 · ставок: 2', 'вы: 300 ₽ на „Да“']) {
      if (!pool.includes(want)) throw new Error(`В карточке пула нет «${want}»:\n${pool}`)
    }
    const bike = await text('.feed-card[aria-label="Велосипед «Кама»"]')
    for (const want of ['1 500 ₽', 'лучшая · Вера', 'Перебить: 1 600 ₽']) if (!bike.includes(want)) throw new Error(`В карточке лота нет «${want}»:\n${bike}`)
    const trip = await text('.feed-card[aria-label="Куда едем в мае?"]')
    for (const want of ['800 ₽', 'лидер · „Ладога“']) if (!trip.includes(want)) throw new Error(`В карточке выбора нет «${want}»:\n${trip}`)
    const mine = await text('.feed-card[aria-label="Гена не опоздает на электричку"]')
    for (const want of ['200 ₽ к 200 ₽', 'Принять 200 ₽']) if (!mine.includes(want)) throw new Error(`В карточке пари нет «${want}»:\n${mine}`)
    await noScroll('Лента')
    await tall('Лента')
    await anya.shot('F1-lenta')

    // Фильтры: «Ждут вас» — только пари Ане; «Пари» — только пари
    await anya.press('Ждут вас')
    await sleep(200)
    const waiting = await cards()
    if (waiting.join(' | ') !== 'Гена не опоздает на электричку') throw new Error('«Ждут вас»: ' + waiting.join(' | '))
    await anya.shot('F2-zhdut-vas')
    await anya.press('Пари')
    await sleep(200)
    const offers = await cards()
    if (offers.length !== 2 || offers.some((t) => !['Гена не опоздает на электричку', 'Боря подтянется 20 раз'].includes(t))) throw new Error('«Пари»: ' + offers.join(' | '))
    await anya.shot('F3-pari')
    await anya.press('Все')

    // «+ Спор» — «Новый спор»: вид — переключателем вверху формы (#172); «Закрыть» — снова в комнату
    await anya.press('+ Спор')
    await anya.waitIn('.dispute-kinds', 'Выбор')
    await anya.shot('F4-novyy-spor')
    await anya.press('Закрыть')
    await anya.waitText('Участники')

    // Вкладка «Участники»: управление комнатой
    await anya.press('Участники')
    await anya.waitText('Скачать копию комнаты')
    await anya.waitText('Пригласить')
    await noScroll('Участники')
    await tall('Участники')
    await anya.shot('F5-uchastniki')

    // «Нет» с карточки пула — экран события, в ставке выбрано «Нет»; на компьютере лента — слева
    await anya.press('Споры')
    await anya.waitText('Велосипед «Кама»')
    await anya.press('Нет')
    await anya.waitText('Сумма, ₽')
    await anya.waitText('На исход')
    // В билете ставки (#170) у исхода — название и коэффициент: сверяем название
    const picked = await anya.eval<string>(
      `[...document.querySelectorAll('input[name="bet-outcome"]')].find((i) => i.checked)?.parentElement?.querySelector('.ticket-side-title')?.innerText.trim() ?? ''`,
    )
    if (picked !== 'Нет') throw new Error('В ставке выбран не «Нет»: ' + picked)
    const split = await anya.eval<{ feed: { left: number; right: number } | null; open: { left: number } }>(`(() => {
      const feed = document.querySelector('.room-split-feed')
      const box = feed && feed.offsetParent !== null ? feed.getBoundingClientRect() : null
      return { feed: box && { left: box.left, right: box.right }, open: { left: document.querySelector('.room-split-open').getBoundingClientRect().left } }
    })()`)
    if (size.width >= 1280) {
      if (!split.feed || split.feed.right > split.open.left) throw new Error('На компьютере лента не слева от спора: ' + JSON.stringify(split))
      await anya.waitIn('.room-split-feed .feed-card.is-current', 'В субботу на даче будет дождь')
    } else if (split.feed) throw new Error('На телефоне рядом со спором видна лента')
    await noScroll('Событие из ленты')
    await anya.shot('F6-sobytie-iz-lenty')

    // Узкий телефон, 320 px: лента без прокрутки вбок
    if (size.width < 600) {
      await anya.resize({ name: '320', width: 320, height: 700 })
      await anya.goto(`${SITE}#/room/${room.roomId}`)
      await anya.waitText('Велосипед «Кама»')
      await noScroll('Лента на 320 px')
    }
  } finally {
    await server.close()
  }
}
