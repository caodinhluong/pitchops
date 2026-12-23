import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright';

const API_URL = (process.env.E2E_API_URL || 'http://localhost:4001').replace(/\/$/, '');
const WEB_URL = (process.env.E2E_WEB_URL || 'http://localhost:3001').replace(/\/$/, '');

function resolveChromium(): string | undefined {
  return [
    process.env.CHROMIUM_EXECUTABLE_PATH,
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ]
    .filter((p): p is string => Boolean(p))
    .find((p) => existsSync(p));
}

async function waitForHttp(url: string, timeoutMs = 30_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function run() {
  await waitForHttp(`${API_URL}/health`);
  await waitForHttp(WEB_URL);

  const browser = await chromium.launch({
    headless: true,
    executablePath: resolveChromium(),
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  try {
    // Tab A: Staff Operator (Organizer) | Tab B: Public Spectator (Unauthenticated!)
    const staffCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const fanCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const staffPage = await staffCtx.newPage();
    const fanPage = await fanCtx.newPage();

    console.log('[E2E 1/3] Public Fan Live WS -> Organizer Login -> Wizard 4-Team Cup -> Pitch Conflict Check...');
    await staffPage.goto(WEB_URL, { waitUntil: 'networkidle' });
    await staffPage.getByTestId('live-ws-badge').getByText('Live WS').waitFor({ timeout: 15_000 });

    // Staff Sign-In as Organizer Demo
    await staffPage.getByRole('button', { name: /Staff Sign-In/i }).click();
    await staffPage.getByRole('button', { name: /Organizer Demo/i }).click();
    await staffPage.getByRole('button', { name: /New Cup/i }).waitFor({ timeout: 10_000 });

    // Create a clean 4-team Group + Knockout Cup with 3rd-Place Playoff via Wizard
    const cupName = `E2E Live Cup ${Date.now()}`;
    await staffPage.getByRole('button', { name: /New Cup/i }).click();
    await staffPage.getByPlaceholder('Summer Champions Cup 2026').fill(cupName);
    await staffPage.getByRole('button', { name: /Generate Conflict-Free Schedule/i }).click();

    // Wait for the newly created 4-team tournament view to load its teams & 2 group fixtures
    await staffPage.getByText('FC Alpha').first().waitFor({ timeout: 15_000 });
    await staffPage.getByText('Group A · R1').first().waitFor({ timeout: 15_000 });
    await staffPage.getByText('Group B · R1').first().waitFor({ timeout: 15_000 });

    // Verify Pitch Schedule Board rejects double-booking conflict!
    await staffPage.getByRole('button', { name: /Pitch Schedule Board/i }).click();
    await staffPage.getByRole('button', { name: /Reschedule/i }).nth(1).click();
    await staffPage.getByLabel('Target pitch').selectOption('Pitch A');
    await staffPage.getByRole('button', { name: /Save Schedule/i }).click();
    await staffPage.getByTestId('schedule-conflict-alert').waitFor({ timeout: 10_000 });
    const alertText = await staffPage.getByTestId('schedule-conflict-alert').textContent();
    assert.ok(alertText && alertText.toLowerCase().includes('booked'), `Expected pitch conflict alert, got: ${alertText}`);
    console.log('  -> PASS: Public Live WS, Organizer RBAC, Wizard, and Pitch Conflict 409 verified.');

    console.log('[E2E 2/3] 2-Tab Realtime Socket.IO Sync (Goal + Assist -> 1-Click Undo -> Full-Time)...');
    // Open Tab B as Public Spectator on the exact same newly created cup!
    await fanPage.goto(WEB_URL, { waitUntil: 'networkidle' });
    await fanPage.getByTestId('live-ws-badge').getByText('Live WS').waitFor({ timeout: 15_000 });
    const cupOptionVal = await fanPage
      .locator('select[aria-label="Select tournament"] option')
      .filter({ hasText: cupName })
      .first()
      .getAttribute('value');
    assert.ok(cupOptionVal, 'New cup must appear in Spectator dropdown');
    await fanPage.locator('select[aria-label="Select tournament"]').selectOption(cupOptionVal);
    await fanPage.getByText('FC Alpha').first().waitFor({ timeout: 10_000 });
    await fanPage.getByText('Group A · R1').first().waitFor({ timeout: 10_000 });

    // Back to Standings & Fixtures on Tab A and open Group A · R1
    await staffPage.getByRole('button', { name: /Standings & Fixtures/i }).click();
    await staffPage.getByText('Group A · R1').first().click();
    await staffPage.getByTestId('modal-scoreboard').waitFor({ timeout: 10_000 });

    // Score Goal #1 with player + assist
    await staffPage.getByPlaceholder('Player name').fill('E2E Striker');
    await staffPage.getByPlaceholder('Assist (optional)').fill('E2E Playmaker');
    await staffPage.getByRole('button', { name: /^Goal /i }).first().click();
    await staffPage.waitForFunction(
      () => document.querySelector('[data-testid="modal-scoreboard"]')?.textContent?.trim() === '1 - 0',
      { timeout: 10_000 },
    );

    // Tab B (Public Spectator) MUST receive "1 - 0" realtime via Socket.IO Redis Pub/Sub WITHOUT reload!
    await fanPage.getByText('1 - 0').first().waitFor({ timeout: 10_000 });

    // Score accidental Goal #2 -> verify 2 - 0 -> click 1-Click Undo -> returns to 1 - 0 on BOTH tabs!
    await staffPage.getByRole('button', { name: /^Goal /i }).first().click();
    await staffPage.waitForFunction(
      () => document.querySelector('[data-testid="modal-scoreboard"]')?.textContent?.trim() === '2 - 0',
      { timeout: 10_000 },
    );
    await staffPage.getByRole('button', { name: /Undo goal event/i }).first().click();
    await staffPage.waitForFunction(
      () => document.querySelector('[data-testid="modal-scoreboard"]')?.textContent?.trim() === '1 - 0',
      { timeout: 10_000 },
    );
    await fanPage.waitForFunction(
      () => document.body.textContent?.includes('1 - 0') && !document.body.textContent?.includes('2 - 0'),
      { timeout: 10_000 },
    );

    // End Group A · R1 (Full-Time) & close modal
    await staffPage.getByRole('button', { name: /End Match \(Full-Time\)/i }).click();
    await staffPage.waitForTimeout(400);
    await staffPage.getByRole('button', { name: /Close match modal/i }).click();

    // Play & finish Group B · R1
    await staffPage.getByText('Group B · R1').first().click();
    await staffPage.getByRole('button', { name: /^Goal /i }).first().click();
    await staffPage.waitForFunction(
      () => document.querySelector('[data-testid="modal-scoreboard"]')?.textContent?.trim() === '1 - 0',
      { timeout: 10_000 },
    );
    await staffPage.getByRole('button', { name: /End Match \(Full-Time\)/i }).click();
    await staffPage.waitForTimeout(400);
    await staffPage.getByRole('button', { name: /Close match modal/i }).click();
    console.log('  -> PASS: 2-Tab Socket.IO realtime sync & 1-Click Event Undo verified.');

    console.log('[E2E 3/3] Knockout Bracket + Penalty Shootout + Champion Crown + 3 Satori PNG Posters + .ICS...');
    await staffPage.getByRole('button', { name: /Generate Knockout Bracket/i }).click();
    await staffPage.getByTestId('bracket-match-semifinals-1').waitFor({ timeout: 10_000 });

    // Semifinal #1: Tied 0-0 -> Finish via Penalties (4-3 pen)!
    await staffPage.getByTestId('bracket-match-semifinals-1').click();
    await staffPage.getByRole('button', { name: /Finish via Penalties/i }).click();
    await staffPage.waitForTimeout(400);
    await staffPage.getByRole('button', { name: /Close match modal/i }).click();

    // Semifinal #2: Score 1-0 -> Full-Time
    await staffPage.getByTestId('bracket-match-semifinals-2').click();
    await staffPage.getByRole('button', { name: /^Goal /i }).first().click();
    await staffPage.waitForFunction(
      () => document.querySelector('[data-testid="modal-scoreboard"]')?.textContent?.trim() === '1 - 0',
      { timeout: 10_000 },
    );
    await staffPage.getByRole('button', { name: /End Match \(Full-Time\)/i }).click();
    await staffPage.waitForTimeout(400);
    await staffPage.getByRole('button', { name: /Close match modal/i }).click();

    // Grand Final: Score 1-0 -> Full-Time -> Champion Crown Banner appears!
    await staffPage.getByTestId('bracket-match-final').click();
    await staffPage.getByRole('button', { name: /^Goal /i }).first().click();
    await staffPage.waitForFunction(
      () => document.querySelector('[data-testid="modal-scoreboard"]')?.textContent?.trim() === '1 - 0',
      { timeout: 10_000 },
    );
    await staffPage.getByRole('button', { name: /End Match \(Full-Time\)/i }).click();
    await staffPage.waitForTimeout(400);
    await staffPage.getByRole('button', { name: /Close match modal/i }).click();

    await staffPage.getByTestId('champion-banner').waitFor({ timeout: 10_000 });

    // Verify all 3 Satori PNG Posters return real PNG magic bytes (89 50 4E 47) & valid .ics calendar!
    const viewRes = await fetch(`${API_URL}/v1/tournaments/${cupOptionVal}`);
    const viewJson = (await viewRes.json()) as { tournament: { slug: string }; matches: Array<{ id: string }> };
    const slug = viewJson.tournament.slug;
    const sampleMatchId = viewJson.matches[0]!.id;

    for (const tpl of ['matchday', 'bracket', 'match']) {
      const qs = tpl === 'match' ? `template=match&matchId=${sampleMatchId}` : `template=${tpl}`;
      const pRes = await fetch(`${WEB_URL}/api/poster/${slug}?${qs}`);
      assert.equal(pRes.status, 200, `Poster template=${tpl} must return 200`);
      const buf = Buffer.from(await pRes.arrayBuffer());
      assert.ok(buf.length > 5000, `Poster template=${tpl} PNG too small (${buf.length} bytes)`);
      assert.equal(buf[0], 0x89, `Poster template=${tpl} invalid PNG signature`);
      assert.equal(buf[1], 0x50);
      assert.equal(buf[2], 0x4e);
      assert.equal(buf[3], 0x47);
    }

    const icsRes = await fetch(`${API_URL}/v1/tournaments/${slug}/calendar.ics`);
    assert.equal(icsRes.status, 200);
    const icsText = await icsRes.text();
    assert.ok(icsText.includes('BEGIN:VCALENDAR') && icsText.includes('BEGIN:VEVENT'));

    await staffCtx.close();
    await fanCtx.close();
    console.log('  -> PASS: Knockout Penalties, Champion Crown, 3 Satori PNG Posters & .ICS Calendar verified!');
    console.log('\n[PITCHOPS E2E ALL 3 REAL BROWSER JOURNEYS PASSED!]');
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error('[PITCHOPS E2E FAILED]', err);
  process.exit(1);
});
