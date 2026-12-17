// Рекламный ролик приложения (docs/ролик/сценарий.md): вертикальное видео 1080 × 1920 из живых экранов.
// Собирает сайт, поднимает vite preview и запасной сервер комнат в памяти с выдуманными данными (как
// npm run shots), ведёт «телефоны» в Chrome без окна по сценам из scripts/promo/story.ts — касания, набор
// и прокрутка пишутся кадрами, — затем ffmpeg собирает дубли в promo/torgsin-promo.mp4 (не в репо).
// Рядом — promo/stills/*.png: ключевые экраны в полный рост телефона, без подписей.
// Нужны Chrome (как для снимков; свой путь — переменная CHROME) и ffmpeg. Сбой — код выхода 1.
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
import { edit, fileSize, Painter } from './promo/film.ts'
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
    console.log('Монтаж…')
    const seconds = await edit(painter, takes, work, file)
    const size = await fileSize(file)
    console.log(`Готово: ${file} — ${seconds.toFixed(1)} с, ${(size / 1024 / 1024).toFixed(1)} МБ, дублей ${takes.length}`)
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
