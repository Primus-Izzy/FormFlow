# FormFlow

**Author:** [Isreal Oyarinde](https://github.com/Primus-Izzy)

## 1. Summary

This Google Sheets add-on is a collection of powerful utilities designed to enhance the functionality of Google Forms. It aims to consolidate several popular but scattered form-related scripts and add-ons into a single, easy-to-use suite. The add-on will provide features like automatically copying down formulas in the response sheet, closing the form after a certain number of responses, and dynamically generating pre-filled form links.

## 2. Core Features

*   **Copy Down Formulas:**
    *   Automatically copy down formulas (e.g., for calculating grades, creating unique IDs) to new rows as form responses are submitted.
*   **Form Limiter:**
    *   Automatically close a Google Form after a specific number of responses have been received.
    *   Close a form at a specific date and time.
*   **Prefill Link Generator:**
    *   Easily generate pre-filled form URLs from data in a Google Sheet.
    *   This is useful for sending personalized forms to a list of recipients.
    *   Column headers in the selected range must match the linked form's question titles exactly. Links are built with `FormResponse.toPrefilledUrl()`, so they carry the form's real `entry.<id>` parameters, and they are written back into a column you choose in one batched write.
    *   Supported question types: short answer, paragraph, multiple choice, dropdown, checkboxes (comma-separated values), linear scale, date, date-time, and time. Other item types are skipped and reported.
*   **Dynamic Options:**
    *   Dynamically update the options in a multiple-choice, checkbox, or dropdown question from a range in a Google Sheet.

## 3. Technical Stack

*   **Backend:** Google Apps Script, using the `Forms` Advanced Service and installable triggers (e.g., `onFormSubmit`).
*   **Frontend:** A sidebar built with HTML Service for configuring the various enhancers.
*   **Data Storage:** All configuration settings will be stored in `PropertiesService`.

## 4. Implementation Roadmap

### Phase 1: Core Tools (MVP)
*   Implement the "Copy Down Formulas" and "Form Limiter" features.
*   Create a sidebar UI for enabling and configuring these features.
*   Use installable triggers to run the necessary functions when a form is submitted.

### Phase 2: Templates
*   Create pre-built templates for common use cases (e.g., a quiz with automatic grading, an event registration form that closes when full).

### Phase 3: Team Sharing
*   Allow users to share their enhancer configurations with other members of their team.

### Phase 4: Analytics
*   Provide basic analytics on form submissions, such as the rate of submissions over time.

## 5. Market and Competition

*   **Target Audience:** Teachers, event organizers, and anyone who uses Google Forms for data collection.
*   **Key Competitors:** There are several individual add-ons that provide some of these features (e.g., `formLimiter`, `Copy Down`).
*   **Competitive Advantage:**
    *   **All-in-One Solution:** Consolidates multiple functionalities into a single, easy-to-use add-on.
    *   **Modern UX:** Provides a clean and modern user experience.
    *   **Reliability:** Aims to be more reliable and better maintained than some of the existing, older add-ons.

## 6. Go-To-Market Strategy

*   **Positioning:** "The Swiss Army knife for Google Forms."
*   **Distribution:** Publish on the Google Workspace Marketplace.
*   **Content:** Create tutorials and guides for teachers and other power users of Google Forms.

## 7. Technical Feasibility and Quotas

*   The application is technically feasible using Google Apps Script.
*   **Quotas to consider:**
    *   **Triggers:** The number of triggers per user and per script is limited.
    *   **Forms API usage:** There are quotas on how often you can modify a form programmatically.
*   **Important Considerations:**
    *   Some of the features will require the user to grant extensive permissions to their forms and sheets.
    *   The add-on should be designed to be as efficient as possible to avoid exceeding script runtime limits.