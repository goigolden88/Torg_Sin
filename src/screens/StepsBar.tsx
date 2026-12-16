// Полоса шагов спора (#173, Р-50): одна на экранах пула, пари, лота и выбора. Шаги и текущий — stepParts
// (disputeSteps и обёртки видов); пройденные — цветом «да», текущий — цветом предупреждения и
// aria-current; окончательно — пройдены все. Не состоялось (steps — null) — полосы нет
import type { Steps } from './stepParts'

export function StepsBar({ steps }: { steps: Steps | null }) {
  if (!steps) return null
  return (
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
  )
}
