#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const workspace = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const chrome = process.env.CHROME_PATH
  || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const baseUrl = (process.env.SCANVIORA_LEGAL_TEST_URL || 'http://127.0.0.1:4173').replace(/\/$/, '');
const port = 9333;
const profile = path.join(workspace, '.runtime', `legal-layout-${process.pid}`);
await mkdir(profile, { recursive: true });

const browser = spawn(chrome, [
  '--headless=new',
  '--disable-gpu',
  '--no-sandbox',
  '--hide-scrollbars',
  `--remote-debugging-port=${port}`,
  `--user-data-dir=${profile}`,
  'about:blank',
], { stdio: 'ignore', windowsHide: true });
browser.once('error', error => {
  console.error(`Could not start Chrome layout verification: ${error.message}`);
});

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function getTarget() {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const targets = await fetch(`http://127.0.0.1:${port}/json`).then(response => response.json());
      const page = targets.find(target => target.type === 'page');
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch {
      // Chrome is still starting.
    }
    await sleep(100);
  }
  throw new Error('Chrome DevTools endpoint did not start');
}

const socket = new WebSocket(await getTarget());
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true });
  socket.addEventListener('error', reject, { once: true });
});

let sequence = 0;
const pending = new Map();
socket.addEventListener('message', event => {
  const message = JSON.parse(String(event.data));
  const request = pending.get(message.id);
  if (!request) return;
  pending.delete(message.id);
  if (message.error) request.reject(new Error(message.error.message));
  else request.resolve(message.result);
});

function send(method, params = {}) {
  const id = ++sequence;
  socket.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}

async function evaluate(expression) {
  const result = await send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result.exceptionDetails) {
    throw new Error(
      result.exceptionDetails.exception?.description
      || result.exceptionDetails.text
      || 'Browser evaluation failed',
    );
  }
  return result.result.value;
}

async function navigate(url) {
  await send('Page.navigate', { url });
  await sleep(700);
}

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', {
  width: 390,
  height: 844,
  deviceScaleFactor: 1,
  mobile: true,
});
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `(() => {
    const originalFetch = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const raw = typeof input === 'string' ? input : input.url;
      const pathname = new URL(raw, location.origin).pathname;
      if (pathname === '/api/account/deletion/status') {
        return new Response(JSON.stringify({
          success: true,
          authenticated: true,
          email: 'owner@example.test',
          hasPassword: true,
          reauthMethod: 'password',
          reauthenticated: false,
          canDelete: true,
          blocker: null,
          workspaceCount: 1,
          workspacesToDelete: 1,
          membershipsToRemove: 0,
          confirmationPhrase: 'DELETE MY ACCOUNT'
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (pathname === '/api/account/delete') {
        window.__scanvioraDeletionPayload = JSON.parse(String(init?.body || '{}'));
        return new Response(JSON.stringify({
          success: true,
          deleted: true,
          retainedContractCount: 1,
          googleRevocationAttempted: true
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return originalFetch(input, init);
    };
  })();`,
});

const routes = ['privacy', 'terms', 'delete-account', 'support'];
const languages = ['en', 'cs', 'ru'];
const configuredContacts = [
  'info@scanviora.example',
  'support@scanviora.example',
  'privacy@scanviora.example',
  'security@scanviora.example',
];
const legalConfiguredEmails = [...configuredContacts, 'noreply@scanviora.example'];
const results = [];
const failures = [];

for (const route of routes) {
  const response = await fetch(`${baseUrl}/${route}?lang=en`);
  if (response.status !== 200) failures.push(`${route} returned HTTP ${response.status}`);
  for (const language of languages) {
    await navigate(`${baseUrl}/${route}?lang=${language}`);
    const state = await evaluate(`({
      route: document.body.dataset.legalPage,
      lang: document.documentElement.lang,
      heading: document.querySelector('.legal-hero h1')?.textContent?.trim() || '',
      articleHeading: document.querySelector('.legal-article h2')?.textContent?.trim() || '',
      clientWidth: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
      missing: document.querySelectorAll('[data-legal-missing]').length,
      internalText: /repozit|repository|GOOGLE_OAUTH_COMPLIANCE_REPORT|not implemented|Not configured in this build|current code|audited application|implementation controls|deployment configuration/i.test(document.body.innerText),
      contactHrefs: Array.from(document.querySelectorAll('[data-legal-contact-link]')).map(link => link.getAttribute('href') || ''),
      contactCards: Array.from(document.querySelectorAll('[data-legal-contact-directory] .legal-fact')).map(fact => ({
        label: fact.querySelector('span')?.textContent?.trim() || '',
        text: fact.querySelector('a')?.textContent?.trim() || '',
        href: fact.querySelector('a')?.getAttribute('href') || ''
      })),
      notificationAddress: document.querySelector('[data-legal-notification-email]')?.textContent?.trim() || '',
      routeLanguages: Array.from(document.querySelectorAll('[data-legal-route]')).map(link => link.getAttribute('href') || '')
      ,
      emptyLinks: Array.from(document.querySelectorAll('a')).filter(link => {
        const href = link.getAttribute('href') || '';
        return !href || href === '#' || href.startsWith('javascript:');
      }).map(link => link.textContent?.trim() || '(untitled)')
    })`);
    if (state.route !== route) failures.push(`${route}/${language}: page marker ${state.route}`);
    if (state.lang !== language) failures.push(`${route}/${language}: html lang=${state.lang}`);
    if (!state.heading || !state.articleHeading) failures.push(`${route}/${language}: localized heading missing`);
    if (state.scrollWidth > state.clientWidth + 1) failures.push(`${route}/${language}: horizontal overflow`);
    if (state.missing) failures.push(`${route}/${language}: ${state.missing} mandatory operator values missing`);
    if (state.internalText) failures.push(`${route}/${language}: internal implementation copy is still public`);
    if (state.emptyLinks.length) failures.push(`${route}/${language}: empty or placeholder links remain: ${state.emptyLinks.join(', ')}`);
    if (!state.contactHrefs.length || state.contactHrefs.some(href => !legalConfiguredEmails.some(email => href.startsWith(`mailto:${email}`)))) {
      failures.push(`${route}/${language}: configured contact links are not functional`);
    }
    if (configuredContacts.some(email => !state.contactHrefs.some(href => href.startsWith(`mailto:${email}`)))) {
      failures.push(`${route}/${language}: one or more configured contact channels are missing`);
    }
    const expectedCardCount = route === 'privacy' ? configuredContacts.length + 1 : configuredContacts.length;
    if (state.contactCards.length !== expectedCardCount) {
      failures.push(`${route}/${language}: contact channel directory has ${state.contactCards.length} cards, expected ${expectedCardCount}`);
    }
    for (const email of configuredContacts) {
      const card = state.contactCards.find(candidate => candidate.text === email);
      if (!card || !card.label || !card.href.startsWith(`mailto:${email}`)) {
        failures.push(`${route}/${language}: visible and clickable contact card missing for ${email}`);
      }
    }
    if (route === 'privacy') {
      const notificationEmail = 'noreply@scanviora.example';
      const card = state.contactCards.find(candidate => candidate.text === notificationEmail);
      if (!card || !card.label || !card.href.startsWith(`mailto:${notificationEmail}`)) {
        failures.push(`${route}/${language}: visible and clickable automated-notification address is missing`);
      }
    }
    if (route === 'privacy' && state.notificationAddress !== 'noreply@scanviora.example') {
      failures.push(`${route}/${language}: automated-notification address is missing`);
    }
    if (state.routeLanguages.some(href => !href.includes(`lang=${language}`))) {
      failures.push(`${route}/${language}: legal navigation does not preserve language`);
    }
    results.push({ route, language, ...state, contactHrefs: state.contactHrefs.length, routeLanguages: undefined });
  }
}

await navigate(`${baseUrl}/privacy?lang=cs`);
await evaluate(`document.querySelector('[data-legal-language="ru"]')?.click()`);
await sleep(250);
const switched = await evaluate(`({
  lang: document.documentElement.lang,
  title: document.querySelector('.legal-hero h1')?.textContent?.trim() || '',
  article: document.querySelector('.legal-article h2')?.textContent?.trim() || '',
  url: location.href
})`);
if (switched.lang !== 'ru' || !switched.url.includes('lang=ru')) {
  failures.push('Language button did not switch the page to Russian');
}

await navigate(`${baseUrl}/delete-account?lang=en`);
const deletionBefore = await evaluate(`({
  formVisible: !document.querySelector('[data-deletion-form]')?.hidden,
  account: document.querySelector('[data-deletion-account-summary]')?.textContent || '',
  disabled: document.querySelector('[data-deletion-submit]')?.disabled
})`);
if (!deletionBefore.formVisible || !deletionBefore.account.includes('owner@example.test')) {
  failures.push('Authenticated account-deletion form did not render');
}
await evaluate(`(() => {
  const set = (selector, value) => {
    const element = document.querySelector(selector);
    element.value = value;
    element.dispatchEvent(new Event('input', { bubbles: true }));
  };
  set('#deletion-password', 'synthetic-current-password');
  set('#deletion-confirmation', 'DELETE MY ACCOUNT');
  const retention = document.querySelector('#deletion-retention');
  retention.checked = true;
  retention.dispatchEvent(new Event('change', { bubbles: true }));
  document.querySelector('[data-deletion-form]').requestSubmit();
})()`);
await sleep(300);
const deletionAfter = await evaluate(`({
  payload: window.__scanvioraDeletionPayload || null,
  completeVisible: !document.querySelector('[data-deletion-complete]')?.hidden,
  completeText: document.querySelector('[data-deletion-complete]')?.textContent || '',
  error: document.querySelector('[data-deletion-error]')?.textContent || ''
})`);
if (deletionAfter.payload?.confirmation !== 'DELETE MY ACCOUNT'
    || deletionAfter.payload?.acknowledgeRetention !== true
    || deletionAfter.payload?.password !== 'synthetic-current-password') {
  failures.push('Account-deletion form did not submit explicit confirmation, retention acknowledgement and reauthentication');
}
if (!deletionAfter.completeVisible || deletionAfter.error) {
  failures.push('Account-deletion success state did not render');
}

const landingStates = [];
for (const language of languages) {
  await navigate(`${baseUrl}/scanviora-landing-v4-1.html`);
  await evaluate(`localStorage.setItem('docscan.ui.language.v1', ${JSON.stringify(language)}); localStorage.setItem('docscan.ui.language.source', 'manual')`);
  await navigate(`${baseUrl}/scanviora-landing-v4-1.html`);
  const landingState = await evaluate(`({
    lang: document.documentElement.lang,
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
    contactHrefs: Array.from(document.querySelectorAll('[data-landing-contact]')).map(link => link.getAttribute('href') || ''),
    contactLabels: Array.from(document.querySelectorAll('[data-landing-contact]')).map(link => link.textContent || ''),
    routeLanguages: Array.from(document.querySelectorAll('[data-landing-legal-route]')).map(link => link.getAttribute('href') || ''),
    contactWarning: /Not configured|není nastaveno|не настроено/i.test(document.body.innerText)
  })`);
  if (landingState.lang !== language) failures.push(`landing/${language}: html lang=${landingState.lang}`);
  if (landingState.scrollWidth > landingState.clientWidth + 1) failures.push(`landing/${language}: horizontal overflow`);
  if (landingState.contactHrefs.length !== configuredContacts.length
      || configuredContacts.some(email => !landingState.contactHrefs.some(href => href.startsWith(`mailto:${email}`)))) {
    failures.push(`landing/${language}: configured mail-to links are missing`);
  }
  if (landingState.contactLabels.some((label, index) => label !== configuredContacts[index])) {
    failures.push(`landing/${language}: visible contact addresses are not configured`);
  }
  if (landingState.routeLanguages.some(href => !href.includes(`lang=${language}`))) {
    failures.push(`landing/${language}: legal footer does not preserve language`);
  }
  if (landingState.contactWarning) failures.push(`landing/${language}: contact configuration warning is visible`);
  landingStates.push({ language, ...landingState });
}

await navigate(`${baseUrl}/`);
const homepage = await evaluate(`(() => {
  const frame = document.querySelector('iframe');
  const homeDocument = frame?.contentDocument;
  return {
    title: homeDocument?.title || '',
    description: homeDocument?.querySelector('meta[name="description"]')?.getAttribute('content') || '',
    heading: homeDocument?.querySelector('h1')?.textContent?.replace(/\\s+/g, ' ').trim() || '',
    privacyHref: homeDocument?.querySelector('a[href^="/privacy"]')?.getAttribute('href') || '',
    bodyText: homeDocument?.body?.innerText?.slice(0, 1200) || ''
  };
})()`);
if (!homepage.title.includes('Scanviora AI') || !homepage.heading) {
  failures.push('homepage: Scanviora AI product heading is missing');
}
if (!/document|scan|OCR|intelligence/i.test(`${homepage.description} ${homepage.bodyText}`)) {
  failures.push('homepage: product description is missing');
}
if (!homepage.privacyHref.startsWith('/privacy')) {
  failures.push('homepage: Privacy Policy link is missing');
}

const capture = await send('Page.captureScreenshot', {
  format: 'png',
  captureBeyondViewport: false,
});
const screenshot = path.join(workspace, '.runtime', 'legal-deletion-mobile-cdp.png');
await writeFile(screenshot, Buffer.from(capture.data, 'base64'));

await send('Browser.close').catch(() => undefined);
socket.close();

console.log(JSON.stringify({
  viewport: { width: 390, height: 844 },
  routes: results,
  switched,
  homepage,
  landingStates,
  deletionBefore,
  deletionAfter,
  screenshot,
  failures,
}, null, 2));

if (failures.length) process.exitCode = 1;
