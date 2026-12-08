# FormFlow test report

Version 1.1.0, tested on 2026-12-08.

This version starts from the owner's August 2026 remediation of FormFlow (menu entries wired to the sidebar, real prefilled links through `toPrefilledUrl()`, a Prefill panel with a data range and an output column, stored form and response-sheet IDs for the limiter, a corrected edit-trigger check, escaping in the sidebar) and adds the fixes and features of an independent January review. The owner's server code was a small subset of the January implementation, so the final `Code.gs` is the January implementation carrying the owner's menu, names and prefill model; the owner's files are not kept side by side. "Bugs" below says which problems of the original the owner's version had already fixed and which were still present.

## How it was tested

| Layer | Command | What it covers |
|---|---|---|
| Static checks | `npm run check` (also run by `npm test`) | Syntax, sidebar/dialog to server wiring (`google.script.run` targets, inline handlers, HTML includes), menu and trigger handlers, Apps Script API usage typechecked against `@types/google-apps-script`, editor add-on structure, manifest scopes versus code, XSS heuristics. Result: 0 errors, 0 warnings (the owner's version had `API_NOT_FOUND Code.gs:660 Property 'onFormSubmit' does not exist on type 'TriggerBuilder'`). |
| Runtime smoke tests | `npm test` (`test/smoke.test.mjs`) | The code loads in the Apps Script mock, `onOpen` works in `AuthMode.NONE` and `FULL`, `onInstall` adds the menu, and every menu item runs on a sample spreadsheet, alone and one after another. |
| Unit tests | `npm test` (`test/formflow.test.mjs`, 19 tests) | Core behaviour through the mock runtime (list below). |
| Browser click-through | `npm run test:ui` (`test-ui/ui.test.mjs`, 5 tests) | Renders the sidebar, Analytics, Settings and Help in headless Chromium with `google.script.run` wired to the real server code, fills fields and clicks every visible button. |
| Browser flows | `npm run test:ui` (`test-ui/formflow-flows.test.mjs`, 1 test) | The sidebar with a linked (fake) form at 300 px: form status, a response limit, the prefill generator with a data range, an output column and selected rows only, injected HTML staying inert, no horizontal scrolling. |
| The owner's checkers | `tools/*.js` of the owner's repository on the final `src/` | See "The owner's checkers". |

Final results:

```
npm test         # tests 36  # pass 36  # fail 0
npm run test:ui  # tests 6   # pass 6   # fail 0
npm run check    # FormFlow: 0 error(s), 0 warning(s)
```

### Unit tests (`test/formflow.test.mjs`)

The mock cannot link a form to a sheet, so the tests attach a small fake Google Form (title, items with choice validation, responses, accepting state, `createResponse().toPrefilledUrl()`).

1. The menu builds in `AuthMode.NONE` without touching properties, and every item has a server function.
2. Without a linked form every action (copy down, limits, status, prefill, questions, sidebar, dashboard) explains how to link one.
3. Copy-down setup saves the rule and creates exactly one form-submit trigger built with `forSpreadsheet()`.
4. Copy-down setup rejects multi-row ranges, row 1, cells without formulas, invalid A1 notation and other sheets.
5. A new response gets the formulas, typed values are kept, a renamed response sheet still works, and submissions are counted.
6. Test Formulas fills the latest response row and Fill rows backfills older rows only where cells are empty.
7. Test Formulas on a header-only response sheet explains there is nothing to test.
8. A response-count limit closes the form, sets the closed message and emails the owner once.
9. Limit input is validated (type, whole numbers, limit already reached, invalid and past dates).
10. A closing time is read in the spreadsheet's time zone, scheduled with one clock trigger, closes the form when due and the finished trigger is removed.
11. An early-warning email is sent once when a count limit is nearly full.
12. Prefill writes one prefilled link per row (blank rows skipped), reports ignored columns and values that do not fit, and reuses the link column.
13. Prefill with a data range and an output column (header beside the title row, nothing outside the block, validation of range and column) and the run remembered for Regenerate.
14. Prefill for selected rows only; empty, unmatched and missing sheets give friendly errors.
15. Dynamic options fill a question from a range (trimmed, de-duplicated), create an edit trigger and follow edits inside the range only.
16. Dynamic options reject empty ranges, non-choice questions and invalid ranges.
17. Analytics count responses per day and weekday in the spreadsheet's time zone; a header-only sheet gives zeros.
18. Settings are validated and saved; deleting the last rule removes its trigger.
19. The sidebar receives plain, serializable data (labels, lists, activity), and Remove all clears rules and triggers.

## The owner's version: what it had already fixed

Of the 26 bugs in our January review of the original code, the owner's version had already fixed **10**:

| # (ours) | Bug | Owner's fix |
|---|---|---|
| 1, 2 | *Setup Copy Down* and *Setup Limits* called functions that did not exist | `setupCopyDown()` and `setupFormLimits()` open the sidebar. Kept; ours opens the sidebar on the right panel. |
| 3 | *Bulk Generate* called a missing function | Replaced by one menu item, `Generate Prefill Links` (`showPrefillGenerator`). Kept as the owner named it. |
| 4 | *Analytics Dashboard*, *Settings* and *Help & Templates* called missing functions | `showAnalytics()` and `showHelp()` as alerts, Settings removed. Kept the names and captions (*Analytics Summary*, *Help*); the alerts became real dialogs and Settings returned because FormFlow now has real settings. |
| 5 | Menu items returned data nobody saw | `testFormulaCopyFromMenu` and `checkFormStatusFromMenu`. Kept. |
| 7 | The edit trigger lacked `forSpreadsheet()` and its duplicate check looked for `ON_CHANGE` | `forSpreadsheet(...).onEdit()` checked against `ON_EDIT`. Kept. |
| 10 | `getEntryId()` returned `'placeholder_entry_id'` | Real links from `FormResponse.toPrefilledUrl()`. Kept; the unused `getEntryId` and probe helpers are gone (nothing called them). |
| 17 | Notifications went to `Session.getActiveUser()` in triggers | The address is stored at setup. Kept as the notification setting (Settings can override). |
| 22 | Unescaped `href` and quotes | `safeUrl` and a full `escapeHtml`. Kept. |
| 26 | No manifest or `onInstall` | Both present. Kept; the manifest time zone `Africa/Lagos` became `Etc/UTC`. |

## Bugs still present in the owner's version (fixed here)

File:line are the owner's files as received; "confirmed" means reproduced against the owner's code in the mock.

| # (ours) | Owner's file:line | Symptom | Fix |
|---|---|---|---|
| 6 | `Code.gs:659-661` | `ScriptApp.newTrigger('onFormSubmit').onFormSubmit()` is not an Apps Script API (the static checker's error): the call threw, the error was logged and ignored, so copy down and response limits never ran (confirmed: the rule was saved and no trigger existed). | `forSpreadsheet(SpreadsheetApp.getActive()).onFormSubmit()`. |
| 8 | `Code.gs:684` | `everyMinutes(5)`: add-ons may not create time-driven triggers more often than hourly (confirmed: no trigger was created). | One exact-time trigger at the next closing time, rescheduled after each run (hourly fallback), plus a check when the sidebar opens. |
| 9 | `Code.gs:652, 675, 698` | `getProjectTriggers()` returns the user's triggers from every spreadsheet that uses the add-on, so one file's trigger stopped another file from getting its own. | `getUserTriggers(spreadsheet)`. |
| 11 | `Code.gs:215-221` | Copy down always read row 2 and copied A1 formulas verbatim with `getFormulas()`/`setFormulas()`, so every new row's formulas pointed at row 2. | Formulas copied in R1C1 form from the row you entered. |
| 12 | `Code.gs:93, 220-221` | The target row was `getLastRow()` instead of the submitted row, and formulas overwrote what was in the target cells. | The submitted row; only empty cells are written. |
| 13 | `Code.gs:1084-1087` | Test Formulas wrote into `lastRow + 1`, leaving a phantom row (confirmed: 3 rows became 4). | Applies the rules to the latest response row. |
| 14 | `Code.gs:341, 996, 1001, 84` | `new Date(config.closeDateTime)` on `'2026-06-15T17:00'` read the closing time in the script's time zone (confirmed: stored as 17:00 UTC); emails and the analytics alert used `toLocaleString()` on the server. | `Utilities.parseDate` in the spreadsheet's time zone; `Utilities.formatDate` for every date shown. |
| 15 | `Code.gs:251-257` | Validation let type `both` through without a count or a date (confirmed). | Each limit type is validated; past dates and limits already reached are refused. |
| 16 | `Code.gs:766-770, 805-810`, `getFormInfo`, `checkFormStatus` | The linked form, the response count and the prefill sheet came from the *active* sheet, which is arbitrary (a count of the wrong sheet's rows). | The form is resolved from the response sheets (choosable in Settings); counts come from `form.getResponses()`. |
| 18 | `Code.gs:582-610` | Dynamic options resolved ranges on the active sheet, ignored which sheet was edited and sent blanks, numbers and duplicates to `createChoice()`; errors were swallowed. | Ranges stored with their sheet, only edits inside the range sync, values trimmed and de-duplicated, empty ranges reported. |
| 19 | `Code.gs:619-640` | Daily analytics were keyed by UTC date and grew forever in one document property (9 KB limit). | Read from the response sheet's timestamps in the spreadsheet's time zone; the log is pruned. |
| 20 | `Code.gs` (all config writes) | No lock around read-modify-write of saved configurations. | `LockService.getDocumentLock()`. |
| 21 | `Code.gs:113-123` | `showSidebar()` opened the form three times for template variables the HTML never used; `setWidth(400)` has no effect on sidebars. | Removed. |
| 23 | `Sidebar.html:837-852` | The *Dynamic Options* card did nothing (`// Show dynamic options modal`) although `setupDynamicOptions` existed; the Prefill panel could only be used with a typed range. | Dynamic Options panel built; Prefill panel kept and extended. |
| 24 | `Sidebar.html:798-835, 1076-1079` | No way to see or delete saved rules; a limit that had closed the form still counted as "Active"; *Recent Activity* was a static empty state; `alert()` for every message. | Rule lists with delete / fill / regenerate, badges count only active rules, an activity log, messages inside the sidebar. |
| 25 | `Sidebar.html:72, 174` | `justify-content: between` is invalid CSS (confirmed present). | `space-between`. |

## New bugs found in the owner's version

| # | Owner's file:line | Symptom | Fix |
|---|---|---|---|
| N1 | `Sidebar.html:1076-1079` | `showNotification` was `alert()` for every result, and Check Status showed its result in `alert()`; browser dialogs can be blocked in sidebars. | Notices inside the sidebar. |
| N2 | `Code.gs:476-520` (`generateAndWritePrefillLinks`) | Links were written to `dataRange.getRow()` with a header `Prefill Link` in whatever column was typed, overwriting existing cells without saying so, and always on the *active* sheet. | The sheet is chosen in the sidebar; the data range, the output column and what was written are reported; the run is stored for Regenerate. |
| N3 | `Code.gs:848-856` | A `Date` cell was turned into `yyyy-MM-dd` text before the question type was looked at, so a time question received text that cannot be split into hours and minutes (read from the code). | Dates and times are converted in the spreadsheet's time zone per question type. |
| N4 | `Styles` (`.bar-value`, `.bar-label` in the Analytics dialog) | Chart labels were 10 px, which the owner's UX checker flags. | 11 px. |
| N5 | (January code) `getFormQuestions()` | Threw when no form was linked, which the owner's `run` checker reports as an error. | Returns `{ success: false, error }` like the other server functions. |

## Features ported or kept

- From the owner: the menu structure and captions (Formula Tools, Form Limiter, Generate Prefill Links, Analytics Summary, Help), `showPrefillGenerator`, the menu wrappers that report their result, prefill by explicit data range and output column (now also stored for Regenerate), the stored form ID and response sheet for limits, the same document property keys.
- From January: everything in the bug list above plus Settings, Help with templates, Analytics dashboard, rule lists, the activity log, early-warning emails, Reopen form, selected-rows prefill, Dynamic Options panel.

Menu entries of the January version that were dropped in favour of the owner's: *Prefill Generator > Generate Links for Selected Rows* and *Bulk Generate for All Rows* (the sidebar panel now offers *Selected Rows Only* and *Generate Links*).

## Known limitations

- **Response limits are not instantaneous.** Count limits are enforced right after each submission; responses sent at the same moment as the last allowed one can still be accepted, so a limit can be exceeded by one or two. Closing times rely on a time-driven trigger, which Apps Script may run a few minutes late; *Check Status* and opening the sidebar also close forms whose limit is due.
- If Google does not allow an add-on to create an exact-time trigger, FormFlow falls back to an hourly check, so a form may close up to an hour after its closing time.
- Dynamic options react to edits made by people. Changes made by formulas, imports or other scripts do not fire edit triggers; use *Update All Now*. Replacing choices removes "go to section" settings on those choices.
- Prefilled links use the question titles in the title row. Titles must match the form exactly (case and surrounding spaces are ignored). Grid, duration and file-upload questions cannot be prefilled. Choice values must match the form's options unless "Other" is enabled.
- Very large prefill runs stop safely before the Apps Script time limit and say where to continue.
- You need edit access to the linked form. FormFlow works with forms whose responses go to this spreadsheet only.
- Copy down only fills empty cells, so changing the formula in row 2 later does not rewrite older rows.
- Triggers belong to the user who set up a feature. If several people edit the spreadsheet, the automations run as the person who created them.
- The sidebar and dialogs load Inter from Google Fonts and Font Awesome from cdnjs (the owner's choice); without access to them the icons are missing but everything works.

## The owner's checkers

Run on the final `src/` (copied to a scratch layout); `wiring`, `smoke`, `ux`, `xss`, `honesty`, `callgraph`, `scopes`, `apisig` take the layout root, the others the root and `FormFlow`.

| Checker | Result |
|---|---|
| wiring, smoke, xss, honesty, callgraph, scopes, apisig | no findings (smoke notes that `Help.html` and `Styles.html` make no bridge call, as designed) |
| ux | no findings after the 10 px chart labels were raised to 11 px |
| run | 18 functions executed, 0 errors |
| silent | every menu item gives feedback or does work |
| dead | none: every function is reachable |
| tz, formula, injection, stub, addon | no findings |
| idtest, crud, undo, finance, logic, locale, blast, preview | nothing exercised |

Where our checker and theirs disagree: the owner's `gasmock.js` (scratch copy) lacks `Spreadsheet.getFormUrl()`, `ScriptApp.getUserTriggers()` and `TriggerBuilder.onFormSubmit()`, all of which exist in Apps Script (`@types/google-apps-script` has them), and hard-codes the spreadsheet time zone `Africa/Lagos`. With them missing, `run` and `silent` reported "is not a function" for the sidebar getters, and the owner's own `.onFormSubmit()` on a plain `TriggerBuilder` could pass because their mock's builder accepts every method. The three methods were added to the scratch copy of their mock; the add-on is unchanged. `getFormQuestions` was changed to return a message because their `run` checker (reasonably) treats a thrown "not linked" error as a defect.

## Mock differences worked around in the tests

- The mock cannot link a form: `Sheet.getFormUrl()` returns `''`, `Spreadsheet.getFormUrl()` returns `null`, and `FormApp.openByUrl()` returns a form without items or responses. The tests attach a fake form.
- `Range.getFormulasR1C1()`/`setFormulasR1C1()` keep A1 notation, so relative references are not shifted in the mock (real Apps Script shifts them). Tests check where formulas are written, not the shifted references.
- `Utilities.parseDate` in the mock does not accept quoted literals such as `'T'` in the pattern; the code normalizes `2030-06-15T17:00` to `2030-06-15 17:00` first, which works in both.
- `ScriptApp.getUserTriggers(spreadsheet)` returns all triggers in the mock (real Apps Script returns only this add-on's triggers in that spreadsheet).
- The Font Awesome stylesheet cannot load in the offline browser tests, so icons are empty boxes there.

## Manual checklist (real Google Sheets)

1. Create a form with Name (short answer), Attending (multiple choice Yes/No) and Session (dropdown) questions and link it to a new spreadsheet (Responses > Link to Sheets). Install FormFlow (test deployment).
2. Open **Extensions > FormFlow > Open FormFlow**: the sidebar shows the form title, *Accepting responses* and the response count.
3. Type `=ROW()-1` into H2 and `=H2*2` into I2 of the response sheet, select H2:I2, choose **Formula Tools > Setup Copy Down**, save. Submit a response: the new row gets `=ROW()-1` and `=H3*2` (references adjusted). This also proves the form-submit trigger was created (check **Extensions > Apps Script > Triggers**: one `onFormSubmit` trigger for this spreadsheet).
4. **Form Limiter > Setup Limits**: response count = current responses + 1, message "Full". Submit one response: the form closes, shows "Full", and you receive an email. **Reopen form** in the sidebar reopens it.
5. Add a date & time limit two minutes ahead: the form closes within a few minutes (check *Recent Activity*) and the trigger list shows a single FormFlow clock trigger, not one every 5 minutes.
6. Make a *Recipients* sheet (Name, Attending, Notes) with two rows, choose **Generate Prefill Links**, pick the sheet and click **Generate Links**: open a link and check the answers are prefilled; a value such as "Maybe" is reported. Repeat with a data range that starts below row 1 (for example `A3:C6`) and output column `F`, then with some rows selected and **Selected Rows Only**.
7. Put options in `Options!A2:A`, link them to Session in **Dynamic Options**, then add a value in the sheet: the form's dropdown updates.
8. Open **Analytics Summary**, **Settings** (change the email, set the warning level) and **Help**.
9. In Settings, **Remove all FormFlow rules**: the automations list becomes empty and the triggers are gone.
