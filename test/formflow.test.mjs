// Unit tests for FormFlow's core behaviour, run against the gas-mock Apps Script runtime.
//
// The mock cannot link a Google Form to a sheet (Sheet.getFormUrl() is always empty and FormApp
// returns forms without items or responses), so linkForm() below puts a small fake Form into the
// sandbox: it records closing, choice updates and prefilled answers like the real FormApp does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createAddonRuntime } from '../tools/gas-mock/index.mjs';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const RESPONSES = 'Form Responses 1';
const DAY = 24 * 60 * 60 * 1000;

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

/** Links a fake form to a response sheet of the runtime's spreadsheet. */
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

function responseRows(count, start = Date.UTC(2026, 10, 2, 15)) {
  const rows = [['Timestamp', 'Name', 'Email', 'Attending', '', '', '', 'Number', 'Double']];
  for (let i = 0; i < count; i++) rows.push([new Date(start + i * DAY), `Person ${i + 1}`, `p${i + 1}@example.com`, 'Yes']);
  return rows;
}

function newRuntime({ responses = 3, extraSheets = {}, selection = `${RESPONSES}!A1`, ...options } = {}) {
  const rt = createAddonRuntime(SRC, {
    spreadsheet: { name: 'Registrations', sheets: { [RESPONSES]: responseRows(responses), ...extraSheets } },
    selection,
    ...options,
  });
  assert.equal(rt.loadError, null);
  return rt;
}

const formula = (rt, sheet, row, col) => rt.formulas(sheet).find(f => f.row === row && f.col === col)?.formula ?? '';
const configs = (rt, key) => JSON.parse(rt.state.properties.document.get(key) || '{}');
const triggersOf = (rt, handler) => rt.state.triggers.filter(t => t.getHandlerFunction() === handler);
const submitEvent = (rt, row) => rt.eval(`({ range: SpreadsheetApp.getActive().getSheetByName('${RESPONSES}').getRange(${row}, 1, 1, 4) })`);
const lastAlert = rt => rt.state.alerts.at(-1);
const alertText = alert => `${alert?.title ?? ''} ${alert?.prompt ?? alert?.message ?? ''}`;

test('the menu only builds itself in AuthMode.NONE and every item has a server function', () => {
  const rt = newRuntime();
  const items = rt.open('NONE');
  assert.deepEqual(items.map(i => i.functionName), [
    'showSidebar', 'setupCopyDown', 'testFormulaCopyFromMenu', 'setupFormLimits', 'checkFormStatusFromMenu',
    'showPrefillGenerator', 'showAnalytics', 'showSettings', 'showHelp',
  ]);
  for (const item of items) assert.ok(rt.hasFunction(item.functionName), item.functionName);
  assert.equal(rt.state.properties.document.size, 0, 'onOpen must not touch properties');
});

test('without a linked form every action explains how to link one', () => {
  const rt = newRuntime();
  assert.match(rt.call('setupFormulaCopyDown', { ranges: [{ range: 'H2:I2' }] }).error, /Link to Sheets/);
  assert.match(rt.call('setupFormLimiter', { type: 'count', maxResponses: 5 }).error, /Link to Sheets/);
  rt.call('checkFormStatusFromMenu');
  assert.match(alertText(lastAlert(rt)), /not linked to a Google Form/);
  assert.match(rt.call('generatePrefillLinks', {}).error, /Link to Sheets/);
  assert.match(rt.call('getFormQuestions').error, /Link to Sheets/);
  assert.equal(rt.callFromClient('getFormFlowData').formInfo.hasForm, false);
  assert.equal(rt.callFromClient('getAnalyticsData').hasForm, false);
});

test('copy-down setup saves the rule and adds one form-submit trigger for this spreadsheet', () => {
  const rt = newRuntime();
  linkForm(rt, { responses: 3 });
  rt.setValues(RESPONSES, [[], ['', '', '', '', '', '', '', '=ROW()-1', '=H2*2']]);
  const result = rt.callFromClient('setupFormulaCopyDown', { name: 'Scores', ranges: [{ range: 'h2:i2' }] });
  assert.equal(result.success, true, result.error);
  const rule = Object.values(configs(rt, 'formflow_formulas'))[0];
  assert.equal(rule.name, 'Scores');
  assert.deepEqual(rule.ranges, [{ range: 'H2:I2' }]);
  assert.equal(rule.sheetName, RESPONSES);

  rt.callFromClient('setupFormulaCopyDown', { ranges: ['H2'] });
  const submitTriggers = triggersOf(rt, 'onFormSubmit');
  assert.equal(submitTriggers.length, 1, 'the trigger is created once');
  assert.equal(String(submitTriggers[0].getEventType()), 'ON_FORM_SUBMIT');
  assert.equal(submitTriggers[0].getTriggerSourceId(), rt.eval('SpreadsheetApp.getActive().getId()'), 'built with forSpreadsheet()');
});

test('copy-down setup rejects ranges it cannot use, with a reason', () => {
  const rt = newRuntime({ extraSheets: { Notes: [['x']] } });
  linkForm(rt);
  rt.setValues(RESPONSES, [[], ['', '', '', '', '', '', '', '=ROW()-1']]);
  const error = range => rt.call('setupFormulaCopyDown', { ranges: [{ range }] }).error;
  assert.match(error('H2:H5'), /spans several rows/);
  assert.match(error('H1'), /Row 1 holds the question titles/);
  assert.match(error('J2'), /has no formulas/);
  assert.match(error('not a range'), /not valid/);
  assert.match(error('Notes!H2'), /another sheet/);
  assert.match(rt.call('setupFormulaCopyDown', { ranges: [] }).error, /at least one range/);
  assert.deepEqual(configs(rt, 'formflow_formulas'), {});
});

test('a new response gets the formulas, typed values are kept, and a renamed sheet still works', () => {
  const rt = newRuntime({ responses: 3 });
  linkForm(rt, { responses: 3 });
  rt.setValues(RESPONSES, [[], ['', '', '', '', '', '', '', '=ROW()-1', '=H2*2']]);
  assert.equal(rt.call('setupFormulaCopyDown', { ranges: [{ range: 'H2:I2' }] }).success, true);

  rt.setValues(RESPONSES, [[], [], [], [], [new Date(), 'New person', 'new@example.com', 'No', '', '', '', '', 'typed']]);
  rt.call('onFormSubmit', submitEvent(rt, 5));
  assert.equal(formula(rt, RESPONSES, 5, 8), '=ROW()-1');
  assert.equal(rt.values(RESPONSES)[4][8], 'typed', 'a typed value is never overwritten');

  rt.eval(`SpreadsheetApp.getActive().getSheetByName('${RESPONSES}').setName('Responses')`);
  rt.setValues('Responses', [[], [], [], [], [], [new Date(), 'Another', 'a@example.com', 'Yes']]);
  rt.call('onFormSubmit', rt.eval(`({ range: SpreadsheetApp.getActive().getSheetByName('Responses').getRange(6, 1, 1, 4) })`));
  assert.equal(formula(rt, 'Responses', 6, 9), '=H2*2', 'rule follows the renamed sheet (the mock does not shift R1C1 references)');

  const rule = Object.values(configs(rt, 'formflow_formulas'))[0];
  assert.equal(rule.copiedRows, 2);
  assert.equal(rule.sheetName, 'Responses');
  assert.equal(configs(rt, 'formflow_analytics').totalSubmissions, 2);
});

test('Test Formulas fills the latest response row and Fill rows backfills older rows', () => {
  const rt = newRuntime({ responses: 4 });
  linkForm(rt, { responses: 4 });
  rt.setValues(RESPONSES, [[], ['', '', '', '', '', '', '', '=ROW()-1']]);
  const id = rt.call('setupFormulaCopyDown', { ranges: [{ range: 'H2' }] }).configId;

  rt.call('testFormulaCopyFromMenu');
  assert.match(alertText(lastAlert(rt)), /copied 1 formula cell\(s\) into row 5/);
  assert.equal(formula(rt, RESPONSES, 5, 8), '=ROW()-1');
  assert.equal(formula(rt, RESPONSES, 3, 8), '');

  const filled = rt.callFromClient('fillExistingRows', id);
  assert.match(filled.message, /Filled 2 formula cell\(s\)/);
  assert.deepEqual([3, 4, 5].map(row => formula(rt, RESPONSES, row, 8)), ['=ROW()-1', '=ROW()-1', '=ROW()-1']);
});

test('Test Formulas on a header-only response sheet explains there is nothing to test', () => {
  const rt = newRuntime({ responses: 0 });
  linkForm(rt);
  rt.call('testFormulaCopyFromMenu');
  assert.match(alertText(lastAlert(rt)), /no copy-down rules yet/);
  rt.setValues(RESPONSES, [[], ['', '', '', '', '', '', '', '=ROW()-1']]);
  assert.equal(rt.call('setupFormulaCopyDown', { ranges: [{ range: 'H2' }] }).success, true);
  assert.match(rt.call('testFormulaCopy').message, /no responses below the formula row/);
});

test('a response-count limit closes the form, sets the closed message and emails the owner', () => {
  const rt = newRuntime({ user: { email: 'owner@example.com' } });
  const fake = linkForm(rt, { responses: 3 });
  const result = rt.callFromClient('setupFormLimiter', { name: 'Seats', type: 'count', maxResponses: 4, closedMessage: 'Registration is full' });
  assert.equal(result.success, true, result.error);
  assert.equal(triggersOf(rt, 'onFormSubmit').length, 1);
  assert.equal(triggersOf(rt, 'checkFormLimits').length, 0, 'count limits need no clock trigger');

  rt.call('onFormSubmit', submitEvent(rt, 4));
  assert.equal(fake.state.accepting, true, 'still open at 3 of 4');

  fake.state.responses = 4;
  rt.call('onFormSubmit', submitEvent(rt, 4));
  assert.equal(fake.state.accepting, false);
  assert.equal(fake.state.closedMessage, 'Registration is full');
  assert.equal(rt.state.emails.length, 1);
  assert.equal(rt.state.emails[0].to, 'owner@example.com');
  assert.match(rt.state.emails[0].subject, /Form closed: Event Registration/);
  const limiter = Object.values(configs(rt, 'formflow_limiters'))[0];
  assert.equal(limiter.formClosed, true);

  rt.call('onFormSubmit', submitEvent(rt, 4));
  assert.equal(rt.state.emails.length, 1, 'the closing email is sent once');
  const status = rt.callFromClient('checkFormStatus');
  assert.equal(status.isAcceptingResponses, false);
  assert.match(status.limiters[0].statusLabel, /^closed /);
});

test('limit input is validated with friendly messages', () => {
  const rt = newRuntime();
  linkForm(rt, { responses: 3 });
  const error = config => rt.call('setupFormLimiter', config).error;
  assert.match(error({ type: 'sometimes' }), /Choose a limit type/);
  assert.match(error({ type: 'count', maxResponses: 2.5 }), /whole number/);
  assert.match(error({ type: 'count', maxResponses: 3 }), /already has 3 responses/);
  assert.match(error({ type: 'datetime', closeDateTime: 'next friday' }), /Choose the date and time/);
  assert.match(error({ type: 'datetime', closeDateTime: '2020-01-01T09:00' }), /must be in the future/);
  assert.deepEqual(configs(rt, 'formflow_limiters'), {});
});

test('a closing time is read in the spreadsheet time zone and scheduled with one clock trigger', () => {
  const rt = newRuntime({ timeZone: 'America/New_York' });
  const fake = linkForm(rt);
  assert.equal(rt.call('setupFormLimiter', { name: 'Deadline', type: 'datetime', closeDateTime: '2030-06-15T17:00' }).success, true);
  const limiter = Object.values(configs(rt, 'formflow_limiters'))[0];
  assert.equal(limiter.closeDateTime, '2030-06-15T21:00:00.000Z', '5 PM New York (EDT) is 21:00 UTC');
  const clock = triggersOf(rt, 'checkFormLimits');
  assert.equal(clock.length, 1);
  assert.equal(new Date(clock[0]._spec.at).toISOString(), '2030-06-15T21:00:00.000Z');
  assert.match(rt.callFromClient('getFormFlowData').limiterConfigs[0].summary, /Closes at Jun 15, 2030 5:00 PM/);

  // The closing time passes: the scheduled run closes the form and removes the finished trigger.
  const stored = configs(rt, 'formflow_limiters');
  stored[limiter.id].closeDateTime = new Date(Date.now() - 60000).toISOString();
  rt.state.properties.document.set('formflow_limiters', JSON.stringify(stored));
  assert.deepEqual([...rt.call('checkFormLimits', {}).closed], ['Deadline']);
  assert.equal(fake.state.accepting, false);
  assert.equal(triggersOf(rt, 'checkFormLimits').length, 0);
});

test('an early warning email is sent once when a count limit is nearly reached', () => {
  const rt = newRuntime();
  const fake = linkForm(rt, { responses: 7 });
  assert.equal(rt.callFromClient('saveSettings', { notifyOnClose: true, notificationEmail: 'team@example.com', warnAtPercent: 80 }).success, true);
  assert.equal(rt.call('setupFormLimiter', { type: 'count', maxResponses: 10 }).success, true);
  rt.call('onFormSubmit', submitEvent(rt, 4));
  assert.equal(rt.state.emails.length, 0);
  fake.state.responses = 8;
  rt.call('onFormSubmit', submitEvent(rt, 4));
  rt.call('onFormSubmit', submitEvent(rt, 4));
  assert.equal(rt.state.emails.length, 1);
  assert.equal(rt.state.emails[0].to, 'team@example.com');
  assert.match(rt.state.emails[0].body, /8 of 10 responses/);
  assert.equal(fake.state.accepting, true);
});

test('prefill writes a real prefilled link per row and reports values it could not use', () => {
  const rt = newRuntime({
    extraSheets: {
      Recipients: [
        ['Name', 'Email', 'Attending', 'Notes'],
        ['Dana', 'dana@example.com', 'Yes', 'vip'],
        ['', '', '', ''],
        ['Eli', 'eli@example.com', 'Maybe', ''],
      ],
    },
    selection: 'Recipients!A1',
  });
  linkForm(rt, { items: [{ title: 'Name', type: 'TEXT' }, { title: 'email', type: 'TEXT' }, { title: 'Attending', type: 'MULTIPLE_CHOICE', choices: ['Yes', 'No'] }] });
  const result = rt.callFromClient('generatePrefillLinks', { sheetName: 'Recipients' });
  const rows = rt.values('Recipients');
  assert.equal(rows[0][4], 'Prefilled Link');
  assert.equal(rows[1][4], 'https://docs.google.com/forms/d/e/form-1/viewform?usp=pp_url&entry.1000=Dana&entry.1001=dana%40example.com&entry.1002=Yes');
  assert.equal(rows[2][4], '', 'blank rows get no link');
  assert.equal(rows[3][4], 'https://docs.google.com/forms/d/e/form-1/viewform?usp=pp_url&entry.1000=Eli&entry.1001=eli%40example.com');
  assert.equal(result.generated, 2);
  assert.equal(result.skipped, 1);
  assert.deepEqual(result.unmatched, ['Notes']);
  assert.match(result.warnings[0], /Row 4, "Attending": "Maybe" cannot be used/);

  rt.call('generatePrefillLinks', { sheetName: 'Recipients' });
  assert.equal(rt.values('Recipients')[0].filter(header => header === 'Prefilled Link').length, 1, 'the link column is reused');
});

test('prefill takes a data range and an output column, and the run is remembered for Regenerate', () => {
  const rt = newRuntime({
    extraSheets: {
      Invites: [
        ['Invitations for the autumn event', '', '', ''],
        ['Name', 'Email', 'Attending', 'Remarks'],
        ['Dana', 'dana@example.com', 'Yes', 'vip'],
        ['Eli', 'eli@example.com', 'No', ''],
        ['Outside the range', 'x@example.com', 'Yes', ''],
      ],
    },
    selection: 'Invites!A1',
  });
  linkForm(rt, { items: [{ title: 'Name', type: 'TEXT' }, { title: 'Email', type: 'TEXT' }, { title: 'Attending', type: 'MULTIPLE_CHOICE', choices: ['Yes', 'No'] }] });
  assert.match(rt.call('generatePrefillLinks', { sheetName: 'Invites', dataRange: 'not a range!' }).error, /not a valid range/);
  assert.match(rt.call('generatePrefillLinks', { sheetName: 'Invites', dataRange: 'A2:C4', outputColumn: '7' }).error, /valid output column letter/);
  assert.match(rt.call('generatePrefillLinks', { sheetName: 'Invites', dataRange: 'A2:C2' }).error, /at least one data row/);

  const result = rt.callFromClient('generatePrefillLinks', { sheetName: 'Invites', dataRange: 'A2:C4', outputColumn: 'f' });
  assert.equal(result.success, true, result.error);
  assert.equal(result.linkColumn, 'F');
  const rows = rt.values('Invites');
  assert.equal(rows[1][5], 'Prefilled Link', 'the header goes next to the title row of the range');
  assert.match(rows[2][5], /entry\.1000=Dana&entry\.1001=dana%40example\.com&entry\.1002=Yes$/);
  assert.match(rows[3][5], /entry\.1000=Eli/);
  assert.equal(rows[4][5], '', 'rows outside the range get nothing');
  assert.equal(rows[0][5], '', 'nothing above the range is touched');

  const record = rt.callFromClient('getFormFlowData').prefillConfigs[0];
  assert.deepEqual([record.dataRange, record.outputColumn, record.linkCount], ['A2:C4', 'F', 2]);
});

test('prefill handles selected rows only, and explains empty or unmatched sheets', () => {
  const rt = newRuntime({
    extraSheets: {
      People: [['Name'], ['Ann'], ['Ben'], ['Cy']],
      Empty: [['Name']],
      Other: [['Colour'], ['Blue']],
    },
    selection: 'People!A3',
  });
  linkForm(rt, { items: [{ title: 'Name', type: 'TEXT' }] });
  assert.match(rt.call('generatePrefillLinks', { sheetName: 'Other', selectedRows: true }).error, /Select the rows you want links for/);
  rt.call('generatePrefillLinks', { sheetName: 'People', selectedRows: true });
  assert.deepEqual(rt.values('People').map(row => row[1]), ['Prefilled Link', '', 'https://docs.google.com/forms/d/e/form-1/viewform?usp=pp_url&entry.1000=Ben', '']);
  assert.match(rt.call('generatePrefillLinks', { sheetName: 'Empty' }).error, /needs the question titles in its first row/);
  assert.match(rt.call('generatePrefillLinks', { sheetName: 'Other' }).error, /None of the titles/);
  assert.match(rt.call('generatePrefillLinks', { sheetName: 'Missing' }).error, /was not found/);
});

test('dynamic options fill a question from a range and follow edits to that range', () => {
  const rt = newRuntime({ extraSheets: { 'Session list': [['Sessions'], ['Morning'], [' Afternoon '], ['Morning'], [''], ['Evening']] } });
  const fake = linkForm(rt, { items: [{ title: 'Name', type: 'TEXT' }, { title: 'Session', type: 'LIST', choices: ['Old'] }] });
  const questions = rt.callFromClient('getFormQuestions').questions;
  assert.deepEqual(questions.map(q => q.title), ['Session']);

  const result = rt.callFromClient('setupDynamicOptions', { itemId: questions[0].id, optionsRange: "'Session list'!A2:A" });
  assert.equal(result.success, true, result.error);
  assert.deepEqual(fake.state.choiceUpdates.at(-1).values, ['Morning', 'Afternoon', 'Evening']);
  assert.equal(String(triggersOf(rt, 'onSheetChange')[0].getEventType()), 'ON_EDIT');

  rt.edit("'Session list'!A7", 'Night');
  assert.deepEqual(fake.state.choiceUpdates.at(-1).values, ['Morning', 'Afternoon', 'Evening', 'Night']);
  const updates = fake.state.choiceUpdates.length;
  rt.edit("'Session list'!C2", 'unrelated');
  assert.equal(fake.state.choiceUpdates.length, updates, 'edits outside the range are ignored');
});

test('dynamic options reject empty ranges, unknown questions and invalid ranges', () => {
  const rt = newRuntime({ extraSheets: { Options: [['Header']] } });
  linkForm(rt, { items: [{ title: 'Name', type: 'TEXT' }, { title: 'Session', type: 'LIST', choices: ['Old'] }] });
  assert.match(rt.call('setupDynamicOptions', { itemId: '1001', optionsRange: 'Options!A2:A' }).error, /is empty/);
  assert.match(rt.call('setupDynamicOptions', { itemId: '1000', optionsRange: 'Options!A1' }).error, /Choose a multiple-choice/);
  assert.match(rt.call('setupDynamicOptions', { itemId: '1001', optionsRange: 'Nowhere!A1:A3' }).error, /not valid/);
  assert.match(rt.call('syncDynamicOptions').error, /no dynamic options yet/);
  assert.equal(triggersOf(rt, 'onSheetChange').length, 0);
});

test('analytics count responses per day and weekday in the spreadsheet time zone', () => {
  const rt = newRuntime({ responses: 0, timeZone: 'America/New_York' });
  linkForm(rt, { responses: 3 });
  rt.setValues(RESPONSES, [
    [],
    [new Date('2024-06-02T02:30:00Z')], // Saturday 10:30 PM in New York, Sunday in UTC
    [new Date(Date.now() - 60 * 60 * 1000)],
    [new Date(Date.now() - 3 * DAY)],
  ]);
  const data = rt.callFromClient('getAnalyticsData');
  assert.ok(data, 'the dashboard data reaches the page (no Date objects)');
  assert.equal(data.total, 3);
  assert.equal(data.last7, 2);
  assert.equal(data.daily.length, 14);
  assert.equal(data.daily.reduce((sum, day) => sum + day.count, 0), 2);
  assert.equal(data.weekdays.find(day => day.label === 'Sat').count >= 1, true);
  assert.equal(data.firstResponse, 'Jun 1, 2024 10:30 PM');

  const empty = newRuntime({ responses: 0 });
  linkForm(empty);
  const none = empty.callFromClient('getAnalyticsData');
  assert.equal(none.total, 0);
  assert.equal(none.firstResponse, '');
});

test('settings are validated and saved; deleting the last rule removes its trigger', () => {
  const rt = newRuntime({ extraSheets: { Plain: [['x']] } });
  linkForm(rt, { responses: 1 });
  assert.match(rt.call('saveSettings', { notificationEmail: 'not-an-email' }).error, /valid notification email/);
  assert.match(rt.call('saveSettings', { warnAtPercent: 150 }).error, /0 \(off\) to 99/);
  assert.match(rt.call('saveSettings', { responseSheet: 'Plain' }).error, /does not receive form responses/);
  assert.equal(rt.call('saveSettings', { notifyOnClose: false, notificationEmail: 'me@example.com', warnAtPercent: 90, responseSheet: RESPONSES }).success, true);
  const data = rt.callFromClient('getSettingsData');
  assert.deepEqual(data.settings, { notifyOnClose: false, notificationEmail: 'me@example.com', warnAtPercent: 90, responseSheet: RESPONSES });
  assert.deepEqual(data.formSheets, [RESPONSES]);

  const limiter = rt.call('setupFormLimiter', { type: 'count', maxResponses: 50 });
  assert.equal(triggersOf(rt, 'onFormSubmit').length, 1);
  assert.equal(rt.callFromClient('getSettingsData').automations.length, 1);
  assert.equal(rt.callFromClient('deleteConfiguration', 'limiter', limiter.configId).success, true);
  assert.equal(triggersOf(rt, 'onFormSubmit').length, 0);
  assert.match(rt.call('deleteConfiguration', 'limiter', limiter.configId).error, /already deleted/);
});

test('the sidebar receives plain data with labels, lists and escaped-ready text', () => {
  const rt = newRuntime({ responses: 2 });
  linkForm(rt, { title: 'Survey <2026>', responses: 2 });
  rt.setValues(RESPONSES, [[], ['', '', '', '', '', '', '', '=ROW()-1']]);
  rt.call('setupFormulaCopyDown', { ranges: [{ range: 'H2' }] });
  rt.call('setupFormLimiter', { type: 'count', maxResponses: 10 });
  const data = rt.callFromClient('getFormFlowData');
  assert.ok(data, 'getFormFlowData must not return Date objects');
  assert.equal(data.formInfo.title, 'Survey <2026>');
  assert.equal(data.formInfo.responseCount, 2);
  assert.equal(data.formulaConfigs.length, 1);
  assert.equal(data.limiterConfigs[0].summary, 'Closes after 10 responses');
  assert.ok(data.activity.length >= 2);
  assert.match(data.activity[0].when, /^[A-Z][a-z]{2} \d{1,2}, \d{4} \d{1,2}:\d{2} [AP]M$/);
  assert.ok(data.sheetNames.includes(RESPONSES));

  assert.equal(rt.call('removeAllAutomations').success, true);
  assert.equal(rt.state.triggers.length, 0);
  assert.deepEqual(rt.callFromClient('getFormFlowData').formulaConfigs, []);
});
