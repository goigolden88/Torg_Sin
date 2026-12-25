import { api, Device, fits, PASSWORD, pickPoint, SITE, sleep, type Cdp, type ServerModule, type Size } from './common.ts'

// «График итогов» в комнате больше шести человек (Р-57, #216). Свой запасной сервер с подставными часами.
// Комната «Велопоход» — 8 выдуманных участников, три пула со ставками всех восьмерых; исход каждого —
// согласием всех, окончательно сразу. Аня (вы) — четвёртая из восьми; у второго — имя в 30 знаков без
// пробелов; итоги почти равны у двух первых и у двух последних. Проверки — на ширине прогона, на телефоне
// ещё и на 320 px: семь подписей (три первых, три последних и своя), одна серая линия, одна своя; подписи не
// наезжают, не выходят за рисунок и за край окна, имя и сумма — как в «Итогах»; подсказка точки — целиком.
// Длинное имя в «Итогах» и в том же списке «Расчёта» — внутри строки и не на сумме; «Расчёт» — без прокрутки
// вбок на всех ширинах (на телефоне — ещё 360 и 320 px). Вторая комната, «Сборы» (#234), — короткие имена и длинное
// основание «по 1 пари, 1 лоту и 1 выбору»: имя и сумма — одной строкой в «Итогах» и «Расчёте»
const LONG = 'АлександрийКонстантинопольский' // 30 знаков — MAX_MEMBER_NAME (src/rules/room.ts), длиннее сервер не примет
const NAMES = ['Аня', 'Боря', 'Вера', LONG, 'Гена', 'Даша', 'Егор', 'Женя']

// Пулы: условие и ставки в рублях по порядку NAMES; плюс — на «Да», минус — на «Нет». Всегда выигрывает «Да»,
// а суммы на «Да» и на «Нет» равны — изменение итога равно ставке
const POOLS: [string, number[]][] = [
  ['Доедем до переправы раньше полудня', [1000, 6000, 3000, 5900, -4900, -5000, -4000, -2000]],
  ['Дождя не будет до самого вечера', [-500, -2000, 4000, 1000, 1500, -3000, -2000, 1000]],
  ['Ни одного прокола за весь день, даже если поедем через каменистый перевал', [2000, -1000, -2000, -1950, -4000, 1000, 3950, 2000]],
]

type Chart = {
  ends: string[]
  leads: string[]
  rest: number
  mine: number
  bad: string[]
}

export async function historyMany(cdp: Cdp, size: Size, startServer: ServerModule['startServer']) {
  console.log(`История, восемь участников, ${size.width} px`)
  if (LONG.length !== 30) throw new Error(`Длинное имя — ${LONG.length} знаков, а нужно 30`)
  const HOUR = 60 * 60 * 1000
  // Часы сервера — середина квартала: на его границе три пула попали бы в разные сезоны (Р-59)
  let shift = Date.UTC(2026, 10, 15, 9) - Date.now()
  const server = await startServer({ file: ':memory:', password: PASSWORD, port: 0, now: () => Date.now() + shift })
  try {
    const room = await api<{ roomId: string; invite: string; key: string }>(server, '/rooms', '', {
      password: PASSWORD,
      name: 'Велопоход',
      currency: 'RUB',
      hostName: NAMES[0],
    })
    const rooms = `/rooms/${room.roomId}`
    const keys = [room.key]
    for (const name of NAMES.slice(1)) {
      const j = await api<{ memberId: string; key: string }>(server, `${rooms}/join`, '', { invite: room.invite, name })
      await api(server, `${rooms}/admit`, room.key, { request: j.memberId })
      keys.push(j.key)
    }

    for (const [condition, bets] of POOLS) {
      if (bets.reduce((s, b) => s + b, 0) !== 0) throw new Error(`Пул «${condition}»: на «Да» и на «Нет» — не поровну`)
      const closesAt = Date.now() + shift + HOUR
      const { event } = await api<{ event: { id: string } }>(server, `${rooms}/events`, room.key, {
        condition,
        check: 'Смотрим все вместе на привале',
        closesAt,
        expectedAt: closesAt + HOUR,
      })
      for (const [i, bet] of bets.entries())
        await api(server, `${rooms}/events/${event.id}/bets`, keys[i], { outcome: bet > 0 ? '1' : '2', amount: Math.abs(bet) * 100 })
      shift += 3 * HOUR // приём закрыт
      await api(server, `${rooms}/events/${event.id}/propose`, keys[0], { outcome: '1' })
      for (const key of keys.slice(1)) await api(server, `${rooms}/events/${event.id}/agree`, key, {})
    }

    const host = await Device.open(cdp, size, 'Аня')
    const { token } = await api<{ token: string }>(server, `${rooms}/device`, room.key, {})
    await host.goto(`${SITE}#/device/${room.roomId}/${token}?server=${encodeURIComponent(server.url)}`)
    await host.waitText('Открыть комнату здесь')
    await host.press('Открыть комнату здесь')
    await host.waitText('Участники')
    await host.goto(`${SITE}#/room/${room.roomId}/history`)
    await host.waitIn('.totals-fold summary', `окончательных споров — ${POOLS.length}`)
    if (!(await host.eval<boolean>(`document.querySelector('.totals-fold').open`))) await host.eval(`document.querySelector('.totals-fold summary').click()`)
    await host.waitIn('.totals-ends', 'Аня (вы)')

    const check = async (width: number) => {
      const where = `График итогов, восемь участников, на ${width} px`
      await host.eval('document.fonts.ready.then(() => true)')
      await sleep(300) // раскладка подписей — после замера
      const chart = await host.eval<Chart>(`(() => {
        const text = (s) => s.replace(/\\s+/g, ' ').trim()
        const labels = [...document.querySelectorAll('.totals-end')]
        const plot = document.querySelector('.totals-chart .chart-plot').getBoundingClientRect()
        const fold = document.querySelector('.totals-fold').getBoundingClientRect()
        const bad = []
        // Рамка подписи — вместе с самим текстом: слово, вылезшее из блока, тоже считается
        const ends = labels.map((el) => {
          const range = document.createRange()
          range.selectNodeContents(el)
          const all = [el.getBoundingClientRect(), ...range.getClientRects()]
          return {
            text: text(el.innerText),
            left: Math.min(...all.map((r) => r.left)),
            right: Math.max(...all.map((r) => r.right)),
            top: Math.min(...all.map((r) => r.top)),
            bottom: Math.max(...all.map((r) => r.bottom)),
          }
        })
        ends.forEach((a, i) => {
          const at = ' «' + a.text + '» (' + [a.left, a.right, a.top - plot.top, a.bottom - plot.top].map(Math.round).join(', ') + '; рисунок ' + Math.round(plot.right) + ' × ' + Math.round(plot.height) + ')'
          if (a.top < plot.top - 0.5 || a.bottom > plot.bottom + 0.5) bad.push('подпись выше или ниже рисунка:' + at)
          if (a.left < plot.right - 0.5) bad.push('подпись на рисунке:' + at)
          if (a.right > Math.min(fold.right, innerWidth) + 0.5) bad.push('подпись за краем:' + at)
          for (const b of ends.slice(i + 1))
            if (a.bottom > b.top + 0.5 && b.bottom > a.top + 0.5 && a.right > b.left + 0.5 && b.right > a.left + 0.5) bad.push('подписи наезжают:' + at + ' и «' + b.text + '»')
        })
        const scroll = document.documentElement.scrollWidth - document.documentElement.clientWidth
        if (scroll > 0) bad.push('прокрутка вбок ' + scroll + ' px')
        return {
          ends: ends.map((e) => e.text),
          leads: [...document.querySelectorAll('.history-totals .lead-row')].map((r) =>
            text(r.querySelector('.lead-name').firstChild.textContent + (r.classList.contains('mine') ? ' (вы)' : '') + ' ' + r.querySelector('.lead-total strong').innerText)),
          rest: document.querySelectorAll('.totals-line-rest').length,
          mine: document.querySelectorAll('.totals-line-mine').length,
          bad,
        }
      })()`)
      const { ends, leads, bad } = chart
      const me = leads.findIndex((l) => l.startsWith('Аня (вы) '))
      if (leads.length !== 8 || me < 3 || me > 4) bad.push(`«Итоги»: ждали восьмерых и вас в середине — ${JSON.stringify(leads)}`)
      const expected = leads.filter((_, i) => i < 3 || i > 4 || i === me)
      if (ends.length !== 7 || JSON.stringify(ends) !== JSON.stringify(expected)) bad.push(`подписи ${JSON.stringify(ends)}, а по «Итогам» — ${JSON.stringify(expected)}`)
      if (chart.rest !== 1) bad.push(`серых линий без подписи — ${chart.rest}, а нужна одна`)
      if (chart.mine !== 1) bad.push(`своих линий — ${chart.mine}, а нужна одна`)

      // Касание последней точки (на компьютере — наведение): дата, спор, изменения всех восьми — целиком
      await pickPoint(host, 1, width >= 1024)
      const tip = (await host.waitIn('.totals-chart .chart-tip', 'Итоги в этом споре')).replace(/\s+/g, ' ')
      if (!/^\d\d\.\d\d\.\d{4} · Событие: Ни одного прокола за весь день/.test(tip)) bad.push(`подсказка — ${tip}`)
      for (const name of NAMES) if (!tip.includes(name)) bad.push(`в подсказке нет «${name}»`)
      if (!tip.includes('+3 950 ₽') || !tip.includes('−4 000 ₽')) bad.push(`в подсказке нет сумм — ${tip}`)
      bad.push(
        ...(await host.eval<string[]>(fits('.totals-fold summary, .totals-end, .totals-end-name, .totals-y span, .chart-tip, .chart-tip-head, .chart-key, .chart-key-title, .chart-key-chance', '.totals-fold'))),
        ...(await host.eval<string[]>(`(() => {
          const box = document.querySelector('.totals-chart .chart-tip').getBoundingClientRect()
          return [...document.querySelectorAll('.totals-chart .chart-tip *')]
            .filter((el) => { const r = el.getBoundingClientRect(); return r.left < box.left - 0.5 || r.right > box.right + 0.5 || r.top < box.top - 0.5 || r.bottom > box.bottom + 0.5 })
            .map((el) => 'вышло из подсказки: «' + el.innerText + '»')
        })()`)),
      )
      const scroll = await host.eval<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')
      if (scroll > 0) bad.push(`с подсказкой — прокрутка вбок ${scroll} px`)
      bad.push(...(await names('.history-totals')))
      await host.shot('122b-grafik-itogov-vosem')
      return bad.map((b) => `${where}: ${b}`)
    }

    // Общий список «место · имя · итог» (Leaders): имя — внутри своей строки и не на сумме, текст — вместе с рамкой
    const names = (list: string) =>
      host.eval<string[]>(`(() => {
        const bad = []
        const rows = [...document.querySelectorAll(${JSON.stringify(list)} + ' .lead-row')]
        if (rows.length !== 8) bad.push('строк с именами — ' + rows.length + ', а нужно 8')
        for (const row of rows) {
          const name = row.querySelector('.lead-name')
          const range = document.createRange()
          range.selectNodeContents(name)
          const text = [...range.getClientRects()]
          const box = row.getBoundingClientRect()
          const total = row.querySelector('.lead-total').getBoundingClientRect()
          const at = ' «' + name.innerText.replace(/\\s+/g, ' ').trim() + '»'
          // Рядом не встали — итог под именем (#234): налезание — только если пересеклись и по высоте
          if (text.some((r) => r.right > total.left + 0.5 && r.bottom > total.top + 0.5)) bad.push('имя на сумме:' + at)
          if (text.some((r) => r.right > box.right + 0.5)) bad.push('имя за краем строки:' + at)
          if (total.right > box.right + 0.5 || box.right > innerWidth + 0.5) bad.push('строка за краем:' + at)
        }
        return bad
      })()`)

    // «Расчёт»: тот же список с тем же именем и прокрутка всей страницы — длинное имя есть и в карточке «Кто
    // кому» (#228; сами карточки меряет часть long-name)
    const checkSettle = async (width: number) => {
      const bad = await names('.settle-all')
      if (!(await host.eval<string>(`[...document.querySelectorAll('.party-who')].map((w) => w.innerText).join(' ')`)).includes(LONG)) bad.push('в «Кто кому» нет длинного имени')
      const scroll = await host.eval<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')
      if (scroll > 0) bad.push(`прокрутка вбок ${scroll} px`)
      await host.shot('122c-raschet-vosem')
      return bad.map((b) => `Расчёт, восемь участников, на ${width} px: ${b}`)
    }

    // Огрехи — со всех ширин сразу
    const bad = await check(size.width)
    if (size.width < 600) {
      await host.resize({ name: '320', width: 320, height: 700 })
      bad.push(...(await check(320)))
      await host.resize(size)
    }
    await host.goto(`${SITE}#/room/${room.roomId}/settle`)
    await host.waitIn('.settle-all .lead-row', '₽')
    await host.eval('document.fonts.ready.then(() => true)')
    bad.push(...(await checkSettle(size.width)))
    if (size.width < 600) {
      for (const narrow of [{ name: '360', width: 360, height: 780 }, { name: '320', width: 320, height: 700 }]) {
        await host.resize(narrow)
        bad.push(...(await checkSettle(narrow.width)))
      }
      await host.resize(size)
    }

    // Вторая комната (#234): у каждого основание «по 1 пари, 1 лоту и 1 выбору» и имя до 10 букв. Пари — отметками
    // обеих сторон, лот — «Передал» и «Получил», выбор — получатель Аня, все вложили в «Ладогу»
    const MINUTE = 60 * 1000
    const market = await api<{ roomId: string; invite: string; key: string; memberId: string }>(server, '/rooms', '', { password: PASSWORD, name: 'Сборы', currency: 'RUB', hostName: 'Аня' })
    const base = `/rooms/${market.roomId}`
    const join = async (name: string) => {
      const j = await api<{ memberId: string; key: string }>(server, `${base}/join`, '', { invite: market.invite, name })
      await api(server, `${base}/admit`, market.key, { request: j.memberId })
      return j
    }
    const sasha = await join('Александра')
    const kostya = await join('Константин')
    const vera = await join('Вера')
    const closesAt = Date.now() + shift + 11 * MINUTE
    const lots: { id: string; seller: string; buyer: string }[] = []
    const deals: [{ key: string }, { key: string; memberId: string }, string, number, string, number][] = [
      [market, sasha, 'Соберёмся до полудня', 300000, 'Байдарка', 15000000],
      [kostya, vera, 'Все придут вовремя', 200000, 'Насос для лодки', 1000000],
    ]
    for (const [winner, loser, condition, amount, title, price] of deals) {
      const { offer } = await api<{ offer: { id: string } }>(server, `${base}/offers`, winner.key, { condition, check: 'Смотрим на часы', amount, odds: { a: 1, b: 1 }, to: loser.memberId, noGuarantor: true, closesAt, expectedAt: closesAt + HOUR })
      await api(server, `${base}/offers/${offer.id}/accept`, loser.key, {})
      for (const key of [winner.key, loser.key]) await api(server, `${base}/offers/${offer.id}/mark`, key, { winner: 'author' })
      const { lot } = await api<{ lot: { id: string } }>(server, `${base}/lots`, winner.key, { title, start: price, closesAt })
      await api(server, `${base}/lots/${lot.id}/bid`, loser.key, { amount: price })
      lots.push({ id: lot.id, seller: winner.key, buyer: loser.key })
    }
    const { choice } = await api<{ choice: { id: string } }>(server, `${base}/choices`, market.key, { question: 'Куда едем?', options: ['Ладога', 'Дача'], recipient: market.memberId, optionsUntil: closesAt, closesAt: closesAt + 11 * MINUTE })
    shift += 12 * MINUTE
    for (const { id, seller, buyer } of lots) {
      await api(server, `${base}/lots/${id}/handed`, seller, {})
      await api(server, `${base}/lots/${id}/received`, buyer, {})
    }
    for (const [key, amount] of [[sasha.key, 800000], [kostya.key, 700000], [vera.key, 500000]] as const) await api(server, `${base}/choices/${choice.id}/stake`, key, { option: '1', amount })
    shift += 12 * MINUTE

    const { token: marketToken } = await api<{ token: string }>(server, `${base}/device`, market.key, {})
    await host.goto(`${SITE}#/device/${market.roomId}/${marketToken}?server=${encodeURIComponent(server.url)}`)
    await host.waitText('Открыть комнату здесь')
    await host.press('Открыть комнату здесь')
    await host.waitText('Участники')
    // Имя и сумма — одной строкой, слова основания целые, части строки не налезают
    const short = (list: string) =>
      host.eval<string[]>(`(() => {
        const bad = []
        const lines = (node, start, end) => {
          const range = document.createRange()
          range.setStart(node, start)
          range.setEnd(node, end)
          return new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top))).size
        }
        const rows = [...document.querySelectorAll(${JSON.stringify(list)} + ' .lead-row')]
        if (rows.length !== 4) bad.push('строк — ' + rows.length + ', а нужно 4')
        for (const row of rows) {
          const at = ' «' + row.innerText.replace(/\\s+/g, ' ').trim() + '»'
          if (!at.includes('по 1 пари, 1 лоту и 1 выбору')) bad.push('основание не то:' + at)
          const name = row.querySelector('.member-link').firstChild
          if (lines(name, 0, name.length) !== 1) bad.push('имя не одной строкой:' + at)
          const sum = row.querySelector('.lead-total strong').firstChild
          if (lines(sum, 0, sum.length) !== 1) bad.push('сумма не одной строкой:' + at)
          const walk = document.createTreeWalker(row.querySelector('.lead-total .hint'), NodeFilter.SHOW_TEXT)
          for (let node = walk.nextNode(); node; node = walk.nextNode())
            for (const m of node.data.matchAll(/[^\\s]+/g)) if (lines(node, m.index, m.index + m[0].length) > 1) bad.push('слово разорвано, ' + m[0] + ':' + at)
          const [a, b] = ['.lead-name', '.lead-total'].map((s) => row.querySelector(s).getBoundingClientRect())
          if (a.right > b.left + 0.5 && a.bottom > b.top + 0.5) bad.push('имя на сумме:' + at)
        }
        const scroll = document.documentElement.scrollWidth - document.documentElement.clientWidth
        if (scroll > 0) bad.push('прокрутка вбок ' + scroll + ' px')
        return bad
      })()`)
    const screens = [
      ['history', '.history-totals', '122k-itogi-dlinnoe-osnovanie'],
      ['settle', '.settle-all', '122l-raschet-dlinnoe-osnovanie'],
    ]
    for (const [screen, list, shot] of screens) {
      await host.goto(`${SITE}#/room/${market.roomId}/${screen}`)
      await host.waitIn(`${list} .lead-row`, '+173 000 ₽')
      await host.eval('document.fonts.ready.then(() => true)')
      for (const at of size.width < 600 ? [size, { name: '360', width: 360, height: 640 }, { name: '320', width: 320, height: 568 }] : [size]) {
        await host.resize(at)
        const found = [...(await short(list)), ...(await host.eval<string[]>(fits(`${list} .lead-row, ${list} .lead-name, ${list} .lead-total`, list)))]
        bad.push(...found.map((b) => `Длинное основание, ${screen}, на ${at.width} px: ${b}`))
        await host.shot(shot)
      }
      await host.resize(size)
    }
    if (bad.length > 0) throw new Error(bad.join('\n'))
  } finally {
    await server.close()
  }
}
