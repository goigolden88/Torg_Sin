// Полоса шагов спора (#173, Р-50): одна на экранах пула, пари, лота и выбора. Шаги и текущий — stepParts
// (disputeSteps и обёртки видов); пройденные — цветом «да», текущий — цветом предупреждения и
// aria-current; окончательно — пройдены все. Не состоялось (steps — null) — полосы нет. Под полосой (и
// без неё) — ссылка «Как это работает?» на раздел «Справки» своего вида (#175)
import { helpHref, type HelpId } from './helpText'
import type { Steps } from './stepParts'

export function StepsBar({ steps, help }: { steps: Steps | null; help: HelpId }) {
  return (
    <>
      {steps && (
        <ol className="steps" aria-label="Шаги спора">
          {steps.steps.map((s, i) => {
            const now = !steps.done && i === steps.current
            return (
              <li key={s} className={steps.done || i < steps.current ? 'done' : now ? 'now' : undefined} aria-current={now ? 'step' : undefined}>
                {s}
              </li>
            )
          })}
        </ol>
      )}
      <p className="how-link">
        <a href={helpHref(help)}>Как это работает?</a>
      </p>
    </>
  )
}
