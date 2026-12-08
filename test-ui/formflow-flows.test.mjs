// Browser test of FormFlow's sidebar with a linked (fake) Google Form at the 300 px width of a Google
// Sheets sidebar: form status, a response limit, the Prefill Link Generator with a data range and an
// output column, and Selected Rows Only. The generic ui.test.mjs has no form to work with because the
// mock cannot link one. HTML in sheet data must stay inert.
//
// Requires Playwright with Chromium: npx playwright install chromium
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createAddonRuntime } from '../tools/gas-mock/index.mjs';
import { loadPlaywright, bridgeScript } from '../tools/ui-harness.mjs';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const pw = loadPlaywright();
const RESPONSES = 'Form Responses 1';
const XSS = '<img src=x onerror="window.__xss=1">';

function makeFakeForm(rt, { title = 'Event Registration', accepting = true, responses = 0, items = [] } = {}) {
  const state = { accepting, responses, closedMessage: '', choiceUpdates: [] };
  const isDate = value => Object.prototype.toString.call(value) === '[object Date]';
  const fakeItems = items.map((spec, index) => {
    const item = { choices: (spec.choices || []).slice() };
    const typedItem = {
      createResponse: (...args) => {
        const value = args.length === 1 ? args[0] : args;
        const allowed = choice => item.choices.includes(choice);
        if (['MULTIPLE_CHOICE', 'LIST'].includes(spec.type) && !allowed(value)) throw new Error('Invalid response submitted to item.');
        if (spec.type === 'CHECKBOX' && !value.every(allowed)) throw new Error('Invalid response submitted to item.');
        return { item, value };
      },
      setChoiceValues: values => {
        item.choices = Array.from(values);
        state.choiceUpdates.push({ title: spec.title, values: Array.from(values) });
        return typedItem;
      },
    };
    const as = () => typedItem;
    return Object.assign(item, {
      getId: () => 1000 + index,
      getTitle: () => spec.title,
      getType: () => rt.eval(`FormApp.ItemType.${spec.type}`),
      asTextItem: as, asParagraphTextItem: as, asMultipleChoiceItem: as, asListItem: as,
      asCheckboxItem: as, asScaleItem: as, asDateItem: as, asDateTimeItem: as, asTimeItem: as,
    });
  });
  const form = {
    getId: () => 'form-1',
    getTitle: () => title,
    getPublishedUrl: () => 'https://docs.google.com/forms/d/e/form-1/viewform',
    getEditUrl: () => 'https://docs.google.com/forms/d/form-1/edit',
    isAcceptingResponses: () => state.accepting,
    setAcceptingResponses: value => ((state.accepting = value), form),
    setCustomClosedFormMessage: message => ((state.closedMessage = message), form),
    getResponses: () => Array.from({ length: state.responses }, () => ({})),
    getItems: () => fakeItems.slice(),
    getItemById: id => fakeItems.find(item => item.getId() === Number(id)) || null,
    createResponse: () => {
      const answers = [];
      const response = {
        withItemResponse: answer => (answers.push(answer), response),
        toPrefilledUrl: () => 'https://docs.google.com/forms/d/e/form-1/viewform?usp=pp_url' + answers.map(answer => {
          const value = Array.isArray(answer.value) ? answer.value.join('|') : isDate(answer.value) ? answer.value.toISOString() : answer.value;
          return `&entry.${answer.item.getId()}=${encodeURIComponent(value)}`;
        }).join(''),
      };
      return response;
    },
  };
  return { form, state };
}

function linkForm(rt, options = {}, sheetName = RESPONSES) {
  const fake = makeFakeForm(rt, options);
  const url = fake.form.getEditUrl();
  const sheet = rt.sheet(sheetName);
  sheet.getFormUrl = () => url;
  sheet._ss.getFormUrl = () => url;
  const realFormApp = rt.context.FormApp;
  rt.context.FormApp = new Proxy(realFormApp, {
    get: (target, key) => (key === 'openByUrl' || key === 'openById' ? () => fake.form : target[key]),
  });
  return fake;
}


async function openUi(browser, rt, ui) {
  const page = await browser.newPage({ viewport: { width: 300, height: 900 } });
  const errors = [];
  page.on('pageerror', e => errors.push(`page error: ${e.message}`));
  page.on('console', m => m.type() === 'error' && !/Failed to load resource|net::ERR/.test(m.text()) && errors.push(`console.error: ${m.text()}`));
  await page.route('**/*', route => (/^(data|blob|about):/.test(route.request().url()) ? route.continue() : route.abort()));
  await page.exposeBinding('__gasCall', async (_source, name, argsJson) => {
    try {
      const value = rt.callFromClient(name, ...JSON.parse(argsJson));
      for (const p of rt.state.clientProblems.splice(0)) errors.push(`unsendable: ${p.problems.join('; ')}`);
      return JSON.stringify({ ok: true, value: value === undefined ? null : value });
    } catch (e) {
      return JSON.stringify({ ok: false, error: e.message });
    }
  });
  await page.exposeBinding('__gasHost', async () => {});
  const bridge = `<script>${bridgeScript(rt.functionNames().filter(n => !n.endsWith('_')))}</script>`;
  await page.setContent(ui.html.replace(/<head[^>]*>/i, m => m + bridge), { waitUntil: 'load' });
  return { page, errors };
}

test('status, a response limit and the prefill generator work in the sidebar at 300 px', { skip: !pw && 'playwright is not installed', timeout: 180000 }, async () => {
  const rt = createAddonRuntime(SRC, {
    spreadsheet: {
      name: 'Registrations',
      sheets: {
        [RESPONSES]: [['Timestamp', 'Name'], [new Date(Date.UTC(2026, 10, 2, 15)), 'Person 1'], [new Date(Date.UTC(2026, 10, 3, 15)), 'Person 2']],
        Invites: [
          ['Autumn event invitations', '', ''],
          ['Name', 'Attending', 'Remarks'],
          [`Dana ${XSS}`, 'Yes', 'vip'],
          ['Eli', 'No', ''],
          ['Fay', 'Yes', ''],
        ],
      },
    },
    selection: 'Invites!A5',
  });
  linkForm(rt, {
    responses: 2,
    items: [{ title: 'Name', type: 'TEXT' }, { title: 'Attending', type: 'MULTIPLE_CHOICE', choices: ['Yes', 'No'] }],
  });
  rt.open('FULL');
  rt.call('showSidebar');
  const browser = await pw.chromium.launch();
  try {
    const { page, errors } = await openUi(browser, rt, rt.lastUi());
    const notice = () => page.textContent('#notice');
    await page.waitForFunction(() => /Event Registration/.test(document.querySelector('#formStatus').textContent));
    assert.match(await page.textContent('#formStatus'), /Accepting responses/);
    assert.equal(await page.textContent('#responseCount'), '2');

    // A response limit: one more response closes the form.
    await page.click('.feature-card:has-text("Form Limiter")');
    await page.fill('#limiterName', 'Seats');
    await page.fill('#maxResponses', '5');
    await page.click('#limiterSubmit');
    await page.waitForFunction(() => /limit/i.test(document.querySelector('#notice').textContent));
    const limiters = JSON.parse(rt.state.properties.document.get('formflow_limiters'));
    assert.equal(Object.values(limiters)[0].maxResponses, 5);
    assert.equal(rt.state.triggers.filter(t => t.getHandlerFunction() === 'onFormSubmit').length, 1);
    await page.waitForFunction(() => getComputedStyle(document.querySelector('#limiterModal')).display === 'none');

    // Prefill generator: only the block A2:C5, links into column E, then only the selected row.
    await page.click('.feature-card:has-text("Prefill Generator")');
    await page.selectOption('#prefillSheet', 'Invites');
    await page.fill('#prefillDataRange', 'A2:C5');
    await page.fill('#prefillOutputColumn', 'e');
    await page.click('.btn:has-text("Generate Links")');
    await page.waitForFunction(() => /Generated 3 link/.test(document.querySelector('#prefillResults').textContent));
    assert.match(await page.textContent('#prefillResults'), /column E of\s+Invites/);
    const rows = rt.values('Invites');
    assert.equal(rows[1][4], 'Prefilled Link');
    assert.match(rows[2][4], /entry\.1000=Dana/);
    assert.match(rows[4][4], /entry\.1000=Fay&entry\.1001=Yes$/);
    assert.equal(rows[0][4], '');
    assert.equal(await page.evaluate(() => window.__xss), undefined, 'injected markup did not run');
    await page.waitForFunction(() => /Range A2:C5/.test(document.querySelector('#prefillList').textContent));

    // Selected rows only: row 5 (Fay) is selected in the sheet.
    rt.setValues('Invites', rt.values('Invites').map((row, index) => (index >= 2 ? [...row.slice(0, 4), ''] : row)));
    await page.click('.btn:has-text("Selected Rows Only")');
    await page.waitForFunction(() => /Generated 1 link/.test(document.querySelector('#prefillResults').textContent));
    assert.equal(rt.values('Invites')[2][4], '');
    assert.match(rt.values('Invites')[4][4], /entry\.1000=Fay/);

    // A wrong range is explained instead of failing silently.
    await page.fill('#prefillDataRange', 'nonsense');
    await page.click('.btn:has-text("Generate Links")');
    await page.waitForFunction(() => /not a valid range/.test(document.querySelector('#prefillResults').textContent));

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 0, `the sidebar overflows by ${overflow}px`);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
