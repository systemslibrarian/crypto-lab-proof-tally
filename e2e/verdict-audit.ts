import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { observe, observations, type Expectation, type HelperName, type Observation } from './verdict-observations'

/**
 * Coverage is derived from the rendered page, never from a list an author keeps by hand.
 *
 * Four rules are enforced here:
 *
 *  1. every `[data-verdict]` marker the page actually renders must have a recorded
 *     §4.1c mutation in verdict-mutations.json, and every recorded mutation must
 *     still correspond to a marker the page renders;
 *  2. every `[data-claim]` measurement marker is in that same loop on the same terms. A
 *     rendered number is a claim like any other: a new measurement that ships with no
 *     mutation behind it fails the build, and a record naming a claim the page no longer
 *     renders fails too;
 *  3. verdict wording, verdict styling, or a MEASUREMENT rendered OUTSIDE a marker is a
 *     failure — that is what catches a raw banner, or a raw number, added later by someone
 *     who never read this file. A number is the easier mistake to make, because a number
 *     does not look like a claim;
 *  4. every recorded mutation's killing assertion must have RUN. expectVerdict() and
 *     expectClaim() assert a marker's rendered text and its machine-readable state in ONE
 *     call, and each writes down the (spec file, test title, marker) triple it was entered
 *     with. After the whole run, globalTeardown requires every recorded mutation's triple
 *     to appear in that record.
 *
 *     This used to be a substring scan over spec source, and a scan enforces a MENTION,
 *     not an execution — which is the brief's own "a mention is not an assertion" one
 *     level down. A call commented out, a call in dead code, and a call in a neighbouring
 *     test all read identically to a scan, and each of them let a recorded mutation ship
 *     green with the coverage test that polices it green too. helperViolations() below is
 *     kept as a cheap static pre-check with a clearer message, but it is no longer the
 *     authority: observationViolations() is, because it reads what ran.
 *
 *     A verdict record also pins the state its marker paints on a healthy page, and the
 *     check compares that to the state the helper was HANDED. That is what catches the
 *     other half of the same defect: a call that is executed but tautological, fed values
 *     read off the page in the same test. Such a call passes under any mutation, because
 *     its expectation moves with the page — and an expectation that moves with the page
 *     no longer matches the pin.
 *
 * The denominator for rules 1-3 is driveEveryState(), which visits every option of every
 * control that changes what renders. A state the walk never reaches is outside every rule
 * above, however carefully the rules themselves are written.
 */

export type VerdictState = 'pass' | 'reject' | 'alarm'

export interface RecordedMutation {
  marker: string
  kind: 'verdict' | 'claim'
  file: string
  find: string
  replace: string
  kills: string
  /**
   * Verdict records only: the state this marker paints on a healthy page, which is also the
   * state the killing test must HAND expectVerdict(). A measurement has no such pin — its
   * value is what the oracle derives, and pinning it here would put back the literal Fix 4
   * exists to remove. See observationViolations() for what that leaves open.
   */
  paints?: VerdictState
}

export interface StrayVerdict {
  rule: 'styling' | 'wording' | 'measurement'
  tag: string
  className: string
  text: string
}

export interface RenderedMarkers {
  verdicts: string[]
  claims: string[]
}

const REGISTRY_PATH = fileURLToPath(new URL('./verdict-mutations.json', import.meta.url))
const SPEC_DIRECTORY = fileURLToPath(new URL('./', import.meta.url))

/** Class tokens that paint each state. A marker must carry one of its own and none of another's. */
export const STATE_TOKENS: Record<VerdictState, readonly string[]> = {
  pass: ['pass'],
  reject: ['reject', 'fail', 'mismatch'],
  alarm: ['alarm'],
}

export function recordedMutations(): RecordedMutation[] {
  return JSON.parse(readFileSync(REGISTRY_PATH, 'utf8')) as RecordedMutation[]
}

/** Markers with no mutation, and mutations whose marker the page never renders. */
export function coverageViolations(rendered: readonly string[], recorded: readonly RecordedMutation[]): {
  uncovered: string[]
  stale: string[]
} {
  const covered = new Set(recorded.map((entry) => entry.marker))
  const seen = new Set(rendered)
  return {
    uncovered: [...seen].filter((marker) => !covered.has(marker)).sort(),
    stale: [...covered].filter((marker) => !seen.has(marker)).sort(),
  }
}

/** The body of one `test('<title>', …)` block, up to the next top-level test. */
export function testBody(source: string, title: string): string | undefined {
  for (const quote of ["'", '"', '`']) {
    const opening = source.indexOf(`test(${quote}${title}${quote}`)
    if (opening === -1) continue
    const next = source.indexOf('\ntest(', opening + 1)
    return source.slice(opening, next === -1 ? source.length : next)
  }
  return undefined
}

function splitKills(kills: string): [string, string] {
  const separator = kills.indexOf(' - ')
  if (separator === -1) throw new Error(`kills must read "<spec file> - <test title>": ${kills}`)
  return [kills.slice(0, separator).trim(), kills.slice(separator + 3).trim()]
}

export function specSources(): Map<string, string> {
  return new Map(['claims.spec.ts', 'verdicts.spec.ts'].map((name) => [name, readFileSync(`${SPEC_DIRECTORY}${name}`, 'utf8')]))
}

/** The spec file, test title and helper one record names. */
export function killedBy(entry: RecordedMutation): { file: string; title: string; helper: HelperName } {
  const [file, title] = splitKills(entry.kills)
  return { file, title, helper: entry.kind === 'verdict' ? 'expectVerdict' : 'expectClaim' }
}

/**
 * A cheap STATIC pre-check, kept for its message rather than its authority: it names a
 * mutation whose `kills` points at a file or a test title that does not exist, which
 * observationViolations() can only report as "never ran". It reads the named test's own
 * body, so a call in another test does not satisfy it — but a call this file merely
 * CONTAINS does, whether or not anything executes it, and that is exactly why it is not
 * the rule any more. observationViolations() is.
 */
export function helperViolations(
  recorded: readonly RecordedMutation[],
  sources: ReadonlyMap<string, string> = specSources(),
): string[] {
  const violations: string[] = []
  for (const entry of recorded) {
    const [file, title] = splitKills(entry.kills)
    const source = sources.get(file)
    if (source === undefined) {
      violations.push(`${entry.marker}: kills names ${file}, which is not one of ${[...sources.keys()].join(', ')}`)
      continue
    }
    const body = testBody(source, title)
    if (body === undefined) {
      violations.push(`${entry.marker}: ${file} has no test called ${JSON.stringify(title)}`)
      continue
    }
    const helper = entry.kind === 'verdict' ? 'expectVerdict' : 'expectClaim'
    if (!body.includes(`${helper}(page, '${entry.marker}'`)) {
      violations.push(`${entry.marker}: ${JSON.stringify(title)} never calls ${helper}(page, '${entry.marker}', …), so nothing checked this kill against the marker's state`)
    }
  }
  return violations
}

/**
 * Rule 4, as executed rather than as written down. Every recorded mutation names a test and
 * a marker; this requires that expectVerdict()/expectClaim() was actually ENTERED for that
 * marker inside that test during this run, and — for a verdict — that the state it was
 * handed is the one the healthy page paints.
 *
 * The three ways a source scan is satisfied without an assertion happening all fail here:
 * a call inside a comment never runs, a call in dead code never runs, and a call in a
 * neighbouring test runs under a different title. The fourth — a call that runs but was
 * fed values read off the page in the same test — is caught for verdicts by the `paints`
 * pin, because a tautological expectation is the mutated page's own state.
 *
 * What it does NOT reach: the same tautology on a MEASUREMENT. A claim's expected value is
 * derived per run, so there is no healthy literal to pin without putting back the literal
 * Fix 4 removed, and on an unmutated run a tautological expectClaim() is observationally
 * identical to a correct one. Only a differential can separate those, which is what
 * `npm run test:kills` is: it applies each recorded mutation and requires the named test to
 * go red. Run it after touching any oracle in claims.spec.ts.
 */
export function observationViolations(
  recorded: readonly RecordedMutation[],
  seen: readonly Observation[] = observations(),
): string[] {
  if (recorded.length > 0 && seen.length === 0) {
    return [
      `no expectVerdict()/expectClaim() call was observed in this run, so none of the ${recorded.length} recorded kills is evidence of anything. The gate set is "npm run test:verdicts"; a narrower selection cannot judge coverage, and must not be read as having judged it.`,
    ]
  }

  const violations: string[] = []
  for (const entry of recorded) {
    const { file, title, helper } = killedBy(entry)
    const matches = seen.filter(
      (item) => item.file === file && item.title === title && item.marker === entry.marker && item.helper === helper,
    )
    if (matches.length === 0) {
      violations.push(
        `${entry.marker}: ${helper}(page, '${entry.marker}', …) never RAN inside ${JSON.stringify(title)}. ${file} may well contain that call — commented out, in dead code, or in a neighbouring test all read the same to a source scan — but nothing executed it, so this recorded kill checked nothing.`,
      )
      continue
    }
    if (entry.paints === undefined) continue
    for (const match of matches) {
      if (match.expected.state === entry.paints) continue
      violations.push(
        `${entry.marker}: ${JSON.stringify(title)} handed expectVerdict() state ${JSON.stringify(match.expected.state)} where a healthy page paints ${JSON.stringify(entry.paints)}. An expectation that moves with the page was read OFF the page, so the call runs, passes under any mutation, and checks nothing.`,
      )
    }
  }
  return violations
}

/** The expectation a helper was handed, flattened to strings so it survives the sink. */
function handed(expected: Record<string, unknown>): Expectation {
  const flattened: Expectation = {}
  for (const [key, value] of Object.entries(expected)) {
    if (value === undefined) continue
    flattened[key] = Array.isArray(value) ? value.map((item) => String(item)) : String(value)
  }
  return flattened
}

function record(marker: string, helper: HelperName, expected: Record<string, unknown>): void {
  const info = test.info()
  observe({ file: basename(info.file), title: info.title, marker, helper, expected: handed(expected) })
}

/** Every marker currently in the DOM, and every verdict or measurement rendered outside one. */
export async function auditRenderedVerdicts(page: Page): Promise<RenderedMarkers & { stray: StrayVerdict[] }> {
  return page.evaluate(() => {
    const WORDS = /\b(VALID|REJECTED|ACCEPTED|ADMITTED|REFUSED|MATCH|MISMATCH|BROKEN|FORGED|PASSED|FAILED|SAFE|UNSAFE|SECURE|INSECURE|OK)\b/
    const STYLING = '.verdict, .verdict-icon, .valid-word, .kat-status, .kat-verdict, .byte-match'
    const EMPHASIS = new Set(['STRONG', 'B', 'EM', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6'])
    const CARRIER = /verdict|status|result|banner|word|outcome/i

    // A measurement is a claim even though it does not look like one. Inside the regions
    // this page paints results into, a digit-plus-unit run or a bare number must sit inside
    // a marker. Content hidden from assistive technology is exempt: it makes no claim to a
    // reader, and the only such text here is the decorative stage numeral.
    // The digits must not continue a word: "Prio3 checks" is a product name, not 3 checks.
    const UNITS = /(?<![A-Za-z])\d[\d,.]*\s*(?:B|KB|MB|bits?|bytes?|ops?|operations?|fields?|shares?|reports?|checks?|ms|s|×|x)\b/i
    const BARE = /^\$?\d[\d,]*(?:\.\d+)?$/
    const RESULT_REGIONS = '#mechanism, #tally-output, #distributed-exact-result, #distributed-release-result, #abort-model-result, #range-result, #tamper-result, #nonce-result, #collusion-result, #lie-result, #single-result, #kat-panel'

    // The Challenge panel is a shared component. The names of its own markers begin with "student-",
    // and challenge.spec.ts tests them. Every other marker and every rule below applies there too.
    const SHARED_PANEL = '#challenge :is([data-verdict^="student-"], [data-claim^="student-"])'

    const verdicts: string[] = []
    const claims: string[] = []
    const stray: { rule: 'styling' | 'wording' | 'measurement'; tag: string; className: string; text: string }[] = []

    for (const element of Array.from(document.querySelectorAll<HTMLElement>('*'))) {
      const marker = element.dataset.verdict
      if (marker !== undefined && !element.matches(SHARED_PANEL)) verdicts.push(marker)
      const measurement = element.dataset.claim
      if (measurement !== undefined && !element.matches(SHARED_PANEL)) claims.push(measurement)
      if (element.closest('[data-verdict], [data-claim]')) continue

      const className = typeof element.className === 'string' ? element.className : ''
      if (element.matches(STYLING)) {
        stray.push({ rule: 'styling', tag: element.tagName, className, text: (element.textContent ?? '').trim().slice(0, 120) })
        continue
      }

      const ownText = Array.from(element.childNodes)
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent ?? '')
        .join(' ')
        .trim()
      if (ownText === '') continue

      const emphasised = EMPHASIS.has(element.tagName) || CARRIER.test(className)
      if (emphasised && WORDS.test(ownText)) {
        stray.push({ rule: 'wording', tag: element.tagName, className, text: ownText.slice(0, 120) })
        continue
      }
      if (!element.closest(RESULT_REGIONS) || element.closest('[aria-hidden="true"]')) continue
      if (BARE.test(ownText) || UNITS.test(ownText)) {
        stray.push({ rule: 'measurement', tag: element.tagName, className, text: ownText.slice(0, 120) })
      }
    }

    return { verdicts, claims, stray }
  })
}

/**
 * Asserts a verdict's text and its state in ONE call. `data-result` is the machine-readable
 * half of the claim and the class token is the painted half, so a mutation has to flip all
 * of it — not just the sentence — before this passes.
 */
export async function expectVerdict(
  page: Page,
  marker: string,
  expected: { text: string | readonly string[]; state: VerdictState },
): Promise<void> {
  record(marker, 'expectVerdict', expected)
  const nodes = page.locator(`[data-verdict="${marker}"]`)
  const texts = Array.isArray(expected.text) ? (expected.text as readonly string[]) : undefined
  const count = await nodes.count()
  expect(count, `[data-verdict="${marker}"] is not rendered`).toBeGreaterThan(0)
  if (texts) expect(count, `[data-verdict="${marker}"] elements`).toBe(texts.length)

  for (let index = 0; index < count; index += 1) {
    const node = nodes.nth(index)
    const where = `${marker}[${index}]`
    await expect(node, `${where} text`).toContainText(texts ? texts[index] : (expected.text as string))
    await expect(node, `${where} data-result`).toHaveAttribute('data-result', expected.state)
    const tokens = ((await node.getAttribute('class')) ?? '').split(/\s+/).filter(Boolean)
    const own = tokens.filter((token) => STATE_TOKENS[expected.state].includes(token))
    expect(own, `${where} must paint ${expected.state}; class="${tokens.join(' ')}"`).not.toEqual([])
    const foreign = (Object.keys(STATE_TOKENS) as VerdictState[])
      .filter((state) => state !== expected.state)
      .flatMap((state) => STATE_TOKENS[state])
      .filter((token) => tokens.includes(token))
    expect(foreign, `${where} says ${expected.state} but still paints ${foreign.join(', ')}`).toEqual([])
  }
}

/**
 * Asserts a measurement's rendered text and its machine-readable `data-value` in ONE call.
 * Tests read attributes; readers read text. Checking only the attribute would let the page
 * print one number and hand the oracle another.
 */
export async function expectClaim(
  page: Page,
  marker: string,
  expected: {
    value: bigint | number | string | readonly (bigint | number | string)[]
    text: string | readonly string[]
    exact?: boolean
  },
): Promise<void> {
  record(marker, 'expectClaim', expected)
  const nodes = page.locator(`[data-claim="${marker}"]`)
  const values = Array.isArray(expected.value) ? (expected.value as readonly (bigint | number | string)[]) : undefined
  const texts = Array.isArray(expected.text) ? (expected.text as readonly string[]) : undefined
  const count = await nodes.count()
  expect(count, `[data-claim="${marker}"] is not rendered`).toBeGreaterThan(0)
  if (values) expect(count, `[data-claim="${marker}"] elements`).toBe(values.length)
  if (texts) expect(count, `[data-claim="${marker}"] elements`).toBe(texts.length)

  for (let index = 0; index < count; index += 1) {
    const node = nodes.nth(index)
    const where = `${marker}[${index}]`
    const value = String(values ? values[index] : (expected.value as bigint | number | string))
    const text = texts ? texts[index] : (expected.text as string)
    await expect(node, `${where} data-value`).toHaveAttribute('data-value', value)
    if (expected.exact === false) await expect(node, `${where} text`).toContainText(text)
    else await expect(node, `${where} text`).toHaveText(text)
  }
}

/** Reads this page's controls off the rendered page, rather than trusting a list in a spec. */
export async function controlOptions(page: Page): Promise<{ modes: string[]; tabs: string[]; scenarios: string[]; abortCaps: string[] }> {
  return {
    modes: await page.locator('[data-mode]').evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).dataset.mode ?? '')),
    tabs: await page.locator('[role="tab"]').evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).dataset.panel ?? '')),
    scenarios: await page.locator('#dp-scenario option').evaluateAll((nodes) => nodes.map((node) => (node as HTMLOptionElement).value)),
    abortCaps: await page.locator('#abort-retry-cap option').evaluateAll((nodes) => nodes.map((node) => (node as HTMLOptionElement).value)),
  }
}

/**
 * Drives every option of every control that changes what this page renders, auditing after
 * each step, and returns the union of the markers seen. Per control, not the cross-product:
 * what the marker rules need is that no renderable state is unreachable by the walk, which
 * is a different question from interaction coverage.
 *
 * The controls, and every option of each:
 *
 *  - measurement type (`[data-mode]`): Prio3Sum and Prio3Count. The mode changes the label,
 *    the input's range, and whether the tally renders money or a bare count;
 *  - the measurement (`#measurement`): re-entered unchanged (the verdict is preserved),
 *    changed (the verdict is retired), and empty (sharding is refused with a range error);
 *  - shard / combine / add and the payroll button: all four rail stages, and both the empty
 *    and the populated tally;
 *  - the tabs: all four exhibits, including every distributed-DP scenario, and the Challenge;
 *  - the abort-model attempt cap: one, two, and three visible attempts, each recomputed;
 *  - the three attack buttons and both fixture buttons;
 *  - the collusion checkbox: checked and unchecked, since unchecking re-renders.
 *
 * Skipped, with the reason: the tab list's arrow/Home/End keys select the same five panels
 * the clicks already visit, and the `<details>` in the limits panel toggles the visibility
 * of markup that is in the DOM either way — neither reaches a state this walk misses.
 *
 * No axe scanning here: a11y.spec.ts owns that, and keeping this pass cheap is what makes
 * it usable as its own blocking CI job.
 */
export async function driveEveryState(page: Page): Promise<RenderedMarkers> {
  const verdicts = new Set<string>()
  const claims = new Set<string>()
  const stray: StrayVerdict[] = []

  const capture = async (label: string): Promise<void> => {
    const audit = await auditRenderedVerdicts(page)
    audit.verdicts.forEach((marker) => verdicts.add(marker))
    audit.claims.forEach((marker) => claims.add(marker))
    audit.stray.forEach((item) => stray.push({ ...item, text: `${label}: ${item.text}` }))
  }

  await page.goto('.')
  await capture('arrival')

  const controls = await controlOptions(page)
  expect(controls.modes, 'the measurement-type options this walk was written for').toEqual(['sum', 'count'])
  expect(controls.tabs, 'the exhibit tabs this walk was written for').toEqual(['protocol', 'distributed', 'break', 'limits', 'challenge'])
  expect(controls.scenarios, 'the distributed scenario controls must be nonempty and unique').not.toEqual([])
  expect(new Set(controls.scenarios).size, 'the distributed scenario controls must be unique').toBe(controls.scenarios.length)
  expect(controls.scenarios, 'the all-honest and threshold audit fixtures must remain reachable').toEqual(
    expect.arrayContaining(['all-honest', 'threshold']),
  )
  expect(controls.abortCaps, 'the bounded abort-model retry caps this walk was written for').toEqual(['1', '2', '3'])

  const measurement = page.getByLabel('Salary measurement')
  await page.getByRole('button', { name: 'Shard report' }).click()
  await page.getByRole('button', { name: 'Combine verifier shares' }).click()
  await page.getByRole('button', { name: 'Add accepted report' }).click()
  await expect(page.locator('[data-claim="protocol-aggregate"]')).toBeVisible()
  await capture('protocol walkthrough')

  // The measurement input: a no-op keeps the verdict, a change retires it, and an empty
  // field is refused before anything is sharded.
  await measurement.fill('125000')
  await expect(page.locator('#mechanism [data-verdict]')).toHaveCount(1)
  await capture('measurement re-entered unchanged')
  await measurement.fill('125001')
  await expect(page.locator('#mechanism [data-verdict]')).toHaveCount(0)
  await capture('measurement changed, verdict retired')
  await measurement.fill('')
  await page.getByRole('button', { name: 'Shard report' }).click()
  await expect(page.locator('#retirement-status')).toContainText('Enter an integer')
  await capture('measurement empty')

  await page.getByRole('button', { name: 'Load 12-person payroll' }).click()
  await expect(page.locator('[data-claim="submitted-count"]')).toHaveText('12')
  await capture('payroll')

  await page.getByRole('tab', { name: 'Distributed DP' }).click()
  await page.getByRole('button', { name: 'Run exact differencing' }).click()
  await capture('distributed exact disclosure')

  const abortCap = page.getByLabel('Visible attempt cap')
  for (const value of controls.abortCaps) {
    await abortCap.selectOption(value)
    await page.getByRole('button', { name: 'Compute exact transcript' }).click()
    await capture(`abort model with retry cap ${value}`)
  }

  const scenario = page.getByLabel('Participant scenario')
  const release = page.getByRole('button', { name: 'Commit and release once' })
  for (const value of controls.scenarios) {
    await scenario.selectOption(value)
    await release.click()
    if (value === 'all-honest') {
      await expect(page.locator('[data-verdict="dp-release"]')).toBeVisible()
      await capture('distributed all-honest release')
      await page.getByRole('button', { name: 'Request this batch again' }).click()
      await capture('distributed repeat refused')
    } else {
      await capture(`distributed scenario ${value}`)
    }
  }

  await scenario.selectOption('threshold')
  await page.getByLabel('Collude both aggregators').check()
  await release.click()
  await capture('distributed aggregator collusion')
  await page.getByLabel('Collude both aggregators').uncheck()

  await page.getByRole('tab', { name: 'Break it' }).click()
  await page.getByRole('button', { name: 'Submit out-of-range report' }).click()
  await page.getByRole('button', { name: 'Flip proof share' }).click()
  await page.getByRole('button', { name: 'Replay a report' }).click()
  await page.getByLabel('Collude the aggregators').check()
  await expect(page.locator('[data-verdict="collusion"]')).toBeVisible()
  await capture('break it')

  await page.getByLabel('Collude the aggregators').uncheck()
  await expect(page.locator('#collusion-result')).toContainText('separate desks')
  await capture('collusion switched back off')

  await page.getByRole('tab', { name: 'Limits & vectors' }).click()
  await page.getByRole('button', { name: 'Run valid-lie fixture' }).click()
  await page.getByRole('button', { name: 'Run one-report fixture' }).click()
  await expect(page.locator('[data-verdict="kat-summary"]')).toBeVisible()
  await capture('limits and vectors')

  // The Challenge adds no verdict to this lab's list, before a run or after one.
  await page.getByRole('tab', { name: 'Challenge' }).click()
  await capture('challenge before a run')
  await page.locator('#student-worked summary').click()
  await page.locator('#student-load-worked').click()
  await page.locator('#student-run').click()
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'complete', { timeout: 120_000 })
  await capture('challenge after a run')

  // Prio3Count is the other measurement type: it renders a bare count where Prio3Sum
  // renders money, so the tally's numbers come from a branch the walk above never took.
  await page.getByRole('tab', { name: 'Protocol' }).click()
  await page.getByRole('button', { name: 'Prio3Count' }).click()
  await expect(page.getByLabel('Count measurement')).toHaveValue('1')
  await capture('count mode selected')
  await page.getByRole('button', { name: 'Shard report' }).click()
  await page.getByRole('button', { name: 'Combine verifier shares' }).click()
  await page.getByRole('button', { name: 'Add accepted report' }).click()
  await expect(page.locator('[data-claim="protocol-aggregate"]')).toHaveText('1')
  await capture('count mode collected')

  expect(stray, `verdict wording, verdict styling, or a measurement rendered outside a marker:\n${JSON.stringify(stray, null, 2)}`).toEqual([])
  return { verdicts: [...verdicts].sort(), claims: [...claims].sort() }
}
