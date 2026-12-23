import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const program = (path: string): string =>
  readFileSync(new URL(`../python/${path}`, import.meta.url), 'utf8');

/* ---------- This lab ---------- */

const LAB = {
  kind: 'Recover',
  level: 'Advanced',
  kit: 'proof-tally-python-kit.zip',
  reading: '#further-reading',
  readingItems: 6,
  define: 'def recover(oracle) -> int:',
  /** Programs that break a rule of the game, and words the error must contain. */
  misuse: [
    { body: 'return oracle.info("please")["target"]', says: /nothing between the parentheses/ },
    { body: 'return [oracle.info()["target"] for _ in range(9)][0]', says: /at most 8 calls/ },
    { body: 'return oracle.exact_total("Nobody")', says: /must be one of the names/ },
    { body: 'return sum(oracle.exact_total() for _ in range(3))', says: /allows 2 oracle calls/ },
    { body: 'return 22.8', says: /one whole number \(int\).*round/ },
    { body: 'return b"\x17"', says: /one whole number \(int\)/ },
    { body: 'return True', says: /one whole number \(int\)/ },
  ],
};

/**
 * The control forgets the subtraction and returns the replaced total, the sum of the eleven other values.
 * It equals the target's value in fewer than 1 of a million games. The starter returns the full total, which
 * equals the target's value only when all eleven others are zero.
 */
const EXERCISES = [
  {
    id: 'proof-tally-exact-totals',
    starter: program('starters/exact_totals.py'),
    solution: program('solutions/exact_totals.py'),
    control: program('solutions/exact_totals.py').replace('return full - replaced', 'return replaced'),
    controlSays: 'Not a possible value',
  },
];

const NOISY = {
  id: 'proof-tally-noisy-totals',
  starter: program('starters/noisy_totals.py'),
  solution: program('solutions/noisy_totals.py'),
  /** One total of each kind in place of 200: the subtraction is still there, the averaging is not. */
  control: program('solutions/noisy_totals.py').replace('PAIRS = 200', 'PAIRS = 1'),
};

/** The page header stays at the top of the window, so the panel must start below it, near the top. */
async function expectTitleBelowHeader(page: Page): Promise<void> {
  await expect(page.locator('#challenge h2').first()).toBeInViewport();
  const space = () => page.evaluate(() =>
    document.querySelector('#challenge')!.getBoundingClientRect().top
      - document.querySelector('.cl-topbar')!.getBoundingClientRect().bottom);
  await expect.poll(space).toBeGreaterThanOrEqual(0);
  expect(await space()).toBeLessThan(60);
}

test.describe('Python Challenge in this lab', () => {
  test.describe.configure({ timeout: 300_000 });

  test('noisy totals: the averaging attack wins far more often than one pair of totals or a guess', async ({ page }) => {
    expect(NOISY.control).not.toBe(NOISY.solution);
    await page.goto('./#challenge');
    await page.locator('#student-exercise').selectOption(NOISY.id);
    await expect(page.locator('#student-code')).toHaveValue(NOISY.starter);
    expect(NOISY.starter).toContain(LAB.define);
    // Theory for 100 games: 93.6 wins for the solution, 54.5 for the control and 50 for the starter, which
    // always answers 0. Each of these three lines fails by chance in about 1 of 800,000 runs or fewer.
    expect(await wins(page, NOISY.solution, 100)).toBeGreaterThanOrEqual(80);
    await expect(page.locator('#student-trial')).toContainText(/Right value|Wrong value/);
    expect(await wins(page, NOISY.control, 100)).toBeLessThan(80);
    expect(await wins(page, NOISY.starter, 100)).toBeLessThan(80);

    for (const [body, says] of [
      ['return len(oracle.noisy_totals(400)) + len(oracle.noisy_totals(1))', /allows 400 queries in total/],
      ['return sum(oracle.noisy_totals(0))', /whole number from 1 to 400/],
      ['return sum(oracle.noisy_totals(5, "Nobody"))', /must be one of the names/],
      ['return sum(oracle.noisy_totals(200)) / 200 + 0.001', /one whole number \(int\).*0 or 50/],
      ['return oracle.exact_total()', /exact_total/],
    ] as const) {
      await expectError(page, `${LAB.define}\n    ${body}\n`, says);
    }

    await page.locator('#student-worked summary').click();
    await expect(page.locator('#student-worked-code')).toHaveText(NOISY.solution);
  });

  test('the quick reference says that recover returns a whole number', async ({ page }) => {
    await page.goto('./#challenge');
    const reference = page.locator('#student-python-reference');
    await reference.locator('summary').click();
    await expect(reference.locator('li').first()).toContainText('recover(oracle) returns one whole number');
    await expect(reference).not.toContainText('returns bytes');
    await expect(reference).not.toContainText('byte format on the card');
  });

  test('the Challenge tab sets and clears the address, and keeps the program and its result', async ({ page }) => {
    await page.goto('.');
    const tab = page.getByRole('tab', { name: 'Challenge' });
    await expect(page.locator('#panel-challenge')).toBeHidden();
    // The strip's number (05) is aria-hidden, so the last tab is named by its title alone.
    await expect(page.locator('[role="tab"]').last()).toHaveAccessibleName('Challenge');
    await tab.click();
    await expect(page).toHaveURL(/#challenge$/);
    await expect(page.locator('#panel-challenge')).toBeVisible();
    await expect(page.locator('[role="tabpanel"]:not([hidden])')).toHaveCount(1);
    expect(await wins(page, FIRST.solution)).toBe(10);

    await page.getByRole('tab', { name: 'Protocol' }).click();
    await expect(page).not.toHaveURL(/#/);
    await expect(page.locator('#panel-challenge')).toBeHidden();
    await tab.press('End');
    await expect(page).toHaveURL(/#challenge$/);
    await expect(page.locator('#student-code')).toHaveValue(FIRST.solution);
    await expect(page.locator('#student-wins')).toHaveText('10');
    expect(await wins(page, FIRST.solution)).toBe(10);

    // A link inside the page and a share link both open the tab again.
    for (const open of [
      () => page.locator('.challenge-callout a').click(),
      () => page.evaluate(() => { location.hash = '#share=damaged'; }),
    ]) {
      await page.getByRole('tab', { name: 'Protocol' }).click();
      await expect(page.locator('#panel-challenge')).toBeHidden();
      await open();
      await expect(tab).toHaveAttribute('aria-selected', 'true');
      await expectTitleBelowHeader(page);
    }
  });

  test('a direct link and a share link land on the title of the panel', async ({ page, context }) => {
    for (const anchor of ['challenge', 'share=damaged']) {
      const direct = anchor === 'challenge' ? page : await context.newPage();
      await direct.goto(`./#${anchor}`);
      await expect(direct.getByRole('tab', { name: 'Challenge' })).toHaveAttribute('aria-selected', 'true');
      await expectTitleBelowHeader(direct);
    }
  });
});

/* ---------- The same in every lab ---------- */

const FIRST = EXERCISES[0]!;
const RUNTIME = { timeout: 120_000 };

/** Start a run and wait for that run, not an earlier one, to finish. */
async function run(page: Page, source: string, trials = 10): Promise<string> {
  const state = page.locator('#student-state');
  const previous = await state.getAttribute('data-run-id');
  await page.locator('#student-code').fill(source);
  await page.locator('#student-trials').fill(String(trials));
  await page.locator('#student-run').click();
  await expect(state).not.toHaveAttribute('data-run-id', previous ?? '', RUNTIME);
  await expect(state).toHaveAttribute('data-state', /^(complete|error)$/, RUNTIME);
  return (await state.getAttribute('data-state'))!;
}

async function wins(page: Page, source: string, trials = 10): Promise<number> {
  const state = await run(page, source, trials);
  expect(state, await page.locator('#student-state').innerText()).toBe('complete');
  await expect(page.locator('#student-completed')).toHaveText(String(trials));
  return Number(await page.locator('#student-wins').textContent());
}

async function expectError(page: Page, source: string, says: string | RegExp): Promise<void> {
  expect(await run(page, source)).toBe('error');
  await expect(page.locator('#student-state')).toContainText(says);
  await expect(page.locator('#student-wins')).toHaveText('0');
}

test.describe('Python Challenge', () => {
  test.describe.configure({ timeout: 180_000 });

  test('the panel has the shared layout and loads no Python before the first run', async ({ page }) => {
    const runtimeRequests: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/pyodide/')) runtimeRequests.push(request.url());
    });
    await page.goto('.');
    await expect(page.locator('.cl-hero + .challenge-callout a')).toHaveText(
      '🎯 Challenge — write your own attack in Python and measure it →',
    );
    await page.locator('.challenge-callout a').click();
    await expect(page).toHaveURL(/#challenge$/);
    await expect(page.locator('#challenge h2').first()).toHaveText('Challenge');
    await expect(page.locator('#challenge h2').first()).toBeInViewport();
    await expect(page.locator('.challenge-kind')).toHaveText(LAB.kind);
    await expect(page.locator('.challenge-level')).toHaveText(LAB.level);
    // The panel stands after every exhibit and before the page's footer and its reading list.
    expect(await page.evaluate((reading) => {
      const panel = document.querySelector('#challenge')!;
      const before = (selector: string) =>
        Boolean(panel.compareDocumentPosition(document.querySelector(selector)!) & Node.DOCUMENT_POSITION_FOLLOWING);
      return { count: document.querySelectorAll('#challenge').length, footer: before('footer'), reading: before(reading) };
    }, LAB.reading)).toEqual({ count: 1, footer: true, reading: true });
    // The reading list keeps every entry that it had. Later additions are welcome.
    expect(await page.locator(`${LAB.reading} li`).count()).toBeGreaterThanOrEqual(LAB.readingItems);
    await expect(page.locator('#challenge')).toHaveAttribute('data-runner-release', '2026.12.10.1');
    await expect(page.locator('#challenge')).toHaveAttribute('data-pyodide-version', '314.0.8');
    expect(
      await page.locator('[data-challenge-part]').evaluateAll((nodes) =>
        nodes.map((node) => (node as HTMLElement).dataset.challengePart),
      ),
    ).toEqual(['title', 'goal', 'intro', 'reference', 'editor', 'execution', 'results', 'solution', 'share', 'kit']);

    for (const exercise of EXERCISES) {
      if (EXERCISES.length > 1) await page.locator('#student-exercise').selectOption(exercise.id);
      await expect(page.locator('#student-code')).toHaveValue(exercise.starter);
      expect(exercise.starter).toContain(LAB.define);
    }
    const kit = page.locator('#student-python-kit a');
    await expect(kit).toHaveAttribute('href', LAB.kit);
    const file = await page.request.get(new URL(LAB.kit, page.url()).href);
    expect(file.status()).toBe(200);
    expect((await file.body()).subarray(0, 2).toString()).toBe('PK');
    expect(runtimeRequests).toEqual([]);
  });

  test('earlier Challenge links open the same panel', async ({ page }) => {
    for (const anchor of ['student-adversary', 'attack-challenge']) {
      await page.goto(`./#${anchor}`);
      await expect(page).toHaveURL(/#challenge$/);
      await expect(page.locator('#challenge h2').first()).toBeInViewport();
    }
    await page.evaluate(() => { location.hash = '#attack-challenge'; });
    await expect(page).toHaveURL(/#challenge$/);
  });

  for (const exercise of EXERCISES) {
    test(`${exercise.id}: the solution wins every game, the starter and the control win none`, async ({ page }) => {
      await page.goto('./#challenge');
      if (EXERCISES.length > 1) await page.locator('#student-exercise').selectOption(exercise.id);
      expect(await wins(page, exercise.starter)).toBe(0);
      expect(await wins(page, exercise.control)).toBe(0);
      await expect(page.locator('#student-trial')).toContainText(exercise.controlSays);
      expect(await wins(page, exercise.solution)).toBe(10);
      await expect(page.locator('#student-success')).toHaveText(/100/);

      // The solution on the page is the program that was just measured.
      await page.locator('#student-worked summary').click();
      await expect(page.locator('#student-worked-code')).toHaveText(exercise.solution);
      await page.locator('#student-load-worked').click();
      await expect(page.locator('#student-code')).toHaveValue(exercise.solution);
    });
  }

  test('a result stays until the program really changes, and every run is new', async ({ page }) => {
    await page.goto('./#challenge');
    const state = page.locator('#student-state');
    expect(await wins(page, FIRST.solution)).toBe(10);
    const first = (await state.getAttribute('data-run-id'))!;
    await page.locator('#student-code').dispatchEvent('input');
    await page.locator('#student-trials').dispatchEvent('input');
    await expect(state).toHaveAttribute('data-state', 'complete');
    await expect(state).toHaveAttribute('data-run-id', first);

    await page.locator('#student-code').fill(`${FIRST.solution}\n# a real change\n`);
    await expect(state).toHaveAttribute('data-state', 'retired');
    await expect(state).toContainText('Run again');

    await page.locator('#student-run').click();
    await expect(state).not.toHaveAttribute('data-run-id', first);
    const second = (await state.getAttribute('data-run-id'))!;
    await page.locator('#student-run').dispatchEvent('click');
    await expect(state).toHaveAttribute('data-state', 'complete', RUNTIME);
    await expect(state).toHaveAttribute('data-run-id', second);
  });

  test('breaking a rule of the game is an error, never a win, and the next run is clean', async ({ page }) => {
    await page.goto('./#challenge');
    for (const { body, says } of LAB.misuse) {
      await expectError(page, `${LAB.define}\n    ${body}\n`, says);
    }
    expect(await wins(page, FIRST.solution)).toBe(10);
  });

  test('exceptions, missing answers and endless loops are named, and the next run is clean', async ({ page }) => {
    await page.goto('./#challenge');
    await expectError(page, `${LAB.define}\n    raise RuntimeError("student marker")\n`, 'student marker');
    await expectError(page, `${LAB.define}\n    pass\n`, 'finished without returning anything');
    await expectError(page, `${LAB.define}\n    while True:\n        pass\n`, 'exceeded its 4000 ms time limit');
    expect(await wins(page, FIRST.solution)).toBe(10);
  });

  test('when Python cannot load, the page says so and still offers the kit', async ({ page }) => {
    await page.route('**/pyodide/**', (route) => route.abort());
    await page.goto('./#challenge');
    await expectError(page, FIRST.solution, 'Python could not be loaded');
    await expect(page.locator('#student-python-kit a')).toBeVisible();
  });

  test('shared links carry the program without running it, and bad links are refused', async ({ page, context }) => {
    await page.goto('./#challenge');
    await page.locator('#student-code').fill(FIRST.control);
    await page.locator('#student-share').click();
    const link = await page.locator('#student-share-link').evaluate((node) =>
      (node as HTMLInputElement).value || (node as HTMLAnchorElement).href || node.textContent || '',
    );
    expect(link).toContain('#share=');

    await page.locator('#student-code').fill(`# ${'x'.repeat(9000)}\n${FIRST.control}`);
    await page.locator('#student-share').click();
    await expect(page.locator('#student-share-status')).toContainText('too long to share as a link');
    await expect(page.locator('#student-share-link')).toBeHidden();

    for (const [url, opened] of [[link, true], [`${page.url().split('#')[0]}#share=not-really-base64!!`, false]] as const) {
      const other = await context.newPage();
      const requested: string[] = [];
      other.on('request', (request) => requested.push(request.url()));
      await other.goto(url);
      if (opened) await expect(other.locator('#student-code')).toHaveValue(FIRST.control);
      else await expect(other.locator('#student-share-status')).toContainText('damaged');
      await expect(other.locator('#student-completed')).toHaveText('0');
      expect(requested.some((request) => request.includes('/pyodide/'))).toBe(false);
      await other.close();
    }
  });

  for (const [name, width] of [['desktop', 1280], ['phone', 380], ['small phone', 320]] as const) {
    test(`the finished panel passes axe and fits a ${name} screen`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('./#challenge');
      expect(await wins(page, FIRST.solution)).toBe(10);
      await page.locator('#student-worked summary').click();
      const results = await new AxeBuilder({ page }).include('#challenge').include(LAB.reading).analyze();
      expect(results.violations).toEqual([]);
      const tooWide = await page.locator(`#challenge, ${LAB.reading}`).evaluateAll((nodes) =>
        nodes.filter((node) => node.scrollWidth > node.clientWidth + 1).map((node) => node.id),
      );
      expect(tooWide).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    });
  }
});
