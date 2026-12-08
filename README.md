# FormFlow

**Copy down formulas, close forms automatically, generate prefilled links and keep form choices in sync, all from the Google Sheet your form responds to.**

FormFlow is a Google Sheets editor add-on for people who collect data with Google Forms: teachers, event organizers and anyone who works with a form's response sheet.

- Repository: https://github.com/Primus-Izzy/FormFlow
- Website: https://primus-izzy.github.io/FormFlow/
- Author: [Isreal Oyarinde](https://github.com/Primus-Izzy)

## Features

- **Copy Down Formulas.** Formulas you type next to the answers in row 2 of the response sheet are copied into every new response row, with relative references adjusted to that row. Typed values and existing formulas are never overwritten. *Test Formulas* applies the rules to the latest response, and *Fill rows* adds them to older rows that lack them.
- **Form Limiter.** Close the linked form after a number of responses, at a date and time (in the spreadsheet's time zone), or whichever comes first. Optionally set the message people see once it is closed, get an email when FormFlow closes the form, and get an early warning (for example at 90% of the limit). *Check Status* shows the form's state, and *Reopen form* accepts responses again.
- **Prefill Generator.** Turn a block of cells whose first row holds question titles into personal prefilled links, one per row, written to a *Prefilled Link* column or to the column you choose. Use a whole sheet, a data range such as `A5:D30`, or only the selected rows. Works for short answer, paragraph, multiple choice, dropdown, checkboxes, linear scale, date, date & time and time questions, and reports values that do not fit a question.
- **Dynamic Options.** Fill a multiple-choice, checkbox or dropdown question with the values of a sheet range (blanks and duplicates skipped). The question updates whenever you edit the range, and *Update All Now* refreshes every linked question.
- **Analytics Summary.** Responses today, in the last 7 and 30 days, a 14-day chart, a weekday chart and the first, latest and busiest days, read from the response sheet's Timestamp column, plus the state of your limits and rules.
- **Settings** for notifications and, when several forms send responses to the spreadsheet, the response sheet FormFlow works with. It also lists the automations installed in the spreadsheet and can remove them all.
- **Help.** Usage instructions plus ready-made copy-down formulas and limit examples.
- A sidebar with the form's status, feature status, lists of your rules (with delete, fill and regenerate actions) and a log of recent activity.

## Install

**Google Workspace Marketplace:** coming soon.

### Try it from source

**a) Without tools**

1. Create a Google Sheet (or open the one your form sends responses to).
2. Choose **Extensions > Apps Script**.
3. In the Apps Script editor open **Project Settings** (gear icon) and tick **Show "appsscript.json" manifest file in editor**.
4. For each file in [`src/`](src/), create a file with the same name and paste its contents: `Code.gs` (script file), `Sidebar.html`, `Styles.html`, `Analytics.html`, `Settings.html`, `Help.html` (HTML files; enter the name without `.html`), and replace the contents of `appsscript.json`.
5. Save the project, close the tab and reload the spreadsheet. The menu appears under **Extensions** (in a copied project it is listed under the project's name).

**b) With [clasp](https://github.com/google/clasp)**

```bash
npm install
npm run deploy -- login    # sign in to Google once
npm run deploy -- setup    # create the Apps Script project
npm run deploy -- push     # upload src/
```

Then, in the Apps Script editor (`npm run deploy -- open`), choose **Deploy > Test deployments**, select **Editor Add-on**, pick a test spreadsheet and click **Install**. Turn on the Apps Script API first at https://script.google.com/home/usersettings.

## Usage

1. Link your form to the spreadsheet: in Google Forms open the **Responses** tab, click **Link to Sheets** and choose the spreadsheet. Responses arrive in a sheet such as *Form Responses 1*.
2. Choose **Extensions > FormFlow > Open FormFlow**. The sidebar shows the linked form, whether it is accepting responses and how many responses it has.

**Copy down formulas**

1. In the response sheet, type your formulas into row 2 in empty columns to the right of the answers, for example `=ROW()-1` in H2.
2. Select those cells and choose **Extensions > FormFlow > Formula Tools > Setup Copy Down** (the range is filled in for you), give the rule a name and click **Save Rule**.
3. New responses now get the formulas. **Formula Tools > Test Formulas** applies the rules to the latest response row; **Fill rows** in the rule list fills older rows.

**Limit responses**

1. Choose **Extensions > FormFlow > Form Limiter > Setup Limits**.
2. Pick *Response Count*, *Date & Time* or *Both*, enter the limit and, optionally, the message shown when the form is closed. Click **Save Limit**.
3. **Form Limiter > Check Status** shows the form's state and response count, and closes the form at once if a limit is already reached. Use **Reopen form** in the sidebar to accept responses again.

**Prefilled links**

1. Make a sheet with the question titles in a row (exactly as in the form) and one person per row below it.
2. Choose **Extensions > FormFlow > Generate Prefill Links**, pick the sheet and click **Generate Links**. To use only part of the sheet, type a *Data Range* that includes the title row (for example `A5:D30`) and, if you like, the column to *Write Links To* (for example `F`); to do only some rows, select them in the sheet and click **Selected Rows Only**. Without a range the whole sheet is used with the titles in row 1 and the links go to a *Prefilled Link* column.
3. For checkbox questions separate several choices with commas. **Regenerate** in the list repeats a run with the same range and column.

**Dynamic options**

1. Put the choices in a column, for example `Options!A2:A`.
2. In the sidebar click **Dynamic Options**, choose the question, enter the range and click **Save & Update Form**.
3. Edit the range at any time; the question follows. **Update All Now** refreshes all linked questions (needed after changes made by formulas or other scripts).

**Analytics, settings and help:** **Extensions > FormFlow > Analytics Summary**, **Settings** and **Help**.

## Permissions

| Scope | Why FormFlow needs it |
|---|---|
| `https://www.googleapis.com/auth/spreadsheets.currentonly` | Read the response sheet and the sheets you use for prefilled links and options, and write copied formulas and links, only in the spreadsheet where you use FormFlow. |
| `https://www.googleapis.com/auth/forms` | Open the Google Form linked to the spreadsheet to read its title, questions and response count, close or reopen it, set its closed message, update choices (Dynamic Options) and build prefilled links. |
| `https://www.googleapis.com/auth/script.container.ui` | Show the FormFlow menu, sidebar and dialogs. |
| `https://www.googleapis.com/auth/script.scriptapp` | Create the triggers that run when a response arrives, when an options range is edited and at a form's closing time. |
| `https://www.googleapis.com/auth/script.send_mail` | Email you (or the address in Settings) when a form is closed or almost full. |
| `https://www.googleapis.com/auth/userinfo.email` | Use your email address as the default recipient of those notifications. |

## Privacy

FormFlow runs entirely in your Google account. It reads the linked form and the sheets of the spreadsheet you use it in, and stores its rules, settings, a short activity log (20 entries) and daily submission counts in that spreadsheet's document properties. It writes only what you ask for: formulas, prefilled links and the form settings above. Notification emails are sent with your account to the address you choose. FormFlow has no server, sends no data outside Google and uses no analytics.

The sidebar and dialogs load the Inter font from Google Fonts (`fonts.googleapis.com`, `fonts.gstatic.com`) and icons from `cdnjs.cloudflare.com` (Font Awesome). These are static files requested by your browser; no spreadsheet or form data is sent with them.

## Development

```bash
npm install
npm test          # static checks, runtime smoke tests and unit tests (node:test)
npm run test:ui   # renders the sidebar and dialogs in headless Chromium (npx playwright install chromium)
npm run check     # readable static-check report
```

Layout:

- `src/` the add-on: `Code.gs` (server), `Sidebar.html`, `Analytics.html`, `Settings.html`, `Help.html` and the shared `Styles.html`, plus `appsscript.json`.
- `test/` unit tests (`formflow.test.mjs`), smoke tests and static checks.
- `test-ui/` the browser tests (`ui.test.mjs` clicks everything; `formflow-flows.test.mjs` drives the sidebar with a linked form at 300 px).
- `tools/` the Apps Script mock runtime, static checker, browser harness and deploy script.
- `specs/` the original design documents.

See [TESTING.md](TESTING.md) for the test report and [CHANGELOG.md](CHANGELOG.md) for changes.

## Contributing

Issues and pull requests are welcome on [GitHub](https://github.com/Primus-Izzy/FormFlow). Please run `npm test` and `npm run test:ui` before opening a pull request.

## License

[MIT](LICENSE)
