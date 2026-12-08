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
      .addItem('Test Formulas', 'testFormulaCopy'))
    .addSubMenu(ui.createMenu('Form Limiter')
      .addItem('Setup Limits', 'setupFormLimits')
      .addItem('Check Status', 'checkFormStatus'))
    .addSubMenu(ui.createMenu('Prefill Generator')
      .addItem('Generate Links', 'generatePrefillLinks')
      .addItem('Bulk Generate', 'bulkGenerateLinks'))
    .addSeparator()
    .addItem('Analytics Dashboard', 'showAnalytics')
    .addItem('Settings', 'showSettings')
    .addItem('Help & Templates', 'showHelp')
    .addToUi();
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
    
    const configs = getLimiterConfigs();
    const configId = Utilities.getUuid();
    
    configs[configId] = {
      id: configId,
      name: config.name || 'Form Limiter',
      type: config.type, // 'count', 'datetime', 'both'
      maxResponses: config.maxResponses,
      closeDateTime: config.closeDateTime,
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
    const form = getLinkedForm();
    
    if (!form) return;
    
    const currentResponseCount = getCurrentResponseCount();
    const now = new Date();
    
    for (const configId in configs) {
      const config = configs[configId];
      
      if (!config.isActive || config.formClosed) continue;
      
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
        sendFormClosedNotification(config, currentResponseCount);
        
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
      return { success: false, error: 'No linked form found' };
    }
    
    const sheet = SpreadsheetApp.getActiveSheet();
    const range = sheet.getRange(config.dataRange);
    const values = range.getValues();
    const headers = values[0];
    
    const links = [];
    
    // Get form questions for mapping
    const formItems = form.getItems();
    const questionMap = {};
    
    formItems.forEach(item => {
      const title = item.getTitle();
      questionMap[title] = item;
    });
    
    // Generate links for each row (skip header)
    for (let i = 1; i < values.length; i++) {
      const row = values[i];
      const prefillUrl = form.getPublishedUrl();
      const urlParams = [];
      
      // Build prefill parameters
      for (let j = 0; j < headers.length; j++) {
        const questionTitle = headers[j];
        const value = row[j];
        
        if (questionMap[questionTitle] && value) {
          const item = questionMap[questionTitle];
          const entryId = getEntryId(item);
          
          if (entryId) {
            urlParams.push(`entry.${entryId}=${encodeURIComponent(value)}`);
          }
        }
      }
      
      const fullUrl = prefillUrl + (urlParams.length > 0 ? '?' + urlParams.join('&') : '');
      
      links.push({
        rowIndex: i + 1,
        data: row,
        url: fullUrl,
        shortUrl: '' // Could integrate with URL shortener
      });
    }
    
    return { success: true, links: links };
    
  } catch (error) {
    console.error('Error generating prefill links:', error);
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
    const existingTrigger = triggers.find(trigger => 
      trigger.getHandlerFunction() === 'onSheetChange' &&
      trigger.getEventType() === ScriptApp.EventType.ON_CHANGE
    );
    
    if (!existingTrigger) {
      ScriptApp.newTrigger('onSheetChange')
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
      
      const optionsRange = SpreadsheetApp.getActiveSheet().getRange(config.optionsRange);
      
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
 * Get entry ID for form item (for prefill URLs)
 * @param {FormItem} item - Form item
 * @return {string|null} Entry ID
 */
function getEntryId(item) {
  try {
    // This is a workaround since Google Apps Script doesn't directly expose entry IDs
    // We'll need to use the form's viewform URL and inspect parameters
    const form = item.getParentForm();
    const formUrl = form.getPublishedUrl();
    
    // For now, return a placeholder - in real implementation,
    // you'd need to inspect the form HTML or use other methods
    return 'placeholder_entry_id';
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
function sendFormClosedNotification(config, responseCount) {
  try {
    const form = getLinkedForm();
    if (!form) return;
    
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
    
    // Send to form owner (current user)
    MailApp.sendEmail({
      to: Session.getActiveUser().getEmail(),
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