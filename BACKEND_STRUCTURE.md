# Backend Structure — Quick Reference

A map of the backend's folders, for orientation rather than exhaustive detail. Every
folder listed here is a Java package under `backend/src/main/java/com/bloodlink/`.
Most follow the same shape — a `Controller` (the API endpoint), a `Service` (the
logic and rules), and a `dto/` subfolder (the shapes of data sent and received) —
so once one is familiar the rest read the same way. The business rules mentioned
below are numbered as in `CLAUDE.md`, which has the full detail.

| Package | Responsible for |
|---|---|
| `account` | Every signed-in user's own account from Profile Settings: changing their name and email, and changing their password (which needs the current one, and signs out their other devices). |
| `admin` | The Administrator's own screens: creating staff and administrator accounts, searching and paging through every account, editing another account's phone and facility, resetting a password to a temporary one, suspending and reactivating, and adding blood banks and hospitals. Also the Dashboard's figures: citywide usable stock by blood group, the stock-alert cards (Critical groups, batches expiring soon, expired units awaiting write-off), total donations and the 2026 donor and donation trends. Its `report/` subfolder builds the citywide Reports page (stock, requests, donations and donors) and its CSV downloads; its `bootstrap/` subfolder creates the very first administrator from startup settings when none exists. |
| `appeal` | A blood bank asking donors of one blood group to come in and donate — the "Send Appeal" feature — including how many donors an appeal would reach, and the cooldown that stops a bank appealing too often. |
| `audit` | The permanent, append-only audit log: recording each administrator action, stock write-off, donor blood group change, sign-in lock and request cancellation in the same transaction as the action, and the administrator's page that reads it. |
| `auth` | Signing up (donors only) and signing in — issuing the login token every other request depends on, with the sign-in and registration limits applied. |
| `bloodbank` | Blood bank reference data (name, location), the bank dashboard's summary figures, a bank's own Reports page (its stock, requests, donations and donors, with CSV downloads), and the shared rule for "which blood bank is this staff member acting on behalf of". |
| `booking` | Donors booking a donation visit (a blood bank, a date, morning or afternoon), cancelling it, and the bank's list of upcoming visits; never touches stock. |
| `common` | Small shared rules used in several places: the one phone number format, the email format, the password rule, and safe text search. |
| `config` | Application-wide setup: security rules (who can reach which endpoint), the real-time (WebSocket) connection, the clock every date is read from (UTC), and switching on the daily scheduled job. |
| `demo` | The hosted public demo only: replacing the published demo password with private ones at every start. |
| `domain` | The core data shapes — User, Donor, BloodBank, Hospital, Donation, BloodRequest (with its contributions and declines), BloodInventoryBatch (with its allocations and write-offs), DonationBooking, Notification, AuditLog, AppealCooldown, PasswordResetRequest — matching the database tables directly. Its `enums/` subfolder holds the fixed-choice values used throughout (blood type, urgency level, request status, account status, notification type, and the like). |
| `donation` | Recording an actual donation event: the blood drawn becoming a new stock batch, the donor's eligibility clock reset, their profile blood group taken from the test, and any booked visit marked attended. |
| `donor` | A donor's own profile and donation history, plus the staff-facing lookup used to find a donor by phone before recording their donation, the bank's donor roster, and correcting a donor's blood group after a test. |
| `health` | A single "is the server up" check, used for monitoring. |
| `hospital` | Hospital reference data (name, location) — the hospital equivalent of `bloodbank` — and a hospital's own Reports page about the requests it raised. |
| `inventory` | A blood bank's stock levels, batch by batch — viewing totals, batches and each batch's history, adding a new batch, and writing units off a batch with a reason. |
| `notification` | Creating and delivering all fourteen kinds of alerts (low stock, donation appeals and their acceptance, new requests and their progress, status changes and cancellations, batch expiry, donation visit bookings and reminders, and password reset notices) — both the stored record and the live push to a connected screen — plus a donor's own list of appeals and the daily job that sends the expiry and visit reminders. |
| `passwordreset` | "Forgot password?": recording a request from the Sign in page, alerting administrators to call the person back, and the administrators' list for handling those requests. It never resets a password by itself. |
| `ratelimit` | Limiting repeated failed sign-ins, "Forgot password?" requests and registrations, held in server memory, to stop password guessing and flooding. |
| `repository` | The layer that actually talks to the database — one file per data shape in `domain`, used by every service above it. |
| `request` | The hospital-to-blood-bank request lifecycle: a hospital raising a request, banks contributing units towards it (several banks can fill one request together) or declining it, the hospital cancelling it while it is open, the Hospital dashboard's summary cards, and Request history for finished requests. |
| `security` | How a signed-in user is recognised on every request — reading and checking the login token, refusing a suspended account immediately, holding an account to "set your own password" while it must, signing out older sessions after a password change, and refusing to start on a weak or public signing secret. |
| `stock` | The rules every stock figure is built on: what counts as usable, expired or expiring soon, and issuing units from the batch that expires first. |
| `web` | Shared plumbing for turning errors into a consistent, readable response shape across the whole API. |

The admin dashboard fits the window at widths of at least 1100px and heights of at least 720px, and scrolls below either minimum.
