import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { assignTask, type TaskSummary } from '../src/assign-task.ts'
import { loadJevSettings } from '../src/judge/jev-settings.ts'
import { writeWhole } from '../src/records/record-files.ts'
import {
  assignFromJudgement,
  type Effort,
  type Tier,
  type Triple
} from '../src/rules/assignment.ts'

/*
 * node cases/run-cases.ts ask <ko|en>      asks Jev about every case and saves the answers
 * node cases/run-cases.ts replay <file>    applies today's rules to saved answers, no calls
 */
type Case = { id: string; tier: Tier; effort: Effort; ko: TaskSummary; en: TaskSummary }
type Saved = {
  id: string
  difficulty: Triple
  effort: Triple
  needsInvestigation: number
  irreversible: number
  verifiable: number
  got: string
}
type SavedRun = { language: string; model: string; answers: Saved[] }

const cases: Case[] = JSON.parse(
  readFileSync(join(import.meta.dirname, 'assignments.json'), 'utf8')
)

function report(answers: readonly Saved[], language: string): void {
  let tiers = 0
  let efforts = 0
  for (const { id, tier, effort, ko } of cases) {
    const got = answers.find((answer) => answer.id === id)?.got ?? 'no answer'
    const [gotTier, gotEffort] = got.split(' ')
    tiers += Number(gotTier === tier)
    efforts += Number(gotEffort === effort)
    if (gotTier !== tier) {
      console.log(`${id} expected ${tier} ${effort}, got ${got}: ${ko.goal}`)
    }
  }
  console.log(`${language}: tier ${tiers}/${cases.length}, effort ${efforts}/${cases.length}`)
}

async function ask(language: 'ko' | 'en'): Promise<void> {
  const settings = loadJevSettings()
  const answers: Saved[] = []
  let model = ''
  for (const one of cases) {
    const { judge, rule } = await assignTask(
      { kind: 'work', guess: one.tier, summary: one[language] },
      settings
    )
    if (!judge?.ok) {
      console.log(`${one.id} failed: ${judge?.reason}`)
      continue
    }
    model = judge.model
    answers.push({
      id: one.id,
      difficulty: judge.difficulty,
      effort: judge.effort,
      needsInvestigation: judge.needs_investigation,
      irreversible: judge.irreversible,
      verifiable: judge.verifiable,
      got: `${rule.tier} ${rule.effort}`
    })
  }
  const name = `cases/${new Date().toISOString().slice(0, 19).replaceAll(':', '')}-${model}-${language}.json`
  writeWhole(name, { language, model, answers } satisfies SavedRun, false)
  report(answers, language)
  console.log(name)
}

function replay(file: string): void {
  const saved: SavedRun = JSON.parse(readFileSync(file, 'utf8'))
  const answers = saved.answers.map((answer) => {
    const { tier, effort } = assignFromJudgement(answer)
    const got = `${tier} ${effort}`
    if (got !== answer.got) {
      console.log(`${answer.id} changed: ${answer.got} -> ${got}`)
    }
    return { ...answer, got }
  })
  report(answers, saved.language)
}

const [mode, target = ''] = process.argv.slice(2)
if (mode === 'ask' && (target === 'ko' || target === 'en')) {
  await ask(target)
} else if (mode === 'replay' && target) {
  replay(target)
} else {
  console.error('usage: run-cases.ts ask <ko|en> | replay <file>')
  process.exitCode = 2
}
