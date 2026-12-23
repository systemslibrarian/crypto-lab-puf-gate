import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const program = (path: string): string =>
  readFileSync(new URL(`../python/${path}`, import.meta.url), 'utf8');

/* ---------- This lab ---------- */

const LAB = {
  kind: 'Predict',
  level: 'Intermediate',
  kit: 'puf-gate-python-kit.zip',
  reading: '#further-reading',
  readingItems: 1,
  define: 'def predict(oracle) -> bytes:',
  /** Programs that break a rule of the game, and words the error must contain. */
  misuse: [
    { body: 'return oracle.info("please")["fresh"]', says: /nothing between the parentheses/ },
    { body: 'return [oracle.info() for _ in range(9)][0]["fresh"]', says: /at most 8 calls/ },
    { body: 'return [0] * 1000', says: /not a list\. Turn your list of 0s and 1s into bytes/ },
    { body: 'return bytes(999)', says: /exactly 1,000 bytes, one for each fresh challenge, but it returned 999/ },
    { body: 'return b"1" * 1000', says: /That is the character "1"/ },
  ],
};

/** The control learns from the raw challenge bits instead of Φ(c), so it must never reach 95%. */
const SOLUTION = program('solutions/arbiter.py');
const CONTROL = SOLUTION.replace('        phi[i] = product', '        phi[i] = 1 - 2 * bits[i]');
const EXERCISES = [
  {
    id: 'puf-arbiter',
    starter: program('starters/arbiter.py'),
    solution: SOLUTION,
    control: CONTROL,
    controlSays: 'Too few responses predicted',
  },
];

test.describe('PUF Gate: the Challenge tab and the XOR exercise', () => {
  test.describe.configure({ timeout: 180_000 });

  test('the control differs from the solution only in its features', () => {
    expect(CONTROL).not.toBe(SOLUTION);
    expect(CONTROL.split('\n').filter((line, i) => line !== SOLUTION.split('\n')[i])).toEqual(['        phi[i] = 1 - 2 * bits[i]']);
  });

  test('the XOR exercise: the worked program, which wins the first exercise, wins no game here', async ({ page }) => {
    await page.goto('./#challenge');
    await page.locator('#student-exercise').selectOption('puf-xor-arbiter');
    await page.locator('#student-worked summary').click();
    await expect(page.locator('#student-worked-code')).toHaveText(SOLUTION);
    expect(await wins(page, SOLUTION)).toBe(0);
    await expect(page.locator('#student-trial')).toContainText('Too few responses predicted');
    await expect(page.locator('#student-trial')).toContainText('2-XOR arbiter PUF');
  });

  test('Challenge is the last tab: links open it, the tab sets #challenge, another tab removes it, and the keys reach it', async ({ page }) => {
    await page.goto('.');
    const tabs = page.locator('[role="tablist"] [role="tab"]');
    await expect(tabs).toHaveCount(7);
    // The strip numbers each tab; the number is aria-hidden, so the tab is named by its title alone.
    await expect(tabs.last()).toHaveText('07 Challenge');
    await expect(tabs.last()).toHaveAccessibleName('Challenge');
    await expect(tabs.last()).toHaveAttribute('aria-controls', 'panel-challenge');
    await expect(page.locator('#panel-challenge')).toHaveAttribute('aria-labelledby', 'tab-challenge');
    await expect(page.locator('#panel-challenge > #challenge')).toHaveCount(1);

    await page.getByRole('tab', { name: 'Challenge' }).click();
    await expect(page).toHaveURL(/#challenge$/);
    await expect(page.locator('#challenge [data-challenge-part="title"]')).toBeVisible();
    await page.getByRole('tab', { name: 'What this means' }).click();
    await expect(page).not.toHaveURL(/#/);
    await expect(page.locator('#panel-challenge')).toBeHidden();

    await page.getByRole('tab', { name: 'What this means' }).press('End');
    await expect(page.getByRole('tab', { name: 'Challenge' })).toBeFocused();
    await expect(page.getByRole('tab', { name: 'Challenge' })).toHaveAttribute('aria-selected', 'true');
    await expect(page).toHaveURL(/#challenge$/);
    await page.getByRole('tab', { name: 'Challenge' }).press('Home');
    await expect(page.getByRole('tab', { name: 'What a PUF is' })).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('tab', { name: 'What a PUF is' }).press('ArrowLeft');
    await expect(page.getByRole('tab', { name: 'Challenge' })).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('tab', { name: 'Challenge' }).press('ArrowRight');
    await expect(page.getByRole('tab', { name: 'What a PUF is' })).toHaveAttribute('aria-selected', 'true');

    await page.evaluate(() => { location.hash = '#student-adversary'; });
    await expect(page).toHaveURL(/#challenge$/);
    await expect(page.getByRole('tab', { name: 'Challenge' })).toHaveAttribute('aria-selected', 'true');
  });

  test('the quick reference names the return type of this lab', async ({ page }) => {
    await page.goto('./#challenge');
    await page.locator('#student-python-reference summary').click();
    const reference = page.locator('#student-python-reference ul');
    await expect(reference).toContainText('predict(oracle) returns bytes with 1,000 values, each the number 0 or 1');
    await expect(reference).not.toContainText('serialized bytes');
    await expect(reference).not.toContainText('byte format on the card');
  });

  test('a program in the editor survives a change of tab', async ({ page }) => {
    await page.goto('./#challenge');
    await page.locator('#student-code').fill(`${LAB.define}\n    return bytes(1000)  # kept\n`);
    await page.getByRole('tab', { name: 'Modeling attack' }).click();
    await page.getByRole('tab', { name: 'Challenge' }).click();
    await expect(page.locator('#student-code')).toHaveValue(/# kept/);
    await expect(page.locator('#challenge h2')).toHaveCount(1);
  });

  test('the panel loads with its tab, lands below the top bar, and says so when its file cannot load', async ({ page, context }) => {
    const chunks: string[] = [];
    page.on('request', (request) => { if (/student-challenge-[^/]*\.js$/.test(request.url())) chunks.push(request.url()); });
    await page.goto('.');
    await expect(page.locator('#challenge')).toBeEmpty();
    expect(chunks).toEqual([]);

    await page.goto('./#challenge');
    const heading = page.locator('#challenge h2');
    await expect(heading).toBeInViewport();
    expect(chunks.length).toBeGreaterThan(0);
    const bar = await page.locator('.cl-topbar').boundingBox();
    const margin = await page.locator('#challenge').evaluate((node) => parseFloat(getComputedStyle(node).scrollMarginTop));
    expect(margin).toBeGreaterThanOrEqual(bar!.height);
    await expect.poll(async () => (await page.locator('#challenge').boundingBox())!.y).toBeGreaterThanOrEqual(bar!.height - 1);

    const offline = await context.newPage();
    await offline.route(/student-challenge-[^/]*\.js$/, (route) => route.abort());
    await offline.goto('./#challenge');
    await expect(offline.getByRole('alert')).toHaveText('The Challenge could not be loaded. Check your connection, then reload the page.');
    await expect(offline.locator('#panel-challenge')).toBeVisible();
    await offline.close();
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
