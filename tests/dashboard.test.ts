// PURPOSE: Test file that checks dashboard.test for aave-keeper-base.
/**
 * Pages are data: no external resources, no device capture, no write action.
 *
 * A bank-grade dashboard is mostly an absence: no third-party script to trust,
 * no CDN to fail, no camera or microphone permission to request, no route that
 * changes the keeper. These tests pin that absence so a later "feature" has to
 * argue with a failing test first.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dashboardPage, loginPage } from '../src/dashboard.js';

const pages = { dashboard: dashboardPage(), login: loginPage('bad token') };

describe('no external surface', () => {
  it('loads nothing from another origin', () => {
    for (const [name, html] of Object.entries(pages)) {
      assert.doesNotMatch(html, /<script[^>]+src=/i, `${name} has an external script`);
      assert.doesNotMatch(html, /<link[^>]+href=/i, `${name} has an external stylesheet`);
      assert.doesNotMatch(html, /https?:\/\//i, `${name} references a URL`);
      assert.doesNotMatch(html, /@import/i, `${name} imports CSS`);
    }
  });

  it('requests no camera, microphone, location, clipboard, bluetooth or files', () => {
    const forbidden = [
      'getUserMedia',
      'mediaDevices',
      'geolocation',
      'navigator.bluetooth',
      'navigator.usb',
      'navigator.serial',
      'clipboard',
      'showOpenFilePicker',
      'Notification.requestPermission',
    ];
    for (const [name, html] of Object.entries(pages)) {
      for (const api of forbidden) assert.equal(html.includes(api), false, `${name} references ${api}`);
    }
  });

  it('says what it is, so the permission question never arises', () => {
    assert.match(pages.login, /cannot access your camera, microphone, location or files/i);
    assert.match(pages.dashboard, /no signing, no sends, no chain writes/i);
  });
});

describe('dashboard structure', () => {
  it('marks the page up semantically and accessibly', () => {
    assert.match(pages.dashboard, /<html lang="en" data-theme="dark">/);
    assert.match(pages.dashboard, /Risk terminal/i);
    assert.match(pages.dashboard, /class="termline"/);
    assert.match(pages.dashboard, /<main id="main">/);
    assert.match(pages.dashboard, /class="skip"/);
    assert.match(pages.dashboard, /aria-live="polite"/);
    assert.match(pages.dashboard, /role="progressbar"/);
    assert.match(pages.dashboard, /aria-pressed="true"/);
    assert.doesNotMatch(pages.dashboard, /<img/i);
  });

  it('reads only the read-only endpoints', () => {
    assert.match(pages.dashboard, /\/api\/status/);
    assert.match(pages.dashboard, /\/api\/journal/);
    assert.doesNotMatch(pages.dashboard, /method="post" action="\/(?!login|logout)/);
  });

  it('escapes journal values before they reach the DOM', () => {
    assert.match(pages.dashboard, /function esc\(/);
    assert.match(pages.dashboard, /&quot;/);
  });

  it('never echoes the submitted token back', () => {
    const failed = loginPage('that token is not a device token');
    assert.equal(failed.includes('that token is not a device token'), true);
    assert.doesNotMatch(failed, /value="[a-f0-9]{32,}"/);
  });
});
