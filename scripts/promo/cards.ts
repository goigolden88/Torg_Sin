// Заставки ролика: крючок (переписка в чате), название и финал. Страницы с CSS-анимацией —
// её запускает класс go на body (Painter.animate, film.ts); пишутся кадрами во весь кадр.
import { BACKDROP, COIN } from './film.ts'

const GOLD = '#e3b341'
const INK = '#0d1117'

// Появление: блок с классом in и задержкой --at (секунды от начала)
const MOTION = `
  .in { opacity: 0; transform: translateY(46px) scale(0.94); }
  .go .in { animation: in 0.42s cubic-bezier(0.2, 0.9, 0.3, 1.2) forwards; animation-delay: var(--at); }
  @keyframes in { to { opacity: 1; transform: none; } }
  .spin { transform: rotateY(90deg) scale(0.6); opacity: 0; }
  .go .spin { animation: spin 0.7s cubic-bezier(0.2, 0.8, 0.3, 1.1) forwards; animation-delay: var(--at); }
  @keyframes spin { to { transform: none; opacity: 1; } }
`

// Крючок: спор в чате компании — и вопрос, кто его запомнит
export const HOOK_SECONDS = 4.1
export const hookCard = (): string => `<style>${MOTION}
    .chat { position: absolute; inset: 0; ${BACKDROP} color: #fff; }
    .head { display: flex; align-items: center; gap: 28px; padding: 150px 60px 40px; border-bottom: 2px solid rgb(255 255 255 / 0.08); }
    .ava { width: 108px; height: 108px; border-radius: 50%; background: ${GOLD}; color: ${INK}; font-size: 52px; font-weight: 800; display: flex; align-items: center; justify-content: center; }
    .head b { font-size: 54px; } .head span { display: block; font-size: 34px; color: #97a0b5; margin-top: 6px; }
    .list { padding: 70px 50px; display: flex; flex-direction: column; gap: 44px; }
    .msg { max-width: 820px; padding: 30px 40px 34px; border-radius: 44px; font-size: 58px; line-height: 1.2; font-weight: 600; }
    .msg small { display: block; font-size: 34px; font-weight: 700; margin-bottom: 10px; color: ${GOLD}; }
    .left { align-self: flex-start; background: #262d3d; border-bottom-left-radius: 12px; }
    .right { align-self: flex-end; background: #1f5bff; border-bottom-right-radius: 12px; }
    .ask { position: absolute; left: 0; right: 0; bottom: 250px; display: flex; justify-content: center; }
    .ask div { padding: 34px 56px 40px; border-radius: 40px; background: ${GOLD}; color: ${INK}; font-size: 84px; font-weight: 800; letter-spacing: -0.01em; box-shadow: 0 20px 60px rgb(0 0 0 / 0.5); text-align: center; line-height: 1.1; }
  </style>
  <div class="chat">
    <div class="head"><div class="ava">Д</div><div><b>Дача</b><span>6 участников</span></div></div>
    <div class="list">
      <div class="msg left in" style="--at: 0.15s"><small>Гена</small>Боря, спорим, не подтянешься 50 раз?</div>
      <div class="msg right in" style="--at: 0.95s">Подтянусь. На что?</div>
      <div class="msg left in" style="--at: 1.65s"><small>Гена</small>Ставлю 3 к 1!</div>
    </div>
    <div class="ask in" style="--at: 2.4s"><div>А кто это<br>запомнит?</div></div>
  </div>`

// Приглашение: ведущая кидает ссылку в чат компании — тем же сообщением, что даёт «Поделиться» в комнате
export const INVITE_SECONDS = 2.7
export const inviteCard = (): string => `<style>${MOTION}
    .chat { position: absolute; inset: 0; ${BACKDROP} color: #fff; }
    .head { display: flex; align-items: center; gap: 28px; padding: 150px 60px 40px; border-bottom: 2px solid rgb(255 255 255 / 0.08); }
    .ava { width: 108px; height: 108px; border-radius: 50%; background: ${GOLD}; color: ${INK}; font-size: 52px; font-weight: 800; display: flex; align-items: center; justify-content: center; }
    .head b { font-size: 54px; } .head span { display: block; font-size: 34px; color: #97a0b5; margin-top: 6px; }
    .list { padding: 70px 50px; display: flex; flex-direction: column; gap: 44px; }
    .msg { max-width: 860px; padding: 30px 40px 34px; border-radius: 44px; font-size: 54px; line-height: 1.2; font-weight: 600; }
    .msg small { display: block; font-size: 34px; font-weight: 700; margin-bottom: 10px; color: ${GOLD}; }
    .msg u { display: block; margin-top: 18px; font-size: 42px; color: #8fb4ff; text-underline-offset: 8px; white-space: nowrap; }
    .left { align-self: flex-start; background: #262d3d; border-bottom-left-radius: 12px; }
    .right { align-self: flex-end; background: #1f5bff; border-bottom-right-radius: 12px; }
    .ask { position: absolute; left: 0; right: 0; bottom: 250px; display: flex; justify-content: center; }
    .ask div { padding: 34px 56px 40px; border-radius: 40px; background: ${GOLD}; color: ${INK}; font-size: 84px; font-weight: 800; letter-spacing: -0.01em; box-shadow: 0 20px 60px rgb(0 0 0 / 0.5); text-align: center; line-height: 1.1; }
  </style>
  <div class="chat">
    <div class="head"><div class="ava">Д</div><div><b>Дача</b><span>6 участников</span></div></div>
    <div class="list">
      <div class="msg left in" style="--at: 0.15s"><small>Аня</small>Заходи в комнату «Дача» в ТоргСине<u>goigolden88.github.io/Torg_Sin/…</u></div>
      <div class="msg right in" style="--at: 1.0s">Иду!</div>
    </div>
    <div class="ask in" style="--at: 1.4s"><div>Ссылка —<br>в общий чат</div></div>
  </div>`

// Название
export const TITLE_SECONDS = 2.3
export const titleCard = (): string => `<style>${MOTION}
    .title { position: absolute; inset: 0; ${BACKDROP} color: #fff; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 36px; padding-bottom: 120px; perspective: 1200px; }
    h1 { font-size: 170px; font-weight: 800; letter-spacing: -0.03em; }
    p { font-size: 62px; font-weight: 600; color: #c9d0e0; text-align: center; line-height: 1.2; }
  </style>
  <div class="title">
    <div class="spin" style="--at: 0.05s">${COIN(360)}</div>
    <h1 class="in" style="--at: 0.3s">ТоргСин</h1>
    <p class="in" style="--at: 0.6s">Споры с друзьями —<br>под запись и по-честному</p>
  </div>`

// Финал: название, призыв и обязательная строка «без денег»
export const END_SECONDS = 5.2
export const endCard = (): string => `<style>${MOTION}
    .end { position: absolute; inset: 0; ${BACKDROP} color: #fff; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 40px; padding-bottom: 300px; perspective: 1200px; }
    h1 { font-size: 150px; font-weight: 800; letter-spacing: -0.03em; }
    .kinds { font-size: 50px; font-weight: 600; color: #c9d0e0; }
    .call { margin-top: 30px; padding: 36px 60px 42px; border-radius: 44px; background: ${GOLD}; color: ${INK}; font-size: 80px; font-weight: 800; line-height: 1.1; text-align: center; box-shadow: 0 20px 60px rgb(0 0 0 / 0.5); }
    .link { font-size: 46px; font-weight: 700; color: #fff; }
    .note { position: absolute; left: 60px; right: 60px; bottom: 130px; padding: 30px 36px; border-radius: 32px; border: 3px solid rgb(255 255 255 / 0.28); font-size: 44px; font-weight: 700; line-height: 1.25; text-align: center; color: #fff; }
  </style>
  <div class="end">
    <div class="spin" style="--at: 0.05s">${COIN(260)}</div>
    <h1 class="in" style="--at: 0.25s">ТоргСин</h1>
    <div class="kinds in" style="--at: 0.5s">пул · пари · торг · лот · выбор</div>
    <div class="call in" style="--at: 0.9s">Зови друзей<br>в комнату</div>
    <div class="link in" style="--at: 1.3s">goigolden88.github.io/Torg_Sin</div>
    <div class="note in" style="--at: 1.7s">Без денег в приложении —<br>только учёт споров</div>
  </div>`

// «Ставится на телефон»: значок приложения, как на экране «Домой»
export const INSTALL_SECONDS = 2.3
export const installCard = (): string => `<style>${MOTION}
    .install { position: absolute; inset: 0; ${BACKDROP} color: #fff; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 30px; padding-bottom: 80px; }
    .icon { width: 300px; height: 300px; border-radius: 68px; background: #11141c; border: 3px solid rgb(255 255 255 / 0.16); display: flex; align-items: center; justify-content: center; box-shadow: 0 30px 80px rgb(0 0 0 / 0.55); }
    .name { font-size: 46px; font-weight: 600; color: #c9d0e0; }
    .say { margin-top: 50px; padding: 30px 50px 36px; border-radius: 40px; background: ${GOLD}; color: ${INK}; font-size: 68px; font-weight: 800; line-height: 1.12; text-align: center; box-shadow: 0 20px 60px rgb(0 0 0 / 0.5); }
    .sub { font-size: 44px; font-weight: 600; color: #c9d0e0; text-align: center; line-height: 1.25; }
  </style>
  <div class="install">
    <div class="icon in" style="--at: 0.05s">${COIN(230)}</div>
    <div class="name in" style="--at: 0.15s">ТоргСин</div>
    <div class="say in" style="--at: 0.35s">Ставится на телефон<br>как приложение</div>
    <div class="sub in" style="--at: 0.6s">с сайта, без магазина —<br>и на компьютере тоже</div>
  </div>`
