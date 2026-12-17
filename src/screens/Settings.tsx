// «Настройки» по группам (Р-50, #175; макет — экран «Настройки»): «Внешний вид» — тема; «Это устройство» —
// где ссылка для другого устройства и копия комнаты (у каждой комнаты — во вкладке «Участники»; загрузки
// копии на сайте нет); «Сервер» — адрес сервера комнат с проверкой связи (Р-02) и пароль компании на
// устройстве, свёрнуто (Fold); «О приложении» — «Что нового» с версией и точкой «новое», «Справка»,
// «Сообщить об ошибке или идее» (форма отзыва, #203), «Сборка» — когда собран сайт и его коммит (#192)
import { useState, type FormEvent } from 'react'
import { DEFAULT_SERVER, healthUrl } from '../rules/address'
import { isHealth, PROTOCOL_VERSION } from '../rules/protocol'
import type { SavedRoom } from '../store/db'
import { getPassword, getServer, setPassword, setServer } from '../settings'
import { getTheme, setTheme, THEME_CHOICES, type ThemeChoice } from '../theme'
import { buildStamp } from './buildStamp'
import { latestVersion } from './changes'
import { Fold } from './Fold'
import { closedLast } from './memberParts'
import { CHANGES } from './newsText'
import { membersHref } from './RoomView'

type Check = { state: 'idle' } | { state: 'busy' } | { state: 'ok'; text: string } | { state: 'fail'; text: string }

export function Settings({ rooms, fresh }: { rooms: SavedRoom[] | null; fresh: boolean }) {
  const [theme, setThemeState] = useState(getTheme)

  function chooseTheme(choice: ThemeChoice) {
    setTheme(choice)
    setThemeState(choice)
  }

  const version = latestVersion(CHANGES)
  return (
    <div className="screen page">
      <h1 className="page-title">Настройки</h1>
      <section className="set-group" aria-labelledby="set-look">
        <h2 className="set-head" id="set-look">
          Внешний вид
        </h2>
        <div className="set-body">
          <div className="set-row set-theme">
            <span className="set-label">Тема</span>
            <div className="seg" role="group" aria-label="Тема">
              {THEME_CHOICES.map((c) => (
                <button key={c.value} className="seg-button" type="button" aria-pressed={theme === c.value} onClick={() => chooseTheme(c.value)}>
                  {c.label}
                </button>
              ))}
            </div>
            <p className="hint set-note">Тема — на этом устройстве. «Как в системе» — как на телефоне или компьютере: сменится там — сменится и здесь.</p>
          </div>
        </div>
      </section>

      <section className="set-group" aria-labelledby="set-device">
        <h2 className="set-head" id="set-device">
          Это устройство
        </h2>
        <div className="set-body">
          <div className="set-row">
            <p className="hint set-note">
              «Ссылка для другого устройства» и «Скачать копию комнаты» — у каждой комнаты свои: во вкладке «Участники» комнаты.
            </p>
          </div>
          {rooms && rooms.length > 0 ? (
            closedLast(rooms).map((r) => (
              <a key={r.id} className="set-row set-link" href={membersHref(r.id)}>
                <span className="set-label">{String(r.name ?? '')}</span>
                <span className="set-value">
                  Участники <span aria-hidden="true">›</span>
                </span>
              </a>
            ))
          ) : (
            <div className="set-row">
              <p className="hint set-note">{rooms ? 'Комнат на этом устройстве пока нет.' : 'Читаю комнаты устройства…'}</p>
            </div>
          )}
        </div>
      </section>

      <section className="set-group" aria-labelledby="set-server">
        <h2 className="set-head" id="set-server">
          Сервер
        </h2>
        <Fold title="Адрес и пароль компании">
          <ServerBlock />
        </Fold>
      </section>

      <section className="set-group" aria-labelledby="set-about">
        <h2 className="set-head" id="set-about">
          О приложении
        </h2>
        <div className="set-body">
          <a className="set-row set-link" href="#/news" aria-label={`Что нового, версия ${version}` + (fresh ? ', есть новое' : '')}>
            <span className="set-label">Что нового</span>
            <span className="set-value">
              версия {version}
              {fresh && <span className="news-dot" aria-hidden="true" />}
              <span aria-hidden="true">›</span>
            </span>
          </a>
          <a className="set-row set-link" href="#/help">
            <span className="set-label">Справка</span>
            <span className="set-value" aria-hidden="true">
              ›
            </span>
          </a>
          <a className="set-row set-link" href="#/feedback">
            <span className="set-label">Сообщить об ошибке или идее</span>
            <span className="set-value" aria-hidden="true">
              ›
            </span>
          </a>
          <div className="set-row">
            <span className="set-label">Сборка</span>
            <span className="set-value set-build">{buildStamp(__BUILD_TIME__, __BUILD_COMMIT__)}</span>
          </div>
        </div>
      </section>
    </div>
  )
}

// Адрес сервера комнат и проверка связи (Р-02); пароль компании на устройстве
function ServerBlock() {
  const [server, setServerState] = useState(getServer)
  const [draft, setDraft] = useState(server === DEFAULT_SERVER ? '' : server)
  const [error, setError] = useState('')
  const [check, setCheck] = useState<Check>({ state: 'idle' })
  const [password, setPasswordState] = useState(getPassword)

  function forgetPassword() {
    setPassword('')
    setPasswordState('')
  }

  function save(e: FormEvent) {
    e.preventDefault()
    if (!setServer(draft)) {
      setError('Это не адрес сервера. Пример: torg.example.com')
      return
    }
    setError('')
    const next = getServer()
    setServerState(next)
    setDraft(next === DEFAULT_SERVER ? '' : next)
    setCheck({ state: 'idle' })
  }

  async function probe() {
    setCheck({ state: 'busy' })
    try {
      const started = Date.now()
      const r = await fetch(healthUrl(server), { cache: 'no-store' })
      const body: unknown = await r.json()
      if (!isHealth(body)) throw new Error('bad')
      const ms = Date.now() - started
      if (body.v !== PROTOCOL_VERSION) {
        setCheck({ state: 'fail', text: `Сервер на связи, но протокол ${body.v}, а у сайта ${PROTOCOL_VERSION} — обновите страницу` })
      } else {
        setCheck({ state: 'ok', text: `Сервер на связи, ответ за ${ms} мс` })
      }
    } catch {
      setCheck({ state: 'fail', text: 'Сервер не отвечает. Проверьте сеть или адрес' })
    }
  }

  return (
    <div className="set-body set-fold">
      <div className="set-row set-block">
        <h3>Сервер комнат</h3>
        <p className="hint">Сейчас: {server}</p>
        <form className="row" onSubmit={save}>
          <input
            className="input"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Свой адрес — пусто: по умолчанию"
            inputMode="url"
            autoComplete="off"
            aria-label="Адрес сервера"
          />
          <button className="button" type="submit">
            Сохранить
          </button>
        </form>
        {error && <p className="error">{error}</p>}
        <div className="row">
          <button className="button secondary" type="button" onClick={probe} disabled={check.state === 'busy'}>
            {check.state === 'busy' ? 'Проверяю…' : 'Проверить связь'}
          </button>
        </div>
        {check.state === 'ok' && <p className="ok">{check.text}</p>}
        {check.state === 'fail' && <p className="error">{check.text}</p>}
        <p className="hint">Новые комнаты создаются на этом сервере. У созданных и открытых по ссылке — свой адрес, его эта настройка не меняет.</p>
      </div>
      <div className="set-row set-block">
        <h3>Пароль компании</h3>
        {password ? (
          <>
            <p className="hint">Этот телефон помнит пароль: создавать комнаты можно, не вводя его.</p>
            <div className="row">
              <button className="button secondary" type="button" onClick={forgetPassword}>
                Стереть пароль
              </button>
            </div>
          </>
        ) : (
          <p className="hint">Не запомнен. Телефон запомнит пароль, когда вы создадите комнату.</p>
        )}
      </div>
    </div>
  )
}
