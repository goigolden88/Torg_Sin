import { api, Device, FEED, PASSWORD, SITE, sleep, type Cdp, type ServerModule, type Size } from './common.ts'

// Длинное имя (#228, Р-63): в карточках «Кто кому», кнопках выбора и ленте переносится, а не вылезает. Свой
// запасной сервер с подставными часами. Комната «Велопоход»: у ведущей и у одного из участников — имена в 30
// знаков без пробелов; Аня должна ведущей («Вы → имя»), ведущая — Вере («имя → вам», часть переведена и ждёт
// ответа). Замеры — на 320, 360 и 390 px или на 1280 px: текст внутри своей кнопки или карточки с отступом от
// края, не на сумме, сумма — одной строкой, прокрутки вбок нет, нажимаемое — не ниже 44 px. Комната «Пикник» —
// только короткие имена: кнопки прежней высоты, слова не разорваны
const LONG = 'АлександрийКонстантинопольский' // 30 знаков — MAX_MEMBER_NAME (src/rules/room.ts), длиннее сервер не примет
const LONG_TOO = 'ВладиславаПреображенскаяЗорина'
const LONGS = [LONG, LONG_TOO]

// Замеры — в странице. Рамки самого текста (Range), а не блока: слово, вылезшее из блока, тоже видно
const PAGE = `
  const LONGS = ${JSON.stringify(LONGS)}
  const say = (el) => '«' + el.innerText.replace(/\\s+/g, ' ').trim().slice(0, 70) + '»'
  const seen = (el) => el.offsetParent !== null
  const long = (el) => LONGS.some((n) => el.textContent.includes(n))
  const rects = (range) => [...range.getClientRects()].filter((r) => r.width > 0)
  const textOf = (el) => {
    const range = document.createRange()
    range.selectNodeContents(el)
    const all = rects(range)
    return { left: Math.min(...all.map((r) => r.left)), right: Math.max(...all.map((r) => r.right)), top: Math.min(...all.map((r) => r.top)), bottom: Math.max(...all.map((r) => r.bottom)) }
  }
  const lines = (list) => new Set(list.map((r) => Math.round(r.top))).size
  // Слова, разорванные посередине; длинным именам это можно
  const torn = (el) => {
    const out = []
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    for (let node = walk.nextNode(); node; node = walk.nextNode())
      for (const m of node.data.matchAll(/[^\\s]+/g)) {
        if (LONGS.some((n) => m[0].includes(n))) continue // и с запятой после имени
        const range = document.createRange()
        range.setStart(node, m.index)
        range.setEnd(node, m.index + m[0].length)
        if (lines(rects(range)) > 1) out.push(m[0])
      }
    return out
  }
  const bad = []
  const scroll = document.documentElement.scrollWidth - document.documentElement.clientWidth
  if (scroll > 0) bad.push('прокрутка вбок ' + scroll + ' px')
`

// Кнопки выбора: names — какие вопросы формы (name у input) обязаны быть на экране с длинным именем
const chips = (names: string[]) => `(() => {
  ${PAGE}
  for (const name of ${JSON.stringify(names)})
    if (![...document.querySelectorAll('.chip')].some((c) => seen(c) && long(c) && c.querySelector('input').name === name)) bad.push('нет кнопки с длинным именем: ' + name)
  for (const el of document.querySelectorAll('.chip span')) {
    if (!seen(el)) continue
    const box = el.getBoundingClientRect()
    const text = textOf(el)
    const gap = { left: text.left - box.left, right: box.right - text.right, top: text.top - box.top, bottom: box.bottom - text.bottom }
    const at = ' ' + say(el) + ' (' + Math.round(box.width) + ' × ' + Math.round(box.height) + '; до края ' + Object.values(gap).map((g) => g.toFixed(1)).join(', ') + ')'
    if (gap.left < 8 || gap.right < 8) bad.push('текст у края кнопки или за ним:' + at)
    if (long(el) && (gap.top < 4.5 || gap.bottom < 4.5)) bad.push('нет отступа сверху или снизу:' + at)
    if (box.height < 43.5) bad.push('кнопка ниже 44 px:' + at)
    if (box.left < -0.5 || box.right > innerWidth + 0.5) bad.push('кнопка за краем окна:' + at)
    const words = torn(el)
    if (words.length) bad.push('слово разорвано (' + words.join(', ') + '):' + at)
  }
  return bad
})()`

// Кнопки без длинных имён — той же высоты, что до переноса имён: по самой высокой в ряду, строка — 1,45 шрифта,
// не ниже 44 px (одна строка — 44, две — 48,4, четыре — 94,8)
const HEIGHTS = `(() => {
  ${PAGE}
  const rows = new Map()
  for (const el of document.querySelectorAll('.chip span')) {
    if (!seen(el)) continue
    const range = document.createRange()
    range.selectNodeContents(el)
    const box = el.getBoundingClientRect()
    const key = Math.round(box.top)
    rows.set(key, [...(rows.get(key) ?? []), { el, height: box.height, lines: lines(rects(range)) }])
  }
  for (const row of rows.values()) {
    const want = Math.max(44, Math.max(...row.map((c) => c.lines)) * 23.2 + 2)
    for (const c of row) if (Math.abs(c.height - want) > 0.5) bad.push('высота кнопки ' + c.height + ', а была ' + want.toFixed(1) + ': ' + say(c.el))
  }
  return bad
})()`

// Карточки «Кто кому»: head — начало или конец строки имени («Вы → …» или «… → вам»)
const parties = (head: string) => `(() => {
  ${PAGE}
  const card = [...document.querySelectorAll('.party')].find((c) => c.querySelector('.party-who').innerText.replace(/\\s+/g, ' ').trim() === ${JSON.stringify(head)})
  if (!card) return [...bad, 'нет карточки «${head}»']
  const box = card.getBoundingClientRect()
  const who = textOf(card.querySelector('.party-who'))
  const sum = card.querySelector('.party-sum')
  const range = document.createRange()
  range.selectNodeContents(sum)
  const total = textOf(sum)
  if (lines(rects(range)) !== 1) bad.push('сумма разорвана: ' + say(sum))
  if (who.right > total.left + 0.5 && who.left < total.right - 0.5 && who.bottom > total.top + 0.5 && who.top < total.bottom - 0.5) bad.push('имя на сумме: ' + say(card))
  for (const el of card.querySelectorAll('.party-who, .party-sum, .hint, button')) {
    const text = textOf(el)
    if (text.left < box.left + 8 || text.right > box.right - 8) bad.push('за краем карточки: ' + say(el) + ' на ' + Math.round(text.right - box.right) + ' px')
    if (torn(el).length) bad.push('слово разорвано (' + torn(el).join(', ') + '): ' + say(el))
  }
  for (const b of card.querySelectorAll('button')) {
    const r = b.getBoundingClientRect()
    if (r.height < 43.5 || r.left < box.left || r.right > box.right || r.top < who.bottom) bad.push('кнопка не на месте: ' + say(b))
  }
  return bad
})()`

// Лента: любой текст карточек с длинным именем — внутри карточки; шаг и «Ждёт вас» с ним обязаны быть
const FEED_CARDS = `(() => {
  ${PAGE}
  for (const line of ['.feed-step', '.feed-waiting'])
    if (![...document.querySelectorAll(line)].some((el) => seen(el) && long(el))) bad.push('в ленте нет длинного имени: ' + line)
  for (const el of document.querySelectorAll('.feed-card .feed-open > *, .feed-card .feed-main > *')) {
    if (!seen(el)) continue
    const box = el.closest('.feed-card').getBoundingClientRect()
    const text = textOf(el)
    if (text.left < box.left + 8 || text.right > box.right - 8) bad.push('за краем карточки: ' + say(el) + ' на ' + Math.round(text.right - box.right) + ' px')
    if (el.matches('.feed-step, .feed-waiting') && torn(el).length) bad.push('слово разорвано (' + torn(el).join(', ') + '): ' + say(el))
  }
  return bad
})()`

export async function longName(cdp: Cdp, size: Size, startServer: ServerModule['startServer']) {
  console.log(`Длинное имя, ${size.width} px`)
  for (const name of LONGS) if (name.length !== 30) throw new Error(`Длинное имя «${name}» — ${name.length} знаков, а нужно 30`)
  const HOUR = 60 * 60 * 1000
  let shift = 0
  const server = await startServer({ file: ':memory:', password: PASSWORD, port: 0, now: () => Date.now() + shift })
  const widths: Size[] = size.width < 600 ? [{ name: '320', width: 320, height: 700 }, { name: '360', width: 360, height: 780 }, size] : [size]
  const bad: string[] = []
  try {
    type Member = { memberId: string; key: string }
    const makeRoom = async (name: string, names: string[]) => {
      const room = await api<Member & { roomId: string; invite: string }>(server, '/rooms', '', { password: PASSWORD, name, currency: 'RUB', hostName: names[0] })
      const members: Member[] = [room]
      for (const member of names.slice(1)) {
        const j = await api<Member>(server, `/rooms/${room.roomId}/join`, '', { invite: room.invite, name: member })
        await api(server, `/rooms/${room.roomId}/admit`, room.key, { request: j.memberId })
        members.push(j)
      }
      return { id: room.roomId, members }
    }
    const trip = await makeRoom('Велопоход', [LONG, 'Аня', 'Вера', 'Боря', LONG_TOO])
    const [host, anya, vera, , other] = trip.members
    const rooms = `/rooms/${trip.id}`

    const offer = async (key: string, body: object, takerKey?: string) => {
      const closesAt = Date.now() + shift + HOUR
      const { offer } = await api<{ offer: { id: string } }>(server, `${rooms}/offers`, key, { closesAt, expectedAt: closesAt + HOUR, odds: { a: 1, b: 1 }, ...body })
      if (takerKey) await api(server, `${rooms}/offers/${offer.id}/accept`, takerKey, {})
      return offer.id
    }
    const mark = (id: string, key: string, winner: 'author' | 'taker') => api(server, `${rooms}/offers/${id}/mark`, key, { winner })
    const lost = await offer(host.key, { condition: 'Доедем до переправы раньше полудня', check: 'Время на переправе', amount: 12500000, to: anya.memberId, guarantor: other.memberId }, anya.key)
    const won = await offer(vera.key, { condition: 'Дождя не будет до самого вечера', check: 'Смотрим на привале', amount: 9000000, to: host.memberId, guarantor: other.memberId }, host.key)
    const split = await offer(anya.key, { condition: 'Обойдёмся без единого прокола', check: 'Считаем камеры вечером', amount: 50000, to: vera.memberId, guarantor: other.memberId }, vera.key)
    const { lot } = await api<{ lot: { id: string } }>(server, `${rooms}/lots`, anya.key, { title: 'Велосипедная сумка на раму', start: 100000, closesAt: Date.now() + shift + HOUR })
    await api(server, `${rooms}/lots/${lot.id}/bid`, other.key, { amount: 150000 })
    shift += 3 * HOUR // «исход к» настал, торг кончился
    for (const key of [host.key, anya.key]) await mark(lost, key, 'author')
    for (const key of [vera.key, host.key]) await mark(won, key, 'author')
    await api(server, `${rooms}/transfers`, host.key, { to: vera.memberId, amount: 4000000 })
    // Гарант отказался — стороны называют нового
    await mark(split, anya.key, 'author')
    await mark(split, vera.key, 'taker')
    await api(server, `${rooms}/offers/${split}/decline`, other.key, {})
    // Лента: пари вам и пари двух длинных имён, предмет спора — длинное имя
    await offer(host.key, { condition: 'Костёр разожжём с одной спички', check: 'Считаем спички', amount: 30000, to: anya.memberId, guarantor: vera.memberId })
    await offer(host.key, { condition: 'Проснётся раньше всех', check: 'Кто первым выйдет к костру', side: 'no', amount: 30000, to: other.memberId, guarantor: vera.memberId, subject: other.memberId })

    const claim = async (device: Device, roomId: string, key: string) => {
      const { token } = await api<{ token: string }>(server, `/rooms/${roomId}/device`, key, {})
      await device.goto(`${SITE}#/device/${roomId}/${token}?server=${encodeURIComponent(server.url)}`)
      await device.waitText('Открыть комнату здесь')
      await device.press('Открыть комнату здесь')
      await device.waitText('Участники')
    }
    const roomHref = `${SITE}#/room/${trip.id}`
    // Замер на всех ширинах; огрехи — со всех экранов сразу. Снимок — на ширине прогона
    const measure = async (device: Device, where: string, script: string, shot?: string) => {
      await device.eval('document.fonts.ready.then(() => true)')
      for (const w of widths) {
        await device.resize(w)
        await sleep(200)
        bad.push(...(await device.eval<string[]>(script)).map((b) => `${where}, ${w.width} px: ${b}`))
        if (shot && (w.width === 320 || w === size)) await device.shot(shot)
      }
      await device.resize(size)
    }

    // «Кто кому» в обе стороны
    const anyaPhone = await Device.open(cdp, size, 'Аня')
    await claim(anyaPhone, trip.id, anya.key)
    await anyaPhone.goto(`${roomHref}/settle`)
    await anyaPhone.waitIn('.party', '125 000 ₽')
    await measure(anyaPhone, 'Расчёт, «Вы → имя»', parties(`Вы → ${LONG}`), '230-raschet-vy-dolzhny')
    const veraPhone = await Device.open(cdp, size, 'Вера')
    await claim(veraPhone, trip.id, vera.key)
    await veraPhone.goto(`${roomHref}/settle`)
    await veraPhone.waitIn('.party.waits', 'Не получал')
    await measure(veraPhone, 'Расчёт, «имя → вам»', parties(`${LONG} → вам`), '231-raschet-vam-dolzhny')

    // Лента комнаты
    await anyaPhone.goto(roomHref)
    await anyaPhone.waitIn(FEED, `победитель — ${LONG_TOO}`)
    await anyaPhone.waitIn(FEED, `Пари · ${LONG} → ${LONG_TOO}`)
    await measure(anyaPhone, 'Лента', FEED_CARDS, '232-lenta')

    // Формы: пари — всё открыто, потом выбраны длинные имена (они же — в подсказках и строке условий)
    const pick = (device: Device, name: string, value: string) => device.eval(`document.querySelector('input[name="${name}"][value="${value}"]').click()`)
    const OFFER = ['offer-to', 'offer-guarantor', 'offer-subject']
    await anyaPhone.goto(`${roomHref}/offer/new`)
    await anyaPhone.waitText('Ваша сторона')
    await anyaPhone.press('Ещё условия')
    await anyaPhone.waitText('Без гаранта — разойдётесь, решит суд')
    // Надпись целиком, с пробелами: замеры ниже текста не видят
    await anyaPhone.waitText(`Ведущий — ${LONG}`)
    await measure(anyaPhone, 'Новое пари', chips(OFFER), '233-novoe-pari')
    await pick(anyaPhone, 'offer-to', other.memberId)
    await pick(anyaPhone, 'offer-subject', other.memberId)
    await anyaPhone.waitText(`Предмет спора — ${LONG_TOO}`)
    await measure(anyaPhone, 'Новое пари, выбраны длинные имена', chips(OFFER))
    await anyaPhone.goto(`${roomHref}/choice/new`)
    await anyaPhone.waitText('Получатель')
    await pick(anyaPhone, 'choice-recipient', host.memberId)
    await measure(anyaPhone, 'Новый выбор', chips(['choice-recipient']), '234-novyy-vybor')
    await anyaPhone.goto(`${roomHref}/event/new`)
    await anyaPhone.waitText('Предмет спора')
    await measure(anyaPhone, 'Новое событие', chips(['subject']), '235-novoe-sobytie')

    // «Назовите нового гаранта» у пари
    await anyaPhone.goto(`${roomHref}/offer/${split}`)
    await anyaPhone.waitText('Назвать гарантом')
    await measure(anyaPhone, 'Новый гарант', chips(['offer-nominee']), '236-novyy-garant')

    // «Для кого» — у ведущей: своё длинное имя с «(вы)» и чужое
    const hostPhone = await Device.open(cdp, size, 'Ведущая')
    await claim(hostPhone, trip.id, host.key)
    await hostPhone.goto(`${roomHref}/members`)
    await hostPhone.press('Ссылка для другого устройства')
    await hostPhone.waitText('Для кого')
    await pick(hostPhone, 'device-member', other.memberId)
    await measure(hostPhone, 'Ссылка для другого устройства', chips(['device-member']), '237-dlya-kogo')

    // Короткие имена — как раньше
    const picnic = await makeRoom('Пикник', ['Аня', 'Боря', 'Вера', 'Гена'])
    await claim(anyaPhone, picnic.id, picnic.members[1].key)
    await anyaPhone.goto(`${SITE}#/room/${picnic.id}/offer/new`)
    await anyaPhone.waitText('Ваша сторона')
    await anyaPhone.press('Ещё условия')
    await anyaPhone.waitText('гарант Аня (ведущий)')
    await anyaPhone.waitText('Без гаранта — разойдётесь, решит суд')
    await measure(anyaPhone, 'Новое пари, короткие имена', chips([]), '238-korotkie-imena')
    await measure(anyaPhone, 'Новое пари, короткие имена', HEIGHTS)

    if (bad.length > 0) throw new Error(bad.join('\n'))
  } finally {
    await server.close()
  }
}
