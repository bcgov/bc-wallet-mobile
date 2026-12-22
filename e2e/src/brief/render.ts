import { createHash } from 'node:crypto'
import type { Lineage, SourcePlatform } from '../flows/prev-build/sources.js'
import type { SessionTestRecord } from '../helpers/session-record.js'
import type { A11yPlatformSummary } from './a11y-summary.js'
import type { CellResult, EvaluatedSection, FailureDetail, PlatformTotals } from './evaluate.js'
import {
  laneOf,
  mintedIdentities,
  versionOf,
  type AttemptOutcome,
  type SessionAttempt,
  type SessionGroup,
} from './sessions.js'
import { specTitles } from './spec-titles.js'
import { PLATFORM_LABEL, PLATFORMS, type Platform, type RunnerError } from './types.js'
import { LINEAGE_LABEL } from './upgrade-map.js'

/** Pure: a brief model → the markdown GitHub renders as the run summary (and the artifact page). */

export interface LaneResult {
  name: string
  /** GitHub job result: success | failure | cancelled | skipped. */
  result: string
  hasReports: boolean
  /** Suites in the lane's reports that failed or lost their session. */
  failedSuites: number
}

/** One shipped version of the weekly upgrade run: what the sessions booted and how every state fared. */
export interface UpgradeVersionBrief {
  version: string
  lineage: Lineage
  /** The platforms the version shipped on (3.15.1 is iOS only). */
  platforms: SourcePlatform[]
  /** The manifest's note on the version. */
  note?: string
  /** The builds the session records say were booted (`BCSC-v4.1.3.ipa`), per platform. */
  booted: string[]
  hasReports: boolean
  sections: EvaluatedSection[]
}

export interface BriefModel {
  title: string
  generatedAt: string
  runUrl?: string
  lanes: LaneResult[]
  platforms: Partial<Record<Platform, PlatformTotals & { label: string }>>
  runnerErrors: RunnerError[]
  uat: EvaluatedSection[]
  other: EvaluatedSection[]
  /** The weekly upgrade brief: one entry per shipped version (uat and other are empty then). */
  upgrades?: UpgradeVersionBrief[]
  failures: FailureDetail[]
  /** Every attempt of every journey, with its Sauce job. */
  sessions: SessionGroup[]
  a11y: A11yPlatformSummary[]
  baselineGeneratedAt?: string
  warnings: string[]
  /** Report dirs the brief was built from (artifact names locally too). */
  sources: string[]
}

const SYMBOL: Record<CellResult['status'], string> = {
  pass: '✅',
  fail: '❌',
  blocked: '⛔',
  skipped: '⏭️',
  'not-run': '⬜',
  na: '➖',
  manual: '📝',
}

const LANE_SYMBOL: Record<string, string> = { success: '✅', failure: '❌', cancelled: '⛔', skipped: '⏭️' }
const ATTEMPT_SYMBOL: Record<AttemptOutcome, string> = { pass: '✅', fail: '❌', lost: '🔌' }
const FAILURES_SHOWN = 30

/**
 * A stable id for a failure across nights — the platform, the file and the checkpoint, never the message
 * (it carries timings and devices). `grep sig` over a fortnight of briefs is the flake tally.
 */
export function failureSignature(platform: Platform, file: string, checkpoint: string): string {
  const title = checkpoint
    .replaceAll(/[^a-z0-9]+/gi, ' ')
    .trim()
    .toLowerCase()
  return createHash('sha1').update(`${platform}|${file}|${title}`).digest('hex').slice(0, 8)
}

/** Markdown table cells cannot hold `|` or newlines. */
function cell(text: string): string {
  const escaped = text.replaceAll('\\', String.raw`\\`).replaceAll('|', String.raw`\|`)
  // each whitespace run holding a newline becomes one space; split on plain \s+ cannot backtrack super-linearly
  return escaped
    .split(/(\s+)/)
    .map((part) => (part.includes('\n') ? ' ' : part))
    .join('')
}

function formatDuration(sec: number): string {
  const total = Math.round(sec)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h) return `${h}h ${String(m).padStart(2, '0')}m`
  if (m) return `${m}m ${String(s).padStart(2, '0')}s`
  return `${s}s`
}

/** `✅ 4/5 ⏭️1` — the fraction and tallies only when not every listed checkpoint passed. */
function formatAuto(result: CellResult): string {
  let text = SYMBOL[result.status]
  if (result.status === 'not-run') return text
  if (result.passed !== result.listed) {
    text += ` ${result.passed}/${result.listed}`
    if (result.blocked) text += ` ⛔${result.blocked}`
    if (result.skipped) text += ` ⏭️${result.skipped}`
    if (result.notRun) text += ` ⬜${result.notRun}`
  }
  return text
}

function formatCell(result: CellResult, mode: 'auto' | 'manual' | 'na' | 'skipped'): string {
  const auto = result.auto ? ` (auto ${formatAuto(result.auto)})` : ''
  if (result.status === 'na') return `➖ n/a${auto}`
  if (result.status === 'manual') {
    const label = mode === 'skipped' ? '📝 manual (skipped for e2e)' : '📝 manual'
    return `${label}${auto}`
  }
  return formatAuto(result)
}

function renderSectionTable(sections: EvaluatedSection[], firstColumn: string, rowColumn = 'Row'): string[] {
  const lines = [`| ${firstColumn} | ${rowColumn} | iOS | Android | Note |`, '| --- | --- | --- | --- | --- |']
  for (const { section, rows } of sections) {
    for (const { row, cells } of rows) {
      const note = [row.note, row.link ? `[${row.link.split('/').pop()}](${row.link})` : undefined]
        .filter(Boolean)
        .join(' · ')
      lines.push(
        `| ${cell(section.title)} | ${cell(row.label)} | ${formatCell(cells.ios, row.platforms.ios)} | ${formatCell(cells.android, row.platforms.android)} | ${cell(note)} |`
      )
    }
  }
  return lines
}

function renderA11yPlatform(summary: A11yPlatformSummary): string[] {
  const lines: string[] = []
  const engine = summary.engines.join(' + ') || 'no engine'
  const errorLine = summary.errorsTotal
    ? `${summary.errorsTotal} errors on ${summary.errorScreens.length} screens (${summary.newErrorsTotal} NEW)`
    : 'no errors'
  const warningLine = `warning-only screens: ${summary.warningOnlyScreens} (${summary.warningsTotal} warnings, ${summary.newWarningsTotal} new)`
  lines.push(
    `**${PLATFORM_LABEL[summary.platform]}** — ${engine}, ${summary.screens} screens · ${errorLine} · ${warningLine}`
  )
  if (summary.unavailable.length) {
    const reasons = [...new Set(summary.unavailable.map((entry) => entry.reason))].join(' | ')
    lines.push(`⚠️ engine unavailable on ${summary.unavailable.length} screens: ${cell(reasons)}`)
  }
  if (summary.errorScreens.length) {
    lines.push('', '| Screen | Errors | New | Warnings | Rules |', '| --- | --- | --- | --- | --- |')
    for (const screen of summary.errorScreens) {
      const baselineNote = screen.inBaseline ? '' : ' (screen not in baseline)'
      const isNew = screen.newErrors ? `${screen.newErrors}${baselineNote}` : '0'
      const rules = screen.rules.map(({ rule, n }) => (n > 1 ? `${rule} ×${n}` : rule)).join(', ')
      lines.push(`| ${cell(screen.screen)} | ${screen.errors} | ${isNew} | ${screen.warnings} | ${cell(rules)} |`)
    }
  }
  return lines
}

function renderHeader(model: BriefModel): string[] {
  const runLink = model.runUrl ? ` · [run](${model.runUrl})` : ''
  const out = [`## ${model.title} · ${model.generatedAt}${runLink}`, '']
  if (model.lanes.length) {
    const lanes = model.lanes.map((lane) => {
      const job = LANE_SYMBOL[lane.result] ?? lane.result
      // The reports outrank the job result: a job that passed while a suite in its reports failed still reads ❌.
      const status = lane.failedSuites && lane.result === 'success' ? `❌ (job ${job})` : job
      return `${lane.name} ${status}${lane.hasReports ? '' : ' (no reports)'}`
    })
    out.push(`Lanes: ${lanes.join(' · ')}`, '')
  }
  return out
}

function renderPlatformTable(model: BriefModel): string[] {
  const platforms = PLATFORMS.filter((platform) => model.platforms[platform])
  if (!platforms.length) return []
  const out = [
    '| Platform | Suites | Checkpoints | ✅ | ❌ | ⛔ | ⏭️ | Time |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
  ]
  for (const platform of platforms) {
    const totals = model.platforms[platform]
    if (!totals) continue
    out.push(
      `| ${totals.label} | ${totals.suites} | ${totals.checkpoints} | ${totals.passed} | ${totals.failed} | ${totals.blocked} | ${totals.skipped} | ${formatDuration(totals.timeSec)} |`
    )
  }
  out.push('')
  return out
}

function renderWarnings(model: BriefModel): string[] {
  const out: string[] = []
  for (const error of model.runnerErrors) {
    const where = error.platform ? PLATFORM_LABEL[error.platform] : error.source
    out.push(
      `⚠️ A worker never got a session on ${where}: ${cell(error.message)} (the specs it would have run show ⬜)`
    )
  }
  for (const warning of model.warnings) out.push(`⚠️ ${warning}`)
  if (out.length) out.push('')
  return out
}

function renderFailures(model: BriefModel): string[] {
  const out = [`### Failures (${model.failures.length})`, '']
  if (!model.failures.length) out.push('None.', '')
  for (const failure of model.failures.slice(0, FAILURES_SHOWN)) {
    const blocked = failure.blockedAfter ? ` (${failure.blockedAfter} later checkpoints blocked)` : ''
    const checkpoint = failure.kind === 'hook' ? failure.checkpoint : `\`${failure.checkpoint}\``
    const terminated = failure.terminated ? ' · 🔌 session terminated' : ''
    const job = failure.jobUrl ? ` · [Sauce job](${failure.jobUrl})` : ''
    const sig = ` · sig \`${failureSignature(failure.platform, failure.file, failure.checkpoint)}\``
    // The weekly upgrade brief runs one wrapper under several versions: the version tells them apart.
    const where = [
      PLATFORM_LABEL[failure.platform],
      model.upgrades ? versionOf(failure.source) : undefined,
      failure.suite,
    ]
      .filter(Boolean)
      .join(' · ')
    out.push(`- **${where}** → ${checkpoint} — ${failure.message}${blocked}${terminated}${job}${sig}`)
  }
  if (model.failures.length > FAILURES_SHOWN)
    out.push(`- …and ${model.failures.length - FAILURES_SHOWN} more in brief.json`)
  if (model.failures.length) out.push('')
  return out
}

/** How a rescued journey's first attempt went: the lost session, the failed checkpoint, or a hook. */
function firstAttemptSummary(first: SessionAttempt, failed: SessionTestRecord | undefined): string {
  if (first.outcome === 'lost') return `🔌 ${first.lost ?? 'session terminated'}`
  if (!failed) return 'failed outside a checkpoint (a hook)'
  return `\`${failed.title}\` — ${failed.message?.split('\n')[0] ?? 'no message'}`
}

/**
 * The journeys `specFileRetries` rescued: the first attempt's failure, with its device and the device
 * the retry landed on. A flake absorbed by a retry is still a flake — unseen here, it costs the suite
 * five to ten minutes of device time a night and is noticed only once it fails twice.
 */
function renderRetried(model: BriefModel): string[] {
  const rescued = model.sessions.filter(
    (group) => group.attempts.length > 1 && group.attempts.at(-1)?.outcome === 'pass'
  )
  const out = [`### Retried and passed (${rescued.length})`, '']
  if (!rescued.length) {
    out.push('None — every journey either passed first time or failed outright.', '')
    return out
  }
  out.push('| Lane | Platform | Journey | First attempt | Device → retried on |', '| --- | --- | --- | --- | --- |')
  for (const group of rescued) {
    const first = group.attempts[0]
    const last = group.attempts.at(-1)
    const journey = specTitles(group.file)?.describes[0] ?? group.file
    const failed = first.tests.find((test) => test.status === 'fail')
    const what = firstAttemptSummary(first, failed)
    const sig = failed ? ` · sig \`${failureSignature(group.platform, group.file, failed.title)}\`` : ''
    const job = first.jobUrl ? ` · [job](${first.jobUrl})` : ''
    out.push(
      `| ${cell(laneOf(group.source))} | ${PLATFORM_LABEL[group.platform]} | ${cell(journey)} | ${cell(what)}${sig}${job} | ${cell(first.device ?? '?')} → ${cell(last?.device ?? '?')} |`
    )
  }
  out.push('')
  return out
}

/** One row per journey and lane: every attempt in order, each linked to its Sauce job. */
function renderSessions(model: BriefModel): string[] {
  if (!model.sessions.length) return []
  const attempts = model.sessions.reduce((n, group) => n + group.attempts.length, 0)
  const minted = mintedIdentities(model.sessions)
  const counts = [
    `${model.sessions.length} journeys`,
    `${attempts} attempts`,
    ...(minted > 0 ? [`${minted} test ${minted === 1 ? 'identity' : 'identities'} minted`] : []),
  ]
  const out = [
    '<details>',
    `<summary>Sessions (${counts.join(' · ')})</summary>`,
    '',
    '| Lane | Platform | Journey | Attempts |',
    '| --- | --- | --- | --- |',
  ]
  for (const group of model.sessions) {
    const journey = specTitles(group.file)?.describes[0] ?? group.file
    const cells = group.attempts.map((attempt, index) => {
      const label = `${ATTEMPT_SYMBOL[attempt.outcome]} ${index + 1}`
      return attempt.jobUrl ? `[${label}](${attempt.jobUrl})` : label
    })
    out.push(
      `| ${cell(laneOf(group.source))} | ${PLATFORM_LABEL[group.platform]} | ${cell(journey)} | ${cells.join(' · ')} |`
    )
  }
  out.push('', '</details>', '')
  return out
}

function renderA11ySection(model: BriefModel): string[] {
  const out = ['### Accessibility', '']
  if (!model.a11y.length) out.push('No audit output in these reports.', '')
  for (const summary of model.a11y) out.push(...renderA11yPlatform(summary), '')
  if (model.a11y.length) {
    const baseline = model.baselineGeneratedAt
      ? `generated ${model.baselineGeneratedAt}`
      : 'not found — every finding reads as NEW'
    out.push(
      `_Baseline: e2e/a11y-baseline.json (${baseline}). A NEW finding fails the lane's roll-up checkpoint; regenerate with \`yarn a11y:baseline --reports <dir>\` once the findings are triaged._`,
      ''
    )
  }
  return out
}

function renderLegend(model: BriefModel): string[] {
  const sources = model.sources.length ? model.sources.map((source) => `\`${source}\``).join(', ') : 'none'
  const na = model.upgrades
    ? '➖ n/a (the lineage cannot arrange the state, or the version never shipped on the platform)'
    : '➖ n/a on this platform'
  const map = model.upgrades
    ? '`e2e/src/upgrade-matrix.ts` (rendered through `e2e/src/brief/upgrade-map.ts`)'
    : '`e2e/src/brief/coverage-map.ts`'
  const flag = model.upgrades ? ' --upgrades' : ''
  return [
    '### Legend',
    '',
    `✅ pass · ❌ fail · ⛔ blocked (an earlier checkpoint in the file failed — mochaOpts.bail) · ⏭️ skipped at runtime (env/data gate) · ⬜ not run (no result in these reports) · ${na} · 📝 manual (UAT-owned) · 🔌 session terminated mid-journey (the app stopped answering the driver)`,
    '',
    `Cells show \`passed/listed\` and tallies when not everything listed passed. The map behind the rows is ${map}.`,
    '',
    `Sources: ${sources}. Repro: \`gh run download <run-id> -p 'e2e-reports-*' -D e2e/artifacts && cd e2e && yarn brief --reports artifacts${flag}\``,
    '',
  ]
}

/** A version block's "booted" fact: the builds its sessions booted, or why none is named. */
function bootedFact(entry: UpgradeVersionBrief): string {
  if (!entry.booted.length) return entry.hasReports ? 'booted build not recorded' : 'no reports'
  const apps = entry.booted.map((app) => `\`${app}\``).join(', ')
  return `booted ${apps}`
}

/** The weekly upgrade run: a block per shipped version — what it booted, then every state as a row. */
function renderUpgrades(model: BriefModel): string[] {
  const out = [
    '### Upgrades to the build under test',
    '',
    'One block per shipped version in `e2e/upgrade-sources.json`, oldest first. A row is n/a when the lineage cannot arrange the state (the note says why) or the version never shipped on the platform; ⬜ means the run produced no result for it.',
    '',
  ]
  for (const entry of model.upgrades ?? []) {
    const booted = bootedFact(entry)
    const only = entry.platforms.length === 1 ? `${PLATFORM_LABEL[entry.platforms[0]]} only` : undefined
    const facts = [LINEAGE_LABEL[entry.lineage], only, booted, entry.note]
      .filter(Boolean)
      .map((fact) => cell(fact as string))
    out.push(
      `#### From ${entry.version}`,
      '',
      facts.join(' · '),
      '',
      ...renderSectionTable(entry.sections, 'State', 'Path'),
      ''
    )
  }
  return out
}

/** The nightly: the UAT checklist and, folded, every other journey. */
function renderCoverage(model: BriefModel): string[] {
  const journeyCount = model.other.reduce((n, section) => n + section.rows.length, 0)
  return [
    '### UAT checklist',
    '',
    ...renderSectionTable(model.uat, 'Area'),
    '',
    '<details>',
    `<summary>Other coverage (${journeyCount} journeys)</summary>`,
    '',
    ...renderSectionTable(model.other, 'Group'),
    '',
    '</details>',
    '',
  ]
}

export function renderMarkdown(model: BriefModel): string {
  return [
    ...renderHeader(model),
    ...renderPlatformTable(model),
    ...renderWarnings(model),
    ...(model.upgrades ? renderUpgrades(model) : renderCoverage(model)),
    ...renderFailures(model),
    ...renderRetried(model),
    ...renderSessions(model),
    ...(model.upgrades ? [] : renderA11ySection(model)),
    ...renderLegend(model),
  ].join('\n')
}
