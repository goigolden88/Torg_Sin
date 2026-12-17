// Рекламный ролик приложения (docs/ролик/сценарий.md): вертикальное видео 1080 × 1920 из живых экранов.
// Собирает сайт, поднимает vite preview и запасной сервер комнат в памяти с выдуманными данными (как
// npm run shots), ведёт «телефоны» в Chrome без окна по сценам из scripts/promo/story.ts — касания, набор
// и прокрутка пишутся кадрами, — затем ffmpeg собирает дубли и звук в promo/torgsin-promo.mp4 (не в репо):
// музыка считается по нотам, голос за кадром читает Piper (scripts/promo/sound.ts). Рядом —
// promo/torgsin-promo-music.mp4 (то же с одной музыкой) и promo/stills/*.png: ключевые экраны в полный рост
// телефона, без подписей.
// Нужны Chrome (как для снимков; свой путь — переменная CHROME) и ffmpeg; для голоса — Piper и русский голос
// в promo/voice/ (docs/ролик/сценарий.md), без них ролик выходит с одной музыкой. Сбой — код выхода 1.
//
// npm run promo — весь ролик.
// npm run promo -- pari settle — только названные сцены (проба после правки экрана): promo/proba.mp4.
// npm run promo -- --no-build — без пересборки сайта (dist/ уже свежий).
import type { ChildProcess } from 'node:child_process'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build, preview, runnerImport } from 'vite'
import { Cdp, launchChrome, type ServerModule } from './shots/common.ts'
import { edit, fileSize, Painter, startsOf } from './promo/film.ts'
import { fit, score, speak } from './promo/sound.ts'
import { PORT, type Take } from './promo/phone.ts'
import { SCENES, type Studio } from './promo/story.ts'

const OUT = 'promo'

async function main(): Promise<void> {
  const started = Date.now()
  const args = process.argv.slice(2)
  const names = args.filter((a) => !a.startsWith('--'))
  const unknown = names.filter((name) => !SCENES.some((s) => s.name === name))
  if (unknown.length) throw new Error(`Нет такой сцены: ${unknown.join(', ')}. Есть:\n` + SCENES.map((s) => `  ${s.name} — ${s.about}`).join('\n'))
  const chosen = names.length ? SCENES.filter((s) => names.includes(s.name)) : SCENES
  const work = join(OUT, 'work')
  const stills = join(OUT, 'stills')
  await rm(work, { recursive: true, force: true })
  await mkdir(work, { recursive: true })
  await mkdir(stills, { recursive: true })
  if (!args.includes('--no-build')) {
    console.log('Сборка сайта…')
    await build({ logLevel: 'warn' })
  }
  const { module } = await runnerImport<ServerModule>('./server/node/app.ts', { configFile: false, logLevel: 'warn' })
  const site = await preview({ preview: { port: PORT, strictPort: true }, logLevel: 'warn' })
  const profile = await mkdtemp(join(tmpdir(), 'torgsin-promo-'))
  let chrome: ChildProcess | null = null
  let cdp: Cdp | null = null
  try {
    const launched = await launchChrome(profile)
    chrome = launched.process
    cdp = await Cdp.connect(launched.url)
    const painter = await Painter.open(cdp)
    const takes: Take[] = []
    for (const scene of chosen) {
      console.log(`Сцена ${scene.name} — ${scene.about}`)
      const studio: Studio = { cdp, startServer: module.startServer, painter, work, stills }
      takes.push(...(await scene.shoot(studio)))
    }
    const file = join(OUT, names.length ? 'proba.mp4' : 'torgsin-promo.mp4')
    const musicFile = file.replace('.mp4', '-music.mp4')
    console.log('Голос…')
    const lines = await speak(takes, work)
    fit(takes, lines)
    console.log('Монтаж…')
    const starts = startsOf(takes)
    console.log('  раскладка: ' + takes.map((t, i) => `${starts[i].toFixed(1)} ${t.name}`).join(' · '))
    const picture = join(work, 'picture.mp4')
    const seconds = await edit(painter, takes, work, picture)
    console.log('Звук…')
    await score(picture, takes, lines, seconds, work, file, musicFile)
    const mb = async (f: string) => ((await fileSize(f)) / 1024 / 1024).toFixed(1)
    console.log(`Готово: ${file} — ${seconds.toFixed(1)} с, ${await mb(file)} МБ, дублей ${takes.length}, ${lines.length ? 'голос и музыка' : 'музыка, без голоса'}`)
    console.log(`        ${musicFile} — то же с одной музыкой, ${await mb(musicFile)} МБ`)
  } finally {
    if (cdp) {
      await cdp.send('Browser.close').catch(() => undefined)
      cdp.close()
    }
    chrome?.kill('SIGKILL')
    await site.close()
    await rm(profile, { recursive: true, force: true }).catch(() => undefined)
  }
  const total = Math.round((Date.now() - started) / 1000)
  console.log(`Всего: ${Math.floor(total / 60)} мин ${total % 60} с`)
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  },
)
