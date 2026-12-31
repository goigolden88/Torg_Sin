import { api, chatCall, confirmTwice, Device, FEED, fits, HISTORY_COUNT, PASSWORD, SITE, type Cdp, type ServerModule, type Size } from './common.ts'

// Пари (#52). Свой запасной сервер; комната «Дача 2026»: Аня — ведущая, Боря, Вера; на устройства —
// ссылкой для другого устройства. Пусто → Аня предлагает Боре «3 к 1, 300 ₽» (ведущая — сторона:
// гарант — Вера), двойное нажатие — одно пари → у Бори в списке с суммами обеих сторон → принимает с
// подтверждением → у Ани «принято» само. Открытое «2 к 1» → Боря делает встречное «1 к 3» → Аня
// видит, что встречное ждёт её ответа, принимает его — исходное «закрыто встречным». Отзыв своего
// до принятия. Список со всеми статусами; старая копия пари на устройстве — с сервера, не падение
export async function offers(cdp: Cdp, size: Size, startServer: ServerModule['startServer']) {
  console.log(`Пари, ${size.width} px`)
  const HOUR = 60 * 60 * 1000
  const server = await startServer({ file: ':memory:', password: PASSWORD, port: 0 })
  try {
    const room = await api<{ roomId: string; invite: string; key: string; memberId: string }>(server, '/rooms', '', {
      password: PASSWORD,
      name: 'Дача 2026',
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
    const open = async (name: string, key: string) => {
      const { token } = await api<{ token: string }>(server, `${rooms}/device`, key, {})
      const device = await Device.open(cdp, size, name, { clipboard: true })
      await device.goto(`${SITE}#/device/${room.roomId}/${token}?server=${encodeURIComponent(server.url)}`)
      await device.waitText('Открыть комнату здесь')
      await device.press('Открыть комнату здесь')
      await device.waitText('Участники')
      return device
    }
    const host = await open('Аня', room.key)
    const boryaPhone = await open('Боря', borya.key)
    const roomHref = `${SITE}#/room/${room.roomId}`
    const offerHref = (id: string) => `${SITE}#/room/${room.roomId}/offer/${id}`
    const LIST = FEED
    // Выбор в форме по номеру участника: подписи «Боря» и «Вера» есть и у «Кому», и у «Гаранта»
    const pick = (device: Device, name: string, value: string) =>
      device.eval(`document.querySelector('input[name="${name}"][value="${value}"]').click()`)
    const buttons = (device: Device) =>
      device.eval<string[]>(`[...document.querySelectorAll('button')].filter((b) => b.offsetParent !== null).map((b) => b.innerText.trim())`)
    // «Принять N» внизу экрана пари (#172): дождаться, пока откроется (до ответа сервера закрыта), и нажать
    // по началу — в сумме неразрывный пробел; похожая «Принять …» в ленте рядом — позже в разметке
    const accept = async (device: Device) => {
      await device.waitCount('.offer-ticket-pair > button:first-child:not(:disabled)', 1)
      await device.press('Принять')
    }
    const noScroll = async (device: Device, where: string) => {
      const scroll = await device.eval<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')
      if (scroll > 0) throw new Error(`${where} на ${size.width} px: прокрутка вбок ${scroll} px`)
    }
    // От 1280 px — «лента + открытое» (#169): лента комнаты слева от пари; уже — ленты рядом нет
    const columns = async (device: Device, where: string) => {
      const c = await device.eval<{ feed: { right: number } | null; open: { left: number } }>(`(() => {
        const feed = document.querySelector('.room-split-feed')
        return {
          feed: feed && feed.offsetParent !== null ? { right: feed.getBoundingClientRect().right } : null,
          open: { left: document.querySelector('.room-split-open').getBoundingClientRect().left },
        }
      })()`)
      const beside = !!c.feed && c.feed.right <= c.open.left + 1
      if (size.width >= 1280 ? !beside : !!c.feed) throw new Error(`${where} на ${size.width} px: раскладка ${JSON.stringify(c)}`)
    }

    await host.goto(roomHref)
    await host.waitText('Споров пока нет')
    await host.shot('43-pari-net')

    // «+ Спор» — «Новый спор» (#172): одна форма, вид — переключателем; по умолчанию — пул; формы лота и
    // выбора — в той же основе, поля прежние
    const kind = (device: Device) =>
      device.eval<string>(`[...document.querySelectorAll('.dispute-kinds [aria-pressed="true"]')].map((b) => b.innerText.trim()).join(',')`)
    await host.press('+ Спор')
    await host.waitText('Новый спор')
    await host.waitText('Приём ставок до')
    if ((await kind(host)) !== 'Пул') throw new Error('«Новый спор»: выбран вид ' + (await kind(host)))
    await noScroll(host, '«Новый спор»: пул')
    await host.shot('43a-novyy-spor-pul')
    // Дата исхода дальше года — тихая строка у поля; вернули дату — строки нет
    const farDate = async (label: string, where: string, file: string) => {
      const old = await host.eval<string>(
        `[...document.querySelectorAll('label')].find((l) => l.querySelector('span')?.textContent.trim() === ${JSON.stringify(label)}).querySelector('input').value`,
      )
      if (await host.eval<boolean>(`document.body.innerText.includes('год верный?')`)) throw new Error(`${where}: «год верный?» у близкой даты`)
      await host.fill(label, `${Number(old.slice(0, 4)) + 7}-06-15T12:00`)
      await host.waitIn('.times', ' лет — год верный?')
      for (const width of size.width < 600 ? [320, 360, size.width] : [size.width]) {
        if (width !== size.width) await host.resize({ ...size, name: String(width), width })
        await noScroll(host, `${where}, ${width} px: далёкая дата`)
        const bad = await host.eval<string[]>(fits('.times .field, .times .hint', '.none'))
        if (bad.length > 0) throw new Error(`${where} на ${width} px: ${bad.join('; ')}`)
      }
      await host.resize(size)
      await host.shot(file)
      await host.fill(label, old)
    }
    await farDate('Исход ожидается к', 'Новый пул', '43d-daleko-pul')
    await host.press('Лот')
    await host.waitText('Конец торга')
    await host.waitText('Название')
    await noScroll(host, '«Новый спор»: лот')
    await host.shot('43b-novyy-spor-lot')
    await host.press('Выбор')
    await host.waitText('Вклады до')
    await noScroll(host, '«Новый спор»: выбор')
    await host.shot('43c-novyy-spor-vybor')
    // Старый адрес вида — та же форма с нужным видом
    await host.goto(`${roomHref}/offer/new`)
    await host.waitText('Ваша сторона')
    if ((await kind(host)) !== 'Пари') throw new Error('Старый адрес пари: выбран вид ' + (await kind(host)))
    await host.goto(roomHref)
    await host.press('+ Спор')
    await host.press('Пари')

    // Адресное пари: Аня → Боря, «сбудется», 300 ₽ — короткая форма: кэфа, сроков и гаранта не видно, они —
    // одной строкой в «Ещё условия»
    await host.waitText('Ваша сторона')
    await host.fill('Условие', 'Боря подтянется 20 раз до конца месяца')
    await host.fill('Как проверяем', 'Видео в общий чат, считаем вместе')
    await host.fill('Ваша сумма, ₽', '300')
    await pick(host, 'offer-to', borya.memberId)
    if (await host.eval<boolean>(`!!document.querySelector('#offer-more')`)) throw new Error('«Ещё условия» раскрыты сразу')
    await host.waitIn('.more-toggle', 'кэф 1 к 1 · приём до')
    await host.waitIn('.more-toggle', 'гарант — выберите')
    await host.waitIn('.offer-summary', 'Вы ставите 300 ₽ на „сбудется“, соперник — 300 ₽ на „не сбудется“, банк 600 ₽ (кэф 1 к 1).')
    await noScroll(host, 'Короткая форма пари')
    await host.shot('44-novoe-pari')
    // «Ещё условия» — на месте: кэф 3 к 1, гарант — Вера (ведущая — сторона)
    await host.press('Ещё условия')
    await host.fill('Вы рискуете', '3')
    await host.fill('Соперник', '1')
    await host.waitText('Ведущий — сторона пари: выберите гаранта')
    await pick(host, 'offer-guarantor', vera.memberId)
    await host.waitIn('.more-toggle', 'кэф 3 к 1')
    await host.waitIn('.more-toggle', 'гарант Вера')
    await host.waitIn('.offer-summary', 'Вы ставите 300 ₽ на „сбудется“, соперник — 100 ₽ на „не сбудется“, банк 400 ₽ (кэф 3 к 1).')
    await noScroll(host, 'Форма пари: «Ещё условия»')
    await host.shot('44b-novoe-pari-eshchyo-usloviya')
    await farDate('Исход к', 'Новое пари', '44c-daleko-pari')
    await host.press('Предложить пари')
    await host.waitText('Предложить пари?')
    await host.waitIn('.modal', 'Вы ставите 300 ₽ на „сбудется“, соперник — 100 ₽ (кэф 3 к 1), банк 400 ₽.')
    await host.waitIn('.modal', 'Кому: Боря · гарант — Вера')
    await host.shot('44a-podtverzhdenie-pari')
    await confirmTwice(host, 'открыто — приём до')
    await host.waitText('Отозвать')
    const own = await buttons(host)
    if (own.some((b) => b.startsWith('Принять')) || own.includes('Встречное')) throw new Error('Автору видны «Принять» или «Встречное»: ' + own.join(', '))
    // Экран пари (#172): шаг «Приём», стороны крупно, «выиграете» — сумма соперника
    await host.waitIn('.steps [aria-current="step"]', 'Приём')
    await host.waitIn('.offer-sides', 'Аня (вы) — за „сбудется“')
    await host.waitIn('.offer-sides', 'выиграете — +100 ₽')
    await columns(host, 'Пари')
    await noScroll(host, 'Пари')
    await host.shot('45-pari-otkryto-avtor')

    // Боря видит пари в комнате — с суммами обеих сторон, принимает с подтверждением
    await boryaPhone.goto(roomHref)
    await boryaPhone.waitIn(LIST, 'Аня ставит 300 ₽ на „сбудется“, соперник — 100 ₽ (кэф 3 к 1), банк 400 ₽')
    await boryaPhone.waitIn(LIST, 'Пари · Аня → вам · приём до')
    await boryaPhone.waitIn(LIST, 'Принять 100 ₽')
    await boryaPhone.shot('46-spisok-pari')
    await boryaPhone.press('Боря подтянется 20 раз до конца месяца')
    // Входящее пари (#172): снизу — «Принять 100 ₽», «Встречное», «Не сейчас»; «выиграете» — сумма автора
    await boryaPhone.waitIn('.offer-ticket', 'Принять 100 ₽')
    await boryaPhone.waitIn('.offer-ticket', 'Встречное')
    await boryaPhone.waitIn('.offer-ticket', 'Не сейчас')
    await boryaPhone.waitIn('.offer-sides', 'Боря (вы) — за „не сбудется“')
    await boryaPhone.waitIn('.offer-sides', 'выиграете — +300 ₽')
    await noScroll(boryaPhone, 'Пари вам')
    await boryaPhone.shot('47-pari-adresatu')
    // «Позвать в чат» (#150): «Поделиться» у этого Chrome нет — сообщение со ссылкой на пари в буфере, «Скопировано»
    await chatCall(boryaPhone, `Аня предлагает пари: „Боря подтянется 20 раз до конца месяца“ — 3 к 1, 300 ₽. Принять или встречное: ${offerHref(await boryaPhone.eval<string>(`location.hash.split('/').pop()`))}`)
    await noScroll(boryaPhone, 'Пари: «Скопировано»')
    await boryaPhone.shot('47b-pozvat-v-chat')
    await accept(boryaPhone)
    await boryaPhone.waitIn('.modal', 'Вы ставите 100 ₽ против 300 ₽ — кэф 3 к 1, банк 400 ₽.')
    await boryaPhone.waitIn('.modal', 'Ваша сторона — „не сбудется“, Аня — „сбудется“.')
    await boryaPhone.shot('47a-prinyat-podtverzhdenie')
    await confirmTwice(boryaPhone, 'принято — ждём исхода к')
    const left = await buttons(boryaPhone)
    if (left.some((b) => b.startsWith('Принять') || ['Встречное', 'Отозвать'].includes(b))) throw new Error('У принятого пари остались кнопки: ' + left.join(', '))
    await boryaPhone.waitIn('.steps [aria-current="step"]', 'Исход')
    await boryaPhone.shot('48-pari-prinyato')
    await host.waitText('принято — ждём исхода к') // у Ани — само, опросом
    await host.waitText('Боря — за „не сбудется“, принято')

    // Открытое пари Ани — Боря делает встречное «1 к 3»: 100 ₽ против 300 ₽
    const closesAt = Date.now() + 24 * HOUR
    const { offer: wide } = await api<{ offer: { id: string } }>(server, `${rooms}/offers`, room.key, {
      condition: 'В субботу на рыбалке поймаем щуку',
      check: 'Фото улова в общий чат',
      odds: { a: 2, b: 1 },
      amount: 20000,
      closesAt,
      expectedAt: closesAt + 48 * HOUR,
      guarantor: vera.memberId,
    })
    await boryaPhone.goto(offerHref(wide.id))
    await boryaPhone.waitText('открытое — любой')
    await boryaPhone.press('Встречное')
    await boryaPhone.waitText('Встречное — новое пари, ответит автор — Аня')
    await boryaPhone.waitIn('.offer-summary', 'Вы ставите 100 ₽, Аня — 200 ₽, банк 300 ₽ (кэф 1 к 2).') // те же условия со своей стороны
    await boryaPhone.fill('Аня', '3')
    await boryaPhone.waitIn('.offer-summary', 'Вы ставите 100 ₽, Аня — 300 ₽, банк 400 ₽ (кэф 1 к 3).')
    await boryaPhone.shot('49-vstrechnoe-forma')
    await boryaPhone.press('Предложить встречное')
    await boryaPhone.waitText('Предложить встречное?')
    await boryaPhone.waitIn('.modal', 'Вы ставите 100 ₽ на „не сбудется“, Аня — 300 ₽ (кэф 1 к 3), банк 400 ₽.')
    await confirmTwice(boryaPhone, 'Встречное ждёт ответа автора — Аня.')
    await boryaPhone.shot('50-vstrechnoe-zhdyot')

    // Аня: у исходного — встречное ждёт её ответа; принимает его — исходное закрыто встречным
    await host.goto(offerHref(wide.id))
    await host.waitText('ждёт вашего ответа')
    await host.shot('51-vstrechnoe-u-avtora')
    await host.press('Боря предлагает встречное')
    await host.waitText('Встречное ждёт вашего ответа.')
    await accept(host)
    await host.waitIn('.modal', 'Вы ставите 300 ₽ против 100 ₽ — кэф 1 к 3, банк 400 ₽.')
    await confirmTwice(host, 'принято — ждём исхода к')
    await host.goto(offerHref(wide.id))
    await host.waitText('закрыто встречным')
    await host.waitText('Закрыто встречным (встречное — Боря): автор принял его')
    await host.shot('52-zakryto-vstrechnym')

    // Отозвать своё до принятия
    const { offer: revoked } = await api<{ offer: { id: string } }>(server, `${rooms}/offers`, room.key, {
      condition: 'Вера приедет на дачу раньше всех',
      check: 'Кто первым напишет «я на месте» в чат',
      side: 'no',
      odds: { a: 1, b: 1 },
      amount: 50000,
      to: borya.memberId,
      closesAt,
      expectedAt: closesAt + 24 * HOUR,
      guarantor: vera.memberId,
    })
    await host.goto(offerHref(revoked.id))
    await host.waitText('Отозвать')
    await host.press('Отозвать')
    await host.waitText('Отозвать пари?')
    await host.shot('53-otozvat-podtverzhdenie')
    await confirmTwice(host, 'Автор отозвал пари')
    await host.shot('53a-otozvano')

    // Лента (#169): открытые и принятые; отозванное и закрытое встречным — окончательные, внизу и в «Истории» (#72)
    await host.goto(roomHref)
    await host.waitIn(LIST, 'Пари · итог')
    await host.waitIn(HISTORY_COUNT, '2')
    await noScroll(host, 'Комната с пари')
    await host.shot('54-spisok-pari-vse')
    // Двойные нажатия не дали лишних пари: четыре — два через экран, два через сервер, встречное
    const seen = (await (await fetch(server.url + rooms, { headers: { Authorization: 'Bearer ' + room.key } })).json()) as { offers: unknown[] }
    if (seen.offers.length !== 4) throw new Error('Пари на сервере: ' + seen.offers.length + ', а ждали 4')

    // Старая копия на устройстве: пари записаны до исхода (Р-23) — без outcome. Экран не падает,
    // копию не показывает, а пари открывается с сервера
    await boryaPhone.goto(`${SITE}#/`)
    await boryaPhone.waitText('Дача 2026')
    await boryaPhone.editRooms(`(room.offers || []).forEach((o) => { delete o.outcome })`)
    await boryaPhone.reload()
    await boryaPhone.waitText('Дача 2026')
    await boryaPhone.goto(offerHref(wide.id))
    await boryaPhone.waitText('закрыто встречным')
    if (await boryaPhone.eval<boolean>(`document.body.innerText.includes('Что-то пошло не так')`)) throw new Error('Старая копия пари уронила экран')
  } finally {
    await server.close()
  }
}
