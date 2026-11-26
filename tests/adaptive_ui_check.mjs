/* Real Headless Chrome Multi-Device Adaptive UI & End-to-End Verification */
import { chromium } from 'playwright-core';

const BASE_URL = process.env.CAMPUSPULSE_TEST_URL || 'http://127.0.0.1:8000';

const VIEWPORTS = [
  { name: 'Compact Phone Portrait', width: 360, height: 780, isMobile: true, hasTouch: true },
  { name: 'Large Phone Portrait', width: 430, height: 932, isMobile: true, hasTouch: true },
  { name: 'Large Phone Landscape', width: 932, height: 430, isMobile: true, hasTouch: true },
  { name: 'Foldable Cover', width: 373, height: 841, isMobile: true, hasTouch: true },
  { name: 'Foldable Unfolded', width: 717, height: 512, isMobile: true, hasTouch: true },
  { name: 'Tablet Portrait', width: 768, height: 1024, isMobile: true, hasTouch: true },
  { name: 'Tablet Landscape', width: 1024, height: 768, isMobile: false, hasTouch: true },
  { name: 'Desktop Wide', width: 1440, height: 900, isMobile: false, hasTouch: false },
];

async function run() {
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });

  const results = [];

  try {
    for (const vp of VIEWPORTS) {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        isMobile: vp.isMobile,
        hasTouch: vp.hasTouch,
      });
      const page = await context.newPage();
      const consoleErrors = [];
      page.on('pageerror', (err) => consoleErrors.push(err.message));

      await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('#demo-users-grid button', { timeout: 15000 });

      // Check login screen horizontal overflow
      const loginOverflow = await page.evaluate(() => ({
        scrollW: document.documentElement.scrollWidth,
        innerW: window.innerWidth,
      }));
      if (loginOverflow.scrollW > loginOverflow.innerW + 1) {
        throw new Error(`[${vp.name}] Login horizontal overflow: ${loginOverflow.scrollW} > ${loginOverflow.innerW}`);
      }

      // Click 1-click Admin demo persona (Meenakshi V)
      await page.click('button:has-text("Meenakshi V")');
      await page.waitForSelector('#app-view:not(.hidden)', { timeout: 10000 });
      await page.waitForSelector('#tickets-list > div', { timeout: 10000 });
      await page.waitForSelector('#twin-zone-pills button', { timeout: 10000 });

      // Verify 3D Digital Twin Canvas mounted & non-zero dimensions
      const twinAudit = await page.evaluate(() => {
        const canvas = document.querySelector('#campus-twin-canvas canvas');
        const rect = canvas ? canvas.getBoundingClientRect() : null;
        return {
          hasCanvas: Boolean(canvas),
          width: rect ? rect.width : 0,
          height: rect ? rect.height : 0,
        };
      });
      if (!twinAudit.hasCanvas || twinAudit.width < 200 || twinAudit.height < 200) {
        throw new Error(`[${vp.name}] 3D Twin canvas missing or invalid size: ${JSON.stringify(twinAudit)}`);
      }

      // Click Zone Quick-Jump button -> verify Spatial Inspector Card opens with real backend data
      await page.click('#twin-zone-pills button:has-text("CSE AI Lab")');
      await page.waitForSelector('#twin-inspector-card:not(.hidden)', { timeout: 5000 });
      await page.click('#twin-inspector-card button:has-text("✕")');

      // Test Guided Tour toggle & Reset View
      await page.click('#twin-tour-btn');
      await page.waitForSelector('#twin-inspector-card:not(.hidden)', { timeout: 5000 });
      await page.click('button:has-text("Reset View")');

      // Test 2D Classic fallback toggle & back to 3D Twin
      await page.click('#mode-btn-2d');
      await page.waitForSelector('#twin-stage-section', { state: 'hidden', timeout: 3000 });
      await page.click('#mode-btn-3d');
      await page.waitForSelector('#twin-stage-section', { state: 'visible', timeout: 3000 });

      // Verify adaptive navigation visibility (Bottom nav < 768px, Left Rail >= 768px)
      const navAudit = await page.evaluate(() => {
        const bottomNav = document.getElementById('mobile-bottom-nav');
        const sideRail = document.querySelector('aside');
        const bVisible = bottomNav && getComputedStyle(bottomNav).display !== 'none';
        const sVisible = sideRail && getComputedStyle(sideRail).display !== 'none';
        return {
          scrollW: document.documentElement.scrollWidth,
          innerW: window.innerWidth,
          bVisible,
          sVisible,
          ticketCount: document.querySelectorAll('#tickets-list > div').length,
        };
      });

      if (navAudit.scrollW > navAudit.innerW + 1) {
        throw new Error(`[${vp.name}] App horizontal overflow: ${navAudit.scrollW} > ${navAudit.innerW}`);
      }
      if (vp.width < 768 && (!navAudit.bVisible || navAudit.sVisible)) {
        throw new Error(`[${vp.name}] Expected bottom nav visible and side rail hidden at ${vp.width}px`);
      }
      if (vp.width >= 768 && (navAudit.bVisible || !navAudit.sVisible)) {
        throw new Error(`[${vp.name}] Expected side rail visible and bottom nav hidden at ${vp.width}px`);
      }

      // Open New Ticket modal and check it fits inside viewport
      if (vp.width < 768) {
        await page.click('#mobile-bottom-nav button:nth-child(3)');
      } else {
        await page.click('aside button:has-text("Report Issue")');
      }
      await page.waitForSelector('#new-ticket-modal:not(.hidden)');
      const modalFit = await page.evaluate(() => {
        const panel = document.querySelector('#new-ticket-modal .adaptive-modal-panel');
        const r = panel.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, width: r.width, winW: window.innerWidth, winH: window.innerHeight };
      });
      if (modalFit.width > modalFit.winW + 1 || modalFit.bottom > modalFit.winH + 2) {
        throw new Error(`[${vp.name}] New Ticket modal clipped: ${JSON.stringify(modalFit)}`);
      }

      // Trigger duplicate warning inside modal
      await page.fill('#nt-location', 'CSE AI Lab - Rig 12');
      await page.waitForSelector('#duplicate-warning-banner:not(.hidden)', { timeout: 5000 });
      await page.click('#new-ticket-modal button:has-text("Cancel")');

      // Open QR Drawer & scan QR-CSE-AI-12
      if (vp.width < 768) {
        await page.click('#mobile-bottom-nav button:has-text("Scan QR")');
      } else {
        await page.click('aside button:has-text("Scan Lab QR")');
      }
      await page.waitForSelector('#qr-drawer:not(.hidden)');
      await page.click('#qr-catalog-list button:has-text("QR-CSE-AI-12")');
      await page.waitForSelector('#qr-scan-result:not(.hidden)', { timeout: 5000 });
      await page.click('#qr-drawer button >> nth=0');

      // Open a ticket detail drawer
      await page.click('#tickets-list > div >> nth=0');
      await page.waitForSelector('#ticket-detail-modal:not(.hidden)', { timeout: 5000 });

      if (consoleErrors.length > 0) {
        throw new Error(`[${vp.name}] JS pageerrors: ${consoleErrors.join('; ')}`);
      }

      results.push({
        viewport: `${vp.name} (${vp.width}x${vp.height})`,
        overflow: `${navAudit.scrollW}/${navAudit.innerW}`,
        nav: vp.width < 768 ? 'bottom-bar' : 'side-rail',
        tickets: navAudit.ticketCount,
        status: 'PASS',
      });

      await context.close();
    }
  } finally {
    await browser.close();
  }

  console.table(results);
  console.log(`ALL_${results.length}_VIEWPORTS_PASSED`);
}

run().catch((err) => {
  console.error('ADAPTIVE_TEST_FAILED:', err);
  process.exit(1);
});
