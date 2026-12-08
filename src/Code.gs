/**
 * FormFlow - Google Forms Enhancement Suite
 * Author: Isreal Oyarinde
 * Description: The Swiss Army knife for Google Forms - enhancing forms with automation
 */

// Global configuration
const CONFIG = {
  VERSION: '1.1.0',
  PROPERTIES_KEYS: {
    SETTINGS: 'formflow_settings',
    FORMULA_CONFIGS: 'formflow_formulas',
    LIMITER_CONFIGS: 'formflow_limiters',
    PREFILL_CONFIGS: 'formflow_prefills',
    DYNAMIC_OPTIONS: 'formflow_dynamic_options',
    ANALYTICS: 'formflow_analytics',
    ACTIVITY: 'formflow_activity'
  },
  DEFAULT_SETTINGS: {
    notifyOnClose: true,
    notificationEmail: '',
    warnAtPercent: 0,
    responseSheet: ''
  },
  LINK_HEADER: 'Prefilled Link',
  MAX_ACTIVITY_ENTRIES: 20,
  ANALYTICS_DAYS_KEPT: 60,
  LOCK_TIMEOUT_MS: 30000,
  MAX_RUN_MS: 270000 // stop long jobs well before the 6-minute Apps Script limit
};

/** Property key for each feature's saved configurations. */
const FEATURE_KEYS = {
  copyDown: CONFIG.PROPERTIES_KEYS.FORMULA_CONFIGS,
  limiter: CONFIG.PROPERTIES_KEYS.LIMITER_CONFIGS,
  prefill: CONFIG.PROPERTIES_KEYS.PREFILL_CONFIGS,
  dynamic: CONFIG.PROPERTIES_KEYS.DYNAMIC_OPTIONS
};

/** Installable trigger handlers FormFlow creates in a spreadsheet. */
const TRIGGER_HANDLERS = {
  formSubmit: 'onFormSubmit',
  limiterClock: 'checkFormLimits',
  sheetEdit: 'onSheetChange'
};

const NO_FORM_MESSAGE = 'This spreadsheet is not linked to a Google Form yet. In Google Forms, open the ' +
  'Responses tab, click "Link to Sheets" and choose this spreadsheet.';

// ---------------------------------------------------------------------------
// Menu, sidebar and dialogs
// ---------------------------------------------------------------------------

/**
 * Adds the FormFlow menu under Extensions. Runs in every authorization mode (including
 * AuthMode.NONE), so it only builds the menu and touches no spreadsheet data or properties.
 * @param {Object} e - open event
 */
function onOpen(e) {
  const ui = SpreadsheetApp.getUi();
  ui.createAddonMenu()
    .addItem('Open FormFlow', 'showSidebar')
    .addSeparator()
    .addSubMenu(ui.createMenu('Formula Tools')
      .addItem('Setup Copy Down', 'setupCopyDown')
      .addItem('Test Formulas', 'testFormulaCopyFromMenu'))
    .addSubMenu(ui.createMenu('Form Limiter')
      .addItem('Setup Limits', 'setupFormLimits')
      .addItem('Check Status', 'checkFormStatusFromMenu'))
    .addItem('Generate Prefill Links', 'showPrefillGenerator')
    .addSeparator()
    .addItem('Analytics Summary', 'showAnalytics')
    .addItem('Settings', 'showSettings')
    .addItem('Help', 'showHelp')
    .addToUi();
}

/**
 * Runs when the add-on is installed from the Google Workspace Marketplace, so the menu
 * appears without reloading the spreadsheet.
 * @param {GoogleAppsScript.Events.AddonOnInstall} e
 */
function onInstall(e) {
  onOpen(e);
}

/** Shows the main FormFlow sidebar. */
function showSidebar() {
  openSidebar_('');
}

/** Menu: opens the sidebar on the Copy Down Formulas setup. */
function setupCopyDown() {
  openSidebar_('copyDown');
}

/** Menu: opens the sidebar on the Form Limiter setup. */
function setupFormLimits() {
  openSidebar_('limiter');
}

/** Menu: opens the sidebar on the Prefill Link Generator. */
function showPrefillGenerator() {
  openSidebar_('prefill');
}

/** Menu: response analytics for the linked form. */
function showAnalytics() {
  showDialog_('Analytics', 'FormFlow Analytics', 760, 620);
}

/** Menu: notification and response-sheet settings. */
function showSettings() {
  showDialog_('Settings', 'FormFlow Settings', 540, 620);
}

/** Menu: usage instructions and formula templates. */
function showHelp() {
  showDialog_('Help', 'FormFlow Help', 720, 620);
}

function openSidebar_(panel) {
  const template = HtmlService.createTemplateFromFile('Sidebar');
  template.initialPanel = panel;
  SpreadsheetApp.getUi().showSidebar(template.evaluate().setTitle('FormFlow'));
}

function showDialog_(file, title, width, height) {
  const html = HtmlService.createTemplateFromFile(file).evaluate().setWidth(width).setHeight(height);
  SpreadsheetApp.getUi().showModalDialog(html, title);
}

/**
 * Include HTML files
 * @param {string} filename - HTML filename
 * @return {string} HTML content
 */
function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/** Menu: copies the formulas into the latest response row and reports what happened. */
function testFormulaCopyFromMenu() {
  runMenuAction_('Test Formulas', testFormulaCopy);
}

/** Menu: shows whether the linked form is open, its response count and its limits. */
function checkFormStatusFromMenu() {
  runMenuAction_('Form Status', () => {
    const status = checkFormStatus();
    if (!status.success) return status;
    const lines = [
      'Form: ' + status.formTitle,
      'Response sheet: ' + status.sheetName,
      'Status: ' + (status.isAcceptingResponses ? 'Accepting responses' : 'Closed'),
      'Responses: ' + status.responseCount
    ];
    if (status.limiters.length === 0) {
      lines.push('', 'No limits are set. Use Form Limiter > Setup Limits to add one.');
    } else {
      lines.push('', 'Limits:');
      status.limiters.forEach(limiter => lines.push('- ' + limiter.name + ': ' + limiter.summary + ' (' + limiter.statusLabel + ')'));
    }
    if (status.closedNow.length > 0) lines.push('', 'FormFlow closed the form just now because a limit was reached.');
    return { success: true, message: lines.join('\n') };
  });
}

/**
 * Runs a menu action and shows its result in an alert. Expected problems (no linked form, invalid
 * input) are shown as friendly messages; programming errors are not swallowed.
 */
function runMenuAction_(title, action) {
  let result;
  try {
    result = action();
  } catch (error) {
    if (!error || !error.friendly) throw error;
    result = failure_(error.message);
  }
  const ui = SpreadsheetApp.getUi();
  ui.alert('FormFlow - ' + title, result.success ? result.message : result.error, ui.ButtonSet.OK);
}

// ---------------------------------------------------------------------------
// Sidebar data
// ---------------------------------------------------------------------------

/**
 * Everything the sidebar shows, as plain data (dates are formatted in the spreadsheet's time zone).
 * @return {Object}
 */
function getFormFlowData() {
  const tz = getTimeZone_();
  const forms = {};
  enforceLimits_(forms);
  const sheets = SpreadsheetApp.getActive().getSheets();
  const namesById = {};
  sheets.forEach(sheet => { namesById[sheet.getSheetId()] = sheet.getName(); });
  return {
    version: CONFIG.VERSION,
    formInfo: getFormInfo_(forms),
    settings: getSettings_(),
    formulaConfigs: listConfigs_('copyDown').map(rule => describeFormulaRule_(rule, tz, namesById)),
    limiterConfigs: listConfigs_('limiter').map(limiter => describeLimiter_(limiter, tz)),
    prefillConfigs: listConfigs_('prefill').map(record => describePrefillRecord_(record, tz, namesById)),
    dynamicOptionConfigs: listConfigs_('dynamic').map(option => describeDynamicOption_(option, tz, namesById)),
    activity: getActivity_().map(entry => ({ message: entry.message, when: formatDateTime_(entry.at, tz) })),
    selection: describeSelection_(),
    sheetNames: sheets.map(sheet => sheet.getName()),
    timeZone: tz
  };
}

/**
 * Information about the linked form, or { hasForm: false } when there is none.
 * @param {Object=} forms - cache of opened forms by URL
 */
function getFormInfo_(forms) {
  const context = getFormContext_();
  if (!context) return { hasForm: false, formSheets: [] };
  try {
    const form = openFormCached_(context.formUrl, forms || {});
    return {
      hasForm: true,
      title: form.getTitle(),
      url: form.getPublishedUrl(),
      editUrl: form.getEditUrl(),
      isAcceptingResponses: form.isAcceptingResponses(),
      responseCount: form.getResponses().length,
      sheetName: context.sheetName,
      formSheets: context.formSheetNames
    };
  } catch (error) {
    return { hasForm: false, error: error.message, sheetName: context.sheetName, formSheets: context.formSheetNames };
  }
}

function describeSelection_() {
  const range = SpreadsheetApp.getActiveRange();
  if (!range) return null;
  return {
    sheetName: range.getSheet().getName(),
    a1: range.getA1Notation(),
    row: range.getRow(),
    numRows: range.getNumRows()
  };
}

// ---------------------------------------------------------------------------
// Copy Down Formulas
// ---------------------------------------------------------------------------

/**
 * Saves a copy-down rule: the formulas in the given source row(s) are copied into every new
 * response row of the linked form's response sheet.
 * @param {Object} config - { name, ranges: [{ range: 'H2:I2' }] }
 * @return {Object} { success, configId, message } or { success: false, error }
 */
function setupFormulaCopyDown(config) {
  const input = config || {};
  const context = getFormContext_();
  if (!context) return failure_(NO_FORM_MESSAGE);
  const rawRanges = (input.ranges || [])
    .map(entry => String(typeof entry === 'string' ? entry : (entry && entry.range) || '').trim())
    .filter(text => text !== '');
  if (rawRanges.length === 0) {
    return failure_('Enter at least one range that contains the formulas, for example H2:I2.');
  }

  const ranges = [];
  for (let i = 0; i < rawRanges.length; i++) {
    const checked = validateFormulaRange_(context.sheet, rawRanges[i]);
    if (checked.error) return failure_(checked.error);
    ranges.push({ range: checked.a1 });
  }

  const configId = Utilities.getUuid();
  const rule = {
    id: configId,
    name: cleanText_(input.name, 80) || 'Copy down ' + ranges.map(r => r.range).join(', '),
    sheetId: context.sheet.getSheetId(),
    sheetName: context.sheetName,
    ranges: ranges,
    isActive: true,
    createdAt: new Date().toISOString(),
    lastRun: null,
    copiedRows: 0
  };
  withDocumentLock_(() => {
    const configs = getConfigs_('copyDown');
    configs[configId] = rule;
    saveConfigs_('copyDown', configs);
    logActivity_('Copy-down rule "' + rule.name + '" set up on ' + context.sheetName + ' (' + ranges.map(r => r.range).join(', ') + ').');
  });
  ensureFormSubmitTrigger_();
  return {
    success: true,
    configId: configId,
    message: 'Copy-down rule "' + rule.name + '" saved. New responses in ' + context.sheetName + ' will get these formulas.'
  };
}

/**
 * Checks a range typed by the user: one row (or whole columns) of the response sheet, below the
 * header row, containing at least one formula. Returns { a1 } (the source row) or { error }.
 */
function validateFormulaRange_(sheet, text) {
  const parts = splitRangeText_(text);
  if (parts.sheetName !== null && parts.sheetName !== sheet.getName()) {
    return { error: 'Range ' + text + ' is on another sheet. Copy-down formulas must be on the response sheet "' + sheet.getName() + '".' };
  }
  let a1 = parts.a1;
  if (/^\$?[A-Za-z]{1,3}$/.test(a1)) a1 = a1 + ':' + a1;
  const wholeColumns = /^\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}$/.test(a1);
  let range;
  try {
    range = sheet.getRange(a1);
  } catch (error) {
    return { error: 'Range "' + text + '" is not valid. Use A1 notation such as H2:I2.' };
  }
  if (!wholeColumns && range.getNumRows() > 1) {
    return { error: 'Range ' + text + ' spans several rows. Enter only the row that holds the formulas, for example H2:I2.' };
  }
  const sourceRow = wholeColumns ? 2 : range.getRow();
  if (sourceRow < 2) {
    return { error: 'Row 1 holds the question titles. Put your formulas in row 2 (the first response row) and enter that row, for example H2:I2.' };
  }
  const source = sheet.getRange(sourceRow, range.getColumn(), 1, range.getNumColumns());
  const formulas = source.getFormulasR1C1()[0];
  if (!formulas.some(formula => formula)) {
    return { error: 'Range ' + source.getA1Notation() + ' has no formulas. Type the formulas into that row first, then set up copy down.' };
  }
  return { a1: source.getA1Notation() };
}

/**
 * Installable trigger: runs for every form response that arrives in this spreadsheet. Copies the
 * configured formulas into the new row, enforces response limits and counts the submission.
 * @param {Object} e - form submit event ({ range, values, namedValues })
 */
function onFormSubmit(e) {
  try {
    if (!e || !e.range) return;
    const sheet = e.range.getSheet();
    const row = e.range.getRow();
    withDocumentLock_(() => {
      const configs = getConfigs_('copyDown');
      const summary = copyDownFormulas_(sheet, row, configs);
      if (summary.rules > 0) saveConfigs_('copyDown', configs);
      summary.errors.forEach(message => console.error('FormFlow copy down: ' + message));
      recordSubmission_();
    });
    enforceLimits_({});
  } catch (error) {
    console.error('FormFlow onFormSubmit failed: ' + (error && error.message));
  }
}

/**
 * Copies each active rule's formulas from its source row into targetRow of the sheet. Updates the
 * rules' counters in place (the caller saves them).
 * @return {{ cells: number, skipped: number, rules: number, errors: string[] }}
 */
function copyDownFormulas_(sheet, targetRow, configs) {
  const summary = { cells: 0, present: 0, skipped: 0, rules: 0, errors: [] };
  Object.keys(configs).forEach(configId => {
    const rule = configs[configId];
    if (!rule.isActive || !ruleMatchesSheet_(rule, sheet)) return;
    rule.sheetName = sheet.getName(); // follows a renamed response sheet
    let copied = 0;
    (rule.ranges || []).forEach(rangeInfo => {
      try {
        const result = copyRangeFormulas_(sheet, rangeInfo.range, targetRow, targetRow);
        copied += result.copied;
        summary.present += result.present;
        summary.skipped += result.skipped;
      } catch (error) {
        summary.errors.push(rule.name + ' (' + rangeInfo.range + '): ' + error.message);
      }
    });
    if (copied > 0) {
      rule.copiedRows = (rule.copiedRows || 0) + 1;
      rule.lastRun = new Date().toISOString();
      summary.rules++;
      summary.cells += copied;
    }
  });
  return summary;
}

/**
 * Copies the formulas of a source row (an A1 range such as H2:I2) into rows firstRow..lastRow.
 * Formulas are copied in R1C1 form, so relative references follow the row (=B2*2 becomes =B9*2 in
 * row 9). Only empty cells are written: cells that already hold a formula keep it (so editing the
 * source formula later does not rewrite history) and typed values are never overwritten.
 * @return {{ copied: number, present: number, skipped: number }} cells written, cells that already
 *   had a formula, cells kept because they hold a typed value
 */
function copyRangeFormulas_(sheet, sourceA1, firstRow, lastRow) {
  const source = sheet.getRange(sourceA1);
  const sourceRow = source.getRow();
  const column = source.getColumn();
  const numColumns = source.getNumColumns();
  const result = { copied: 0, present: 0, skipped: 0 };
  const startRow = Math.max(firstRow, sourceRow + 1);
  if (lastRow < startRow) return result;

  const formulas = sheet.getRange(sourceRow, column, 1, numColumns).getFormulasR1C1()[0];
  const numRows = lastRow - startRow + 1;
  const target = sheet.getRange(startRow, column, numRows, numColumns);
  const values = target.getValues();
  const existing = target.getFormulas();

  for (let j = 0; j < numColumns; j++) {
    if (!formulas[j]) continue;
    let runStart = -1;
    for (let i = 0; i <= numRows; i++) {
      const writable = i < numRows && existing[i][j] === '' && values[i][j] === '';
      if (i < numRows && existing[i][j] !== '') result.present++;
      else if (i < numRows && !writable) result.skipped++;
      if (writable && runStart < 0) runStart = i;
      if (!writable && runStart >= 0) {
        const block = [];
        for (let k = runStart; k < i; k++) block.push([formulas[j]]);
        sheet.getRange(startRow + runStart, column + j, block.length, 1).setFormulasR1C1(block);
        result.copied += block.length;
        runStart = -1;
      }
    }
  }
  return result;
}

/**
 * Applies every active copy-down rule to the latest response row, as a check that the rules work.
 * @return {Object} { success, message } or { success: false, error }
 */
function testFormulaCopy() {
  const hasRules = listConfigs_('copyDown').some(rule => rule.isActive);
  if (!hasRules) {
    return failure_('There are no copy-down rules yet. Choose Formula Tools > Setup Copy Down first.');
  }
  const ss = SpreadsheetApp.getActive();
  const messages = [];
  withDocumentLock_(() => {
    const configs = getConfigs_('copyDown');
    const rules = Object.keys(configs).map(id => configs[id]).filter(rule => rule.isActive);
    const groups = {};
    rules.forEach(rule => {
      const sheet = findSheet_(ss, rule.sheetId, rule.sheetName);
      if (!sheet) {
        messages.push('The sheet of rule "' + rule.name + '" (' + rule.sheetName + ') no longer exists. Delete the rule in the sidebar.');
        return;
      }
      const key = String(sheet.getSheetId());
      if (!groups[key]) groups[key] = { sheet: sheet, rules: {} };
      groups[key].rules[rule.id] = rule;
    });
    Object.keys(groups).forEach(key => {
      const sheet = groups[key].sheet;
      const sheetName = sheet.getName();
      const sheetRules = groups[key].rules;
      const sourceRow = Math.max.apply(null, Object.keys(sheetRules)
        .map(id => Math.max.apply(null, sheetRules[id].ranges.map(r => sheet.getRange(r.range).getRow()))));
      const lastRow = getLastResponseRow_(sheet);
      if (lastRow <= sourceRow) {
        messages.push(sheetName + ': there are no responses below the formula row yet, so there is nothing to test. ' +
          'New responses will get the formulas automatically.');
        return;
      }
      const summary = copyDownFormulas_(sheet, lastRow, sheetRules);
      let message = sheetName + ': copied ' + summary.cells + ' formula cell(s) into row ' + lastRow + '.';
      if (summary.present > 0) message += ' ' + summary.present + ' cell(s) already had a formula.';
      if (summary.skipped > 0) message += ' ' + summary.skipped + ' cell(s) hold typed values and were left unchanged.';
      summary.errors.forEach(error => { message += '\nProblem: ' + error; });
      messages.push(message);
    });
    saveConfigs_('copyDown', configs);
  });
  return { success: true, message: messages.join('\n') };
}

/**
 * Sidebar: fills a copy-down rule's formulas into every existing response row that lacks them.
 * @param {string} configId
 * @return {Object} { success, message } or { success: false, error }
 */
function fillExistingRows(configId) {
  const saved = getConfigs_('copyDown')[configId];
  if (!saved) return failure_('That copy-down rule no longer exists. Refresh the sidebar.');
  const sheet = findSheet_(SpreadsheetApp.getActive(), saved.sheetId, saved.sheetName);
  if (!sheet) return failure_('Sheet "' + saved.sheetName + '" no longer exists.');
  const lastRow = getLastResponseRow_(sheet);
  let copied = 0;
  let skipped = 0;
  withDocumentLock_(() => {
    const configs = getConfigs_('copyDown');
    const rule = configs[configId] || saved;
    rule.ranges.forEach(rangeInfo => {
      const result = copyRangeFormulas_(sheet, rangeInfo.range, 2, lastRow);
      copied += result.copied;
      skipped += result.skipped;
    });
    if (copied > 0) {
      rule.lastRun = new Date().toISOString();
      saveConfigs_('copyDown', configs);
      logActivity_('Copy-down rule "' + rule.name + '" filled ' + copied + ' cell(s) in existing rows.');
    }
  });
  let message = copied > 0
    ? 'Filled ' + copied + ' formula cell(s) in existing rows of ' + sheet.getName() + '.'
    : 'Every response row already has the formulas.';
  if (skipped > 0) message += ' ' + skipped + ' cell(s) with typed values were left unchanged.';
  return { success: true, message: message };
}

/** Last row with a timestamp in column A (every form response has one), or 1 when there are none. */
function getLastResponseRow_(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return 1;
  const timestamps = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (let i = timestamps.length - 1; i >= 0; i--) {
    if (timestamps[i][0] !== '' && timestamps[i][0] !== null) return i + 2;
  }
  return 1;
}

/** True when a copy-down rule belongs to the sheet (by sheet ID, which survives renames). */
function ruleMatchesSheet_(rule, sheet) {
  if (rule.sheetId !== undefined && rule.sheetId !== null) return rule.sheetId === sheet.getSheetId();
  return !rule.sheetName || rule.sheetName === sheet.getName();
}

function describeFormulaRule_(rule, tz, sheetNames) {
  return {
    id: rule.id,
    name: rule.name,
    sheetName: (sheetNames && sheetNames[rule.sheetId]) || rule.sheetName || '',
    ranges: (rule.ranges || []).map(rangeInfo => rangeInfo.range),
    isActive: rule.isActive !== false,
    copiedRows: rule.copiedRows || 0,
    lastRunLabel: formatDateTime_(rule.lastRun, tz)
  };
}

// ---------------------------------------------------------------------------
// Form Limiter
// ---------------------------------------------------------------------------

/**
 * Saves a limit that closes the linked form after a number of responses and/or at a date and time.
 * @param {Object} config - { name, type: 'count'|'datetime'|'both', maxResponses, closeDateTime
 *   ('yyyy-MM-ddTHH:mm' in the spreadsheet's time zone), closedMessage }
 * @return {Object} { success, configId, message } or { success: false, error }
 */
function setupFormLimiter(config) {
  const input = config || {};
  const type = String(input.type || '');
  if (['count', 'datetime', 'both'].indexOf(type) === -1) {
    return failure_('Choose a limit type: response count, date & time, or both.');
  }
  const context = getFormContext_();
  if (!context) return failure_(NO_FORM_MESSAGE);
  const tz = getTimeZone_();
  const limiter = { type: type };
  if (type !== 'datetime') {
    const maxResponses = Number(input.maxResponses);
    if (!Number.isInteger(maxResponses) || maxResponses < 1) {
      return failure_('Enter the maximum number of responses as a whole number of at least 1.');
    }
    limiter.maxResponses = maxResponses;
  }
  if (type !== 'count') {
    const closeAt = parseLocalDateTime_(input.closeDateTime, tz);
    if (!closeAt) return failure_('Choose the date and time when the form should close.');
    if (closeAt.getTime() <= Date.now()) return failure_('The closing time must be in the future.');
    limiter.closeDateTime = closeAt.toISOString();
  }
  const form = openForm_(context.formUrl);
  const responseCount = form.getResponses().length;
  if (limiter.maxResponses && responseCount >= limiter.maxResponses) {
    return failure_('The form already has ' + responseCount + ' responses, so this limit would close it right away. ' +
      'Choose a number above ' + responseCount + '.');
  }

  const configId = Utilities.getUuid();
  Object.assign(limiter, {
    id: configId,
    name: cleanText_(input.name, 80) || 'Form limit',
    closedMessage: cleanText_(input.closedMessage, 500),
    formUrl: context.formUrl,
    formTitle: form.getTitle(),
    sheetName: context.sheetName,
    isActive: true,
    createdAt: new Date().toISOString(),
    formClosed: false,
    closedAt: null,
    warningSent: false
  });
  const summary = describeLimiter_(limiter, tz).summary;
  withDocumentLock_(() => {
    const configs = getConfigs_('limiter');
    configs[configId] = limiter;
    saveConfigs_('limiter', configs);
    logActivity_('Limit "' + limiter.name + '" added for "' + limiter.formTitle + '": ' + summary + '.');
    scheduleLimiterTrigger_(configs);
  });
  if (usesCount_(limiter)) ensureFormSubmitTrigger_();
  return { success: true, configId: configId, message: 'Limit "' + limiter.name + '" saved. ' + summary + '.' };
}

/**
 * Installable time-driven trigger: closes forms whose closing time has passed, then schedules the
 * next check.
 * @param {Object=} e - time-driven event
 * @return {{ closed: string[], warned: string[] }}
 */
function checkFormLimits(e) {
  const result = enforceLimits_({});
  withDocumentLock_(() => scheduleLimiterTrigger_(getConfigs_('limiter')));
  return result;
}

/**
 * Closes every linked form whose limit has been reached and sends the configured notifications.
 * @param {Object} forms - cache of opened forms by URL
 * @return {{ closed: string[], warned: string[] }}
 */
function enforceLimits_(forms) {
  const result = { closed: [], warned: [] };
  const configs = getConfigs_('limiter');
  const pending = Object.keys(configs).filter(id => configs[id].isActive && !configs[id].formClosed);
  if (pending.length === 0) return result;

  withDocumentLock_(() => {
    const latest = getConfigs_('limiter');
    const settings = getSettings_();
    const counts = {};
    const now = new Date();
    let changed = false;
    pending.forEach(id => {
      const limiter = latest[id];
      if (!limiter || !limiter.isActive || limiter.formClosed) return;
      const timeReached = usesDate_(limiter) && now.getTime() >= new Date(limiter.closeDateTime).getTime();
      if (!timeReached && !usesCount_(limiter)) return;
      let form;
      try {
        form = openFormCached_(limiter.formUrl, forms);
        if (counts[limiter.formUrl] === undefined) counts[limiter.formUrl] = form.getResponses().length;
      } catch (error) {
        console.error('FormFlow limit "' + limiter.name + '": ' + error.message);
        return;
      }
      const responseCount = counts[limiter.formUrl];
      const countReached = usesCount_(limiter) && responseCount >= limiter.maxResponses;
      if (timeReached || countReached) {
        const wasOpen = form.isAcceptingResponses();
        if (wasOpen) {
          if (limiter.closedMessage) form.setCustomClosedFormMessage(limiter.closedMessage);
          form.setAcceptingResponses(false);
        }
        limiter.formClosed = true;
        limiter.closedAt = now.toISOString();
        limiter.closedReason = countReached ? 'count' : 'datetime';
        changed = true;
        result.closed.push(limiter.name);
        logActivity_('Limit "' + limiter.name + '" reached (' + (countReached ? responseCount + ' responses' : 'closing time') + '). ' +
          (wasOpen ? 'The form was closed.' : 'The form was already closed.'));
        if (wasOpen && settings.notifyOnClose) {
          notify_(() => sendFormClosedNotification_(limiter, responseCount, form, settings));
        }
      } else if (usesCount_(limiter) && settings.warnAtPercent > 0 && !limiter.warningSent &&
          responseCount >= Math.ceil(limiter.maxResponses * settings.warnAtPercent / 100)) {
        limiter.warningSent = true;
        changed = true;
        result.warned.push(limiter.name);
        notify_(() => sendLimitWarning_(limiter, responseCount, form, settings));
      }
    });
    if (changed) saveConfigs_('limiter', latest);
  });
  return result;
}

/**
 * Sidebar and menu: the linked form's status. Limits that are already due are enforced first.
 * @return {Object}
 */
function checkFormStatus() {
  const context = getFormContext_();
  if (!context) return failure_(NO_FORM_MESSAGE);
  const forms = {};
  const enforcement = enforceLimits_(forms);
  const form = openFormCached_(context.formUrl, forms);
  const tz = getTimeZone_();
  return {
    success: true,
    formTitle: form.getTitle(),
    sheetName: context.sheetName,
    isAcceptingResponses: form.isAcceptingResponses(),
    responseCount: form.getResponses().length,
    limiters: listConfigs_('limiter')
      .filter(limiter => limiter.formUrl === context.formUrl)
      .map(limiter => describeLimiter_(limiter, tz)),
    closedNow: enforcement.closed
  };
}

/**
 * Sidebar: starts accepting responses again on the linked form (for example after a limit closed it).
 * @return {Object} { success, message }
 */
function reopenForm() {
  const context = getFormContext_();
  if (!context) return failure_(NO_FORM_MESSAGE);
  const form = openForm_(context.formUrl);
  form.setAcceptingResponses(true);
  withDocumentLock_(() => logActivity_('Form "' + form.getTitle() + '" was reopened.'));
  return {
    success: true,
    message: '"' + form.getTitle() + '" is accepting responses again. Limits that already closed it stay closed; ' +
      'add a new limit if you need one.'
  };
}

function usesCount_(limiter) {
  return limiter.type === 'count' || limiter.type === 'both';
}

function usesDate_(limiter) {
  return limiter.type === 'datetime' || limiter.type === 'both';
}

function describeLimiter_(limiter, tz) {
  const closeLabel = usesDate_(limiter) ? formatDateTime_(limiter.closeDateTime, tz) : '';
  let summary;
  if (limiter.type === 'count') summary = 'Closes after ' + limiter.maxResponses + ' responses';
  else if (limiter.type === 'datetime') summary = 'Closes at ' + closeLabel;
  else summary = 'Closes after ' + limiter.maxResponses + ' responses or at ' + closeLabel + ', whichever comes first';
  return {
    id: limiter.id,
    name: limiter.name,
    type: limiter.type,
    formTitle: limiter.formTitle || '',
    sheetName: limiter.sheetName || '',
    maxResponses: limiter.maxResponses || null,
    summary: summary,
    closedMessage: limiter.closedMessage || '',
    isActive: limiter.isActive !== false,
    formClosed: !!limiter.formClosed,
    statusLabel: limiter.formClosed ? 'closed ' + formatDateTime_(limiter.closedAt, tz) : 'waiting'
  };
}

/** Parses 'yyyy-MM-ddTHH:mm' (from an <input type="datetime-local">) in the given time zone. */
function parseLocalDateTime_(value, tz) {
  const text = String(value || '').trim().replace('T', ' ').slice(0, 16);
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(text)) return null;
  try {
    return Utilities.parseDate(text, tz, 'yyyy-MM-dd HH:mm');
  } catch (error) {
    return null;
  }
}

function sendFormClosedNotification_(limiter, responseCount, form, settings) {
  const recipient = settings.notificationEmail || getUserEmail_();
  if (!recipient) return;
  const tz = getTimeZone_();
  const body = [
    'FormFlow closed your Google Form because a limit was reached.',
    '',
    'Form: ' + form.getTitle(),
    'Limit: ' + limiter.name + ' (' + describeLimiter_(limiter, tz).summary + ')',
    'Responses received: ' + responseCount,
    'Closed at: ' + formatDateTime_(new Date(), tz) + ' (' + tz + ')',
    '',
    'Edit the form: ' + form.getEditUrl(),
    'Responses: ' + SpreadsheetApp.getActive().getUrl(),
    '',
    'To accept responses again, turn on "Accepting responses" in the form, or click Reopen form in the FormFlow sidebar.'
  ].join('\n');
  MailApp.sendEmail({ to: recipient, subject: 'Form closed: ' + form.getTitle(), body: body });
}

function sendLimitWarning_(limiter, responseCount, form, settings) {
  const recipient = settings.notificationEmail || getUserEmail_();
  if (!recipient) return;
  const body = [
    'Your Google Form "' + form.getTitle() + '" has received ' + responseCount + ' of ' + limiter.maxResponses + ' responses.',
    'FormFlow will close it automatically when the limit "' + limiter.name + '" is reached.',
    '',
    'Edit the form: ' + form.getEditUrl()
  ].join('\n');
  MailApp.sendEmail({ to: recipient, subject: 'Form almost full: ' + form.getTitle(), body: body });
}

/** Runs a notification without letting a mail failure (quota, bad address) stop the caller. */
function notify_(send) {
  try {
    send();
  } catch (error) {
    console.error('FormFlow notification failed: ' + error.message);
  }
}

// ---------------------------------------------------------------------------
// Prefill Link Generator
// ---------------------------------------------------------------------------

/** Question types whose answers can be prefilled from sheet values. */
function prefillTypes_() {
  return [
    FormApp.ItemType.TEXT, FormApp.ItemType.PARAGRAPH_TEXT, FormApp.ItemType.MULTIPLE_CHOICE,
    FormApp.ItemType.LIST, FormApp.ItemType.CHECKBOX, FormApp.ItemType.SCALE, FormApp.ItemType.DATE,
    FormApp.ItemType.DATETIME, FormApp.ItemType.TIME
  ];
}

/**
 * Sidebar: generates prefilled links, one per data row. The first row of the data block holds the
 * question titles, the rows below hold the answers to prefill. By default the block is the whole
 * sheet (titles in row 1) and the links go to a "Prefilled Link" column; a data range such as
 * A5:D30 and an output column such as F can be given instead.
 * @param {Object=} config - { sheetName, dataRange, outputColumn, selectedRows }
 * @return {Object} result of the generation (see buildPrefillLinks_)
 */
function generatePrefillLinks(config) {
  const input = config || {};
  const ss = SpreadsheetApp.getActive();
  const sheet = input.sheetName ? ss.getSheetByName(String(input.sheetName)) : ss.getActiveSheet();
  if (!sheet) return failure_('Sheet "' + input.sheetName + '" was not found.');
  const options = { dataRange: cleanText_(input.dataRange, 60), outputColumn: cleanText_(input.outputColumn, 5), rows: null };
  if (input.selectedRows) {
    const selection = SpreadsheetApp.getActiveRange();
    if (!selection || selection.getSheet().getSheetId() !== sheet.getSheetId()) {
      return failure_('Select the rows you want links for in "' + sheet.getName() + '" first.');
    }
    options.rows = { first: selection.getRow(), last: selection.getLastRow() };
  }
  return buildPrefillLinks_(sheet, options);
}

/**
 * Builds a prefilled link for each data row of a block of a sheet and writes the links in one
 * column: the "Prefilled Link" column (added when missing) or the output column given.
 * @param {Sheet} sheet
 * @param {{rows: ?{first: number, last: number}, dataRange: string, outputColumn: string}} options -
 *   rows limits the run to those sheet rows; dataRange is the block including its title row
 */
function buildPrefillLinks_(sheet, options) {
  const opts = options || {};
  const context = getFormContext_();
  if (!context) return failure_(NO_FORM_MESSAGE);
  const form = openForm_(context.formUrl);
  const sheetName = sheet.getName();

  // The block: title row, first and last column, last row.
  let headerRow = 1;
  let firstColumn = 1;
  let lastColumn = sheet.getLastColumn();
  let lastRow = sheet.getLastRow();
  if (opts.dataRange) {
    let block;
    try {
      block = sheet.getRange(opts.dataRange);
    } catch (error) {
      return failure_('"' + opts.dataRange + '" is not a valid range such as A1:D25.');
    }
    headerRow = block.getRow();
    firstColumn = block.getColumn();
    lastColumn = block.getLastColumn();
    lastRow = block.getLastRow();
  }
  if (lastRow <= headerRow || lastColumn < firstColumn) {
    return failure_((opts.dataRange ? 'The data range ' + opts.dataRange + ' in "' + sheetName + '"' : 'Sheet "' + sheetName + '"') +
      ' needs the question titles in its first row and at least one data row below them.');
  }
  let outputColumn = 0;
  if (opts.outputColumn) {
    outputColumn = columnNumber_(opts.outputColumn);
    if (!outputColumn) return failure_('Enter a valid output column letter (for example F).');
  }

  const width = lastColumn - firstColumn + 1;
  const headers = sheet.getRange(headerRow, firstColumn, 1, width).getDisplayValues()[0].map(header => String(header).trim());
  let linkColumn = outputColumn || (headers.map(header => header.toLowerCase()).indexOf(CONFIG.LINK_HEADER.toLowerCase()) + 1 || 0);
  if (!outputColumn && linkColumn) linkColumn += firstColumn - 1;
  const supported = prefillTypes_();
  const itemsByTitle = {};
  form.getItems().forEach(item => {
    const key = String(item.getTitle()).trim().toLowerCase();
    if (key && !itemsByTitle[key]) itemsByTitle[key] = item;
  });
  const mapping = [];
  const unmatched = [];
  const unsupported = [];
  headers.forEach((header, index) => {
    if (!header || index + firstColumn === linkColumn) return;
    const item = itemsByTitle[header.toLowerCase()];
    if (!item) unmatched.push(header);
    else if (supported.indexOf(item.getType()) === -1) unsupported.push(header);
    else mapping.push({ index: index, item: item, header: header });
  });
  if (mapping.length === 0) {
    return failure_('None of the titles in row ' + headerRow + ' of "' + sheetName + '" match a question in "' + form.getTitle() +
      '". Headers must match the question titles exactly.' +
      (unsupported.length ? ' (Question types that cannot be prefilled: ' + unsupported.join(', ') + '.)' : ''));
  }

  const firstRow = opts.rows ? Math.max(headerRow + 1, opts.rows.first) : headerRow + 1;
  const endRow = opts.rows ? Math.min(lastRow, opts.rows.last) : lastRow;
  if (endRow < firstRow) return failure_('Select one or more data rows (below the title row) first.');
  const count = endRow - firstRow + 1;
  const block = sheet.getRange(firstRow, firstColumn, count, width);
  const values = block.getValues();
  const display = block.getDisplayValues();
  const tz = getTimeZone_();

  const links = [];
  const samples = [];
  const warnings = [];
  const started = Date.now();
  let generated = 0;
  for (let i = 0; i < count; i++) {
    if (Date.now() - started > CONFIG.MAX_RUN_MS) break;
    const rowNumber = firstRow + i;
    const blank = values[i].every((value, index) => index + firstColumn === linkColumn || value === '' || value === null);
    if (blank) {
      links.push(['']);
      continue;
    }
    const response = form.createResponse();
    mapping.forEach(entry => {
      const value = values[i][entry.index];
      if (value === '' || value === null) return;
      try {
        response.withItemResponse(createItemResponse_(entry.item, value, display[i][entry.index], tz));
      } catch (error) {
        warnings.push('Row ' + rowNumber + ', "' + entry.header + '": ' + error.message);
      }
    });
    const url = response.toPrefilledUrl();
    links.push([url]);
    generated++;
    if (samples.length < 25) samples.push({ row: rowNumber, label: String(display[i][mapping[0].index] || 'Row ' + rowNumber), url: url });
  }

  const writeHeader = !linkColumn || !!outputColumn;
  if (!linkColumn) linkColumn = lastColumn + 1;
  if (writeHeader) sheet.getRange(headerRow, linkColumn).setValue(CONFIG.LINK_HEADER).setFontWeight('bold');
  const processed = links.length;
  if (processed > 0) sheet.getRange(firstRow, linkColumn, processed, 1).setValues(links);
  withDocumentLock_(() => {
    recordPrefillRun_(sheet, generated, { dataRange: opts.dataRange || '', outputColumn: opts.outputColumn ? columnLetter_(linkColumn) : '' });
    logActivity_('Generated ' + generated + ' prefilled link(s) in ' + sheetName + '.');
  });
  return {
    success: true,
    generated: generated,
    skipped: processed - generated,
    stoppedAtRow: processed < count ? firstRow + processed : null,
    sheetName: sheetName,
    linkColumn: columnLetter_(linkColumn),
    formTitle: form.getTitle(),
    matched: mapping.map(entry => entry.header),
    unmatched: unmatched,
    unsupported: unsupported,
    warnings: warnings.slice(0, 10),
    warningCount: warnings.length,
    links: samples
  };
}

/**
 * The answer to one question as an ItemResponse. Throws a readable error when the value does not
 * fit the question (for example a choice the question does not offer).
 */
function createItemResponse_(item, value, displayValue, tz) {
  const type = item.getType();
  const text = String(displayValue === undefined || displayValue === null ? value : displayValue).trim();
  try {
    if (type === FormApp.ItemType.TEXT) return item.asTextItem().createResponse(text);
    if (type === FormApp.ItemType.PARAGRAPH_TEXT) return item.asParagraphTextItem().createResponse(text);
    if (type === FormApp.ItemType.MULTIPLE_CHOICE) return item.asMultipleChoiceItem().createResponse(text);
    if (type === FormApp.ItemType.LIST) return item.asListItem().createResponse(text);
    if (type === FormApp.ItemType.CHECKBOX) {
      return item.asCheckboxItem().createResponse(text.split(/\s*[,;]\s*/).filter(choice => choice !== ''));
    }
    if (type === FormApp.ItemType.SCALE) {
      const number = Number(value);
      if (!Number.isInteger(number)) throw new Error('expected a whole number');
      return item.asScaleItem().createResponse(number);
    }
    if (type === FormApp.ItemType.DATE) return item.asDateItem().createResponse(toDate_(value, tz));
    if (type === FormApp.ItemType.DATETIME) return item.asDateTimeItem().createResponse(toDate_(value, tz));
    if (type === FormApp.ItemType.TIME) {
      const time = toTime_(value, text, tz);
      return item.asTimeItem().createResponse(time.hour, time.minute);
    }
  } catch (error) {
    throw new Error('"' + text + '" cannot be used (' + String(error.message || error).replace(/^Exception:\s*/, '') + ')');
  }
  throw new Error('this question type cannot be prefilled');
}

function toDate_(value, tz) {
  if (isDate_(value)) return value;
  const text = String(value).trim();
  const patterns = ['yyyy-MM-dd HH:mm', 'yyyy-MM-dd', 'M/d/yyyy H:mm', 'M/d/yyyy'];
  for (let i = 0; i < patterns.length; i++) {
    try {
      return Utilities.parseDate(text, tz, patterns[i]);
    } catch (error) {
      // try the next pattern
    }
  }
  throw new Error('not a date; use yyyy-MM-dd');
}

function toTime_(value, text, tz) {
  if (isDate_(value)) {
    return { hour: Number(Utilities.formatDate(value, tz, 'H')), minute: Number(Utilities.formatDate(value, tz, 'm')) };
  }
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])?$/.exec(text);
  if (!match) throw new Error('not a time; use HH:mm');
  let hour = Number(match[1]) % 12;
  if (!match[3]) hour = Number(match[1]);
  else if (/p/i.test(match[3])) hour += 12;
  return { hour: hour, minute: Number(match[2]) };
}

function recordPrefillRun_(sheet, generated, settings) {
  const configs = getConfigs_('prefill');
  const now = new Date().toISOString();
  const sheetId = sheet.getSheetId();
  const existingId = Object.keys(configs).filter(id => configs[id].sheetId === sheetId)[0];
  const id = existingId || Utilities.getUuid();
  configs[id] = {
    id: id,
    sheetId: sheetId,
    sheetName: sheet.getName(),
    dataRange: settings.dataRange,
    outputColumn: settings.outputColumn,
    linkCount: generated,
    isActive: true,
    createdAt: existingId ? configs[id].createdAt : now,
    lastRun: now
  };
  saveConfigs_('prefill', configs);
}

function describePrefillRecord_(record, tz, sheetNames) {
  return {
    id: record.id,
    sheetName: (sheetNames && sheetNames[record.sheetId]) || record.sheetName,
    dataRange: record.dataRange || '',
    outputColumn: record.outputColumn || '',
    linkCount: record.linkCount || 0,
    isActive: record.isActive !== false,
    lastRunLabel: formatDateTime_(record.lastRun, tz)
  };
}

// ---------------------------------------------------------------------------
// Dynamic Options
// ---------------------------------------------------------------------------

/**
 * Sidebar: the linked form's multiple-choice, checkbox and dropdown questions.
 * @return {Object} { success, formTitle, questions: [{ id, title, type }] } or { success: false, error }
 */
function getFormQuestions() {
  const context = getFormContext_();
  if (!context) return failure_(NO_FORM_MESSAGE);
  const form = openForm_(context.formUrl);
  return {
    success: true,
    formTitle: form.getTitle(),
    questions: form.getItems()
      .filter(item => choiceTypes_().indexOf(item.getType()) !== -1)
      .map(item => ({ id: String(item.getId()), title: item.getTitle(), type: String(item.getType()) }))
  };
}

/**
 * Fills a choice question with the values of a sheet range and keeps it in sync when the range is
 * edited.
 * @param {Object} config - { itemId, questionTitle, optionsRange }
 * @return {Object} { success, configId, optionCount, message } or { success: false, error }
 */
function setupDynamicOptions(config) {
  const input = config || {};
  const context = getFormContext_();
  if (!context) return failure_(NO_FORM_MESSAGE);
  const form = openForm_(context.formUrl);
  const item = findChoiceItem_(form, input.itemId, input.questionTitle);
  if (!item) return failure_('Choose a multiple-choice, checkbox or dropdown question from the form.');
  const rangeText = String(input.optionsRange || '').trim();
  if (!rangeText) return failure_('Enter the range that holds the options, for example Options!A2:A.');

  const qualified = qualifyRange_(rangeText, SpreadsheetApp.getActiveSheet().getName());
  let range;
  try {
    range = SpreadsheetApp.getActive().getRange(qualified);
  } catch (error) {
    return failure_('Range "' + rangeText + '" is not valid. Use A1 notation such as Options!A2:A.');
  }
  // The sheet is remembered by ID and the range without its sheet name, so renaming the sheet
  // does not break the link; open-ended ranges such as A2:A keep growing with the list.
  const optionsSheetId = range.getSheet().getSheetId();
  const optionsA1 = splitRangeText_(qualified).a1.toUpperCase();
  const optionsRange = qualifyRange_(optionsA1, range.getSheet().getName());
  const values = readOptions_(range);
  if (values.length === 0) return failure_('Range ' + optionsRange + ' is empty. Add at least one option to it first.');
  setChoices_(item, values);

  const now = new Date().toISOString();
  let configId;
  withDocumentLock_(() => {
    const configs = getConfigs_('dynamic');
    const existingId = Object.keys(configs).filter(id =>
      String(configs[id].itemId) === String(item.getId()) && configs[id].formUrl === context.formUrl)[0];
    configId = existingId || Utilities.getUuid();
    configs[configId] = {
      id: configId,
      itemId: item.getId(),
      questionTitle: item.getTitle(),
      optionsRange: optionsRange,
      optionsSheetId: optionsSheetId,
      optionsA1: optionsA1,
      formUrl: context.formUrl,
      isActive: true,
      createdAt: existingId ? configs[existingId].createdAt : now,
      lastUpdated: now,
      optionCount: values.length,
      lastError: ''
    };
    saveConfigs_('dynamic', configs);
    logActivity_('Question "' + item.getTitle() + '" now takes its ' + values.length + ' option(s) from ' + optionsRange + '.');
  });
  ensureEditTrigger_();
  return {
    success: true,
    configId: configId,
    optionCount: values.length,
    message: '"' + item.getTitle() + '" now has ' + values.length + ' option(s) from ' + optionsRange + ' and updates when you edit that range.'
  };
}

/**
 * Sidebar: re-reads every dynamic options range and updates the form now.
 * @return {Object} { success, message }
 */
function syncDynamicOptions() {
  const results = { synced: 0, errors: [] };
  withDocumentLock_(() => {
    const configs = getConfigs_('dynamic');
    const forms = {};
    Object.keys(configs).forEach(id => {
      const option = configs[id];
      if (!option.isActive) return;
      try {
        syncDynamicOption_(option, forms);
        results.synced++;
      } catch (error) {
        option.lastError = error.message;
        results.errors.push('"' + option.questionTitle + '": ' + error.message);
      }
    });
    saveConfigs_('dynamic', configs);
    if (results.synced > 0) logActivity_('Synced options for ' + results.synced + ' question(s).');
  });
  if (results.synced === 0 && results.errors.length === 0) {
    return failure_('There are no dynamic options yet. Choose a question and a range first.');
  }
  let message = 'Updated ' + results.synced + ' question(s).';
  if (results.errors.length) message += ' Problems: ' + results.errors.join(' ');
  return { success: results.errors.length === 0, message: message, error: message };
}

/**
 * Installable edit trigger: when a dynamic options range is edited, updates its question.
 * @param {Object} e - edit event
 */
function onSheetChange(e) {
  try {
    if (!e || !e.range) return;
    const editedRange = e.range;
    const editedSheetId = editedRange.getSheet().getSheetId();
    const ss = SpreadsheetApp.getActive();
    withDocumentLock_(() => {
      const configs = getConfigs_('dynamic');
      const forms = {};
      let changed = false;
      Object.keys(configs).forEach(id => {
        const option = configs[id];
        if (!option.isActive) return;
        let optionsRange;
        try {
          optionsRange = optionsRangeOf_(ss, option);
        } catch (error) {
          return;
        }
        if (optionsRange.getSheet().getSheetId() !== editedSheetId || !rangesOverlap_(editedRange, optionsRange)) return;
        try {
          syncDynamicOption_(option, forms);
        } catch (error) {
          option.lastError = error.message;
          console.error('FormFlow dynamic options "' + option.questionTitle + '": ' + error.message);
        }
        changed = true;
      });
      if (changed) saveConfigs_('dynamic', configs);
    });
  } catch (error) {
    console.error('FormFlow onSheetChange failed: ' + (error && error.message));
  }
}

function syncDynamicOption_(option, forms) {
  const form = openFormCached_(option.formUrl, forms);
  let item = null;
  try {
    item = form.getItemById(Number(option.itemId));
  } catch (error) {
    item = null;
  }
  if (!item) throw new Error('the question no longer exists in the form');
  let range;
  try {
    range = optionsRangeOf_(SpreadsheetApp.getActive(), option);
  } catch (error) {
    throw new Error('range ' + option.optionsRange + ' no longer exists');
  }
  const values = readOptions_(range);
  if (values.length === 0) throw new Error('range ' + option.optionsRange + ' is empty');
  setChoices_(item, values);
  option.questionTitle = item.getTitle();
  option.optionCount = values.length;
  option.lastUpdated = new Date().toISOString();
  option.lastError = '';
}

function choiceTypes_() {
  return [FormApp.ItemType.MULTIPLE_CHOICE, FormApp.ItemType.CHECKBOX, FormApp.ItemType.LIST];
}

function findChoiceItem_(form, itemId, title) {
  const items = form.getItems().filter(item => choiceTypes_().indexOf(item.getType()) !== -1);
  if (itemId !== undefined && itemId !== null && String(itemId) !== '') {
    const byId = items.filter(item => String(item.getId()) === String(itemId))[0];
    if (byId) return byId;
  }
  if (title) return items.filter(item => item.getTitle() === title)[0] || null;
  return null;
}

/**
 * The options range of a saved dynamic option. The sheet is found by ID (renames do not break it);
 * the saved display name is refreshed.
 */
function optionsRangeOf_(ss, option) {
  const sheet = option.optionsA1 ? findSheet_(ss, option.optionsSheetId, null) : null;
  if (!sheet) return ss.getRange(option.optionsRange);
  option.optionsRange = qualifyRange_(option.optionsA1, sheet.getName());
  return sheet.getRange(option.optionsA1);
}

/** Unique, non-empty display values of a range, in sheet order. */
function readOptions_(range) {
  const values = range.getDisplayValues();
  const seen = {};
  const options = [];
  values.forEach(row => row.forEach(value => {
    const option = String(value).trim();
    if (option && !seen[option]) {
      seen[option] = true;
      options.push(option);
    }
  }));
  return options;
}

function setChoices_(item, values) {
  const type = item.getType();
  if (type === FormApp.ItemType.MULTIPLE_CHOICE) item.asMultipleChoiceItem().setChoiceValues(values);
  else if (type === FormApp.ItemType.CHECKBOX) item.asCheckboxItem().setChoiceValues(values);
  else if (type === FormApp.ItemType.LIST) item.asListItem().setChoiceValues(values);
  else throw new Error('"' + item.getTitle() + '" is not a multiple-choice, checkbox or dropdown question');
}

/** Adds the sheet name to a range typed without one ("A2:A" -> "Options!A2:A"). */
function qualifyRange_(text, sheetName) {
  const parts = splitRangeText_(text);
  const name = parts.sheetName !== null ? parts.sheetName : sheetName;
  const quoted = /^[A-Za-z0-9_]+$/.test(name) ? name : '\'' + name.replace(/'/g, '\'\'') + '\'';
  return quoted + '!' + parts.a1;
}

/**
 * Splits "'My sheet'!A2:B" into { sheetName: 'My sheet', a1: 'A2:B' } (sheetName is null when the
 * text has none). Spaces are removed from the A1 part only, since sheet names may contain them.
 */
function splitRangeText_(text) {
  const value = String(text).trim();
  const bang = value.lastIndexOf('!');
  if (bang < 0) return { sheetName: null, a1: value.replace(/\s+/g, '') };
  const rawName = value.slice(0, bang).trim();
  const sheetName = /^'.*'$/.test(rawName) ? rawName.slice(1, -1).replace(/''/g, '\'') : rawName;
  return { sheetName: sheetName, a1: value.slice(bang + 1).replace(/\s+/g, '') };
}

function describeDynamicOption_(option, tz, sheetNames) {
  const sheetName = sheetNames && option.optionsA1 ? sheetNames[option.optionsSheetId] : null;
  return {
    id: option.id,
    questionTitle: option.questionTitle,
    optionsRange: sheetName ? qualifyRange_(option.optionsA1, sheetName) : option.optionsRange,
    optionCount: option.optionCount || 0,
    isActive: option.isActive !== false,
    lastError: option.lastError || '',
    lastUpdatedLabel: formatDateTime_(option.lastUpdated, tz)
  };
}

/**
 * Check if two ranges overlap
 * @param {Range} range1 - First range
 * @param {Range} range2 - Second range
 * @return {boolean} Whether ranges overlap
 */
function rangesOverlap_(range1, range2) {
  const r1 = {
    startRow: range1.getRow(),
    endRow: range1.getRow() + range1.getNumRows() - 1,
    startCol: range1.getColumn(),
    endCol: range1.getColumn() + range1.getNumColumns() - 1
  };

  const r2 = {
    startRow: range2.getRow(),
    endRow: range2.getRow() + range2.getNumRows() - 1,
    startCol: range2.getColumn(),
    endCol: range2.getColumn() + range2.getNumColumns() - 1
  };

  return !(r1.endRow < r2.startRow || r1.startRow > r2.endRow ||
           r1.endCol < r2.startCol || r1.startCol > r2.endCol);
}

// ---------------------------------------------------------------------------
// Analytics
// ---------------------------------------------------------------------------

/**
 * Dashboard data: response counts from the Timestamp column of the response sheet, plus the state
 * of FormFlow's automations. Dates are bucketed in the spreadsheet's time zone.
 * @return {Object}
 */
function getAnalyticsData() {
  const tz = getTimeZone_();
  const context = getFormContext_();
  if (!context) return { hasForm: false, message: NO_FORM_MESSAGE };

  const forms = {};
  let form = null;
  let formError = '';
  try {
    form = openFormCached_(context.formUrl, forms);
  } catch (error) {
    formError = error.message;
  }
  const sheet = context.sheet;
  const lastRow = sheet.getLastRow();
  const timestamps = lastRow >= 2
    ? sheet.getRange(2, 1, lastRow - 1, 1).getValues().map(row => row[0]).filter(isDate_)
    : [];

  const dayKey = date => Utilities.formatDate(date, tz, 'yyyy-MM-dd');
  const perDay = {};
  const perWeekday = [0, 0, 0, 0, 0, 0, 0];
  timestamps.forEach(date => {
    const key = dayKey(date);
    perDay[key] = (perDay[key] || 0) + 1;
    perWeekday[Number(Utilities.formatDate(date, tz, 'u')) - 1]++;
  });

  // Calendar days counted back from today in the spreadsheet's time zone (DST-safe).
  const todayParts = dayKey(new Date()).split('-').map(Number);
  const pastDay = offset => new Date(Date.UTC(todayParts[0], todayParts[1] - 1, todayParts[2] - offset, 12));
  const daily = [];
  let last7 = 0;
  let last30 = 0;
  for (let offset = 29; offset >= 0; offset--) {
    const day = pastDay(offset);
    const key = Utilities.formatDate(day, 'UTC', 'yyyy-MM-dd');
    const count = perDay[key] || 0;
    last30 += count;
    if (offset < 7) last7 += count;
    if (offset < 14) daily.push({ key: key, label: Utilities.formatDate(day, 'UTC', 'MMM d'), count: count });
  }
  const busiestKey = Object.keys(perDay).sort((a, b) => perDay[b] - perDay[a] || (a < b ? -1 : 1))[0];
  const sorted = timestamps.slice().sort((a, b) => a.getTime() - b.getTime());
  const analytics = readJson_(CONFIG.PROPERTIES_KEYS.ANALYTICS, { totalSubmissions: 0, daily: {} });
  const rules = listConfigs_('copyDown');
  const responseCount = form ? form.getResponses().length : timestamps.length;

  return {
    hasForm: true,
    formTitle: form ? form.getTitle() : context.sheetName,
    formError: formError,
    isAcceptingResponses: form ? form.isAcceptingResponses() : null,
    sheetName: context.sheetName,
    timeZone: tz,
    total: timestamps.length,
    responseCount: responseCount,
    today: perDay[dayKey(new Date())] || 0,
    last7: last7,
    last30: last30,
    averagePerDay: Math.round((last30 / 30) * 10) / 10,
    busiestDay: busiestKey ? { label: Utilities.formatDate(pastDayFromKey_(busiestKey), 'UTC', 'MMM d, yyyy'), count: perDay[busiestKey] } : null,
    firstResponse: sorted.length ? formatDateTime_(sorted[0], tz) : '',
    latestResponse: sorted.length ? formatDateTime_(sorted[sorted.length - 1], tz) : '',
    daily: daily,
    weekdays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((label, i) => ({ label: label, count: perWeekday[i] })),
    automation: {
      formulaRules: rules.filter(rule => rule.isActive).length,
      rowsFilled: rules.reduce((sum, rule) => sum + (rule.copiedRows || 0), 0),
      limiters: listConfigs_('limiter')
        .filter(limiter => limiter.formUrl === context.formUrl)
        .map(limiter => {
          const described = describeLimiter_(limiter, tz);
          described.progress = usesCount_(limiter) ? Math.min(1, responseCount / limiter.maxResponses) : null;
          return described;
        }),
      dynamicOptions: listConfigs_('dynamic').filter(option => option.isActive).length,
      prefillLinks: listConfigs_('prefill').reduce((sum, record) => sum + (record.linkCount || 0), 0),
      processedSubmissions: analytics.totalSubmissions || 0,
      lastProcessed: formatDateTime_(analytics.lastSubmission, tz)
    }
  };
}

function pastDayFromKey_(key) {
  const parts = key.split('-').map(Number);
  return new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12));
}

/** Counts submissions processed by the form-submit trigger (newest 60 days kept). */
function recordSubmission_() {
  const analytics = readJson_(CONFIG.PROPERTIES_KEYS.ANALYTICS, { totalSubmissions: 0, daily: {} });
  const today = Utilities.formatDate(new Date(), getTimeZone_(), 'yyyy-MM-dd');
  analytics.daily = analytics.daily || {};
  analytics.daily[today] = (analytics.daily[today] || 0) + 1;
  analytics.totalSubmissions = (analytics.totalSubmissions || 0) + 1;
  analytics.lastSubmission = new Date().toISOString();
  const days = Object.keys(analytics.daily).sort();
  days.slice(0, Math.max(0, days.length - CONFIG.ANALYTICS_DAYS_KEPT)).forEach(day => delete analytics.daily[day]);
  writeJson_(CONFIG.PROPERTIES_KEYS.ANALYTICS, analytics);
}

// ---------------------------------------------------------------------------
// Settings and configuration management
// ---------------------------------------------------------------------------

/**
 * Settings dialog data.
 * @return {Object}
 */
function getSettingsData() {
  const context = getFormContext_();
  return {
    settings: getSettings_(),
    defaultEmail: getUserEmail_(),
    formSheets: context ? context.formSheetNames : [],
    activeResponseSheet: context ? context.sheetName : '',
    automations: describeAutomations_(),
    timeZone: getTimeZone_(),
    version: CONFIG.VERSION
  };
}

/**
 * Saves the settings from the Settings dialog.
 * @param {Object} settings - { notifyOnClose, notificationEmail, warnAtPercent, responseSheet }
 * @return {Object} { success, message, settings } or { success: false, error }
 */
function saveSettings(settings) {
  const input = settings || {};
  const email = String(input.notificationEmail || '').trim();
  if (email && !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)) {
    return failure_('Enter a valid notification email address, or leave it blank to use your own address.');
  }
  const percent = Number(input.warnAtPercent === '' || input.warnAtPercent === undefined ? 0 : input.warnAtPercent);
  if (!Number.isInteger(percent) || percent < 0 || percent > 99) {
    return failure_('The warning level must be a whole number from 0 (off) to 99.');
  }
  const responseSheet = String(input.responseSheet || '');
  if (responseSheet && !getFormSheets_().some(entry => entry.sheet.getName() === responseSheet)) {
    return failure_('Sheet "' + responseSheet + '" does not receive form responses.');
  }
  const saved = {
    notifyOnClose: input.notifyOnClose === true || input.notifyOnClose === 'true',
    notificationEmail: email,
    warnAtPercent: percent,
    responseSheet: responseSheet
  };
  withDocumentLock_(() => writeJson_(CONFIG.PROPERTIES_KEYS.SETTINGS, saved));
  return { success: true, message: 'Settings saved.', settings: saved };
}

/**
 * Sidebar: deletes one saved configuration and removes triggers that are no longer needed.
 * @param {string} feature - copyDown | limiter | prefill | dynamic
 * @param {string} configId
 * @return {Object} { success, message }
 */
function deleteConfiguration(feature, configId) {
  if (!FEATURE_KEYS[feature]) return failure_('Unknown feature: ' + feature);
  let name = '';
  withDocumentLock_(() => {
    const configs = getConfigs_(feature);
    const config = configs[configId];
    if (!config) return;
    name = config.name || config.questionTitle || config.sheetName || 'configuration';
    delete configs[configId];
    saveConfigs_(feature, configs);
    logActivity_('Deleted "' + name + '".');
    cleanUpTriggers_();
  });
  if (!name) return failure_('That item was already deleted. Refresh the sidebar.');
  return { success: true, message: 'Deleted "' + name + '".' };
}

/**
 * Settings: removes every FormFlow rule and trigger from this spreadsheet.
 * @return {Object} { success, message }
 */
function removeAllAutomations() {
  withDocumentLock_(() => {
    Object.keys(FEATURE_KEYS).forEach(feature => saveConfigs_(feature, {}));
    Object.keys(TRIGGER_HANDLERS).forEach(key => deleteTriggers_(TRIGGER_HANDLERS[key]));
    logActivity_('All FormFlow rules and triggers were removed from this spreadsheet.');
  });
  return { success: true, message: 'All FormFlow rules and triggers were removed from this spreadsheet.' };
}

// ---------------------------------------------------------------------------
// Triggers
// ---------------------------------------------------------------------------

/** FormFlow's installable triggers in this spreadsheet (for the current user). */
function getDocumentTriggers_() {
  return ScriptApp.getUserTriggers(SpreadsheetApp.getActive());
}

function findTrigger_(handler, eventType) {
  return getDocumentTriggers_().filter(trigger =>
    trigger.getHandlerFunction() === handler && trigger.getEventType() === eventType)[0] || null;
}

function deleteTriggers_(handler) {
  getDocumentTriggers_().forEach(trigger => {
    if (trigger.getHandlerFunction() === handler) ScriptApp.deleteTrigger(trigger);
  });
}

/** Form-submit trigger for this spreadsheet (copy down, response limits, submission counts). */
function ensureFormSubmitTrigger_() {
  if (findTrigger_(TRIGGER_HANDLERS.formSubmit, ScriptApp.EventType.ON_FORM_SUBMIT)) return;
  ScriptApp.newTrigger(TRIGGER_HANDLERS.formSubmit)
    .forSpreadsheet(SpreadsheetApp.getActive())
    .onFormSubmit()
    .create();
}

/** Edit trigger for this spreadsheet (dynamic options). */
function ensureEditTrigger_() {
  if (findTrigger_(TRIGGER_HANDLERS.sheetEdit, ScriptApp.EventType.ON_EDIT)) return;
  ScriptApp.newTrigger(TRIGGER_HANDLERS.sheetEdit)
    .forSpreadsheet(SpreadsheetApp.getActive())
    .onEdit()
    .create();
}

/**
 * Keeps one time-driven trigger that fires at the earliest pending closing time. Add-ons may have
 * only one time-driven trigger per document; when an exact-time trigger cannot be created, an
 * hourly check is used instead.
 * @return {Date|string|null} next check time, 'hourly', or null when nothing is pending
 */
function scheduleLimiterTrigger_(configs) {
  deleteTriggers_(TRIGGER_HANDLERS.limiterClock);
  const pending = Object.keys(configs)
    .map(id => configs[id])
    .filter(limiter => limiter.isActive && !limiter.formClosed && usesDate_(limiter))
    .map(limiter => new Date(limiter.closeDateTime).getTime());
  if (pending.length === 0) return null;
  const next = new Date(Math.max(Math.min.apply(null, pending), Date.now() + 60 * 1000));
  try {
    ScriptApp.newTrigger(TRIGGER_HANDLERS.limiterClock).timeBased().at(next).create();
    return next;
  } catch (error) {
    console.error('FormFlow: exact-time trigger not available (' + error.message + '); checking hourly instead.');
    ScriptApp.newTrigger(TRIGGER_HANDLERS.limiterClock).timeBased().everyHours(1).create();
    return 'hourly';
  }
}

/** Removes triggers that no saved configuration needs any more. */
function cleanUpTriggers_() {
  const rules = getConfigs_('copyDown');
  const limiters = getConfigs_('limiter');
  const options = getConfigs_('dynamic');
  const needsSubmit = Object.keys(rules).some(id => rules[id].isActive) ||
    Object.keys(limiters).some(id => limiters[id].isActive && !limiters[id].formClosed && usesCount_(limiters[id]));
  if (!needsSubmit) deleteTriggers_(TRIGGER_HANDLERS.formSubmit);
  if (!Object.keys(options).some(id => options[id].isActive)) deleteTriggers_(TRIGGER_HANDLERS.sheetEdit);
  scheduleLimiterTrigger_(limiters);
}

function describeAutomations_() {
  const labels = {};
  labels[TRIGGER_HANDLERS.formSubmit] = 'On form submit: copies formulas and checks response limits';
  labels[TRIGGER_HANDLERS.limiterClock] = 'Scheduled: closes the form at its closing time';
  labels[TRIGGER_HANDLERS.sheetEdit] = 'On edit: keeps dynamic options in sync';
  return getDocumentTriggers_()
    .map(trigger => labels[trigger.getHandlerFunction()])
    .filter(label => label);
}

// ---------------------------------------------------------------------------
// Linked forms
// ---------------------------------------------------------------------------

/** Sheets of this spreadsheet that receive responses from a Google Form. */
function getFormSheets_() {
  const ss = SpreadsheetApp.getActive();
  if (!ss.getFormUrl()) return []; // no form sends responses to this spreadsheet
  return ss.getSheets()
    .map(sheet => ({ sheet: sheet, formUrl: sheet.getFormUrl() }))
    .filter(entry => entry.formUrl);
}

/**
 * The response sheet FormFlow works with: the one chosen in Settings, else the active sheet when
 * it receives responses, else the first response sheet. Null when no form is linked.
 * @return {?{sheet: Sheet, sheetName: string, formUrl: string, formSheetNames: string[]}}
 */
function getFormContext_() {
  const formSheets = getFormSheets_();
  if (formSheets.length === 0) return null;
  const preferred = getSettings_().responseSheet;
  const activeName = SpreadsheetApp.getActiveSheet().getName();
  const chosen = formSheets.filter(entry => entry.sheet.getName() === preferred)[0] ||
    formSheets.filter(entry => entry.sheet.getName() === activeName)[0] ||
    formSheets[0];
  return {
    sheet: chosen.sheet,
    sheetName: chosen.sheet.getName(),
    formUrl: chosen.formUrl,
    formSheetNames: formSheets.map(entry => entry.sheet.getName())
  };
}

function openForm_(formUrl) {
  try {
    return FormApp.openByUrl(formUrl);
  } catch (error) {
    throw friendlyError_('FormFlow could not open the linked form. Make sure you have edit access to it. (' +
      String(error.message || error).replace(/^Exception:\s*/, '') + ')');
  }
}

function openFormCached_(formUrl, forms) {
  if (!forms[formUrl]) forms[formUrl] = openForm_(formUrl);
  return forms[formUrl];
}

// ---------------------------------------------------------------------------
// Storage, activity log and helpers
// ---------------------------------------------------------------------------

function readJson_(key, fallback) {
  const raw = PropertiesService.getDocumentProperties().getProperty(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch (error) {
    console.error('FormFlow: could not read ' + key + ': ' + error.message);
    return fallback;
  }
}

function writeJson_(key, value) {
  PropertiesService.getDocumentProperties().setProperty(key, JSON.stringify(value));
}

function getSettings_() {
  return Object.assign({}, CONFIG.DEFAULT_SETTINGS, readJson_(CONFIG.PROPERTIES_KEYS.SETTINGS, {}));
}

function getConfigs_(feature) {
  return readJson_(FEATURE_KEYS[feature], {});
}

function saveConfigs_(feature, configs) {
  writeJson_(FEATURE_KEYS[feature], configs);
}

/** A feature's saved configurations as an array, oldest first. */
function listConfigs_(feature) {
  const configs = getConfigs_(feature);
  return Object.keys(configs)
    .map(id => configs[id])
    .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
}

/** Adds an entry to the sidebar's Recent Activity list (newest 20 kept). */
function logActivity_(message) {
  const entries = readJson_(CONFIG.PROPERTIES_KEYS.ACTIVITY, []);
  entries.unshift({ at: new Date().toISOString(), message: String(message).slice(0, 300) });
  writeJson_(CONFIG.PROPERTIES_KEYS.ACTIVITY, entries.slice(0, CONFIG.MAX_ACTIVITY_ENTRIES));
}

function getActivity_() {
  return readJson_(CONFIG.PROPERTIES_KEYS.ACTIVITY, []);
}

/** Runs callback while holding the document lock, so concurrent runs do not overwrite each other. */
function withDocumentLock_(callback) {
  const lock = LockService.getDocumentLock();
  if (!lock) return callback();
  lock.waitLock(CONFIG.LOCK_TIMEOUT_MS);
  try {
    return callback();
  } finally {
    lock.releaseLock();
  }
}

/** Finds a sheet by ID (stable across renames), falling back to its name. */
function findSheet_(ss, sheetId, sheetName) {
  if (sheetId !== undefined && sheetId !== null) {
    const byId = ss.getSheets().filter(sheet => sheet.getSheetId() === sheetId)[0];
    if (byId) return byId;
  }
  return sheetName ? ss.getSheetByName(sheetName) : null;
}

function getTimeZone_() {
  const ss = SpreadsheetApp.getActive();
  return (ss && ss.getSpreadsheetTimeZone()) || Session.getScriptTimeZone();
}

function formatDateTime_(value, tz) {
  if (!value) return '';
  const date = isDate_(value) ? value : new Date(value);
  if (isNaN(date.getTime())) return '';
  return Utilities.formatDate(date, tz || getTimeZone_(), 'MMM d, yyyy h:mm a');
}

function isDate_(value) {
  return Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime());
}

function getUserEmail_() {
  try {
    return Session.getEffectiveUser().getEmail() || '';
  } catch (error) {
    return '';
  }
}

/** Column number (A = 1, AA = 27) of a column letter, or 0 when the text is not a column letter. */
function columnNumber_(letters) {
  const text = String(letters || '').trim().toUpperCase();
  if (!/^[A-Z]{1,3}$/.test(text)) return 0;
  let number = 0;
  for (let i = 0; i < text.length; i++) number = number * 26 + (text.charCodeAt(i) - 64);
  return number;
}

function columnLetter_(column) {
  let letters = '';
  let n = column;
  while (n > 0) {
    const remainder = (n - 1) % 26;
    letters = String.fromCharCode(65 + remainder) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

function cleanText_(value, maxLength) {
  return String(value === undefined || value === null ? '' : value).trim().slice(0, maxLength);
}

function failure_(message) {
  return { success: false, error: message };
}

/** An error whose message is meant for the user (shown in alerts and the sidebar). */
function friendlyError_(message) {
  const error = new Error(message);
  error.friendly = true;
  return error;
}
