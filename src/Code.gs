/**
 * FormFlow - Google Forms Enhancement Suite
 * Author: Isreal Oyarinde
 * Description: The Swiss Army knife for Google Forms - enhancing forms with automation
 */

// Global configuration
const CONFIG = {
  VERSION: '1.0.0',
  PROPERTIES_KEYS: {
    SETTINGS: 'formflow_settings',
    FORMULA_CONFIGS: 'formflow_formulas',
    LIMITER_CONFIGS: 'formflow_limiters',
    PREFILL_CONFIGS: 'formflow_prefills',
    DYNAMIC_OPTIONS: 'formflow_dynamic_options',
    ANALYTICS: 'formflow_analytics'
  }
};

/**
 * Initialize FormFlow when spreadsheet is opened
 */
function onOpen() {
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
    .addItem('Help', 'showHelp')
    .addToUi();
  // Note: the Settings menu was removed because FormFlow has no user-facing settings to edit.
}

/**
 * Menu entry: Setup Copy Down.
 * The Copy Down configuration flow lives in the sidebar
 * (Features > Copy Down Formulas), so this opens the sidebar.
 */
function setupCopyDown() {
  showSidebar();
}

/**
 * Menu entry: Setup Form Limits.
 * The Form Limiter configuration flow lives in the sidebar
 * (Features > Form Limiter), so this opens the sidebar.
 */
function setupFormLimits() {
  showSidebar();
}

/**
 * Menu entry: Generate Prefill Links.
 * The prefill configuration flow lives in the sidebar
 * (Features > Prefill Generator), so this opens the sidebar.
 */
function showPrefillGenerator() {
  showSidebar();
}

/**
 * Menu entry: Analytics Summary.
 * Shows real tracked submission analytics from document properties.
 */
function showAnalytics() {
  const ui = SpreadsheetApp.getUi();
  const analytics = getAnalytics();
  const daily = analytics.daily || {};
  const days = Object.keys(daily).sort().slice(-7);
  const recent = days.length > 0
    ? days.map(function(d) { return '  ' + d + ': ' + daily[d].submissions + ' submission(s)'; }).join('\n')
    : '  No submissions recorded yet.';

  ui.alert('FormFlow Analytics',
    'Total submissions tracked: ' + (analytics.totalSubmissions || 0) + '\n' +
    'Last submission: ' + (analytics.lastSubmission ? new Date(analytics.lastSubmission).toLocaleString() : 'None') + '\n\n' +
    'Recent days:\n' + recent + '\n\n' +
    'Note: submissions are tracked automatically once a Copy Down or Form Limiter is set up (this installs the form-submit trigger).',
    ui.ButtonSet.OK);
}

/**
 * Menu entry: Help.
 * Shows real usage instructions for the features that work.
 */
function showHelp() {
  const ui = SpreadsheetApp.getUi();
  ui.alert('FormFlow Help',
    'FormFlow enhances the Google Form linked to this spreadsheet.\n\n' +
    'Getting started:\n' +
    '1. Link a Google Form to this spreadsheet (Form > responses > link to Sheets).\n' +
    '2. Open the sidebar: Extensions > FormFlow > Open FormFlow.\n\n' +
    'Features:\n' +
    '• Copy Down Formulas - automatically copies formulas from a template row into each new response row. Configure it from the sidebar (Features > Copy Down Formulas).\n' +
    '• Form Limiter - automatically closes the form after a maximum number of responses and/or at a set date and time. Configure it from the sidebar (Features > Form Limiter).\n' +
    '• Test Formulas - runs the formula copy once so you can verify your ranges.\n' +
    '• Check Status - shows whether the linked form is open and how many responses it has.\n\n' +
    'Analytics Summary shows submissions tracked since a trigger was installed.',
    ui.ButtonSet.OK);
}

/**
 * Show the main FormFlow sidebar
 */
function showSidebar() {
  const html = HtmlService.createTemplateFromFile('Sidebar');
  html.formInfo = getFormInfo();
  html.settings = getSettings();
  html.analytics = getAnalytics();
  
  const htmlOutput = html.evaluate()
    .setTitle('FormFlow')
    .setWidth(400);
    
  SpreadsheetApp.getUi().showSidebar(htmlOutput);
}

/**
 * Formula Copy Down System
 */

/**
 * Setup formula copy down configuration
 * @param {Object} config - Configuration object
 * @return {Object} Result object
 */
function setupFormulaCopyDown(config) {
  try {
    // Validate configuration
    if (!config.ranges || config.ranges.length === 0) {
      return { success: false, error: 'At least one formula range is required' };
    }
    
    // Save configuration
    const configs = getFormulaConfigs();
    const configId = Utilities.getUuid();
    
    configs[configId] = {
      id: configId,
      name: config.name || 'Formula Copy Down',
      ranges: config.ranges,
      isActive: true,
      createdAt: new Date().toISOString(),
      lastRun: null,
      copiedRows: 0
    };
    
    saveFormulaConfigs(configs);
    
    // Create form submit trigger if not exists
    createFormSubmitTrigger();
    
    return { success: true, configId: configId };
    
  } catch (error) {
    console.error('Error setting up formula copy down:', error);
    return { success: false, error: error.toString() };
  }
}

/**
 * Handle form submission - copy down formulas
 * @param {Object} e - Event object from form submit trigger
 */
function onFormSubmit(e) {
  try {
    const sheet = e.range.getSheet();
    const lastRow = sheet.getLastRow();
    
    // Copy down formulas
    copyDownFormulas(sheet, lastRow);
    
    // Check form limits
    checkFormLimits();
    
    // Update analytics
    updateSubmissionAnalytics();
    
  } catch (error) {
    console.error('Error in onFormSubmit:', error);
  }
}

/**
 * Copy down formulas to the latest response row
 * @param {Sheet} sheet - The response sheet
 * @param {number} lastRow - The last row with data
 */
function copyDownFormulas(sheet, lastRow) {
  try {
    const configs = getFormulaConfigs();
    
    for (const configId in configs) {
      const config = configs[configId];
      
      if (!config.isActive) continue;
      
      for (const rangeInfo of config.ranges) {
        try {
          // Parse range (e.g., "H2:I2")
          const range = sheet.getRange(rangeInfo.range);
          const numRows = range.getNumRows();
          const numCols = range.getNumColumns();
          const startCol = range.getColumn();
          
          // Get the source formulas
          const sourceRange = sheet.getRange(rangeInfo.sourceRow || 2, startCol, 1, numCols);
          const formulas = sourceRange.getFormulas();
          
          // Copy to the new row
          if (formulas[0].some(formula => formula !== '')) {
            const targetRange = sheet.getRange(lastRow, startCol, 1, numCols);
            targetRange.setFormulas(formulas);
            
            // Update copy count
            config.copiedRows++;
          }
          
        } catch (error) {
          console.error(`Error copying formula range ${rangeInfo.range}:`, error);
        }
      }
      
      config.lastRun = new Date().toISOString();
    }
    
    saveFormulaConfigs(configs);
    
  } catch (error) {
    console.error('Error copying down formulas:', error);
  }
}

/**
 * Form Limiter System
 */

/**
 * Setup form limits configuration
 * @param {Object} config - Limiter configuration
 * @return {Object} Result object
 */
function setupFormLimiter(config) {
  try {
    // Validate configuration
    if (!config.type || (config.type === 'count' && !config.maxResponses) || 
        (config.type === 'datetime' && !config.closeDateTime)) {
      return { success: false, error: 'Invalid limiter configuration' };
    }
    
    // Resolve the form now, while there IS an active sheet, and store its ID.
    // checkFormLimits runs from a clock trigger where getActiveSheet() is undefined.
    const sheet = SpreadsheetApp.getActiveSheet();
    const form = getLinkedForm();
    if (!form) {
      return { success: false, error: 'No linked form found. Open the form response sheet before setting up a limiter.' };
    }

    const configs = getLimiterConfigs();
    const configId = Utilities.getUuid();

    configs[configId] = {
      id: configId,
      name: config.name || 'Form Limiter',
      type: config.type, // 'count', 'datetime', 'both'
      maxResponses: config.maxResponses,
      closeDateTime: config.closeDateTime,
      formId: form.getId(),
      responseSheetId: sheet.getSheetId(),
      responseSheetName: sheet.getName(),
      notifyEmail: Session.getActiveUser().getEmail() || '',
      isActive: true,
      createdAt: new Date().toISOString(),
      formClosed: false,
      closedAt: null
    };
    
    saveLimiterConfigs(configs);
    
    // Create time-driven trigger for datetime limits
    if (config.type === 'datetime' || config.type === 'both') {
      createTimeDrivenTrigger();
    }
    
    return { success: true, configId: configId };
    
  } catch (error) {
    console.error('Error setting up form limiter:', error);
    return { success: false, error: error.toString() };
  }
}

/**
 * Check and apply form limits
 */
function checkFormLimits() {
  try {
    const configs = getLimiterConfigs();
    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    const now = new Date();

    for (const configId in configs) {
      const config = configs[configId];

      if (!config.isActive || config.formClosed) continue;

      // Resolve the form from the ID stored at setup time. This runs from a clock
      // trigger, where getActiveSheet() (and therefore sheet.getFormUrl()) is undefined.
      if (!config.formId) {
        console.error(`Limiter "${config.name}" has no stored form ID; re-create it from the FormFlow sidebar.`);
        continue;
      }

      let form;
      try {
        form = FormApp.openById(config.formId);
      } catch (openError) {
        console.error(`Limiter "${config.name}": cannot open form ${config.formId}: ${openError}`);
        continue;
      }

      const currentResponseCount = getResponseCountForConfig(spreadsheet, config, form);
      let shouldClose = false;

      // Check response count limit
      if ((config.type === 'count' || config.type === 'both') && 
          currentResponseCount >= config.maxResponses) {
        shouldClose = true;
      }
      
      // Check datetime limit
      if ((config.type === 'datetime' || config.type === 'both') && 
          now >= new Date(config.closeDateTime)) {
        shouldClose = true;
      }
      
      if (shouldClose && form.isAcceptingResponses()) {
        // Close the form
        form.setAcceptingResponses(false);
        
        // Update configuration
        config.formClosed = true;
        config.closedAt = now.toISOString();
        
        // Send notification if configured
        sendFormClosedNotification(config, currentResponseCount, form);
        
        console.log(`Form closed by limiter: ${config.name}`);
      }
    }
    
    saveLimiterConfigs(configs);
    
  } catch (error) {
    console.error('Error checking form limits:', error);
  }
}

/**
 * Prefill Link Generator
 */

/**
 * Generate prefilled form links from sheet data
 * @param {Object} config - Prefill configuration
 * @return {Object} Result with generated links
 */
function generatePrefillLinks(config) {
  try {
    const form = getLinkedForm();
    if (!form) {
      return { success: false, error: 'No linked form found for this sheet.' };
    }

    const sheet = SpreadsheetApp.getActiveSheet();
    const range = sheet.getRange(config.dataRange);
    const values = range.getValues();

    if (values.length < 2) {
      return { success: false, error: 'The data range must include a header row plus at least one data row.' };
    }

    const headers = values[0].map(header => String(header).trim());

    // Map form questions by title
    const questionMap = {};
    form.getItems().forEach(item => {
      questionMap[String(item.getTitle()).trim()] = item;
    });

    const unmatchedHeaders = headers.filter(header => header !== '' && !questionMap[header]);
    if (unmatchedHeaders.length === headers.filter(h => h !== '').length) {
      return {
        success: false,
        error: 'None of the column headers match a question title on the linked form. Headers must match question titles exactly.'
      };
    }

    const links = [];
    const warnings = [];

    for (let i = 1; i < values.length; i++) {
      const row = values[i];
      let response = form.createResponse();
      let fieldsFilled = 0;

      for (let j = 0; j < headers.length; j++) {
        const item = questionMap[headers[j]];
        const value = row[j];

        if (!item || value === '' || value === null || value === undefined) continue;

        try {
          const itemResponse = buildItemResponse(item, value);
          if (itemResponse) {
            response = response.withItemResponse(itemResponse);
            fieldsFilled++;
          }
        } catch (itemError) {
          warnings.push(`Row ${range.getRow() + i}, "${headers[j]}": ${itemError.message || itemError}`);
        }
      }

      // toPrefilledUrl builds the entry.NNNNNN query string from the real
      // form item IDs, so the resulting link genuinely prefills the form.
      links.push({
        rowIndex: range.getRow() + i,
        data: row,
        url: response.toPrefilledUrl(),
        fieldsFilled: fieldsFilled
      });
    }

    return {
      success: true,
      links: links,
      unmatchedHeaders: unmatchedHeaders,
      warnings: warnings
    };

  } catch (error) {
    console.error('Error generating prefill links:', error);
    return { success: false, error: error.toString() };
  }
}

/**
 * Converts a column letter (A, Z, AA, ...) to its 1-based column number.
 * @param {string} letter - Column letter
 * @return {number} Column number, or 0 if invalid
 */
function columnLetterToNumber(letter) {
  const clean = String(letter || '').trim().toUpperCase();
  if (!/^[A-Z]+$/.test(clean)) return 0;

  let number = 0;
  for (let i = 0; i < clean.length; i++) {
    number = number * 26 + (clean.charCodeAt(i) - 64);
  }
  return number;
}

/**
 * Generates prefill links and writes them into a column of the active sheet.
 * @param {Object} config - { dataRange, outputColumn, name }
 * @return {Object} Result object
 */
function generateAndWritePrefillLinks(config) {
  try {
    const result = generatePrefillLinks(config);
    if (!result.success) {
      return result;
    }

    const sheet = SpreadsheetApp.getActiveSheet();
    const dataRange = sheet.getRange(config.dataRange);
    const column = columnLetterToNumber(config.outputColumn);

    if (!column) {
      return { success: false, error: 'Enter a valid output column letter (for example, F).' };
    }

    // One batched write for the header and every generated link.
    const output = [['Prefill Link']].concat(result.links.map(link => [link.url]));
    sheet.getRange(dataRange.getRow(), column, output.length, 1).setValues(output);

    // Record the configuration so the feature reports as active.
    const configs = getPrefillConfigs();
    const configId = Utilities.getUuid();
    configs[configId] = {
      id: configId,
      name: config.name || 'Prefill Links',
      dataRange: config.dataRange,
      outputColumn: config.outputColumn.toUpperCase(),
      isActive: true,
      createdAt: new Date().toISOString(),
      lastGenerated: new Date().toISOString(),
      linkCount: result.links.length
    };
    savePrefillConfigs(configs);

    return {
      success: true,
      linkCount: result.links.length,
      unmatchedHeaders: result.unmatchedHeaders,
      warnings: result.warnings,
      sampleUrl: result.links.length ? result.links[0].url : ''
    };

  } catch (error) {
    console.error('Error writing prefill links:', error);
    return { success: false, error: error.toString() };
  }
}

/**
 * Dynamic Options System
 */

/**
 * Setup dynamic options for form questions
 * @param {Object} config - Dynamic options configuration
 * @return {Object} Result object
 */
function setupDynamicOptions(config) {
  try {
    const form = getLinkedForm();
    if (!form) {
      return { success: false, error: 'No linked form found' };
    }
    
    // Find the question in the form
    const formItems = form.getItems();
    const targetItem = formItems.find(item => item.getTitle() === config.questionTitle);
    
    if (!targetItem) {
      return { success: false, error: 'Question not found in form' };
    }
    
    // Update options from sheet range
    updateFormOptions(targetItem, config.optionsRange);
    
    // Save configuration for future updates
    const configs = getDynamicOptionConfigs();
    const configId = Utilities.getUuid();
    
    configs[configId] = {
      id: configId,
      questionTitle: config.questionTitle,
      optionsRange: config.optionsRange,
      isActive: true,
      createdAt: new Date().toISOString(),
      lastUpdated: new Date().toISOString()
    };
    
    saveDynamicOptionConfigs(configs);
    
    // Create trigger for updating options when sheet changes
    createSheetChangeTrigger();
    
    return { success: true, configId: configId };
    
  } catch (error) {
    console.error('Error setting up dynamic options:', error);
    return { success: false, error: error.toString() };
  }
}

/**
 * Update form question options from sheet range
 * @param {FormItem} item - Form question item
 * @param {string} rangeNotation - Range notation (e.g., "A1:A10")
 */
function updateFormOptions(item, rangeNotation) {
  try {
    const sheet = SpreadsheetApp.getActiveSheet();
    const range = sheet.getRange(rangeNotation);
    const values = range.getValues().flat().filter(value => value !== '');
    
    // Update based on item type
    const itemType = item.getType();
    
    if (itemType === FormApp.ItemType.MULTIPLE_CHOICE) {
      const mcItem = item.asMultipleChoiceItem();
      const choices = values.map(value => mcItem.createChoice(value));
      mcItem.setChoices(choices);
      
    } else if (itemType === FormApp.ItemType.CHECKBOX) {
      const cbItem = item.asCheckboxItem();
      const choices = values.map(value => cbItem.createChoice(value));
      cbItem.setChoices(choices);
      
    } else if (itemType === FormApp.ItemType.LIST) {
      const listItem = item.asListItem();
      const choices = values.map(value => listItem.createChoice(value));
      listItem.setChoices(choices);
    }
    
  } catch (error) {
    console.error('Error updating form options:', error);
  }
}

/**
 * Analytics and Reporting
 */

/**
 * Update submission analytics
 */
function updateSubmissionAnalytics() {
  try {
    const analytics = getAnalytics();
    const today = new Date().toISOString().split('T')[0];
    
    // Initialize today's data if needed
    if (!analytics.daily) analytics.daily = {};
    if (!analytics.daily[today]) {
      analytics.daily[today] = { submissions: 0, timestamp: new Date().toISOString() };
    }
    
    // Increment counters
    analytics.daily[today].submissions++;
    analytics.totalSubmissions = (analytics.totalSubmissions || 0) + 1;
    analytics.lastSubmission = new Date().toISOString();
    
    saveAnalytics(analytics);
    
  } catch (error) {
    console.error('Error updating analytics:', error);
  }
}

/**
 * Trigger Management
 */

/**
 * Create form submit trigger
 */
function createFormSubmitTrigger() {
  try {
    // Check if trigger already exists
    const triggers = ScriptApp.getProjectTriggers();
    const existingTrigger = triggers.find(trigger => 
      trigger.getHandlerFunction() === 'onFormSubmit' &&
      trigger.getEventType() === ScriptApp.EventType.ON_FORM_SUBMIT
    );
    
    if (!existingTrigger) {
      ScriptApp.newTrigger('onFormSubmit')
        .onFormSubmit()
        .create();
    }
    
  } catch (error) {
    console.error('Error creating form submit trigger:', error);
  }
}

/**
 * Create time-driven trigger for checking form limits
 */
function createTimeDrivenTrigger() {
  try {
    // Check if trigger already exists
    const triggers = ScriptApp.getProjectTriggers();
    const existingTrigger = triggers.find(trigger => 
      trigger.getHandlerFunction() === 'checkFormLimits' &&
      trigger.getEventType() === ScriptApp.EventType.CLOCK
    );
    
    if (!existingTrigger) {
      ScriptApp.newTrigger('checkFormLimits')
        .timeBased()
        .everyMinutes(5) // Check every 5 minutes
        .create();
    }
    
  } catch (error) {
    console.error('Error creating time-driven trigger:', error);
  }
}

/**
 * Create sheet change trigger for dynamic options
 */
function createSheetChangeTrigger() {
  try {
    const triggers = ScriptApp.getProjectTriggers();
    // onSheetChange reads e.range, which only an ON_EDIT trigger supplies, so the
    // dedup check must look for ON_EDIT too. Checking ON_CHANGE here never matched
    // and a duplicate trigger was created on every call.
    const existingTrigger = triggers.find(trigger =>
      trigger.getHandlerFunction() === 'onSheetChange' &&
      trigger.getEventType() === ScriptApp.EventType.ON_EDIT
    );

    if (!existingTrigger) {
      ScriptApp.newTrigger('onSheetChange')
        .forSpreadsheet(SpreadsheetApp.getActiveSpreadsheet())
        .onEdit()
        .create();
    }
    
  } catch (error) {
    console.error('Error creating sheet change trigger:', error);
  }
}

/**
 * Handle sheet changes for dynamic options
 * @param {Object} e - Edit event object
 */
function onSheetChange(e) {
  try {
    const range = e.range;
    const configs = getDynamicOptionConfigs();
    
    // Check if edit affects any dynamic option ranges
    for (const configId in configs) {
      const config = configs[configId];
      
      if (!config.isActive) continue;
      
      const optionsRange = range.getSheet().getRange(config.optionsRange);
      
      // Check if edit overlaps with options range
      if (rangesOverlap(range, optionsRange)) {
        const form = getLinkedForm();
        if (form) {
          const formItems = form.getItems();
          const targetItem = formItems.find(item => item.getTitle() === config.questionTitle);
          
          if (targetItem) {
            updateFormOptions(targetItem, config.optionsRange);
            config.lastUpdated = new Date().toISOString();
          }
        }
      }
    }
    
    saveDynamicOptionConfigs(configs);
    
  } catch (error) {
    console.error('Error handling sheet change:', error);
  }
}

/**
 * Utility Functions
 */

/**
 * Get linked Google Form
 * @return {Form|null} The linked form or null
 */
function getLinkedForm() {
  try {
    const sheet = SpreadsheetApp.getActiveSheet();
    const formUrl = sheet.getFormUrl();
    
    if (formUrl) {
      return FormApp.openByUrl(formUrl);
    }
    
    return null;
  } catch (error) {
    console.error('Error getting linked form:', error);
    return null;
  }
}

/**
 * Counts responses for a limiter config without relying on an active sheet.
 * Prefers the stored response sheet; falls back to the form itself.
 * @param {Spreadsheet} spreadsheet - The bound spreadsheet
 * @param {Object} config - Limiter configuration
 * @param {Form} form - The resolved form
 * @return {number} Number of responses
 */
function getResponseCountForConfig(spreadsheet, config, form) {
  if (config.responseSheetId !== undefined && config.responseSheetId !== null) {
    const wanted = Number(config.responseSheetId);
    const sheet = spreadsheet.getSheets().filter(s => s.getSheetId() === wanted)[0];
    if (sheet) {
      return Math.max(0, sheet.getLastRow() - 1); // Subtract header row
    }
  }
  return form.getResponses().length;
}

/**
 * Get current response count
 * @return {number} Number of responses
 */
function getCurrentResponseCount() {
  try {
    const sheet = SpreadsheetApp.getActiveSheet();
    return Math.max(0, sheet.getLastRow() - 1); // Subtract header row
  } catch (error) {
    console.error('Error getting response count:', error);
    return 0;
  }
}

/**
 * Get form information for UI
 * @return {Object} Form information
 */
function getFormInfo() {
  try {
    const form = getLinkedForm();
    if (!form) {
      return { hasForm: false };
    }
    
    return {
      hasForm: true,
      title: form.getTitle(),
      description: form.getDescription(),
      url: form.getPublishedUrl(),
      isAcceptingResponses: form.isAcceptingResponses(),
      responseCount: getCurrentResponseCount()
    };
  } catch (error) {
    console.error('Error getting form info:', error);
    return { hasForm: false };
  }
}

/**
 * Builds an ItemResponse for a form item from a sheet value.
 * Returns null for item types that cannot carry a prefilled answer.
 * Throws if the value is not acceptable for the item (e.g. not a listed choice).
 * @param {FormItem} item - Form item
 * @param {*} value - Value from the sheet
 * @return {ItemResponse|null}
 */
function buildItemResponse(item, value) {
  const text = (value instanceof Date)
    ? Utilities.formatDate(value, userTimeZone_(), 'yyyy-MM-dd')
    : String(value);

  switch (item.getType()) {
    case FormApp.ItemType.TEXT:
      return item.asTextItem().createResponse(text);
    case FormApp.ItemType.PARAGRAPH_TEXT:
      return item.asParagraphTextItem().createResponse(text);
    case FormApp.ItemType.MULTIPLE_CHOICE:
      return item.asMultipleChoiceItem().createResponse(text);
    case FormApp.ItemType.LIST:
      return item.asListItem().createResponse(text);
    case FormApp.ItemType.CHECKBOX:
      return item.asCheckboxItem().createResponse(
        text.split(',').map(part => part.trim()).filter(part => part !== '')
      );
    case FormApp.ItemType.SCALE:
      return item.asScaleItem().createResponse(Number(text));
    case FormApp.ItemType.DATE:
      return item.asDateItem().createResponse(new Date(value));
    case FormApp.ItemType.DATETIME:
      return item.asDateTimeItem().createResponse(new Date(value));
    case FormApp.ItemType.TIME: {
      const parts = text.split(':');
      return item.asTimeItem().createResponse(Number(parts[0]), Number(parts[1] || 0));
    }
    default:
      return null;
  }
}

/**
 * Produces a throwaway but valid answer for an item, used only to make the form
 * emit that item's entry ID in a prefilled URL.
 * @param {FormItem} item - Form item
 * @return {*} A value the item will accept, or null
 */
function getProbeValueForItem(item) {
  switch (item.getType()) {
    case FormApp.ItemType.TEXT:
    case FormApp.ItemType.PARAGRAPH_TEXT:
      return 'x';
    case FormApp.ItemType.MULTIPLE_CHOICE: {
      const choices = item.asMultipleChoiceItem().getChoices();
      return choices.length ? choices[0].getValue() : null;
    }
    case FormApp.ItemType.LIST: {
      const choices = item.asListItem().getChoices();
      return choices.length ? choices[0].getValue() : null;
    }
    case FormApp.ItemType.CHECKBOX: {
      const choices = item.asCheckboxItem().getChoices();
      return choices.length ? choices[0].getValue() : null;
    }
    case FormApp.ItemType.SCALE:
      return item.asScaleItem().getLowerBound();
    case FormApp.ItemType.DATE:
    case FormApp.ItemType.DATETIME:
      return new Date();
    case FormApp.ItemType.TIME:
      return '12:00';
    default:
      return null;
  }
}

/**
 * Get the real entry ID for a form item.
 *
 * Apps Script does not expose entry IDs directly, but it does expose
 * FormResponse.toPrefilledUrl(), whose query string is built from them. So we
 * create an unsubmitted response containing only this item and read the
 * entry.NNNNNN parameter back out of the URL.
 *
 * @param {FormItem} item - Form item
 * @return {string|null} Entry ID
 */
function getEntryId(item) {
  try {
    const probeValue = getProbeValueForItem(item);
    if (probeValue === null) return null;

    const itemResponse = buildItemResponse(item, probeValue);
    if (!itemResponse) return null;

    const url = item.getParentForm().createResponse()
      .withItemResponse(itemResponse)
      .toPrefilledUrl();

    const match = url.match(/entry\.(\d+)/);
    return match ? match[1] : null;
  } catch (error) {
    console.error('Error getting entry ID:', error);
    return null;
  }
}

/**
 * Check if two ranges overlap
 * @param {Range} range1 - First range
 * @param {Range} range2 - Second range
 * @return {boolean} Whether ranges overlap
 */
function rangesOverlap(range1, range2) {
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

/**
 * Send form closed notification
 * @param {Object} config - Limiter configuration
 * @param {number} responseCount - Final response count
 */
function sendFormClosedNotification(config, responseCount, form) {
  try {
    // The form is passed in: this runs from a clock trigger where getLinkedForm()
    // (which needs an active sheet) would return null.
    if (!form) return;

    const recipient = config.notifyEmail || Session.getActiveUser().getEmail();
    if (!recipient) {
      console.error(`Limiter "${config.name}" closed the form but no notification address is known.`);
      return;
    }

    const subject = `Form Closed: ${form.getTitle()}`;
    const body = `
      Your Google Form has been automatically closed by FormFlow.
      
      Form: ${form.getTitle()}
      Final Response Count: ${responseCount}
      Closed By: ${config.name}
      Closed At: ${new Date().toLocaleString()}
      
      Limiter Configuration:
      - Type: ${config.type}
      ${config.maxResponses ? `- Max Responses: ${config.maxResponses}` : ''}
      ${config.closeDateTime ? `- Close Date/Time: ${new Date(config.closeDateTime).toLocaleString()}` : ''}
    `;
    
    // Send to the address recorded when the limiter was set up
    MailApp.sendEmail({
      to: recipient,
      subject: subject,
      body: body
    });
    
  } catch (error) {
    console.error('Error sending notification:', error);
  }
}

/**
 * Data Storage Functions
 */

function getSettings() {
  const settingsJson = PropertiesService.getDocumentProperties().getProperty(CONFIG.PROPERTIES_KEYS.SETTINGS);
  return settingsJson ? JSON.parse(settingsJson) : {};
}

function saveSettings(settings) {
  PropertiesService.getDocumentProperties().setProperty(CONFIG.PROPERTIES_KEYS.SETTINGS, JSON.stringify(settings));
}

function getFormulaConfigs() {
  const configsJson = PropertiesService.getDocumentProperties().getProperty(CONFIG.PROPERTIES_KEYS.FORMULA_CONFIGS);
  return configsJson ? JSON.parse(configsJson) : {};
}

function saveFormulaConfigs(configs) {
  PropertiesService.getDocumentProperties().setProperty(CONFIG.PROPERTIES_KEYS.FORMULA_CONFIGS, JSON.stringify(configs));
}

function getLimiterConfigs() {
  const configsJson = PropertiesService.getDocumentProperties().getProperty(CONFIG.PROPERTIES_KEYS.LIMITER_CONFIGS);
  return configsJson ? JSON.parse(configsJson) : {};
}

function saveLimiterConfigs(configs) {
  PropertiesService.getDocumentProperties().setProperty(CONFIG.PROPERTIES_KEYS.LIMITER_CONFIGS, JSON.stringify(configs));
}

function getPrefillConfigs() {
  const configsJson = PropertiesService.getDocumentProperties().getProperty(CONFIG.PROPERTIES_KEYS.PREFILL_CONFIGS);
  return configsJson ? JSON.parse(configsJson) : {};
}

function savePrefillConfigs(configs) {
  PropertiesService.getDocumentProperties().setProperty(CONFIG.PROPERTIES_KEYS.PREFILL_CONFIGS, JSON.stringify(configs));
}

function getDynamicOptionConfigs() {
  const configsJson = PropertiesService.getDocumentProperties().getProperty(CONFIG.PROPERTIES_KEYS.DYNAMIC_OPTIONS);
  return configsJson ? JSON.parse(configsJson) : {};
}

function saveDynamicOptionConfigs(configs) {
  PropertiesService.getDocumentProperties().setProperty(CONFIG.PROPERTIES_KEYS.DYNAMIC_OPTIONS, JSON.stringify(configs));
}

function getAnalytics() {
  const analyticsJson = PropertiesService.getDocumentProperties().getProperty(CONFIG.PROPERTIES_KEYS.ANALYTICS);
  return analyticsJson ? JSON.parse(analyticsJson) : { totalSubmissions: 0, daily: {} };
}

function saveAnalytics(analytics) {
  PropertiesService.getDocumentProperties().setProperty(CONFIG.PROPERTIES_KEYS.ANALYTICS, JSON.stringify(analytics));
}

/**
 * Template and Testing Functions
 */

/**
 * Test formula copy functionality
 * @return {Object} Test result
 */
function testFormulaCopy() {
  try {
    const sheet = SpreadsheetApp.getActiveSheet();
    const lastRow = sheet.getLastRow();
    
    copyDownFormulas(sheet, lastRow + 1);
    
    return { success: true, message: 'Formula copy test completed' };
  } catch (error) {
    return { success: false, error: error.toString() };
  }
}

/**
 * Get form status for limiter
 * @return {Object} Form status information
 */
function checkFormStatus() {
  try {
    const form = getLinkedForm();
    if (!form) {
      return { success: false, error: 'No linked form found' };
    }
    
    const configs = getLimiterConfigs();
    const responseCount = getCurrentResponseCount();
    
    return {
      success: true,
      formTitle: form.getTitle(),
      isAcceptingResponses: form.isAcceptingResponses(),
      responseCount: responseCount,
      limiters: Object.values(configs)
    };
  } catch (error) {
    return { success: false, error: error.toString() };
  }
}

/**
 * Include HTML files
 * @param {string} filename - HTML filename
 * @return {string} HTML content
 */
function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/**
 * Get comprehensive data for UI
 * @return {Object} All configuration data
 */
function getFormFlowData() {
  return {
    formInfo: getFormInfo(),
    settings: getSettings(),
    analytics: getAnalytics(),
    formulaConfigs: getFormulaConfigs(),
    limiterConfigs: getLimiterConfigs(),
    prefillConfigs: getPrefillConfigs(),
    dynamicOptionConfigs: getDynamicOptionConfigs()
  };
}

/**
 * Menu wrapper for testFormulaCopy.
 *
 * testFormulaCopy is a sidebar API function: it hands a result object back to
 * google.script.run. Wired straight to a menu item that object went nowhere,
 * so clicking "Test Formulas" did nothing the user could see, including
 * when it failed. This reports the outcome either way.
 */
function testFormulaCopyFromMenu() {
  var ui = SpreadsheetApp.getUi();
  var result;

  try {
    result = testFormulaCopy();
  } catch (error) {
    ui.alert('Test Formulas', 'That did not finish: ' + (error && error.message ? error.message : error), ui.ButtonSet.OK);
    return;
  }

  // A declined confirmation is the user's own answer, not something to report back at them.
  if (result && result.cancelled) return;

  if (result && result.success === false) {
    ui.alert('Test Formulas', String(result.error || result.message || 'That did not complete.'), ui.ButtonSet.OK);
    return;
  }

  var note = result && (result.message || result.summary);
  ui.alert('Test Formulas', String(note || 'Done.'), ui.ButtonSet.OK);
}

/**
 * Menu wrapper for checkFormStatus.
 *
 * checkFormStatus is a sidebar API function: it hands a result object back to
 * google.script.run. Wired straight to a menu item that object went nowhere,
 * so clicking "Check Status" did nothing the user could see, including
 * when it failed. This reports the outcome either way.
 */
function checkFormStatusFromMenu() {
  var ui = SpreadsheetApp.getUi();
  var result;

  try {
    result = checkFormStatus();
  } catch (error) {
    ui.alert('Check Status', 'That did not finish: ' + (error && error.message ? error.message : error), ui.ButtonSet.OK);
    return;
  }

  // A declined confirmation is the user's own answer, not something to report back at them.
  if (result && result.cancelled) return;

  if (result && result.success === false) {
    ui.alert('Check Status', String(result.error || result.message || 'That did not complete.'), ui.ButtonSet.OK);
    return;
  }

  var note = result && (result.message || result.summary);
  ui.alert('Check Status', String(note || 'Done.'), ui.ButtonSet.OK);
}


/**
 * The timezone the user is actually looking at.
 *
 * Session.getScriptTimeZone() returns whatever the manifest pins, which is one
 * fixed zone for everyone. Rendering a date with it shows the wrong time to
 * every user outside that zone, and near midnight the wrong DAY — a wrong
 * invoice date, a wrong due date. The spreadsheet's own timezone is the one the
 * user set and the one the sheet displays, so dates are rendered in that.
 *
 * The script zone is used only where there is no active spreadsheet at all (an
 * installable trigger, an API execution), because nothing better exists there.
 */
function userTimeZone_() {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    if (ss) return ss.getSpreadsheetTimeZone();
  } catch (error) {
    // no active spreadsheet; fall back below
  }
  return Session.getScriptTimeZone();
}


/**
 * Runs once, the moment the add-on is installed.
 *
 * Without this the menu only appears the next time the file is opened, so a
 * new user installs the add-on, looks at an unchanged spreadsheet, and
 * reasonably concludes it is broken. onOpen builds the same menu, so this
 * simply runs it now.
 */
function onInstall(e) {
  onOpen(e);
}
