# Publishing FormFlow on the Google Workspace Marketplace

This guide takes FormFlow from this repository to a public listing on the
[Google Workspace Marketplace](https://workspace.google.com/marketplace). Steps 1 to 3 are done once
per Google account; the rest once per add-on. Google's reference:
[Publish an add-on](https://developers.google.com/workspace/add-ons/how-tos/publish-add-on-overview),
[Configure the Marketplace SDK](https://developers.google.com/workspace/marketplace/enable-configure-sdk),
[Create a store listing](https://developers.google.com/workspace/marketplace/create-listing).

**OAuth verification needed:** yes, sensitive-scope verification (free; Google asks for a demo video and it typically takes up to about 10 days).
Check the classification Google shows for each scope on the consent screen's Data Access page; it is authoritative.

## 1. Prepare your computer (once)

1. Install [Node.js](https://nodejs.org) 22 or later and [Git](https://git-scm.com).
2. Turn on the Apps Script API for your Google account: <https://script.google.com/home/usersettings>.
3. In this folder: `npm install`, then `npm run deploy -- login` (opens a browser to sign in).

## 2. Website and domain (once for all add-ons)

The listing needs a homepage, privacy policy, terms of service and support URL. They are already
written for FormFlow and served by GitHub Pages:

| Page | URL |
|---|---|
| Homepage | https://primus-izzy.github.io/FormFlow/ |
| Privacy policy | https://primus-izzy.github.io/FormFlow/privacy.html |
| Terms of service | https://primus-izzy.github.io/FormFlow/terms.html |
| Support | https://github.com/Primus-Izzy/FormFlow/issues |

They are published from the `Primus-Izzy.github.io` repository (Settings > Pages > Deploy from
branch `main`, folder `/`). For the OAuth consent screen, Google must see that you own the domain:
in [Google Search Console](https://search.google.com/search-console) add the URL-prefix property
`https://primus-izzy.github.io/`, choose *HTML file* verification, and put the downloaded file in `publish/site-extra/` of
the GSheet-Addons repository (the website is rebuilt from that repository each time it is published,
so a file committed straight to `Primus-Izzy.github.io` would be removed). Once the website has been
published again with the file, press Verify. One verification covers all add-ons.

## 3. Create the Apps Script project

```bash
npm run deploy -- setup
npm run deploy -- push
```

`setup` creates a standalone Apps Script project called "FormFlow" and writes `.clasp.json`
(keep it; it is ignored by git). To try the add-on before publishing: `npm run deploy -- open`, then
in the Apps Script editor **Deploy > Test deployments > Install**, open any spreadsheet and use
**Extensions > FormFlow**.

## 4. Google Cloud project

1. In the [Google Cloud console](https://console.cloud.google.com/projectcreate) create a project
   named `formflow`. Note its **project number** (Dashboard).
   Publishing needs this *standard* project; the default one Apps Script creates cannot be used.
2. In the Apps Script editor: **Project Settings > Google Cloud Platform (GCP) Project > Change
   project**, paste the project number, and confirm.

## 5. OAuth consent screen (Google Auth Platform)

In the Cloud console open **Google Auth Platform** (formerly *OAuth consent screen*):

- **Branding**: App name `FormFlow` (50 characters max, must not contain "Google"); user support
  email; app logo `docs/assets/logo-120.png`; app homepage, privacy policy and terms links from the
  table above; authorized domain `primus-izzy.github.io`; developer contact email.
- **Audience**: User type **External**, then **Publish app** so the status is *In production* (an app
  left in *Testing* or set to *Internal* is a common rejection reason).
- **Data access**: add exactly these scopes (the same list as `src/appsscript.json`):

| Scope | What users see | Justification to paste |
|---|---|---|
| `https://www.googleapis.com/auth/forms` | See, edit, create, and delete your Google Forms forms | Open the Google Form linked to the spreadsheet to read its title, questions and response count, close or reopen it, set its closed message, update question choices and build prefilled links. |
| `https://www.googleapis.com/auth/script.container.ui` | Display and run third-party web content in prompts and sidebars inside Google applications | Show the FormFlow menu, sidebar and dialogs in Google Sheets. |
| `https://www.googleapis.com/auth/script.scriptapp` | Allow the add-on to run when you are not present (triggers) | Create the triggers that run when a form response arrives, when an options range is edited and at a form's closing time. |
| `https://www.googleapis.com/auth/script.send_mail` | Send email as you | Email the user (or the address they set) when FormFlow closes a form or a form is almost full. |
| `https://www.googleapis.com/auth/spreadsheets.currentonly` | View and manage the spreadsheet you use the add-on in | Read the response sheet and the sheets the user picks, and write copied formulas and prefilled links, only in the spreadsheet where FormFlow is used. |
| `https://www.googleapis.com/auth/userinfo.email` | See your primary Google Account email address | Use the user's email address as the default recipient of notifications. |

- **Verification**: submit the app for verification. Record a short screen video (unlisted YouTube
  link) that shows installing FormFlow, the consent screen with the scopes above, and each feature
  that uses them.
  You can configure the Marketplace listing while verification is pending, but cannot publish until
  it is approved.

## 6. Google Workspace Marketplace SDK

1. **APIs & Services > Library**: enable **Google Workspace Marketplace SDK**.
2. Create a version to publish:
   ```bash
   npm run deploy -- release "FormFlow 1.1.0"
   ```
   It prints the **Script ID** and **version number**.
3. Marketplace SDK > **App Configuration**:
   - App visibility: **Public**. This choice is permanent.
   - Installation settings: Individual + Admin install.
   - App integration: **Google Workspace add-on > Editor add-on > Sheets add-on**: enter the Script
     ID and the version number.
   - OAuth scopes: the same scopes as in step 5.
   - Developer information: name, website `https://primus-izzy.github.io/FormFlow/`, email.
4. Marketplace SDK > **Store Listing**:

| Field | Value |
|---|---|
| App name | FormFlow |
| Short description (200 characters max) | Automate the Google Sheet your form responds to: copy formulas to new responses, close forms at a limit or time, create prefilled links and sync choices from a range. |
| Detailed description | the `description` text in `marketplace.json` (copy below) |
| Category | Office applications |
| Application icon 128x128 | `docs/assets/icon-128.png` |
| Application icon 32x32 | `docs/assets/icon-32.png` |
| Card banner 220x140 | `docs/assets/banner-220x140.png` |
| Screenshots (1280x800) | `docs/assets/screenshot-1.png`; add real screenshots from your own spreadsheets too |
| Terms of service URL | https://primus-izzy.github.io/FormFlow/terms.html |
| Privacy policy URL | https://primus-izzy.github.io/FormFlow/privacy.html |
| Support URL | https://github.com/Primus-Izzy/FormFlow/issues |

Detailed description to paste:

```text
FormFlow adds the missing automation to Google Forms response sheets. It works in the spreadsheet your form sends its responses to and needs no setup beyond linking the form.

Copy Down Formulas: type your formulas once in row 2 next to the answers and FormFlow copies them into every new response row, with references adjusted to that row. Typed values are never overwritten, and older rows can be filled in one click.

Form Limiter: close the form after a number of responses, at a date and time in the spreadsheet's time zone, or whichever comes first. Choose the message people see when it is closed, get an email when it closes and an optional early warning, and reopen it from the sidebar.

Prefill Generator: turn a list of people into personal prefilled form links, one per row, written to a Prefilled Link column or to the column you choose; use the whole sheet, a data range or only the selected rows. Dynamic Options keeps multiple-choice, checkbox and dropdown questions in sync with a sheet range.

A dashboard shows responses per day and weekday from the response sheet, and the sidebar lists your rules and recent activity. Everything runs in your Google account: no external servers, no tracking.

Features:
- Copy formulas into every new form response row, with references adjusted to the row
- Fill existing response rows that are missing the formulas
- Close a form after a number of responses, at a date and time, or both
- Custom message when the form is closed, email when it closes, optional early warning
- Prefilled form links for a whole sheet, a data range or the selected rows, written to the column you choose
- Sync multiple-choice, checkbox and dropdown options from a sheet range
- Response analytics: today, last 7 and 30 days, daily and weekday charts
- Settings, help with formula templates, rule lists and an activity log in the sidebar

How to use:
1. Link your Google Form to a spreadsheet: in Google Forms open Responses and click Link to Sheets.
2. In the spreadsheet choose Extensions > FormFlow > Open FormFlow.
3. To copy formulas, type them in row 2 next to the answers, select them and choose Formula Tools > Setup Copy Down.
4. To limit responses, choose Form Limiter > Setup Limits and enter a response count, a closing time or both.
5. To create prefilled links, put question titles in the first row of a block of cells with one person per row, choose Generate Prefill Links, pick the sheet and click Generate Links (optionally with a data range and an output column).
6. To sync choices, open Dynamic Options in the sidebar, pick a question and enter the range that holds the options.
7. Open Analytics Summary to see response trends, and Settings to choose where notifications go.

FormFlow is free and open source: https://github.com/Primus-Izzy/FormFlow
```

5. Press **Publish**. Google reviews the listing (and the OAuth verification if needed) and emails
   you the result.

## 7. Releasing updates

```bash
npm test && npm run test:ui
npm run deploy -- release "What changed"
```

Then change the version number on the Marketplace SDK **App Configuration** page and save. Do not
create a new *deployment* for updates; editor add-ons are published by version number.
