---
sessionId: session-261204-170920-1ot1
---

# Requirements

### Goal
Make the donor sidebar’s **Donation History** item open a useful view of the signed-in donor’s own donation records.

### Proposed screen
- Clicking the sidebar item opens a page titled **Donation History** and marks that item as selected.
- Show two quick totals at the top: number of donations and total units donated.
- Below, list all donations from newest to oldest. Each entry shows the donation date, blood group recorded at that donation, units donated, and blood-bank name.
- Use a compact table on wider screens and stacked entries on phones. Show a clear message if the donor has no donations.
- The backend stores a date but not a time, so show the date only; adding times would require a separate data-model change.

### Scope
Keep the change within the donor experience. Show only the current donor’s records; do not add donor search, filters, charts, export, or backend changes.

# Technical Design

### Current Implementation
`frontend/src/pages/DonorPortal.jsx` already loads `getMyDonationHistory()` and keeps the full result in `history`, but the sidebar button is inert and the dashboard panel displays only the first five entries. The API wrapper in `frontend/src/api/donors.js` calls `GET /api/donors/me/donations`. `backend/src/main/java/com/bloodlink/donor/DonorController.java` passes the authenticated user to `DonorService`, which resolves that user’s donor record and returns newest-first data. `DonationHistoryItem` contains `donationDate`, `bloodType`, `unitsDonated`, and `bloodBankName`; `Donation.donationDate` is a `LocalDate`, so no time is available.

### Proposed Changes
Update `DonorPortal.jsx` to make Donation History a real view, show the selected navigation state, and render the full list already loaded into component state. Reuse the donor profile totals (`totalDonations` and `totalUnitsDonated`) for the summary, and follow the portal’s existing colors and responsive styles. Keep the existing authenticated, server-scoped API; no backend, API contract, or new donor identifier is needed. Include appropriate loading, request-error/retry, and no-donations states.

# Testing

### Validation
- Run the existing frontend test suite and production build.
- Verify the history navigation opens the full newest-first list, shows the two totals and all four available fields, and behaves correctly with no donations or a failed history load.
- Confirm the screen shows dates without implying a recorded time, and that no donor ID or cross-donor selector is introduced.
- Run `git diff --check`.

# Delivery Steps

### ✓ Step 1: Activate the Donation History view in DonorPortal
The donor can select Donation History and see a dedicated view header with their donation and unit totals.
- In `frontend/src/pages/DonorPortal.jsx`, connect the existing sidebar button to the `view` state and apply the same active-navigation treatment used by Dashboard and Settings.
- Add the history view heading and summary using the already-loaded `profile` totals.
- Preserve the existing donor portal styling and mobile navigation behavior.

### ✓ Step 2: Render the complete responsive donation list
The history view shows every donation with its date, blood group, units, and blood bank, including clear empty and error states.
- Use the existing `history` state populated through `getMyDonationHistory()`; do not add a duplicate request or backend endpoint.
- Render entries newest first as a desktop-friendly table/list and phone-friendly stacked rows, showing dates only because the data model has no time.
- Add or adapt the no-record, loading, and retry/error presentation, then run the frontend tests, production build, and `git diff --check`.