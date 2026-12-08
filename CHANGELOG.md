# Changelog

## 1.1.0 - 2026-12-08

Compared with the original 1.0.0 release.

### Fixed

- Six menu items called functions that did not exist (Setup Copy Down, Setup Limits, Bulk Generate, Analytics Dashboard, Settings, Help & Templates in the original; the analytics, settings and help dialogs now exist).
- Triggers were built without `forSpreadsheet()`, which fails in Apps Script, so copy down, response limits and dynamic options never ran automatically.
- The limit check used a 5-minute trigger, which add-ons are not allowed to create, and trigger lookups used `getProjectTriggers()`, which mixes up triggers from different spreadsheets.
- Prefilled links used a placeholder instead of real entry IDs; they are now built with `FormResponse.toPrefilledUrl()`.
- Copied formulas always referred to row 2; they are now copied in R1C1 form from the row you enter, so references follow each new row. The submitted row is used as the target, and typed values are never overwritten.
- Test Formulas wrote formulas into an empty row below the data.
- Closing times were read in UTC instead of the spreadsheet's time zone; email dates were formatted on the server.
- Limits of type "both" were accepted without a count or date and never closed the form.
- The linked form, response count and dynamic-option ranges came from whichever sheet happened to be active, which is wrong in triggers.
- Notifications could go to an empty address in triggers.
- Dynamic options accepted blanks and duplicates and reacted to edits on any sheet.
- Daily submission counts used UTC dates and grew without limit in one document property.
- Simultaneous submissions could overwrite each other's saved state (now protected with `LockService`).
- Menu items that only returned data (Test Formulas, Check Status, Generate Links) now show their result.
- Sidebar: unescaped form URL, an `escapeHtml` that did not escape quotes, and invalid CSS.
- The sidebar's "Dynamic Options" and rule lists, the 10 px chart labels, and the sidebar width request (ignored by Google) are fixed or removed; `getFormQuestions` returns a message instead of throwing when no form is linked.

### Added

- Prefill Generator and Dynamic Options panels in the sidebar (the Dynamic Options card did nothing before).
- Analytics Summary dialog built from the response sheet's timestamps (today, 7 and 30 days, 14-day and weekday charts, first, latest and busiest days) and the state of your limits and rules.
- Settings dialog: notification on/off, notification address, early warning at a share of a count limit, response sheet choice when several forms are linked, list of installed automations, and Remove all.
- Help dialog with usage instructions, copy-down formula templates and limit examples.
- Lists of saved rules with Delete, Fill rows (backfill existing responses) and Regenerate actions; Reopen form; optional message shown when a form is closed; Recent Activity log.
- Prefill for a data range, an output column or the selected rows only, support for paragraph, dropdown, checkbox, scale, date, date-time and time questions, and a report of values that do not fit a question.
- Copy-down rules and option ranges keep working after the sheet is renamed.
- Unit tests (`test/formflow.test.mjs`), README, TESTING.md and Marketplace listing data.

### Changed

- Menu: Formula Tools > Setup Copy Down / Test Formulas, Form Limiter > Setup Limits / Check Status, Generate Prefill Links (opens the Prefill Link Generator in the sidebar), Analytics Summary, Settings, Help. Test Formulas and Check Status show their result in an alert.
- Copy down fills only empty cells; formulas already in a row are kept.
- Triggers are created only when a feature needs them and removed when no rule uses them.
- Messages are shown inside the sidebar instead of browser alerts; sidebar and dialogs share one stylesheet.
- Internal helpers are private (`_` suffix) so the page can call only the functions it needs.

### Removed

- The placeholder entry-ID code and the unused `shortUrl` field.
- Unused template variables passed to the sidebar.

## 1.0.0

- Original release.
