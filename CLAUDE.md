# CLAUDE.md — BloodLink Project Context

This file is read automatically at the start of every Claude Code session in this repo.
It is a technical spec, not documentation — every fact below determines how code should be written.
Full narrative justification (why Agile, why these requirements-gathering methods, citations) lives in the
dissertation and is intentionally excluded here; it doesn't change what gets built.

---

## Project Summary

BloodLink is a web-based system for real-time blood bank logistics and voluntary donor management
in Makeni City, Sierra Leone. It connects four actors — Donor, Hospital Staff, Blood Bank/Lab Staff,
System Administrator — on one platform so blood stock, donor eligibility, and hospital requests are
visible in real time instead of tracked manually per facility.

## Tech Stack (fixed — do not substitute without asking)

- **Frontend:** React 18, Vite, plain CSS (CSS custom properties for theming — no Tailwind, no UI library)
- **Backend:** Spring Boot 4.1.1, Java 25, Maven
- **Database:** PostgreSQL, schema managed by Flyway migrations (not `ddl-auto`)
- **Real-time:** Spring WebSocket with STOMP over SockJS
- **Auth:** Spring Security, stateless JWT, lasting 10 minutes and renewed while the person is active (Business Rule 47)
- **Hosting (prepared, see `DEPLOYMENT.md`):** Render free web service (`backend/Dockerfile`, 512 MB / 0.1 CPU),
  Neon PostgreSQL 18 (direct, non-pooled connection, `sslmode=require`), Cloudflare Pages (`frontend/`, `dist`).
  The `prod` profile (`application-prod.properties`, committed, no secrets) takes the datasource, JWT secret and
  allowed origins from the environment only, listens on `$PORT`, and caps Tomcat at 20 threads and Hikari at 5
  connections; the JVM flags are `JAVA_TOOL_OPTIONS` in the Dockerfile (cleared by `docker-compose.yml`), which also
  runs the jar extracted (`-Djarmode=tools extract`: half the startup CPU, ~70 MB less memory, measured). The public
  demo runs `demo,prod`: `HostedDemoPasswords` (a Flyway callback, `com.bloodlink.demo`) refuses to start without
  `BLOODLINK_DEMO_PASSWORD` and `BLOODLINK_DEMO_ADMIN_PASSWORD` and re-applies them to every `@blooddemo.example.com` account
  at each start (changing only accounts not already on them, Business Rule 32), so the published `BloodLink@2026` never works there; the plain local `demo` is unchanged.
  The frontend's backend address is `VITE_API_BASE_URL` (`lib/apiBaseUrl.js`); a Cloudflare build (`CF_PAGES`)
  fails without an https one. Pages' built-in SPA fallback is used (no `404.html`, no `_redirects`).

## Architecture (three layers)

```
Client Layer      React SPA (browser) — one app, role-based views
Application Layer Spring Boot: REST API (controllers/services) + WebSocket server (notifications)
Data Layer         PostgreSQL, accessed via Spring Data JPA
```

REST is synchronous (requests, CRUD). WebSocket is one-directional server→client push, carrying every
Notification type and nothing else — there are no `@MessageMapping` handlers and no
client→server messages (a donor's acceptance of an appeal is a REST call, Business Rule 25):

| type | pushed to | raised when |
|---|---|---|
| LOW_STOCK_ALERT | that bank's BLOOD_BANK_STAFF | a stock change drops a group into Low or Critical |
| DONATION_APPEAL | **eligible** donors (Business Rule 2) whose `Donor.blood_type` matches | a blood bank sends an appeal (Business Rule 1) |
| DONATION_APPEAL_ACCEPTED | BLOOD_BANK_STAFF of the bank that sent the appeal | a donor accepts that appeal, or answers it either way with a note (Business Rules 25 and 40) |
| NEW_REQUEST | BLOOD_BANK_STAFF at every bank holding at least 1 usable unit of the group, worded "supply all of it" or "contribute part"; every bank if none holds any (Business Rule 20) | a hospital submits a request |
| REQUEST_STATUS_CHANGE | the raising hospital's HOSPITAL_STAFF | units arrive against a request, it is fulfilled, or it closes |
| REQUEST_PROGRESS | BLOOD_BANK_STAFF at every other bank still watching it | a bank contributes, changing the units outstanding (Business Rule 20) |
| BATCH_EXPIRY_REMINDER | that bank's **active** BLOOD_BANK_STAFF | the daily job finds batches 7 days from expiry (Business Rule 26) |
| BATCH_EXPIRED | that bank's **active** BLOOD_BANK_STAFF | the daily job finds expired batches still holding units, every day until written off (Business Rule 26) |
| DONATION_BOOKED | the booked bank's **active** BLOOD_BANK_STAFF | a donor books a donation visit (Business Rule 29) |
| DONATION_BOOKING_CANCELLED | the booked bank's **active** BLOOD_BANK_STAFF | the donor cancels, a donation at a different bank cancels it automatically, or an administrator suspends the donor (Business Rule 29) |
| DONATION_BOOKING_REMINDER | the **active** donor who booked | the daily job: the day before the visit, or on the day if that one was never sent; once per booking (Business Rule 29) |
| PASSWORD_RESET_BY_ADMIN | the account holder, if **active** | an administrator resets their password (Business Rule 31) |
| PASSWORD_RESET_REQUESTED | every **active** ADMIN except the one asking | no longer sent: it was raised by the call-back request Business Rule 33 retired; kept so older notices still read |
| REQUEST_CANCELLED | BLOOD_BANK_STAFF at every bank that had not declined the request | a hospital cancels its request (Business Rule 35) |
| AVATAR_REMOVED_BY_ADMIN | the account holder, if **active** | an administrator removes their profile photo (Business Rule 41) |

Fifteen types in all (V37).

STOMP over SockJS at `/ws`. The handshake carries no credentials (the browser cannot set a header on
it), so the JWT travels on the STOMP CONNECT frame and a session without a valid one is refused.
Delivery is per-user via `/user/queue/notifications` — nothing is broadcast.

**Every notification goes to ACTIVE accounts only** — a suspended staff member, hospital user or donor is
never a recipient of any type (and is not counted in an appeal's reach preview); `NotificationService`'s
`activeBankStaff` / `activeHospitalStaff`, the ACTIVE filter in `DonorRepository.findByBloodTypeWithUser` and the
ACTIVE check in `DonationBookingService.sendDueReminders` (Business Rule 29) are where this is decided.

**Every push is also a Notification row, written first, in the same transaction as the event.** The
socket is an accelerator; the row is the record. A client that was offline reads what it missed from
`GET /api/notifications`, so no feature may depend on a push having been received.

**A donation appeal never reaches an ineligible donor.** The Business Rule 2 filter is a donor-safety
gate, not targeting: someone inside their 90-day recovery window must not be prompted toward another
donation. Preview (`GET /api/appeals/reach`) and send (`POST /api/appeals`) share one audience
calculation so the count shown before confirming is the set actually notified.

## Design System (frontend)

Navy `#1C3A5E`, red `#C8102E`, green `#1E7F45` (sufficient/success), amber `#D98A1F` (low/pending),
typeface Inter, loaded once by `frontend/index.html` (December 2026): a page must not `@import` it in its own styles, since opening
that page re-loads the font and redraws the sidebar in a fallback font for a frame, which made the blood bank sidebar tremble. Consistent sidebar navigation with role label under the logo (on desktop, 1025px and wider, the active item is a tab in the page colour joined to the page by an inward curve above and below it, `responsive.css`; the phone menu keeps a white pill), card-based dashboard
layout, status badges colour-coded by state. The summary cards at the top of every portal (Admin, Blood Bank dashboard and inventory, Hospital, Donor) are gradients in their own palette colour with white text, from `frontend/src/summaryCards.css` (`bl-summary bl-summary--<tone>`), and so are the Admin Dashboard's four stock alert cards (red, amber, wine, navy; green when there is nothing to report, `getAlertCardSummaryColour`) and the Donor Dashboard's five (Business Rule 42); the text sits on the darker left side so it stays readable (4.5:1, amber included). **Every dashboard column chart is a 3D column** (a lit top and a shaded side, both leaning up and to the right) in the Admin Dashboard's colours: the SVG charts (Admin, Donor) draw `components/ExtrudedBar.jsx`, and the HTML ones that stretch to fit (the Blood Bank Dashboard's stock columns and Stock In and Out, and the Hospital Dashboard's stacked Requested vs Received) draw the same faces in CSS (`hospitalDashboard.css`, colours per series from `lib/barFaces.js`, tested); an empty column draws nothing. The Blood Bank Dashboard's Donation Trend and Units Supplied are the exception, by the project owner's choice: a single series over twelve months is a trend, so they are navy line charts with a light area, the Admin Dashboard's Donation Trend style (Business Rule 44). So are the Hospital Dashboard's Blood Across Makeni and Request Trend, the latter with two lines (Business Rule 43). **Existing components in `/frontend-mockups` already
implement this system — reuse and wire them, don't rebuild from scratch.**

---

## Database Schema (source of truth — match exactly)

> **Batch-level stock redesign — complete (Stages 1 to 6).** Stage 1 the batch tables (V18); Stage 2 the V19 cutover, after which every screen, rule, alert and report reads usable batch stock (Business Rule 24); Stage 3 the write-off action (`POST /api/inventory/{bank}/batches/{batch}/write-offs`) with its `STOCK_WRITTEN_OFF` audit entries; Stages 3b and 3b-2 every stock change — Add New Batch, write-off, Record Donation, CONTRIBUTE — own-bank active staff only (ADMIN read-only, Business Rule 8); Stage 3c the daily batch expiry notices (Business Rule 26, V23); Stage 4 the frontend (see Business Rule 24's "Frontend"); then every notification sent to active accounts only (see the WebSocket section above); Stage 5 the README, the Postman collection and this file brought up to date; Stage 6 V24, dropping the legacy `blood_inventory_pre_batches` table. V20–V22 are the appeal-acceptance migrations (Business Rule 25).

### User
| field | type |
|---|---|
| id | UUID, PK |
| full_name | varchar |
| email | varchar, unique — nullable since V13, but only for DONOR (DB check `users_email_required_for_staff`); "none" is always NULL, never `''` (`users_email_not_blank`). See Business Rule 18. |
| password_hash | varchar |
| role | enum: DONOR, HOSPITAL_STAFF, BLOOD_BANK_STAFF, ADMIN |
| phone | varchar — unique (V2) and the login credential; stored in exactly one normalised format, `+232` + 8 digits. See Business Rule 13. |
| blood_bank_id | UUID, FK -> BloodBank, nullable — set only for BLOOD_BANK_STAFF |
| hospital_id | UUID, FK -> Hospital, nullable — set only for HOSPITAL_STAFF |
| created_at | timestamp |
| status | enum: ACTIVE, SUSPENDED — added in V8 for the Admin module's activate/suspend use case, the same kind of confirmed addition as blood_bank_id/hospital_id above. Every account starts ACTIVE. A suspension is enforced immediately, not just at the next login: `JwtAuthenticationFilter` checks it on every authenticated request (one indexed lookup by primary key), and `AuthService.login` checks it again after the password is verified. |
| must_change_password | boolean, not null, default false — added in V25 (Business Rule 27). True while the password is one someone else set (an administrator's creation, or the first-administrator bootstrap); the account can then only read its own account and change its password. Cleared by that change. Existing accounts and self-registered donors are false. |
| password_changed_at | timestamp, nullable — added in V29 (Business Rule 32). When the password was last set or changed; a token issued in an earlier second is refused. NULL (every account untouched since V29) means no restriction. |
| avatar_updated_at | timestamp, nullable — added in V37 (Business Rule 41). When the profile photo last changed, and its version; NULL exactly when there is no photo. |
| recovery_key_hash | varchar(100), nullable — added in V42 (Business Rule 46). The BCrypt hash of the account's recovery key; never the key. Any role since V43 dropped the donor-only check (`users_recovery_key_donor_only`); NULL until the account makes one (every staff and administrator account made before V43, and older donors), which holds it at "Make your recovery key" (Business Rule 46), and again after an administrator's reset removes it (Business Rule 31) |
| recovery_key_created_at | timestamp, nullable — added in V42. When the current key was made; set exactly when `recovery_key_hash` is (DB check `users_recovery_key_both_or_neither`) |

### Donor
| field | type |
|---|---|
| id | UUID, PK |
| user_id | UUID, FK -> User (1:1) |
| blood_type | enum: A+, A-, B+, B-, O+, O-, AB+, AB- — nullable ("I don't know yet" at registration); set or changed only from a blood bank's test (Business Rule 28) |
| date_of_birth | date |
| gender | enum |
| last_donation_date | date, nullable |
| eligibility_status | derived — see Business Rules |
| address | varchar — the form's "Area or community"; checked by Business Rule 45's AreaName at registration |
| terms_accepted_on | date, nullable — added in V41 (Business Rule 45): the UTC date the donor accepted the terms and conditions at registration (the day only). NULL for donors who registered before V41 |

### BloodBank
| field | type |
|---|---|
| id | UUID, PK |
| name | varchar |
| location | varchar |
| contact_phone | varchar |

Seeded, not self-registering: **Makeni Regional Blood Bank**, **Holy Spirit Blood Bank**. Further banks
are added only by an administrator (Business Rule 19). `name` is unique case-insensitively (V14, `uq_blood_banks_name`).

### Hospital
| field | type |
|---|---|
| id | UUID, PK |
| name | varchar |
| location | varchar |
| contact_phone | varchar |

Seeded, not self-registering: **Makeni Regional Hospital**, **Holy Spirit Hospital**. Further hospitals
are added only by an administrator (Business Rule 19). `name` is unique case-insensitively (V14, `uq_hospitals_name`).

### BloodInventoryBatch
| field | type |
|---|---|
| id | UUID, PK |
| blood_bank_id | UUID, FK -> BloodBank |
| blood_type | enum (as above) |
| units_received | int — > 0 (DB CHECK); fixed once the batch exists |
| units_remaining | int — between 0 and units_received (DB CHECK); falls as units are issued or written off |
| expiry_date | date — the last usable day, inclusive; fixed once the batch exists |
| received_at | timestamp |
| last_updated | timestamp |
| donation_id | UUID, FK -> Donation, nullable, unique — set exactly when source is DONATION |
| source | enum: DONATION, MANUAL (Add New Batch), MIGRATED (converted by V19) |
| expiry_noticed_at | timestamp, nullable — when the seven-day expiry reminder named this batch (Business Rule 26), so it is sent once; V19 also stamped batches already expired at the cutover (they still get the daily expired notice). Set only by a bulk update of this one column, so `last_updated` is untouched |

Table `blood_inventory_batches` (V18, the only record of stock since V19) — **one row per batch, each
with its own expiry date** (Business Rule 24). Usable stock is never stored: it is the sum of
`units_remaining` over a bank's unexpired batches of a group, computed on read. A V18 trigger refuses
any change to the identity columns (bank, group, units received, expiry, received_at, donation, source,
id): FEFO ordering relies on expiry never moving, and a wrong batch is corrected by writing it off
(`DATA_ENTRY_ERROR`) and re-adding it. Batches are never deleted; a used-up one stays as history with
0 remaining. One index beyond the keys: `idx_batches_fefo (blood_bank_id, blood_type, expiry_date, id)
where units_remaining > 0`, serving the FEFO lock, the usable sums and the batch list. Foreign keys are
NO ACTION throughout. **The stock identity** — `units_received = units_remaining + Σ allocated + Σ written
off` — holds for every batch; `BloodInventoryBatchRepository.findIdsBreakingStockIdentity` is the
check (native SQL, pasteable into psql).

The old one-row-per-(bank, group) `blood_inventory` table no longer exists. V19 renamed it to
`blood_inventory_pre_batches` as a safety copy that nothing read or wrote, and V24 dropped it (Stage 6;
planned as V20, renumbered when Business Rules 25 and 26 took V20–V23).

### ContributionAllocation
| field | type |
|---|---|
| id | UUID, PK |
| contribution_id | UUID, FK -> BloodRequestContribution (NO ACTION) |
| batch_id | UUID, FK -> BloodInventoryBatch (NO ACTION) |
| units_allocated | int — > 0 (DB CHECK) |

Table `contribution_allocations` (V18): which batches each contribution's units came from —
traceability, one row per batch drawn on, unique on (contribution, batch)
(`uq_allocation_contribution_batch`, which also serves lookups by contribution), plus
`idx_allocations_batch` for "where did this batch go". The allocations of a contribution add up to its
`units_contributed`: enforced in code (`BatchStockService.recordAllocations` refuses otherwise) and
checked by `ContributionAllocationRepository.findContributionIdsWithMismatchedAllocations`. Contributions
made before V19 have no allocations (their units left stock before batches existed). **Append-only**
like the audit log: no setters, `@Immutable`, a bare `Repository`, and V18 triggers refusing UPDATE,
DELETE and TRUNCATE (including a TRUNCATE reaching it by CASCADE).

### BatchWriteOff
| field | type |
|---|---|
| id | UUID, PK |
| batch_id | UUID, FK -> BloodInventoryBatch |
| units | int — > 0 (DB CHECK) |
| reason | enum: EXPIRED, DAMAGED, FAILED_TESTING, DATA_ENTRY_ERROR, OTHER |
| note | text, nullable — never blank (stored as NULL), ≤ 500 characters, required for OTHER (DB CHECKs) |
| written_off_by_user_id | UUID, FK -> User |
| written_off_at | timestamp |

Table `batch_write_offs` (V18): units discarded, why and by whom — the discard ledger. Append-only by the
same four means as ContributionAllocation. Written only by the write-off action
(`BatchWriteOffService`, Business Rule 24), together with the batch's deduction and its STOCK_WRITTEN_OFF
audit entry in one transaction; read by the batch history endpoint.

### Donation
| field | type |
|---|---|
| id | UUID, PK |
| donor_id | UUID, FK -> Donor |
| blood_bank_id | UUID, FK -> BloodBank |
| donation_date | date |
| units_donated | int |
| blood_type | enum — **verified at donation time; do not just copy from Donor. See Business Rules.** |

### BloodRequest
| field | type |
|---|---|
| id | UUID, PK |
| hospital_id | UUID, FK -> Hospital |
| blood_type | enum |
| units_requested | int |
| urgency_level | enum: ROUTINE, URGENT, EMERGENCY |
| status | enum: PENDING, PARTIALLY_FULFILLED, FULFILLED, REJECTED, CANCELLED — APPROVED removed in V15 (Business Rule 20); derived from the contributions, never set by hand, except CANCELLED (V32), the hospital's own decision (Business Rule 35) |
| last_contributed_by_blood_bank_id | UUID, FK -> BloodBank, nullable — renamed from `fulfilled_by_blood_bank_id` in V15. Means "the bank that contributed most recently", a display convenience; BloodRequestContribution is the source of truth for who gave what. See Business Rule 20. |
| patient_reference | varchar, nullable — optional ward/patient note from hospital staff |
| created_at | timestamp |
| cancellation_reason | enum: NO_LONGER_NEEDED, PATIENT_TRANSFERRED, OBTAINED_ELSEWHERE, ENTERED_BY_MISTAKE, OTHER — nullable, added in V32 (Business Rule 35); set exactly when CANCELLED (DB CHECK) |
| cancellation_note | varchar(200), nullable — added in V32; never blank, required for OTHER (DB CHECKs) |
| cancelled_by | UUID, FK -> User, nullable — added in V32; the hospital staff member; set exactly when CANCELLED |
| cancelled_at | timestamp, nullable — added in V32; set exactly when CANCELLED |
| closed_at | timestamp, nullable — added in V33 (Business Rule 36); when the request finished: the completing contribution, the last decline, or the cancellation (equal to `cancelled_at`, DB CHECK). Null while open (DB CHECK); set by the application on every close. V33 back-filled it, and the demo seed's `V907` fills the demo rows |

### BloodRequestDecline
| field | type |
|---|---|
| id | UUID, PK |
| blood_request_id | UUID, FK -> BloodRequest, ON DELETE CASCADE |
| blood_bank_id | UUID, FK -> BloodBank, ON DELETE CASCADE |
| declined_at | timestamp |

One row per (blood_request, blood_bank) pair, unique on that pair (`uq_decline_request_bank`) —
added in V9 as the per-bank response table Business Rule 11 anticipated. A row here means "this bank
has declined this request"; it does not change `BloodRequest.status`. See Business Rule 11.

### BloodRequestContribution
| field | type |
|---|---|
| id | UUID, PK |
| blood_request_id | UUID, FK -> BloodRequest, ON DELETE CASCADE |
| blood_bank_id | UUID, FK -> BloodBank, ON DELETE CASCADE |
| units_contributed | int — always > 0 (DB CHECK) |
| contributed_at | timestamp |

Added in V15 for Business Rule 20. One row per act of giving: **no unique constraint on
(request, bank)** — unlike BloodRequestDecline, a bank may contribute to the same request several
times as stock arrives. This table is the source of truth for how much of a request is covered and
by whom; `BloodRequest.status` and `last_contributed_by_blood_bank_id` are both derived from it.
There is deliberately no database-level cap on the sum per request — a CHECK cannot see other rows
and a trigger could not see an uncommitted concurrent one; the pessimistic row lock in
`RequestService` is the real guard. See Business Rule 20.

### DonationBooking
| field | type |
|---|---|
| id | UUID, PK |
| donor_id | UUID, FK -> Donor |
| blood_bank_id | UUID, FK -> BloodBank |
| booking_date | date — today to today + 30 (UTC) when booked, checked in code |
| visit_time | time — when the visit starts: on the hour or half past, 08:00 to 16:00 (DB CHECK `donation_bookings_visit_time_slot`). Replaced the MORNING/AFTERNOON `time_of_day` in V40, which gave existing bookings 09:00 and 14:00 |
| status | enum: BOOKED, CANCELLED, ATTENDED, MISSED (DB CHECK) |
| donation_id | UUID, FK -> Donation, nullable, unique — set exactly when ATTENDED (DB CHECK) |
| created_at | timestamp |
| closed_at | timestamp, nullable — null exactly while BOOKED (DB CHECK) |
| reminder_sent_at | timestamp, nullable — when the day-before reminder went out, so it goes once |

Table `donation_bookings` (V27, Business Rule 29). **At most one BOOKED row per donor**
(`uq_donation_bookings_one_open_per_donor`, a partial unique index), plus
`idx_donation_bookings_open_by_bank_date (blood_bank_id, booking_date) where status = 'BOOKED'`. Foreign keys
NO ACTION. A booking never touches stock.

### AppealCooldown
| field | type |
|---|---|
| id | UUID, PK |
| blood_bank_id | UUID, FK -> BloodBank, ON DELETE CASCADE |
| blood_type | enum (as above) |
| last_sent_at | timestamp |
| triggered_tier | enum: CRITICAL, LOW |

One row per (blood_bank, blood_type), unique on that pair (`uq_appeal_cooldown_bank_type`) — added
in V10 for Business Rule 12. Current state, not history: overwritten on each send, **deleted** when
stock recovers past the threshold that triggered it, never appended to. A row existing at all means
"an appeal went out for this group and its shortage has not been resolved since".
`triggered_tier` is how short the bank was **at send time** (CRITICAL under 15 units, LOW 15–29) and
is stored rather than re-derived, because it fixes that cooldown's length and the level stock must
reach to clear it. See Business Rule 12.

### Notification
| field | type |
|---|---|
| id | UUID, PK |
| recipient_user_id | UUID, FK -> User |
| message | text |
| type | enum: LOW_STOCK_ALERT, DONATION_APPEAL, DONATION_APPEAL_ACCEPTED (added in V21), NEW_REQUEST, REQUEST_STATUS_CHANGE, REQUEST_PROGRESS (added in V15), BATCH_EXPIRY_REMINDER and BATCH_EXPIRED (added in V23, Business Rule 26), DONATION_BOOKED, DONATION_BOOKING_CANCELLED and DONATION_BOOKING_REMINDER (added in V27, Business Rule 29), PASSWORD_RESET_BY_ADMIN (added in V28, Business Rule 31), PASSWORD_RESET_REQUESTED (added in V30, Business Rule 33), REQUEST_CANCELLED (added in V32, Business Rule 35), AVATAR_REMOVED_BY_ADMIN (added in V37, Business Rule 41) |
| is_read | boolean |
| created_at | timestamp |
| accepted | boolean, default false — added in V20; true once the donor has accepted this DONATION_APPEAL (Business Rule 25) |
| source_blood_bank_id | UUID, FK -> BloodBank, nullable — added in V21; set on DONATION_APPEAL rows (the bank that sent the appeal) and on BATCH_EXPIRY_REMINDER / BATCH_EXPIRED rows (the bank the batches belong to, Business Rule 26), and on the three booking types (the booked bank, Business Rule 29) |
| blood_type | enum (as above), nullable — added in V21; set on DONATION_APPEAL rows only: the group appealed for |
| acceptance_alert_sent | boolean, default false — added in V22; true once the sending bank's staff have been told of this row's acceptance |
| appeal_response | varchar(16), nullable — added in V36; the donor's answer to a DONATION_APPEAL: `ACCEPTED` or `DECLINED`, null while unanswered. V36 set it to `ACCEPTED` on rows already `accepted`. Sent as `NotificationResponse.response` (Business Rule 40) |
| appeal_response_reason | varchar(500), nullable — added in V36; the donor's note with that answer (5–500 characters when given through `/respond`). Sent as `NotificationResponse.responseReason` |

V21 back-filled `source_blood_bank_id` / `blood_type` on appeals sent before it by parsing the fixed
message template ("<bank> needs <group> donors. …"); later appeals are stamped when sent. Index
`idx_notifications_appeal_bank_type (source_blood_bank_id, blood_type, created_at) where type = 'DONATION_APPEAL'`.

### AuditLog
| field | type |
|---|---|
| id | UUID, PK |
| actor_user_id | UUID, FK -> User, nullable since V31 — the administrator who acted (for STOCK_WRITTEN_OFF, the blood bank staff member who discarded the units — never an administrator, Stage 3b; for DONOR_BLOOD_GROUP_UPDATED, the blood bank staff member who recorded the test; for PASSWORD_RESET_WITH_RECOVERY_KEY, the donor themselves, also its subject). NULL exactly for SIGN_IN_LOCKED, which the system does (`audit_log_actor_absent_only_for_sign_in_lock`, Business Rule 34) |
| action | enum: ACCOUNT_CREATED, ACCOUNT_EDITED, ACCOUNT_SUSPENDED, ACCOUNT_REACTIVATED, BLOOD_BANK_CREATED, HOSPITAL_CREATED (added in V14), STOCK_WRITTEN_OFF (added in V18; written by the write-off action since Stage 3), DONOR_BLOOD_GROUP_UPDATED (added in V26, Business Rule 28), ADMIN_PASSWORD_RESET (added in V28, Business Rule 31), PASSWORD_REQUEST_CLOSED (added in V30, Business Rule 33), SIGN_IN_LOCKED (added in V31, Business Rule 34), REQUEST_CANCELLED (added in V32, Business Rule 35), AVATAR_REMOVED_BY_ADMIN (added in V37, Business Rule 41), PASSWORD_RESET_WITH_RECOVERY_KEY (added in V42, Business Rule 46), BLOOD_BANK_EDITED and HOSPITAL_EDITED (added in V44, Business Rule 19) |
| target_user_id | UUID, FK -> User, nullable since V14 — the account acted upon; set for the four ACCOUNT_ actions, for DONOR_BLOOD_GROUP_UPDATED (the donor's account) and for ADMIN_PASSWORD_RESET, PASSWORD_REQUEST_CLOSED, AVATAR_REMOVED_BY_ADMIN and PASSWORD_RESET_WITH_RECOVERY_KEY; on SIGN_IN_LOCKED, the account holding the number, or NULL for an unregistered one |
| target_blood_bank_id | UUID, FK -> BloodBank, nullable — added in V14; set for BLOOD_BANK_CREATED and BLOOD_BANK_EDITED only |
| target_hospital_id | UUID, FK -> Hospital, nullable — added in V14; set for HOSPITAL_CREATED and HOSPITAL_EDITED only |
| target_batch_id | UUID, FK -> BloodInventoryBatch, nullable — added in V18; set for STOCK_WRITTEN_OFF only |
| target_blood_request_id | UUID, FK -> BloodRequest, nullable — added in V32; set for REQUEST_CANCELLED only |
| details | text — what changed, in words, as of that moment; never a password |
| created_at | timestamp |

Added in V12 (table `audit_log`) for Business Rule 17. **Append-only**: no row is ever updated or
deleted. Enforced at four levels — no endpoint but GET, `AuditLogRepository` extends Spring Data's bare
`Repository` (not `JpaRepository`, which would bring `deleteAll`), the entity is Hibernate `@Immutable`
with no setters, and V12's triggers make UPDATE, DELETE and TRUNCATE fail in the database itself. Every
foreign key is ON DELETE NO ACTION, so a user or facility that appears in the log can never be deleted.
**Exactly one target per row, matching its action** — V14's `audit_log_target_matches_action` CHECK
replaces the NOT NULL it removed from `target_user_id`, so an account action can never point at nobody;
V18 extended it so a STOCK_WRITTEN_OFF entry points at its batch and at nothing else. SIGN_IN_LOCKED (V31) is the one exception: an unregistered number has no row to point at, so its only subject is the number in `details`. V32 extended it the same way as V18: a REQUEST_CANCELLED entry points at its request and at nothing else.

### PasswordResetRequest
| field | type |
|---|---|
| id | UUID, PK |
| user_id | UUID, FK -> User — the account that asked |
| requested_at | timestamp — the latest ask; moved forward when they ask again an hour or more later |
| status | enum: WAITING, DONE (DB CHECK) |
| resolution | enum: RESET, CLOSED — null exactly while WAITING (DB CHECK) |
| handled_by | UUID, FK -> User, nullable — the administrator who handled it; set exactly when DONE |
| handled_at | timestamp, nullable — set exactly when DONE |
| note | varchar(200), nullable — only on a CLOSED request, never blank (DB CHECKs) |

Table `password_reset_requests` (V30, Business Rule 33). **At most one WAITING row per account**
(`uq_password_reset_requests_one_waiting_per_user`, a partial unique index), plus `idx_password_reset_requests_status_requested
(status, requested_at desc)` for the list. Foreign keys NO ACTION. A request never changes a password. **History only since December 2026:**
nothing writes or reads it any more (Business Rule 33, retired); it is kept, rows and all, rather than dropped.

### UserAvatar
| field | type |
|---|---|
| user_id | UUID, PK, FK -> User (1:1) |
| image | bytea — the normalised 256 × 256 JPEG |
| content_type | varchar — always `image/jpeg` (DB CHECK) |
| byte_size | int — > 0, at most 262144, equal to the image's length (DB CHECKs) |
| updated_at | timestamp |

Table `user_avatars` (V37, Business Rule 41): at most one photo per account, replaced in place, deleted when removed.
Only the server writes it, after re-encoding the upload.

### Relationships
User 1–1 Donor · Donor 1–N Donation · BloodBank 1–N BloodInventoryBatch · Donation 0..1–1 BloodInventoryBatch ·
BloodInventoryBatch 1–N ContributionAllocation · BloodRequestContribution 1–N ContributionAllocation ·
BloodInventoryBatch 1–N BatchWriteOff · User 1–N BatchWriteOff · BloodInventoryBatch 1–N AuditLog (as target) ·
BloodBank 1–N Donation ·
BloodBank 1–N BloodRequest (as fulfiller) · Hospital 1–N BloodRequest · User 1–N Notification ·
BloodRequest 1–N BloodRequestDecline · BloodBank 1–N BloodRequestDecline ·
BloodRequest 1–N BloodRequestContribution · BloodBank 1–N BloodRequestContribution ·
BloodBank 1–N AppealCooldown · User 1–N AuditLog (as actor) · User 1–N AuditLog (as target) ·
BloodBank 1–N AuditLog (as target) · Hospital 1–N AuditLog (as target) ·
BloodBank 1–N Notification (as appeal source) · Donor 1–N DonationBooking · BloodBank 1–N DonationBooking ·
Donation 0..1–1 DonationBooking · User 1–N PasswordResetRequest (as requester) · User 1–N PasswordResetRequest (as handler) ·
User 1–N BloodRequest (as canceller) · BloodRequest 1–N AuditLog (as target) · User 1–0..1 UserAvatar

---

## Business Rules (decided — do not re-derive differently)

1. **Donation appeals flow from Blood Bank → Donor, never Hospital → Donor.** Hospitals request from
   blood banks; blood banks appeal to donors when their own stock is low. A donor's screen must never
   show a hospital as the source of an appeal. (This was a deliberate architecture correction — see
   Chapter 3, Section 3.5.1 rationale, if narrative context is ever needed.)
2. **Donor eligibility** = `last_donation_date` is more than 90 days ago (or null = always eligible).
   Enforced as a **hard block**, never a warning, in two places: an ineligible donor is never sent a
   donation appeal, and a donation cannot be recorded for one (`POST /api/donations` returns 409 with
   nothing written, and the Record Donation form locks). Both read `Donor.isEligibleToDonate()` and
   `Donor.eligibleFrom()` — the same calculation the donor's own dashboard shows — so they cannot drift.
   - **The Send Appeal dialog tells "nobody registered" apart from "everyone recovering".** The reach
     preview returns both `eligibleDonors` and `donorsInRecovery`; zero of each means no donor of that
     group is registered ("No active donors of this blood type right now"), while zero eligible with
     some recovering names how many are inside the 90-day window. The wording lives in
     `frontend/src/lib/appealReach.js` (`describeAppealReach`) and must never say everyone is eligible
     when there is nobody to appeal to.
3. **Stock status thresholds** (per blood group, per blood bank): below 15 units = Critical,
   below 40 units = Low, otherwise Sufficient. Confirm with project owner before changing these numbers.
   The units judged are **usable** units only (Business Rule 24): stock in expired batches is not
   counted, so it can never hold a group above a threshold it has really fallen below.
4. **`Donation.blood_type` is independently recorded, not copied from `Donor.blood_type`.** Blood type
   is re-verified by testing at every donation; the donation record must reflect what was tested at
   that time, not silently follow later edits to the donor's profile. The reverse now holds by design:
   the profile follows the test (Business Rule 28), never the donation the profile.
5. **BloodRequest status lifecycle** — **superseded by Business Rule 20.** It now reads
   PENDING → PARTIALLY_FULFILLED → FULFILLED (or straight to FULFILLED), or PENDING → REJECTED,
   or from PENDING or PARTIALLY_FULFILLED → CANCELLED by the hospital (Business Rule 35);
   APPROVED no longer exists. What survives unchanged is the half that always mattered: units
   leaving a bank must leave its stock in the same transaction as the record of them leaving. Since
   Business Rule 24 that means: deducted from that bank's usable batches first expiry first out
   (`BloodInventoryBatch.units_remaining`), with one `ContributionAllocation` row per batch drawn on,
   in the same transaction as the contribution.
6. **A hospital's request can be fulfilled by any blood bank**, not only one tied to that hospital —
   there is no fixed hospital-to-blood-bank ownership.
7. **Superseded by Business Rule 24 (V19): stock is no longer merged, and no batch inherits another's
   date.** The old rule folded every new batch into one row per (bank, group) and kept the *earlier*
   expiry date. Because that date could only ever move earlier, a fresh batch added to a row whose
   date had passed was stamped with the past date, and expired units were counted as stock everywhere
   (pending item #4). Now **each "Add New Batch" and each recorded donation creates a new batch with
   its own expiry date**, and nothing is ever merged. What the old rule protected still holds through
   the per-group figure: a group's `expiryDate` is the earliest expiry among its *usable* batches, so
   sooner-expiring stock is never hidden by a newer batch — and stops being shown once those units are
   gone. A donation's batch gets **donation date + 42 days** (`StockPolicy.DONATION_SHELF_LIFE_DAYS`)
   unless staff enter the date from the bag label. **Flagged for review:** confirm 42 days matches the
   preparation Makeni's labs actually use.
8. **A BLOOD_BANK_STAFF user is tied to exactly one blood bank** via a nullable `blood_bank_id` on
   `User` (null for all other roles). **Every action that adds or removes blood units is restricted to
   active staff of the bank whose shelf it changes, and ADMIN has no way to make any of them** (Stages 3b
   and 3b-2, the project owner's decision): an administrator has read-only oversight of stock — stock
   figures, batch lists, batch history, the audit log, reports — and changes none of it, on any bank's
   behalf. The four such actions, and where each refuses ADMIN with a 403 before anything is read or
   written:
   - **Add New Batch** (`PATCH /api/inventory/{bank}/{group}`) and **write-off**
     (`POST /api/inventory/{bank}/batches/{batch}/write-offs`): SecurityConfig (non-GET
     `/api/inventory/**` is BLOOD_BANK_STAFF only) and `InventoryService.requireStockChangeAccess`, which
     also requires the bank in the path to be the caller's own.
   - **Record Donation** (`POST /api/donations`, which creates a batch): SecurityConfig
     (`/api/donations/**` is BLOOD_BANK_STAFF only) and `DonationService`.
   - **CONTRIBUTE** (`PATCH /api/requests/{id}`, which takes units off batches): `RequestService.act`
     only. That address also carries REJECT, which an ADMIN keeps (declining on a named bank's behalf
     moves no blood), and a URL rule cannot see which action the body asks for — so the security rule
     still admits ADMIN to `/api/requests/**` and the service refuses the contribution.

   All four share one rule, `ActingBankResolver.resolveForStockChange`: BLOOD_BANK_STAFF only (checked
   before anything is read), ACTIVE, assigned to a bank, acting as that bank — it has no ADMIN branch, and
   no bank id from the request is consulted. `ActingBankResolver.resolve`, under which an ADMIN names a
   bank to act for, is now used only for actions that move no blood: REJECT, donation appeals and the
   donor roster. Staff of one bank can never change another bank's stock: a `bloodBankId` they send is
   ignored and they act as their own bank.
   - **Donor Lookup (`GET /api/donors/lookup`), the step before Record Donation, follows the same rule:**
     active BLOOD_BANK_STAFF assigned to a bank only, refused with a 403 for ADMIN, HOSPITAL_STAFF and DONOR —
     by SecurityConfig (BLOOD_BANK_STAFF only) and again in `DonorLookupService` through
     `resolveForStockChange`, before any donor is read. It moves no blood itself, but an administrator cannot
     record the donation it prepares, so showing them a donor's details would serve no task (data minimisation).

   Known limit, not addressed: an administrator creates staff
   accounts and is shown their one-time password (Business Rule 14), so could sign in *as* that staff
   member; anything done that way is recorded against the staff account. Since Business Rule 27 that password is temporary:
   using it first means setting a new one, which the staff member would then find does not work. There is no self-registration path for HOSPITAL_STAFF,
   BLOOD_BANK_STAFF, or ADMIN — only DONOR accounts are created via public registration.
9. **A HOSPITAL_STAFF user is tied to exactly one hospital** via a nullable `hospital_id` on `User`,
   the same pattern as rule 8. A hospital request is stamped with the submitting staff member's own
   hospital automatically — a hospital cannot submit a request on another hospital's behalf. Hospital
   staff only see their own hospital's requests; what blood bank staff see is set by Business Rule 20
   (every request with units outstanding that their bank has not declined); finished requests are on
   Request history, Business Rule 36 (a hospital its own, a bank those it contributed to or declined).
10. **Approving a request also requires sufficient stock at that moment** — **superseded by
    Business Rule 20, and no longer applicable.** There is no approval step: a bank issues units when
    it acts, so the stock check and the deduction are the same moment. The concern behind this rule —
    a hospital stranded behind a bank that claimed its request and could not help — is now impossible
    rather than guarded against, because nothing claims a request exclusively any more.
11. **Rejecting a request is per blood bank, not shared.** One bank declining records a
    `BloodRequestDecline` row for that (request, bank) pair and does **not** change
    `BloodRequest.status`: the request stays PENDING and stays fully visible and actionable to every
    other bank. It only becomes `REJECTED` once **every** blood bank has declined it — with two banks
    seeded, that means both. "Every blood bank" is the count of `blood_banks` rows; nothing in the
    schema marks a bank inactive, so existing is what active means, and `RequestService.reject` is the
    one place that would have to learn otherwise if an inactive flag is ever added.
    - A declining bank's own queue must stop showing the request — enforced by the `not exists`
      clause in `BloodRequestRepository.findActionableForBank` (and in
      `countActionableForBankByStatus`, so the stat card and the panel below it agree).
    - A bank cannot decline the same request twice: refused with a 409, and guarded in the database
      by `uq_decline_request_bank`, so two simultaneous clicks cannot inflate the count and close a
      request early.
    - The hospital is notified **only** on the closing decline. A decline that leaves the request live
      is not news the hospital can act on, and `notifyRequestStatusChange` sends nothing for PENDING.
    - A hospital can also close its own request while it is open (CANCELLED, Business Rule 35); a decline
      after that is a 409 ("This request was just cancelled…").
    - **Business Rule 20 adds two things here and changes nothing else.** A bank that has contributed
      units may not then decline the same request (409) — the two are opposite answers to one
      question, and a decline counts towards closing a request that bank just helped fill. And a
      request that has received any units **never closes by decline**, however many banks decline the
      remainder; only an untouched (PENDING) request still closes when every bank has declined. The
      exclusive claim this rule's earlier wording referred to — one bank owning a request from
      approval onward — no longer exists.
    This replaces the earlier shared-rejection behaviour, which was flagged for review because one
    bank lacking stock closed a request another bank could have filled. Schema added in `V9`.
12. **A donation appeal is rate-limited per (blood bank, blood group) by a cooldown.** Each send
    writes or overwrites an `AppealCooldown` row stamping `last_sent_at` and the `triggered_tier`
    that stock was in at send time. The Send Appeal button's state is decided in this order, by
    `AppealCooldownPolicy` — the single component both the inventory read path and the send endpoint
    consult, so the button and the server can never disagree:
    1. **30 units or more → disabled.** No shortage, nothing to send.
    2. **A cooldown row within its tier's window → disabled, reading "Appeal Sent."** — 5 hours for
       CRITICAL, 24 hours for LOW, measured from `last_sent_at`. Exactly 5h/24h is still within the
       window ("no more than N hours elapsed"); past it the cooldown lapses.
    3. **Otherwise active.**
    - **Recovery clears a cooldown permanently, at the crossing.** When stock climbs back over the
      threshold that triggered it — 15 for a CRITICAL-triggered row, 30 for a LOW-triggered one —
      the row is **deleted**, by `AppealCooldownPolicy.clearIfRecovered` called from
      `InventoryService` when a new batch arrives (Add New Batch or Record Donation). That is the only
      path by which usable stock can rise, so it is the only place an upward crossing can happen. Every
      figure in this rule is **usable** units (Business Rule 24): expired batches count for nothing, so
      a bank holding 35 units of which 10 have expired is short (25) and may appeal. Usable stock also
      falls silently at midnight UTC when a batch expires; no low-stock alert or cooldown change reacts
      to that (Business Rule 26's daily notices are about batches, not thresholds), but the button reads
      the new figure on the next load.
      `evaluate` therefore never consults current stock to decide whether a cooldown has ended: a
      row that still exists is one whose shortage was never resolved.
      **A group that recovers and then relapses gets a fresh appeal immediately** — the relapse is a
      new shortage, not the tail of a spent timer belonging to an appeal that already did its job.
      Re-deriving recovery on read instead would resurrect that timer and silence a bank that
      genuinely needs donors again. Detecting the crossing as an event also keeps the read path
      read-only, and matches how `notifyStockCrossing` already treats stock thresholds — with the
      same shared consequence, that stock edited directly in the database (outside the app) raises
      no alert and clears no cooldown.
    - **Appeal thresholds are deliberately not Business Rule 3's badge thresholds.** Rule 3 is a
      display rule (Critical under 15, Low under 40); this is an action rule (an appeal needs fewer
      than 30). So a group holding **30–39 units shows a "Low" badge and still cannot be appealed
      for** — correct, not a bug: asking donors to come in for stock that is merely off target spends
      goodwill the bank will need at 12 units. `AppealTier` owns the appeal numbers, `StockStatus`
      the badge numbers, and they are separate types so a change to one cannot move the other.
    - **Enforced server-side as well as on the button** — `POST /api/appeals` returns 409 for both
      a no-shortage send and one inside a cooldown, since a disabled button is a courtesy, not a
      control. The cooldown row is written only after the send succeeds, inside the same transaction,
      so a failed appeal never leaves a cooldown blocking the retry it did not earn.
    - **This does not change who receives an appeal.** Business Rule 2's 90-day donor-eligibility
      gate is untouched and, with suspended accounts left out, decides that. The two answer different questions:
      the cooldown decides whether the bank may ask at all right now, Rule 2 decides which donors it
      is safe to ask. Schema added in `V10`.
13. **Every phone number is stored in exactly one format: `+232` followed by 8 digits, no spaces,
    no leading zero** (e.g. `+23276900005`). This is a storage rule, not a display preference:
    `User.phone` is the login credential (`uq_users_phone`, V2) and is matched by exact string
    equality, so the format a number is stored in decides whether a real person can sign in.
    Before this rule, `076900005` and `+232 76 900 005` were two different accounts' worth of
    string to the system, and a donor who registered one way could not log in the other way.
    - **Accepted on input, from any entry point:** local format (a leading `0` then 8 digits,
      `076900005`) or international format (`+232` then 8 digits, spaced or not,
      `+232 76 900 005`). All spaces are stripped whichever was typed; a leading `0` is replaced
      by `+232`; an existing `+232` is left as-is.
    - **Rejected:** anything that, after removing spaces, is not digits with at most a single
      leading `+` — a letter, a hyphen, brackets, a second `+`. Refused, never silently stripped:
      a character that does not belong in a phone number is more likely a typo than a formatting
      choice, and "fixing" it would store a number the person never gave. **Also rejected: a
      number of the wrong length even though every character was individually valid**
      (`07690000`, `+23276900005123`, `23276900005` with no `+`, a non-`+232` country code) —
      the case a per-character check alone lets through, and the one that would otherwise create
      an account that registered successfully and can never be signed into.
    - **Since Business Rule 45 the browser has a tested twin, `lib/phoneNumber.js`, for checking as the donor types; the
      server's function still decides.**
    - **A NEW number must also start with a Sierra Leone mobile prefix** (December 2026, the project owner's list):
      Orange 072 073 074 075 076 078 079, Africell 030 033 077 088 090 099, Qcell 031 032 034
      (typed internationally the prefix is the two digits after +232 without the 0: +232 31 is Qcell's 031). The list is one file,
      `backend/src/main/resources/sierra-leone-mobile-prefixes.txt` (read once at startup by `MobilePrefixes`; a missing
      or malformed file, a prefix not of the form 0xx or one listed twice stops the start), with its browser twin
      `lib/mobilePrefixes.js`, which `mobilePrefixes.test.js` holds to the file: **a new prefix is added in both**.
      `PhoneNumber.normalizeNewNumber` (normalize, then the prefix) serves registration, an administrator creating an
      account and the first-administrator setting; `PhoneNumber.requireMobilePrefix` serves an administrator's edit and
      the holder's own change (Business Rules 16 and 17), **only when the number really changes**. A refusal is the same
      400 on `phone`: "Check the number: no Sierra Leone mobile network (Orange, Africell or Qcell) uses numbers
      starting 071." **Numbers already stored are never re-judged:** sign-in, "Forgot password?" and the donor lookup
      call `normalize` only, so an account on an unlisted prefix still signs in and can keep its number. Facility contact
      phones (Business Rule 19) are not judged by the list, since a hospital may have a landline. The browser says it
      as soon as the three digits are typed (`livePhoneState` / `phoneProblem` with `newNumber`, and `currentPhone` so
      the account's own number is never new) on Register, Create staff account, the Manage box and Profile Settings'
      phone change. Tested in `MobilePrefixesTest`, `RegistrationValidationIT` and the browser twins' tests.
    - **One function, `PhoneNumber.normalize` (`com.bloodlink.common`), is the only implementation,
      and all three phone entry points call it: `AuthService.register` (before the duplicate check
      and before storing), `AuthService.login` (before the value is compared), and
      `DonorLookupService.lookupByPhone` (the number bank staff type before recording a donation).**
      Not three checks that agree today — one function, for the same reason Business Rule 2's
      callers all share `Donor.isEligibleToDonate()`. Two copies of this rule are two copies free
      to drift, and the failure drift produces is an account a real donor created and can never
      get back into. A donor who registers typing `076900005` must be able to log in typing
      `+232 76 900 005`, and the blood bank must be able to find them typing either.
    - **Refusal is a 400 keyed to the `phone` field**, not the vague 401 a failed login returns —
      including when it is a login that raised it. It describes the shape of what was typed, not
      whether any account exists, so it enumerates nothing; and answering "invalid phone number or
      password" to someone who typed seven digits would hide a fixable typo behind a complaint
      about a password that was never the problem.
    - **`V11` converted every phone already stored to this format**, so accounts created before
      the rule existed still work. It refuses to run if converting would make two accounts share
      one number (a question only a person can answer), and leaves anything it cannot convert
      untouched with a warning naming it rather than guessing at someone's number.
    - **Applies to `User.phone` only.** `BloodBank.contact_phone` and `Hospital.contact_phone` are
      display-only facility numbers — nothing compares them and nothing logs in with them — and
      are not unique and not compared. **Since Business Rule 45 a new facility's number is judged by this same function
      and stored in this same format** (`FacilityPhone`, the project owner's decision); numbers entered before it stay as
      they were.
    - **Accounts written straight into the database must store the normalised form.** There is no
      self-registration path for HOSPITAL_STAFF, BLOOD_BANK_STAFF or ADMIN (Business Rules 8, 9),
      so a row inserted by hand in any other spelling cannot be signed into. `POST /api/admin/users`
      (Business Rule 14) normalises for itself, and is the reason hand-inserting one is now the
      exception rather than the only way.
    - **The demo seed follows this too.** V11 runs before any demo row exists, so it never saw the
      accounts `db/demo-seed` creates; `V906__demo_normalize_phone_numbers.sql` converts them (staff
      `+232 76 900 00x` lose their spaces; the generated donors are padded to 8 digits). Demo sign-in
      by phone, typed either way, was silently failing until it existed. **Any future migration that
      changes a table the demo seed writes to must be checked against a fresh demo database** — V15
      broke `V904` this way, because a fresh database runs every migration in version order and the
      seed files run last. Demo seed files are disposable, so editing one is acceptable (as V904 was),
      but it changes the checksum: existing demo databases must be dropped and recreated. V19 is the
      latest case: it retired `blood_inventory`, so `V902` was rewritten to seed batches (2–3 per group,
      the same usable totals — 405 / 458 — plus one expired 5-unit O+ batch at Makeni), and a fresh demo
      database was booted to prove it.
14. **An administrator creates staff and administrator accounts through `POST /api/admin/users`;
    the system generates the password and shows it exactly once.** This is the "created by an
    administrator" path Business Rules 8 and 9 always referred to. Before it, those rows were
    inserted into the database by hand — which meant hashing a password by hand, and getting it
    wrong silently at least once, surfacing only as an account that would not log in.
    - **Three roles, never DONOR.** HOSPITAL_STAFF, BLOOD_BANK_STAFF and ADMIN only. Donors
      self-register (Business Rule 8), and that path also writes the linked `Donor` row — blood
      group, date of birth, address — which this endpoint has no fields for; a DONOR `User` with
      no `Donor` row would break every donor screen. The Admin Console does not offer the option
      and the server refuses it anyway: an option a form does not show is a courtesy, not a control.
    - **The facility is required or forbidden by role, and never merely ignored.** `hospital_id` is
      required for HOSPITAL_STAFF and forbidden otherwise; `blood_bank_id` is required for
      BLOOD_BANK_STAFF and forbidden otherwise; an ADMIN carries neither, because an administrator's
      authority is citywide. Sending the wrong one is a 400 rather than a silently dropped field —
      accepting it would accept a request whose author believed something untrue about what they
      were creating. A staff account with no facility can see nothing, so the missing case is
      equally refused. A facility id matching no row is a 404: the request is well-formed, and the
      thing it named does not exist.
    - **The password is generated, never chosen, and readable exactly once.** `TemporaryPasswordGenerator`
      draws 12 characters from a `SecureRandom` over an alphabet with the look-alikes removed
      (no `O`/`0`, no `I`/`l`/`1`) and only ten easily named symbols (`! @ # $ % & * + = ?`) because a human
      reads this password aloud to another human; a draw missing any part of Business Rule 30 is redrawn, so
      every one meets it. Only the BCrypt hash is stored. The plaintext is returned in the creation
      response and then it is gone — no endpoint can return it again, and nothing stores or logs it.
      The Admin Console's confirmation screen says so plainly because it is true of the system, not
      because the interface is being cautious: **if the password is lost, the account must be
      created again.** An administrator relays it directly; BloodLink sends no email or SMS. Its "I have saved the
      password" button stays disabled, with "Copy the password to continue." beside it, until the password is copied
      (Copy, or selecting it and copying by hand; a refused Copy also unlocks it, since the box then asks for a hand copy
      and would otherwise never close) — December 2026, the project owner's request (`AdminConsole.jsx` `NewAccountCredentials`).
    - **The shown password is temporary (Business Rule 27).** The administrator has seen it, so the
      account is created with `must_change_password` set, and at its first sign-in it can do nothing
      but set its own password (Profile Settings' change-password endpoint, the temporary password as
      the current one). This applies to all three roles, another ADMIN included.
    - **Phone goes through Business Rule 13's shared `PhoneNumber.normalize`** and is refused as a
      duplicate exactly as registration refuses one (409), compared against the normalised value so
      the same number typed two ways cannot become two accounts. Email is lower-cased and likewise
      unique.
    - **Every account is created ACTIVE**, so it works the moment the password is handed over.
    - **Admin-only, enforced by SecurityConfig's `/api/admin/**` rule** — a donor, hospital-staff or
      blood-bank-staff token is refused with a 403 in the filter chain, before the service is
      reached, and an unauthenticated caller gets a 401.
15. **The application refuses to start on the public placeholder JWT secret, except on a profile
    that never leaves a developer's own machine.** `bloodlink.jwt.secret` resolves as
    `${BLOODLINK_JWT_SECRET:local-dev-only-change-me-0123456789abcdef}`. That default is committed to
    the repository, so anyone can read it — and anyone who knows the signing secret can forge a login
    token for any account, administrators included. HMAC-SHA256's 32-character minimum was the only
    check before this rule, and the placeholder (41 characters) passes it, so a deployment that forgot
    to set the variable used to start silently and accept forged logins.
    - **Tolerated, with a warning:** the default profile (none active, or `default` named explicitly)
      and `demo`. Those are the local-only profiles that exist: `mvnw spring-boot:run` against
      `bloodlink_dev`, and docker-compose's container-only demo. Even there, a framed, upper-case WARN
      banner is printed at startup saying the secret is a public placeholder for local development only.
    - **Refused, hard, under every other profile** — `prod`, `staging`, a profile nobody has invented
      yet, and any mix such as `demo,prod` (every active profile must be local-only, not one of them).
      The allowed list names what is known to be safe; nothing names what is dangerous, so a newly
      added profile is protected without anyone remembering to protect it. The start fails with
      `InsecureJwtSecretException`, reported by `InsecureJwtSecretFailureAnalyzer` as Spring Boot's
      "APPLICATION FAILED TO START" block naming the problem and `BLOODLINK_JWT_SECRET` as the fix.
    - **`test` is deliberately not exempt.** It exists only as `@ActiveProfiles("test")` on the
      integration tests, and `application-test.properties` sets its own test-only secret instead. That
      file lives in `src/test/resources` and is never in the jar, so an exemption keyed on the profile
      *name* would let a server started with `SPRING_PROFILES_ACTIVE=test` run on the placeholder.
    - **Owned by `JwtSecretPolicy`, applied in `JwtService`'s constructor** — the one place the secret
      becomes a signing key, so nothing can sign with the placeholder on a real deployment. `JwtService`
      is `@Lazy(false)` so the check stays a *startup* check even if lazy initialisation is enabled.
      The placeholder text is duplicated in `application.properties.example` and `.env.example`;
      `JwtSecretPolicyTest` fails the build if either drifts from `JwtSecretPolicy.PUBLIC_PLACEHOLDER`,
      since a mismatch would silently switch the check off.
    - **Docker gets the secret from the environment, never from a file baked into the image.**
      `docker-compose.yml` passes `BLOODLINK_JWT_SECRET` from a gitignored `.env` (template: the
      committed `.env.example`) and refuses to start if it is unset. The Dockerfile builds from the
      committed `application.properties.example`, and `.dockerignore` keeps a developer's local
      `application.properties` out of the build — it holds their credentials, and a fresh clone does
      not have one, which previously made the image fail at startup on every machine but its author's.
      docker-compose is **demo only** (its header says so): it always runs the `demo` profile, and a
      `BLOODLINK_JWT_SECRET` already set in the shell outranks the one in `.env`.
    - **A missing or short secret is refused under every profile, local ones included** — an empty
      value, or fewer than `JwtSecretPolicy.MIN_SECRET_BYTES` (32) UTF-8 bytes after trimming, the 256
      bits HS256 needs. Checked before the placeholder rule, with its own `InsecureJwtSecretException.Reason`
      (`MISSING`, `TOO_SHORT`, `PUBLIC_PLACEHOLDER`) and its own failure-analyzer report naming the length
      found — never the value. The JWT library already refused a short key, but only as a bare
      `WeakKeyException` stack trace; this makes it a plain explanation. The placeholder (41 bytes) and
      the test profile's secret pass, so local development is unchanged (`JwtSecretPolicyTest` checks
      both). The key is still the secret's raw UTF-8 bytes — a Base64 secret is not decoded — because
      changing the derivation would change every key and sign every user out.
    - **Setting a real secret** is documented in the README ("Setting a real JWT secret"): 48 random
      bytes in Base64, generated in PowerShell without being shown, set for the session
      (`$env:BLOODLINK_JWT_SECRET`) or permanently (`[Environment]::SetEnvironmentVariable(..., 'User')`).
      Never committed; changing it invalidates every issued token. Every variable the code reads is
      listed, with its default, in `backend/.env.example` (the backend, which does not itself read a
      `.env` file), `frontend/.env.example` (Vite) and the root `.env.example` (docker-compose: the
      secret only). The root `.gitignore` covers `.env`, `.env.*`, `*.env`, every
      `application-*.properties` except `application-demo.properties`, and key/keystore files.
16. **Every signed-in user manages their own name, email and password from Profile Settings — and a
    password change requires the current password.** One shared screen
    (`frontend/src/components/ProfileSettings.jsx`) for all four roles, opened from each portal's
    Settings sidebar link; one set of endpoints behind it, `/api/users/me`, open to any valid token and
    acting only on the caller's own account (the id comes from the token — the URL cannot name anyone
    else). Before this rule there was no way to change a password after registration at all.
    - **Editable, by every role including DONOR and ADMIN:** `full_name` and `email`
      (`PATCH /api/users/me`), normalised as registration does (trimmed; email lower-cased) and still
      unique — a clash with another account is a 409, re-saving your own is not. And the password
      (`PATCH /api/users/me/password`).
    - **Not editable by the account holder, for any role — ADMIN included:** `phone` (the login
      credential, Business Rule 13), `role`, `blood_bank_id` / `hospital_id` (Business Rules 8, 9) and
      `status`. The screen shows the phone and facility read-only (the phone grouped for reading,
      `lib/phoneDisplay.js`); the role is not repeated, since the sidebar shows it under the logo. **Layout
      (December 2026):** one row per section (Your details; Sign-in phone number; Password),
      its title and explanation on the left and its form on the right, fields side by side, each form's outcome in
      its footer beside the button, and the password checklist under the Password text, so the screen fits a laptop
      window (1100×720 and up, checked to 1920×1080) without scrolling; under 960px the rows stack and scroll. A request that carries any of them — or any property
      the endpoint does not accept — is **refused whole with a 400 naming the field**, never partly
      applied and never silently ignored with a 200. The payload records capture unrecognised
      properties with `@JsonAnySetter` precisely so they can be refused, because the JSON mapper would
      otherwise drop them and report success. No endpoint edits anyone's role after an account exists;
      another account's phone and facility are an administrator's edit (Business Rule 17).
    - **One exception, added December 2026 (the project owner's decisions): every account holder may change their own
      phone, on its own endpoint, `PATCH /api/users/me/phone` `{ phone, currentPassword }`** (`AccountService.changeMyPhone`;
      administrators first, then donors, hospital staff and blood bank staff later the same month). A staff member's
      hospital or blood bank is unchanged and still an administrator's edit, and an administrator can still change any
      account's phone from Manage (Business Rule 17). **The current password is always
      required**: without the right one nothing changes. Then, nothing written on any refusal: the number through
      `PhoneNumber.normalize` (400 on `phone`, Business Rule 13); the current password, because the phone is
      a credential (401 on `currentPassword`, keeping the session); the number they already have (400,
      "This is already your phone number."); a prefix no Sierra Leone mobile network uses (400, Business Rule 13); one another account holds (409). The row is locked first
      (`UserRepository.lockById`). Audited as **ACCOUNT_EDITED with the account holder as both actor and
      subject** ("Phone changed from … to … by the account holder in Profile Settings."). Tokens name the
      account by id, so every session keeps working and only the next sign-in uses the new number; an
      account that must change its password (Business Rule 27) is refused by the gate first. **Frontend:**
      Profile Settings shows every role a "Sign-in phone number" section (the number now as a chip under its text, and for
      staff a line under it, "Blood bank: X. Only an administrator can change it." or "Hospital: …", `workplaceOf` /
      `workplaceNote`; the new one and the current password; Change number; beside it "Recorded in the Audit Log." for an administrator, "You stay signed in here. Use the new number
      the next time you sign in." for anyone else, `phoneChangeNote`). The read-only "Sign-in and workplace" section is gone. Checks and wording in
      `lib/phoneChange.js` (tested). **Checked as it is filled in (Business Rule 45):** the new number by the sign-in phone rule
      (`lib/phoneNumber.js`), wrong characters and extra digits as they are typed, an unfinished number or their own number
      (typed either way, "This is already your phone number.") once the box is left, and "✓ You'll sign in with +232 77 123
      456" in green under a whole new one; Change number enables once the form would be accepted (`phoneChangeProblems`,
      `newSignInPhoneNote`). The server's own answer shows first until that box changes.
    - **A password change must prove the current password**, checked with `PasswordEncoder.matches`
      against the stored BCrypt hash — the same comparison login uses. A session left open on a shared
      machine must not be enough to set a new password and lock the owner out. Wrong current password:
      **401 with a field error on `currentPassword`** and nothing written. The new password follows
      Business Rule 30 (checked before the current password), and one identical to the current password is refused (400)
      rather than "succeeding" without changing anything. Name and email need no current password:
      neither is a credential.
    - **That 401 must not sign the user out.** `frontend/src/api/client.js` discards the session on a
      401 because that normally means the token is dead. A 401 that carries field errors is instead the
      server rejecting something the user typed, and keeps the session; session-level 401s
      (`RestAuthenticationEntryPoint`) never carry field errors, which is what makes the distinction
      reliable. Any future endpoint that answers 401 about a typed credential must name the field too.
    - **A successful change answers 200 with a fresh token** (`AuthResponse`, the sign-in shape, `Cache-Control:
      no-store`), because every token issued before it stops working (Business Rule 32); the frontend stores it, so
      the device that made the change stays signed in. (It answered 204 before Business Rule 32.)
    - **Known limit, not handled here:** the current-password check is not rate-limited (sign-in is, Business Rule 34).
17. **An administrator may change another account's phone and facility, and every administrator action
    on an account is recorded in a permanent, append-only audit log.**
    - **Editing: `PATCH /api/admin/users/{id}/details`**, admin-only (SecurityConfig's `/api/admin/**`).
      Phone goes through Business Rule 13's `PhoneNumber.normalize` and the same duplicate check as
      registration (409, compared normalised; keeping the account's own number is not a clash). Facility
      follows Business Rule 14's required/forbidden rule — one shared method,
      `AdminUserService.assignFacility`, used by both creation and editing — judged against the role the
      account **already has**. The request always carries the full desired state (phone, plus the
      facility the role requires).
    - **Not editable here:** role (deliberately out of scope — a DONOR has a linked Donor row a role
      change would affect, which needs its own decision; a `role` in the request is refused with a 400
      saying so), and anything else (name, email, status) via the same capture-and-refuse approach as
      Business Rule 16. **Nor the caller's own account** (409, "…Change your phone number in Profile
      Settings."): an administrator's own phone is changed there, with their current password (Business
      Rule 16's exception), and this endpoint, which asks for none, must not be a side door.
    - **There is always at least one active administrator.** The status PATCH refuses (409, nothing
      written) an administrator suspending their own account, and suspending the **last active ADMIN**
      ("This is the last active administrator account, so it cannot be suspended. …"). The second check
      locks the active ADMIN rows first (`UserRepository.lockByRoleAndStatus`), so two administrators
      suspending each other at the same moment cannot both succeed. No endpoint changes a role after
      creation, so an administrator can never be demoted either. New ADMIN accounts are made by another
      ADMIN through `POST /api/admin/users` (Business Rule 14); the first one by the demo seed, or by the startup
      settings of Business Rule 27.
    - **What is logged — the four actions, from day one:** ACCOUNT_CREATED (Business Rule 14's create),
      ACCOUNT_EDITED, ACCOUNT_SUSPENDED and ACCOUNT_REACTIVATED (the existing status PATCH) — each with
      the acting admin, the affected account, a human-readable `details` snapshot ("Phone changed from
      +232… to +232…. Blood bank changed from X to Y.") and the time. Only real changes are logged: a
      status set to what it already was, or an edit that changes nothing, records nothing. The generated
      password (Business Rule 14) never appears in an entry. Reads are not logged.
    - **No administrator action changes stock** (Stages 3b and 3b-2, Business Rule 8). An administrator
      can no longer add a batch, write one off, record a donation or contribute to a request, so the log
      never holds a stock change made by an administrator; it records their account and facility actions,
      and the write-offs made by bank staff. (Record Donation and contributions are not audit-logged at
      all: their own rows — `donations`, `blood_request_contributions` and `contribution_allocations` —
      are their record.)
    - **Widened to stock write-offs (Stage 3 of the batch-stock redesign).** The log also records
      STOCK_WRITTEN_OFF — units of a batch discarded by blood bank staff of that bank (Business Rule 24;
      never by an ADMIN since Stage 3b, Business Rule 8) — so its actor is bank staff, not an
      administrator. Administrators still read these entries on the Audit Log. Each entry points at its batch through
      `target_batch_id` and at nothing else (V18's one-target rule), and its `details` read like "Wrote off
      3 units of O+ from a batch at X expiring 2026-10-01 (already expired). Reason: Expired. 7 of 10 units
      remain in the batch." plus the note when there is one. Written by `AuditLogService.recordStockWrittenOff`
      (`Propagation.MANDATORY`, stamped with the same clock instant as the write-off). The Admin Audit Log
      shows these entries: `AuditLogEntryResponse.targetType` is `BATCH`, `targetName` describes the batch
      ("O+ batch, expiry 2026-10-01 — X", since a batch has no name), and the page labels the action
      "Written off" (red) with the subject kind "Stock batch" (`AdminConsole.jsx`). Its subtitle reads
      "Administrator actions and stock write-offs by bank staff" since Stage 4, no longer "Every administrator action".
    - **Same transaction as the action.** `AuditLogService.record` is `Propagation.MANDATORY`: it refuses
      to run without the caller's transaction, so an action and its entry commit or roll back together —
      the log can never show a change that did not happen, or miss one that did.
    - **Append-only, at four levels** — see the AuditLog schema section. Read with
      `GET /api/admin/audit-log` (one page of entries, newest first); the Admin Console's Audit Log page
      shows it with no row actions. Any other method on that path is a 405 and a single entry has no
      route (404). The page shares User Accounts' table look (`ad-dt`): the action as a tinted badge with a dot,
      the actor with an initials avatar (a gear for "System"), the subject with its kind under it, loading and errors
      (with Try again) inside the table, and "Showing 1-20 of 1,234" beside the pager; on a phone each entry is a card. When and Action are centred,
      heading and contents alike; Performed by, Subject and Details wrap onto several lines and stay left, headings too. On a
      phone card the subject runs on after its arrow and wraps rather than being cut short.
    - **Paged, not returned whole.** The log only grows, so the original "return the whole thing" design
      was always going to need this eventually. `GET /api/admin/audit-log` takes two optional query
      parameters: `page` (0-based, default 0) and `size` (default 20, maximum 100). `page` cannot be
      negative and `size` must be between 1 and 100 — either violation, or a non-numeric value, is a 400
      naming the field; nothing is silently corrected. The response is
      `{ "content": [...entries...], "page": n, "size": n, "totalElements": n, "totalPages": n }`, not
      Spring Data's own `Page` shape. Newest-first ordering is unchanged, with a tie-breaker added
      (`created_at desc, id desc`) so two entries sharing a timestamp can never swap places between one
      page request and the next — without it, a row could be skipped or duplicated across a page
      boundary. `AuditLogRepository` stays a bare `Repository` with a single `Pageable`-taking finder;
      no delete or save-update method was added, and the V12 triggers and the `@Immutable` entity are
      untouched. No migration was needed — this is a read-path change only.
    - **Known limits:** a database superuser could still drop the triggers deliberately — nothing inside
      PostgreSQL can stop its own owner; the triggers stop every accidental or application-level change.
      A moved staff member's server-side access follows the new facility on their next request, but their
      browser shows the old facility until they sign in again.
18. **Email is optional for donors, format-checked when given, and unique when present. Staff and
    administrator accounts still require one, exactly as before.** Many donors have a phone but no email,
    and phone is the login (Business Rule 13), so requiring an email turned some away for no reason.
    - **Blank means none, stored as NULL.** `EmailAddress.normalizeOptional` (`backend/.../common/`) is the
      one shared function — the same pattern as `PhoneNumber.normalize`: null/blank → `null`; anything else
      is trimmed, lower-cased and must match `name@domain.tld` (dotted domain, 2–24 letter ending; no
      leading/trailing/double dots; ≤ 64 before the `@`, ≤ 254 overall). A bad address is a 400 on the
      `email` field. Deliberately stricter than Bean Validation's `@Email`, which accepts `name@gmail`.
    - **Format only — never a network check.** No DNS or deliverability lookup: that would put a network
      call inside registration, against this system's requirement to work over intermittent connections.
      Known limit: addresses in non-Latin scripts are refused (the donor can register without one).
    - **Unique when present:** a clash is a 409 with the message **"This email is already registered"**,
      compared after lower-casing. The duplicate check is skipped entirely when there is no email.
    - **Two donors with no email never collide — by standard SQL NULL semantics, not custom code.** V1's
      `users_email_key` is a plain `UNIQUE (email)`, which in PostgreSQL is NULLS DISTINCT: NULL never
      equals NULL, so any number of rows may have none while two real addresses still cannot match. Do
      not change it to NULLS NOT DISTINCT. Because two `''` values *would* collide, V13 forbids storing
      an empty string at all (`users_email_not_blank`), and requires an email for every non-DONOR role
      (`users_email_required_for_staff`).
    - **Where it applies:** donor registration (`POST /api/auth/register`) and a donor's own Profile
      Settings (Business Rule 16) — a donor may leave the email blank there too (keeping or clearing it),
      with the same format check. For every other role Profile Settings still requires one. Staff and
      administrator creation (Business Rule 14, `CreateStaffAccountPayload`) is **unchanged**:
      `@NotBlank @Email`, and its own duplicate message.
    - **Frontend:** the Register form marks email "Optional" and sends blank as `null` (the form, redesigned December 2026, is in two titled
      sections, About you and Create a password, two fields to a row, and fits a 1100×720 window; Gender and Blood group are the
      Admin Console's `FilterMenu`, Business Rule 22, in place of the browser's own drop-downs); Profile Settings
      shows "(optional)" for donors and treats a null email as empty (it previously assumed one existed).
19. **An administrator adds new blood banks and hospitals from the Admin Console, and may edit them; none is ever deleted.**
    `POST /api/admin/blood-banks` and `POST /api/admin/hospitals` (`AdminFacilityController` /
    `AdminFacilityService`), each taking `{ name, location, contactPhone }` and returning 201 with the new
    row in the same shape as `GET /api/blood-banks` / `GET /api/hospitals`.
    - **Edit, added December 2026 (the project owner's decisions): `PATCH /api/admin/blood-banks/{id}` and
      `PATCH /api/admin/hospitals/{id}`** (`AdminFacilityService.editBloodBank` / `editHospital`), each taking the full
      desired `{ name, location, contactPhone }` (`EditFacilityPayload`) and answering 200 with the row as it now stands.
      The row is locked first (`BloodBankRepository.lockById` / `HospitalRepository.lockById`), so two administrators
      take turns. **Only a field that changes is judged** (`AdminFacilityService.planEdit`): one sent back as stored, after
      tidying, is kept unjudged, so a value from before Business Rule 45 survives an edit of another field, and a phone
      typed another way but the same number is no change; a field that changes meets its Business Rule 45 rule (a 400 on
      that field) and is stored as it tidies it. A new name must be unused by another facility of the same kind,
      case-insensitively (409, the message above; changing only its own capitals is allowed), the index race translated
      the same way. An edit that changes nothing writes and records nothing; an unknown id is a 404. Staff, stock,
      requests and donations point at the facility by id, so every screen shows the new values at its next read.
      **Audited** as `BLOOD_BANK_EDITED` / `HOSPITAL_EDITED` (V44), pointing at the facility, with details such as
      "Name changed from X to Y. Location changed from A to B. Contact phone changed from P to Q." (only what changed);
      the Audit Log labels them "Edited" (amber). **No delete, the owner's decision:** the Audit Log, append-only, points at
      every facility it records (NO ACTION foreign keys), and the seeded ones carry stock, donations and requests, so no
      row could be removed; closing a facility instead is a separate, later decision. No DELETE route exists.
    - **Admin-only**, by SecurityConfig's existing `/api/admin/**` rule: any other role's token is a 403 in
      the filter chain, no token a 401.
    - **Name is unique within its type, case-insensitively.** V14 adds unique indexes on `lower(name)`
      (`uq_blood_banks_name`, `uq_hospitals_name`); before storing, the service checks the name and tidies it,
      trimming and collapsing runs of spaces (`AdminFacilityService.normaliseName` → Business Rule 45's `FacilityName`),
      so "holy  spirit BLOOD bank" is the same bank.
      A clash is a **409 "A blood bank named "X" already exists."** (or "A hospital named …"), checked up front
      and also translated from the index's violation if two administrators race. A hospital *may* share a
      name with a blood bank — Holy Spirit is both. V14 refuses to run, naming the rows, if duplicates already
      exist, rather than guessing which one is real.
    - **`contactPhone` is a Sierra Leone number, stored as `+232` and 8 digits** (Business Rule 45): typed local or
      international and judged by Business Rule 13's `PhoneNumber.normalize`, but not unique (two facilities may share a
      switchboard) and nothing signs in with it. Each of the three fields meets its Business Rule 45 rule
      (`@ValidFacilityField`, which also refuses a blank one): name and location at most 100 characters each.
    - **A new blood bank needs no inventory seeding.** No stock batches are written:
      `InventoryService.listInventory` already reports all eight groups for every bank, filling a group
      with no batch as 0 units — Critical under Business Rule 3 — and the first "Add New Batch" or recorded
      donation creates its first real batch (Business Rule 24).
    - **Audited like Business Rule 17's actions**: `BLOOD_BANK_CREATED` / `HOSPITAL_CREATED`, in the same
      transaction (`AuditLogService.recordBloodBankCreated` / `recordHospitalCreated`, both
      `Propagation.MANDATORY`), naming the administrator, pointing at the new facility through
      `target_blood_bank_id` / `target_hospital_id`, with details such as "Created blood bank X, location Y,
      contact phone Z." The Audit Log page's "Subject" column labels these "Blood bank" / "Hospital" instead of
      a role (`AuditLogEntryResponse.targetType`).
    - **Frontend:** one Admin Console sidebar item, **Facilities** (December 2026: it replaced the separate Blood Banks and
      Hospitals items, the project owner's decision), opens `FacilitiesPage`: a Blood Banks | Hospitals switch with each
      one's count (WAI-ARIA tabs; Left / Right move between them; the console remembers the open tab), above the same
      `FacilitiesView` for each: a "Create New" button with an inline form at the top, and that type's full list below,
      read from the existing public listing endpoints. No search, filtering or paging — two of each today. A new facility
      joins the list the console already holds, so the Partner Facilities card, the staff-account pickers and the User
      Accounts Facility filter pick it up without a reload. **Each row has one Manage button (the name opens it too),
      as User Accounts does** (December 2026), opening `ManageFacilityDialog`: **Details** (`FacilityDetailsForm`: name,
      location and contact phone, starting as stored, each checked as it is filled in, but only once it changes —
      `lib/facilityForm.js` `facilityEditProblems`, `facilityEditChanged`, tested, the server's rule — then Save changes,
      disabled until something changes and every change would be accepted; a successful save opens a small "Changes saved"
      popup over the box, with a green tick, "The details of X have been updated and recorded in the Audit Log." and each
      change worded as its Audit Log entry, `facilitySavedChanges`, tested; its OK, Escape or a click outside closes
      the popup and the Manage box together) and **Staff**, whose
      **View staff** opens User Accounts with its Facility filter set to that facility
      (`initialUserAccountsStateForFacility`); opened from the sidebar, User Accounts starts unfiltered as before. A saved
      edit replaces the row in the shared list, so pickers and filters show the new name at once. Escape or a click outside
      closes the box (not while saving), Tab stays inside, and focus returns to the row's button. The list shares User
      Accounts' table look (`ad-dt`): an icon beside each name, a green "New" tag on the one just added, a callout saying a
      facility cannot be removed but can be changed from Manage, the phone column wide enough for a whole number; under
      720px wide each facility is a small card (name, location, phone, Manage).
20. **A blood request is filled cooperatively: any bank with stock contributes units towards it until
    it is covered.** This replaces the single-bank model, in which one bank approved a request —
    claiming it exclusively — and later fulfilled it in one all-or-nothing step. A request for 4 units
    that no single bank could cover could not be filled at all, even when two banks holding 2 units
    each could have filled it together. Schema: `V15`.
    - **Lifecycle:** PENDING → PARTIALLY_FULFILLED (units received, some still outstanding) →
      FULFILLED, or straight to FULFILLED when one contribution covers the whole amount; or
      PENDING → REJECTED exactly as Business Rule 11 already describes. **Status is derived from
      the arithmetic after every contribution, never set by hand**, which is why there is no
      "mark fulfilled" action anywhere. The one status a person sets is CANCELLED, by the hospital
      that raised the request, while it is open (Business Rule 35).
    - **APPROVED is gone.** It meant "a bank has claimed this and will fill it later", and the claim
      was the very thing that stopped a second bank helping. `V15` converts any existing APPROVED
      request back to PENDING with its claiming bank cleared (nothing had been issued against it),
      and converts every FULFILLED one into a single contribution of its full size so past
      fulfilments survive in the new table.
    - **One action, `CONTRIBUTE`, replacing Approve and Fulfil** (`PATCH /api/requests/{id}` with
      `units`). It deducts the acting bank's stock immediately, writes a `BloodRequestContribution`
      row, and updates the status — all in one transaction, so units can never leave stock without
      being recorded or be recorded without leaving stock. `REJECT` is unchanged (Business Rule 11).
      **Only active staff of the contributing bank may CONTRIBUTE; an ADMIN is refused (403)** before
      the request is locked (Stage 3b-2, Business Rule 8), while an ADMIN may still REJECT on a named
      bank's behalf.
      Since Business Rule 24 the deduction is **first expiry, first out** from the bank's usable
      batches of that group (`BatchStockService.issue`, `FefoAllocator`), and one `ContributionAllocation`
      row per batch drawn on records where the units came from; the allocations add up to the
      contribution's units, enforced before anything is written. Expired batches are never issued.
    - **Units are capped at what is still outstanding, not refused.** Between the operator reading
      the screen and pressing the button another bank may have covered part of it; that is not their
      mistake to be punished for, so the server records what is genuinely wanted and reports it back.
      **More units than the bank actually holds is refused** (409) — that is a mistake about its own
      shelf, and silently issuing fewer than typed would leave the operator believing they had sent
      more. The 409 names the **usable** units, the units being contributed and the expired units that
      could not be counted ("Not enough usable O+ in stock — 30 units available, 31 being contributed
      (10 expired units cannot be issued).").
    - **`fulfilled_by_blood_bank_id` was repurposed, not dropped** — renamed to
      `last_contributed_by_blood_bank_id`, meaning "the bank that contributed most recently". A single
      column cannot name several contributors, so leaving the old name would assert something untrue;
      dropping it would lose a useful pointer for the one-name display case and the notification
      wording. **`BloodRequestContribution` is the source of truth** for who gave what and how much.
    - **A request with units outstanding stays visible and actionable to every bank** (PENDING and
      PARTIALLY_FULFILLED alike), which reverses the old "disappears from other queues on approval"
      behaviour. Since Business Rule 36 the bank's request list (on Requests & Visits since Business Rule 44) shows **open** requests only: a finished one, its own
      contributions included, moves to Request history. `BloodRequestRepository.findActionableForBank` is the one place
      this is expressed.
    - **A bank that contributes is done with declining, and a bank that declines is done
      contributing.** Both are refused with a 409. Known limit: a bank that declined and later
      receives stock cannot contribute to that request — its decline was its final answer, and the
      request is not in its queue to act on anyway. Revisit only if it happens in practice.
    - **A partially fulfilled request never auto-closes**, however many banks decline the remainder —
      deliberately different from an untouched one (Business Rule 11). Real progress exists, the ward
      has blood it can use, and stock that completes it may arrive tomorrow. Doubly ensured: a
      contributor cannot decline, so a request with contributions can never collect a full set of
      declines, and `RequestService.reject` closes only a PENDING request regardless.
    - **Concurrency: the pessimistic row lock on the request is the whole guarantee.** Both banks see
      every open request, so two contributing at the same instant is ordinary rather than rare.
      `findByIdForUpdate` locks the request row *before* the contributed total is read, so the second
      transaction waits and then reads a total that includes the first — and its units are capped
      against what is genuinely left. Without it both would read "4 needed", both would deduct 4, and
      a hospital that asked for 4 units would be sent 8. `PartialFulfilmentRaceIT` proves this with
      two real threads, two real transactions, and its own throwaway database.
      **Since Business Rule 24 there is a second lock, always taken second:** the acting bank's usable
      batches of the group, by `BloodInventoryBatchRepository.lockUsableBatchesInIssueOrder`, in issue
      order. Hibernate sends exactly `… where blood_bank_id=? and blood_type=? and units_remaining>0 and
      expiry_date>=? order by expiry_date,id for no key update` (read back from the SQL log in
      `BatchStockCutoverIT`). PostgreSQL sorts before it locks, so every transaction locks a bank's
      batches in the same order; request first, batches second is the only lock order anywhere, so no
      two transactions can each hold what the other needs. `FOR NO KEY UPDATE` is what Hibernate's
      PESSIMISTIC_WRITE means on PostgreSQL (the request lock above is the same mode): it is exclusive
      against every other contributor, and differs from `FOR UPDATE` only in letting another
      transaction's foreign-key check through, which needs no waiting here. A waiter re-reads the row
      after the lock is released, so it sees the units genuinely left. `PartialFulfilmentRaceIT` proves
      this too: one bank with two requests and stock in two batches (exactly one of two 4-unit
      contributions succeeds), eight threads taking 1 unit each from 5 units over three batches (exactly
      5 succeed, the shelf ends at 0, no deadlock), and a contribution racing a held batch lock (it
      waits, then sees the 2 units left and is refused).
    - **`REQUEST_PROGRESS`, a fifth notification type**, goes to every *other* bank still watching a
      request whenever its outstanding figure changes — not the contributing bank (it has the answer
      in its own response) and not a bank that has declined (it can no longer act). Without it two
      banks can each set out to cover the same shrinking gap. The hospital hears separately, as
      REQUEST_STATUS_CHANGE, with the figures ("2 of 4 units received, 2 units still needed").
    - **NEW_REQUEST goes to every bank that can contribute, not only those that can fill it** (the project owner's
      decision, 2026-11-03). Before it only banks whose usable stock covered the *whole* request were told, so a bank
      holding 1 of 5 units — Makeni Regional, in the hospital's own compound — never heard of requests it could help
      with. Now `NotificationService.notifyNewRequest` sends it to the **active** staff of every bank holding **at least
      1 usable unit** of the requested group (Business Rule 24's usable: expired units count for nothing; the exact
      group only, no compatible-group substitution), read in one query (`BatchStockService.usableUnitsByBank`). The
      wording is per bank, from its usable units at that moment (`NotificationService.newRequestMessage`): enough for
      the whole request, "New request from Holy Spirit Hospital: 5 units O+ (Emergency). You can supply all of it.";
      some, "… You have 2 units and can contribute part." A bank with none is not alerted (the request still reaches
      its list through the 30-second refresh below). **If no bank holds any usable unit, every bank's active staff
      are told** ("… No blood bank has O+ in stock right now."), as before: that request most needs a person. The
      ward/patient note is not in the message (the urgency is), for the reason Business Rule 35 leaves it out of the
      cancellation notice. Same type, no migration; who sees requests and how contributions work are unchanged.
    - **Units Issued** on the Inventory screen now sums this bank's own contributions by
      `contributed_at`, rather than the full size of requests it fulfilled by their creation date —
      more accurate on both counts once a request can be split between banks.
    - **Frontend:** each row of Requests & Visits' request list (the Blood Bank Dashboard's until Business Rule 44) carries a units box (capped at the smaller of
      outstanding and this bank's stock) plus Contribute and Decline; both portals show progress
      ("2 of 4 units received · 2 still needed · from …") instead of a binary badge. The dashboard's
      stat card becomes "Open Requests" (PENDING + PARTIALLY_FULFILLED; headed "Hospital Requests" since December 2026),
      and the Admin Console's request-outcomes donut shows "Partly filled" where "Approved" used to be.
    - **Both dashboards keep their request lists current without a reload.** Any request notice (NEW_REQUEST,
      REQUEST_PROGRESS, REQUEST_STATUS_CHANGE, REQUEST_CANCELLED — one check, `lib/requestRefresh.js` `isRequestNotice`;
      the bank's list also on LOW_STOCK_ALERT) re-reads it, and so does `useNotifications`' 30-second check while the
      list is open (the bank's on Requests & Visits, Business Rule 44). The second is needed because every bank lists every open request but NEW_REQUEST reaches
      only banks holding some of the group, and a dropped socket delivers no push at all. The re-read is quiet (no spinner, the
      form, an open box and the scroll position untouched), never overlaps itself, drops any older answer still in flight
      after an action, and stops when the page closes (`createRefresher`, tested). Every request list is ordered
      `created_at desc, id desc`: the id tie-breaker stops rows that share a creation time (the demo seed has many)
      from swapping places on each re-read.
21. **A blood bank's "donor roster" means donors with at least one donation recorded at that
    bank — there is no other link between a donor and a bank in the schema, since donors
    register on their own.** This is the same reading `DonationRepository.countDistinctDonorsByBloodBankId`
    already gave the Dashboard's "Registered Donors" stat; the Donors page (previously a dead
    sidebar link) is the full version of that same question.
    - **`GET /api/donors/roster`** returns one page of that bank's donors — paginated exactly
      like the Audit Log's pagination (`page` 0-based default 0, `size` default 20 max 100, bad
      values refused with a 400 naming the field, never corrected), with optional `q` (matches
      name or phone), `bloodType`, `eligibility` (`ELIGIBLE` or `IN_RECOVERY`) and `sort`
      (`lastDonation`, the default, or `name`) — and a stable `donorId` tie-breaker so two donors
      sharing a sort value never swap pages. **`GET /api/donors/roster/{donorId}/donations`**
      returns that one donor's donation history at this bank only, newest first, capped at 50; a
      donor with no donation at this bank is a 404 — the same 404 as an id that matches nobody
      at all, so a bank can never learn that someone is a registered donor elsewhere.
    - **Exposes exactly: donor id, full name, blood group, phone, last donation date (any bank,
      labelled as such), eligibility, the date eligibility begins (null when already eligible),
      and donationsHere (this bank's own count).** Deliberately excludes address, email and date
      of birth — data minimisation: this is a bank employee looking at someone else's details,
      the same principle the Record Donation lookup (`DonorLookupResponse`) already states, and
      none of those three fields is needed to decide anything on this screen.
    - **Eligibility is never recalculated for this feature.** Both the response field and the
      `eligibility` filter are built from `Donor.getEligibilityStatus()`/`eligibleFrom()`
      (Business Rule 2) — the filter takes its cutoff *date* from `Donor.eligibilityCutoff(today)`
      (the same method `getEligibilityStatus()` uses, shared with Business Rule 23's report) to
      compare against in the database, needed so pagination can filter before cutting the page.
    - **`BLOOD_BANK_STAFF` only, via `ActingBankResolver`** — bank staff act as their own bank
      and an ADMIN must name one (`bloodBankId`); a donor, hospital staff or unauthenticated
      caller is refused (403/403/401), the same pattern every other bank-scoped endpoint uses.
    - **Search does not go through `PhoneNumber.normalize`.** That function validates a complete
      number and would reject a deliberate partial search ("900", "076900"); instead
      `PhoneNumber.searchFragment` strips spaces and hyphens, rewrites a leading "0" to "+232"
      (Business Rule 13's local-form mapping), and the rest is matched as a substring against the
      stored number. **`%` and `_` in the search are literal**, not LIKE wildcards: every search
      pattern is built by `LikePattern.contains` (backslash-escaped, queried with `escape '\'`).
      Shared with Business Rule 22.
    - **Frontend (redesigned December 2026 in User Accounts' look, the project owner's request):**
      `pages/BloodBankDonors.jsx`, styles `donorRoster.css`, logic `lib/donorRoster.js` (tested). One card: "Donor roster"
      with the count, a toolbar (search with an icon, Blood group and Eligibility as `FilterMenu`s, Clear filters while any
      is active), a framed table with a tinted upper-case header, then the console's pager (rows per page 13, the default, / 20 / 50, `DONOR_ROSTER_PAGE_SIZES`: 13 rows fit without the table scrolling from 1100×720 up, checked at 1920×1080, 1366×768, 1280×720 and 1100×720;
      "Showing 1-20 of N", Previous / Page 1 of N / Next). Columns: Donor (initials in the donors' soft red — never a photo,
      Business Rule 41 — and the name, which opens the donation history as the row does), Blood group (a red chip, "—" when
      not recorded), Phone (`formatPhoneForDisplay`), Last donation ("1 Dec 2026", `formatShortDate`, any bank), Eligibility
      (a soft badge with a dot, green or amber "Eligible from 14 Feb 2027"), Donations (this bank's own count; "Donations
      recorded at this blood bank" on hover) and Edit blood group (Business Rule 28). Every column but Donor is centred,
      heading and contents alike. **Sorting is on the headers** Donor (A-Z) and Last donation (newest first); the server has
      no other direction, so clicking the applied one changes nothing (`sortDonorRosterByColumn`). Skeleton rows on first
      load, the page dimmed while the next loads, an error row with Try again and an empty state with Clear filters. Rows
      stay one line; where the table is narrower than 1020px Donations steps aside, under 860px Phone too; under 1025px wide
      the table scrolls sideways in its frame. Checked at 1920×1080, 1366×768, 1100×720, 820×1180 and 390×844.
22. **The Admin Console's User Accounts table is searched, filtered, sorted and paged by the server,
    one page at a time — and no screen downloads every account.**
    - **`GET /api/admin/users`** returns `{ content, page, size, totalElements, totalPages }` (the
      same envelope as the Audit Log and the Donors roster). Optional parameters, every one checked
      against a fixed list, a bad value being a 400 naming the field and never corrected:
      `page` (0-based, default 0); `size` (default 13, max 100); `q` (name or email,
      case-insensitive, or phone in any format via `PhoneNumber.searchFragment`; `%`/`_` literal
      via `LikePattern`); `role` (`DONOR`, `HOSPITAL_STAFF`, `BLOOD_BANK_STAFF`, `ADMIN`); `status`
      (`ACTIVE`, `SUSPENDED` — "Suspended" is the console's word for a disabled account); `bloodBankId` or
      `hospitalId` (added December 2026: the facility an account is assigned to — a malformed id is a 400 on that
      field, both together a 400 on `hospitalId`, since an account belongs to at most one; a well-formed id naming
      no facility simply matches nobody; donors and administrators never match one); `sort`
      (`name`, `role`, `createdAt`, `status`) and `direction` (`asc`, `desc`).
    - **Search, the filters and paging run as one query** (`UserRepository.searchAccounts`), and its
      count query shares the same conditions, so `totalElements`/`totalPages` count only what
      matched. **The ORDER BY comes only from `AdminUserService.SORT_PROPERTIES`**, a whitelist of
      four entity properties, with `id` always added last as a tie-breaker so equal values never
      swap places between pages. A page past the end returns empty content, not an error.
    - **`GET /api/admin/reports/users`** returns `{ total, donors, hospitalStaff, bloodBankStaff,
      admins }`, counted by the database (zero-filled). It feeds the Dashboard's "Total Users" and
      "Registered Donors" cards — these used to be counted over a download of every account, and that full-list
      response no longer exists.
    - **Frontend:** a new page is fetched only when Previous/Next, a filter, the sort, the page size
      or the search changes — the search waits 350ms after typing stops, like the Donors page;
      nothing is prefetched. Changing any of those returns to page 0 and keeps the others;
      "Clear filters" (shown only when search or a filter is active) keeps the sort and page size.
      **The filters are one toolbar beside the search box** (December 2026, the project owner's choice; the row of role
      buttons is gone): **Role** (All roles, Administrator, Blood Bank Staff, Hospital Staff, Donor — names only, no counts),
      **Facility** (All facilities, then every blood bank and every hospital by name under "Blood Banks" and "Hospitals"
      headings, read from the facility lists the console already holds) and **Status** (All statuses, Active,
      Suspended — the console's existing word, kept over "Deactivated"). A menu narrowing the list is tinted navy.
      Each is a `components/FilterMenu.jsx`, a designed list in place of the browser's own `<select>` (whose open list
      Windows draws plain and no page can restyle): a white card with rounded rows, a coloured dot per role and status (the
      badges' colours), a bank or hospital icon per facility under its heading, and a tick on the chosen one. It behaves
      like a native menu (Up/Down, Home/End, typed letters, Enter or Space to choose, Escape to close; screen readers hear
      a listbox), opens upwards when there is no room below, and is never cut off by a panel. Logic in `lib/filterMenu.js` (tested).
      "Rows per page" here and on the Audit Log is the same menu, small and with no "All" option (`PageSizeMenu`); being at
      the bottom of the window, it opens upwards. The Create Account form's Role and Blood bank / Hospital fields are the same menu as form fields
      (`id` for the label, a grey "Select a hospital…" placeholder until one is chosen, a red border when the server refuses
      it; Escape closes only the menu, not the form). So is the Manage box's facility field (Business Rule 17): the
      account's present facility is tagged "Current" in the list and, once another is chosen, "Moves X from A to B when you
      save." shows under it (`lib/manageAccount.js` `facilityMoveSummary`). Tab in an open menu moves on to the next control.
      No plain `<select>` is left in the Admin Console, nor on the blood bank Donors page (Business Rule 21). After
      Create, a filter that would hide the new account switches to show it, the facility one included
      (`stateAfterAccountCreated`). On a phone Role and Status share a line and Facility takes the next.
      Page sizes offered are only 10 and 13, the ones that fit a 768px-tall screen without
      scrolling (checked in headless Chrome at 1366×768, 720 and 680). After Create / Edit /
      Suspend / Activate the current page is fetched again and pulled back if it is now past the
      end. All of this logic is in `frontend/src/lib/userAccounts.js` and `lib/pagination.js`.
      **Sorting is on the column headers** (User, Role, Status, Joined; `aria-sort` on the sorted one): a new column
      starts A-Z, Joined newest first, and a second click flips it (`sortUserAccountsByColumn`). Columns: User (the
      administrator's own row marked "You", the email as the name's tooltip), Phone (`+232 76 900 001`,
      `lib/phoneDisplay.js` `formatPhoneForDisplay`, display only), Role, Facility, Status (a suspended row is greyed), Joined (`8 Dec 2026`, UTC,
      `formatJoinedDate`) and Manage. Every column but User is centred, heading and contents alike (User stays left, beside the
      initials); Phone is 164px so a whole number shows even where Windows draws digits wider. Fixed widths; where the table is narrower than 980px Joined steps aside, and under
      800px Phone too, so names are not cut. Rows stay one line, so 13 still fit 1366×768 and 1280×720 (checked).
    - **Unchanged:** ADMIN only (`/api/admin/**`); no password hash in any response
      (`AdminUserResponse` has no such field); create / edit / suspend / reactivate and their audit
      entries (Business Rules 14 and 17) behave exactly as before. No migration and no index were
      added: a "contains" search (`%text%`) cannot use an ordinary index anyway, and the table is
      small. Revisit (e.g. a trigram index) only if the account list grows into the tens of thousands.
23. **The Admin Console's Reports page is a read-only, citywide summary for ADMIN only — aggregates
    only, never a donor's personal details — and every figure on it is counted by the database.**
    Distinct from the Audit Log (Business Rule 17), which records what administrators did; Reports
    describes the state of the system. Five sections, each with its own "Download CSV".
    - **Endpoints** (`AdminReportController`, `ReportSummaryService`, package `com.bloodlink.admin.report`),
      all GET, all under SecurityConfig's `/api/admin/**` rule (any other role 403, no token 401):
      `GET /api/admin/reports/summary/stock`, `/summary/requests?from&to`, `/summary/donations?from&to`,
      `/summary/write-offs?from&to`, `/summary/donors`, and each of the five with `/export` appended for its CSV. The Dashboard's own routes
      (`/api/admin/reports/donations`, `/donations/total`, `/donor-registrations`, `/requests`, `/users`, and
      `/api/admin/dashboard/**`) are Business Rule 39's. A blood bank's own copy of this page is Business Rule 37.
    - **Counted by the database, never by loading rows** — every figure is a COUNT / SUM / GROUP BY
      query; Java only fills in the zero rows an aggregate leaves out (a group, status, urgency, month
      or bank with nothing in it) so every table always lists every row.
    - **Existing rules reused, never copied.** Stock status is `StockStatus.fromUnits` and its
      thresholds (`CRITICAL_BELOW` 15, `LOW_BELOW` 40), applied per bank and group to the usable units the
      database sums per (bank, group) (Business Rule 3). Usable, expired and expiring soon are
      `StockPolicy`'s (Business Rule 24), with `StockPolicy.EXPIRING_SOON_WINDOW_DAYS` (28) and the stock
      section's "today" from its UTC clock (`ReportSummaryService.stockDate`). Eligibility is `Donor.eligibilityCutoff(today)` —
      now the one place the 90-day cutoff date is computed, used by `Donor.getEligibilityStatus()`, the
      Donors roster (Business Rule 21) and this report alike (Business Rule 2); `ReportsIT` proves the
      database's eligible count equals `isEligibleToDonate()` applied donor by donor.
    - **Stock is USABLE stock only — reversed by Business Rule 24 (V19).** This section used to count
      units past their expiry date as stock, because the old Inventory screen did. Now an expired batch
      is not stock anywhere: its units are excluded from the total, from every group's and bank's figure
      and from "expiring soon" (usable units expiring within 28 days), and are reported only on their
      own, as **expired units awaiting discard** (`StockReport.pastExpiryUnits`, a name kept from before
      so the page needs no change; the CSV says "Expired units awaiting discard (not counted as
      stock)"). A bank's Critical count includes the groups it has no usable stock of at all (zero
      units), exactly as its own Inventory screen shows them. The status wording is the app's own —
      Critical / Low / Sufficient. The page says so too (Stage 4): "Total usable units", and under the
      expiring card "Not counted: N units already expired, awaiting write-off" (or "No expired units
      awaiting write-off") — it used to claim the expiring figure included them.
    - **Requests:** counted by `created_at` within the range. Fulfilment rate = FULFILLED ÷ (FULFILLED +
      REJECTED); PENDING and PARTIALLY_FULFILLED are still open and excluded, and CANCELLED is listed
      and counted as raised but excluded too (Business Rule 35: the banks never answered it). With nothing decided the
      rate is null and the page and CSV say **"No data"** — never 0% or NaN. "Filled by more than one
      bank" counts requests whose contribution rows (Business Rule 20's source of truth) name two or
      more distinct banks, whatever their status now. **"By blood group" is units contributed, not requests
      raised** (changed in December 2026): the sum of `units_contributed` per requested group, counted by each
      contribution's own `contributed_at` within the range (`BloodRequestContributionRepository.sumUnitsByBloodTypeInRange`),
      while every other request figure is still counted by the request's `created_at`. The page and the CSV head it
      "Units contributed by blood group".
    - **Donations:** counted by `donation_date` within the range — per calendar month (every month in
      the range, zero-filled), per blood bank (every bank) and per tested blood group (Business Rule 4).
    - **Donors:** total `Donor` rows, eligible now, in 90-day recovery (total − eligible), and per
      profile blood group plus "Unknown" for donors not yet typed. Note the total counts donor
      *profiles*, so it can differ from the number of DONOR *accounts* if an account has no profile.
      `eligibleByBloodType` counts the eligible donors of each group with the same cutoff
      (`DonorRepository.countEligibleByBloodType`), so the groups add up to the eligible total.
    - **Further figures (December 2026, step 2 of the redesign)**, all counted by native SQL in one place,
      `ReportInsightQueries` (`com.bloodlink.admin.report`), which both this page and Business Rule 37 call with a bank id
      or none:
      - **Requests:** `medianHoursToFill`, the median of `closed_at − created_at` over FULFILLED requests raised in the
        range (a median, so one request left open for a month does not swamp the rest; null when none was fulfilled);
        `urgency` (per ROUTINE / URGENT / EMERGENCY: raised, fulfilled, rejected, the fulfilment rate by Business Rule 23's
        formula and the median time to fill); `byMonth` (every month: raised by `created_at`, filled by the `closed_at` of
        FULFILLED requests); `demandByBloodType` (units requested against units received from every bank, by the group
        requested — **CANCELLED requests are left out**, since their remainder was withdrawn, not left unmet);
        `byHospital` (every hospital, busiest first: requests, fulfilled, rejected, units asked and received, cancelled
        ones again left out of the units); `unitsByBank` (citywide only: each bank's units contributed by
        `contributed_at` in the range — its share; null in a bank's report).
      - **Donations:** `firstTimeDonations` (a donation with no earlier donation by that donor **at any bank**; two on the
        same date are told apart by id), `uniqueDonors`, `firstTimeByMonth` (repeat = the month's total minus it) and
        `appeals` (`AppealSummary`). Nothing records an appeal being sent, only one DONATION_APPEAL row per donor reached,
        written milliseconds apart; so **rows of one bank and group more than 60 seconds apart start a new appeal**
        (`APPEAL_GAP_SECONDS`; the Business Rule 12 cooldown keeps real appeals at least 5 hours apart). Reached = rows,
        accepted = `accepted` rows (Business Rule 25). Appeals with no blood type (some V21 could not attribute, and the
        demo seed's) count in the totals and in no group.
      - **Write-offs** (`WriteOffReport`, a fifth section, Business Rule 24's `batch_write_offs` by `written_off_at` in
        the range): total units and entries, by reason (all five, with the Audit Log's labels), by blood group, by bank
        (citywide only) and by month.
      The response records gained these fields at the end; `ReportCsv` writes every one of them (the requests file adds the
      time to fill, urgency, months, demand, hospitals and bank shares; the donations file first-time and repeat donations,
      unique donors, first-time by month and the appeals table; the donors file an eligible column; `bloodlink-report-write-offs-<from>-to-<to>.csv`
      is new). Tested in `ReportsIT` (`requestInsightsGiveFillTimesUrgencyMonthsDemandHospitalsAndBankShares`,
      `aBanksRequestInsightsCoverOnlyTheRequestsItContributedTo`, `donationInsightsCountFirstTimeDonorsAndAppealsCitywideAndForOneBank`,
      `writeOffsAreCountedByReasonGroupBankAndMonthAndABankSeesOnlyItsOwn`, `eligibleDonorsPerGroupAddUpToTheEligibleTotal`).
    - **Date range:** `from` / `to`, ISO dates, both inclusive, in UTC (Sierra Leone's own time).
      Default: the 1st of the month five months back until today — six calendar months (the Dashboard's trend
      charts no longer follow it: they show January–December 2026, Business Rule 39).
      **A 400 naming the field, never corrected:** a malformed date (that field), `from` after `to`
      (`from`), longer than five years (`to`). Stock and Donors are "as of today" and take no range.
    - **No personal donor data, anywhere.** The response records (`ReportDtos`) have no field that
      could hold a name, phone, email, address or date of birth — `ReportSummaryServiceTest` scans
      them — and `ReportsIT` checks a seeded donor's details appear in no section and no CSV.
    - **CSV, built on the server** from the same objects the page shows (`ReportCsv`): UTF-8 with a
      byte-order mark (so Excel reads it as UTF-8), CRLF rows, every text cell quoted with inner quotes
      doubled, numbers bare. **Formula injection defused:** a text cell starting with `=`, `+`, `-`,
      `@`, tab or carriage return is prefixed with an apostrophe so a spreadsheet shows it as text —
      facility names are typed by administrators. Named `bloodlink-report-<section>-<from>-to-<to>.csv`
      (or `-<date>.csv` for Stock and Donors), served as an attachment. SecurityConfig's CORS now
      exposes `Content-Disposition` so the page can read that file name from another origin.
    - **Exports are not audit-logged.** Recording "administrator exported report X" would need a new
      action in `audit_log_action_check` and a target-less case in `audit_log_target_matches_action`
      (both V12/V14 constraints) — a migration, so it was skipped as out of scope. Revisit with the
      owner if exports need to be traceable.
    - **No migration and no index added.** The aggregates scan small tables; the donations index V1
      already has (and V17 kept) is unchanged.
    - **Frontend** (`frontend/src/pages/AdminReports.jsx`, charts in `components/ReportCharts.jsx`, logic in
      `lib/reports.js` and `lib/reportCharts.js`, both tested): opened from the Reports sidebar link. **Redesigned in
      December 2026** (the bank portal shows the same page, Business Rule 37). Top to bottom:
      - **A toolbar that stays at the top while the page scrolls:** period shortcuts (Last 30 days, Last 3 / 6 / 12 months,
        This year — "months" are calendar months, this one included, as the server's default is — and Custom, which opens
        From / To with Apply, checked in the browser with the server's three rules first); **Compare with previous period**,
        on by default; **Print**; and a line naming the dates and the period compared with. Stock and Donors are "as of
        today" and ignore the period.
      - **Four headline figures for the period** in the portals' summary-card colours (`summaryCards.css`): Donations
        collected (with a small monthly trend), Units supplied to hospitals (the sum of "units contributed by blood group"),
        Requests raised and Fulfilment rate. Each shows its change against **the previous period of the same number of
        days, ending the day before** (`previousRange`), fetched as the same two reports for those dates: a whole percentage
        ("▲ 18%"), "Up from 0" rather than an infinite percent, and the rate in percentage points ("▼ 4.2 pts"; "Nothing to
        compare" when either period decided nothing) — `describeChange`, `describePointsChange`.
      - **Donations** (monthly trend with the previous period as a grey line month for month, then by blood group and by
        bank), **Hospital requests** (four figures, one bar of outcomes — Fulfilled, Partly filled, Pending, Rejected,
        Cancelled, each part's share inside it — then units supplied by blood group and requests by urgency), **Stock** (four
        figures, then a grid of usable units by bank and blood group, each cell tinted and marked Critical / Low / Sufficient,
        with an "All blood banks" row; the stock report's `StockBankRow` gained `groups` for it, and its CSV the same grid)
        and **Donors** (three figures, who can donate today, donors by blood group).
      - **Step 2 added** (same page, both portals): in Donations, "Who gave" — first-time donors, repeat donations and
        different donors, first-time (green) against repeat (navy) per month, and **Donation appeals** (sent, reached, said
        they could donate, and by group when the appeals carry one). In Hospital requests, a fourth figure **Typical time to
        fill** (`formatHours`, with the emergencies' time under it) in place of the old urgency bars; raised against filled per
        month; units requested against received by group; a **By urgency** table (requests, a bar for the fulfilment rate, time
        to fill); a **By hospital** table and, citywide, **Each bank's share** of the units given (`bankShareParts`, a bank's
        colour following its name, not its rank). A new **Write-offs** section after Stock (units written off, the share that
        had expired, the main reason, groups affected; by reason in `writeOffReasonColour`'s colours, by group, per month,
        and citywide by bank). In Donors, registered against eligible today per group, and **Donors against demand**: per
        group, eligible donors today for each unit requested in the period, thinnest cover first and marked red
        (`donorsAgainstDemand`, `thinnestCover`). New chart parts in `ReportCharts.jsx`: `GroupedColumns` (two series side
        by side, with a legend and a table), `MetricTable`, `ShareBar`, `DotLabel`. Pairs drawn side by side were checked
        for colour-blind separation (green beside red was not, so repeat donations are navy).
      - **The charts** are drawn by hand in SVG and HTML (no chart library): thin marks with rounded ends, hairline grids,
        values beside the marks, a tooltip on hover and keyboard focus (the trend steps month by month with Left / Right),
        and a **Chart / Table** switch on every chart, so no figure depends on colour or hover. Colours are the app's, the
        outcome colours checked for colour-blind separation ("Partly filled" is a brighter blue, `#2F6DB5`, for that).
      - **Print / Save as PDF** prints the report alone on A4 (everything around it removed by the page's print styles), with
        a printed heading naming the scope, the dates, the comparison and the day printed.
      Each section still loads on its own, with its own loading, empty and error-with-Try-again state, and a new period keeps
      the last figures on screen, dimmed, until the new ones arrive. The CSV is fetched with the token (`api/client.js`
      `apiDownload`) and saved as a file.
24. **Stock is held batch by batch, each batch with its own expiry date, and only USABLE stock is ever
    counted, shown as available, judged or issued.** Replaces Business Rule 7's one row per (bank,
    group) with a single merged date, which counted expired blood as stock everywhere, gave fresh stock
    stale dates, could not issue earliest-expiry-first, and had no way to record a discard. Schema:
    `V18` (tables), `V19` (cutover). The definitions, owned by `StockPolicy` (`com.bloodlink.stock`)
    and used by every screen, rule, alert and report — the frontend is sent results, never the rules:
    - **Today** is the UTC date from the injected `Clock` (`TimeConfig`, `Clock.systemUTC()`; Sierra Leone
      is UTC+0, so it is also the local date). Only stock code reads that clock; other `LocalDate.now()`
      calls are unchanged. Every stock query takes `:today` as a parameter — none reads the database's
      own `current_date` — so every figure agrees on the date, and tests can move it.
    - **Expired:** `expiry_date < today`. The expiry date is the **last usable day, inclusive**: a batch is
      usable through the whole of it and expired from 00:00 UTC the next day.
    - **Usable:** `expiry_date >= today` with units remaining. A group's usable units are the sum over
      its usable batches. `InventoryItemResponse.unitsAvailable` is usable units; `expiryDate` is the
      earliest expiry among usable batches (null if none).
    - **Expiring soon:** usable and `expiry_date <= today + 28` (`EXPIRING_SOON_WINDOW_DAYS`), today
      included, counted batch by batch — only the units that really expire soon, never a whole group
      because its earliest batch does. Already-expired units are never "expiring soon".
    - **Expired units are shown, never counted:** reported as `expiredUnits` (inventory rows and summary)
      and `pastExpiryUnits` (Admin Reports), "awaiting discard" — discarded with the write-off action below.
    - **The new-request alert reads usable units per bank** (`BatchStockService.usableUnitsByBank`, one grouped query):
      a bank is alerted when it holds at least 1 usable unit of the group, and the figure in its message is its usable
      units only, so expired units can neither earn a bank the alert nor raise the number it is told (Business Rule 20).
    - **Writing stock off (Stage 3).** `POST /api/inventory/{bank}/batches/{batch}/write-offs` with
      `{ units, reason, note? }` takes units off one batch and records why (`BatchWriteOffService`).
      **Who:** the bank's own active BLOOD_BANK_STAFF only, by the same `InventoryService` rule as Add New
      Batch (`requireStockChangeAccess`). **ADMIN is refused (403)**, expired batches included (Stage 3b,
      Business Rule 8), by SecurityConfig and again in that rule, before any bank is looked up or anything
      written; ADMIN keeps read access to the batch list and history. Hospitals and donors are refused by
      SecurityConfig (403), no token is a 401, staff naming another bank a 403, and a batch of another
      bank asked for under the caller's bank is a 404 like a missing one. **What:** `units` from 1 up to the
      batch's units remaining; `reason` one of EXPIRED, DAMAGED, FAILED_TESTING, DATA_ENTRY_ERROR, OTHER
      (matched exactly; anything else a 400 on `reason`); `note` optional, ≤ 500 characters, blank stored
      as none, **required for OTHER** (a 400 on `note`) — `BatchWriteOff.problemWithNote`, one copy shared
      with the entity. More units than remain, or a batch with none left, is a **409** naming the units
      left, never silently reduced (the same reasoning as Business Rule 20's "more than the bank holds").
      **Expired batches may be written off** — the main use. **How:** the batch row is locked with
      `BloodInventoryBatchRepository.lockById` (PESSIMISTIC_WRITE, i.e. `FOR NO KEY UPDATE`, the mode a
      contribution's batch lock uses; read back in `BatchWriteOffIT`), and the remaining units are judged
      only after the lock is granted. A write-off takes that one lock and no other, so it can never deadlock
      with a contribution (request first, batches second); `PartialFulfilmentRaceIT` races the two for one
      batch and exactly one wins, never more units out than were there. The deduction, the
      `batch_write_offs` row and the STOCK_WRITTEN_OFF audit entry (Business Rule 17) are one transaction,
      all stamped with one instant from the injected `Clock` (the batch's `last_updated` too, via
      `BloodInventoryBatch.deductUnits(units, at)`). If the batch was usable, usable stock falls and
      `notifyStockCrossing` runs exactly as after a contribution, so a write-off that takes a group into Low
      or Critical raises a LOW_STOCK_ALERT; writing off expired units changes no stock figure and alerts
      nobody. **Answers 201** with `{ writeOff, batch }` — the entry in the batch history's `writeOffs`
      shape, and the batch as it now stands. Nothing is undone or bulk-discarded: one batch per call.
    - **New stock is always a new batch.** Add New Batch (`MANUAL`) and Record Donation (`DONATION`,
      linked by unique `donation_id`, carrying the donation's units) each create one; nothing is merged.
      **An entered expiry must be today or later and at most 365 days away**
      (`StockPolicy.MAX_ENTERED_EXPIRY_DAYS`): anything else is a 400 on `expiryDate` with nothing
      written — Add New Batch's required date and Record Donation's **optional** `expiryDate` alike. With
      no date, a donation's batch expires donation date + `DONATION_SHELF_LIFE_DAYS` (42, provisional).
    - **First expiry, first out.** A contribution takes the earliest-expiring usable batch first, then
      the next (ties by id in PostgreSQL's unsigned uuid order — `FefoAllocator.compareAsPostgres`, so
      the order Java allocates in is the order the database locks in); see Business Rule 20 for the
      locks and allocations. Expired or empty batches are never allocated, even if passed in.
    - **Provenance of migrated batches.** V19 turned every old row with units > 0 into one `MIGRATED`
      batch reusing the row's id, with received = remaining = the old count and received_at /
      last_updated = the old last_updated. Its expiry is the old merged "earliest of" date, so it is
      conservative (may say good units expire sooner, never later) and should be checked against the
      bag labels; the real per-batch split is not recoverable. Old rows with 0 units became no batch,
      listed in the migration output (`DB: V19: skipped …`). Batches already expired at the cutover are
      stamped `expiry_noticed_at`. V19 refuses to run (one transaction, nothing changed) on negative units
      or a non-empty batch table, verifies per-bank, per-group totals before finishing, and renames the
      old table to `blood_inventory_pre_batches`, which V24 dropped.
    - **Batch detail is for the bank's own staff and ADMIN only.** `GET /api/inventory/{bank}/batches`
      (live batches — any units left, expired included — optional `?bloodType=`) and
      `GET /api/inventory/{bank}/batches/{id}` (one batch: state, days to expiry, source, donation, and
      where its units went — issues to requests by hospital, and write-offs). SecurityConfig refuses
      hospitals and donors (403) before the service; staff of another bank are refused in
      `InventoryService` (403); a batch asked for under the wrong bank is a 404 like a missing one.
      **Hospitals never see batch-level detail**: their availability view reads the per-group totals
      only, whose first six JSON fields are unchanged (`InventoryApiContractIT` pins them).
    - **Known limits:** usable stock falls at midnight UTC with no event, so no low-stock alert fires for
      an expiry (staff hear about expiring and expired batches from Business Rule 26's daily notices, which
      judge no threshold; units written off are reported in the Reports page's Write-offs section, Business Rule 23); stock edited directly in the database raises no
      alert (as before). The batch list shows batches with units left only, so a batch emptied by issues or
      write-offs can no longer be opened from the Inventory page (its history is still in the API).
    - **Frontend (Stage 4).** The Inventory table shows, per group, the server's figures only — usable units,
      `expiringSoonUnits`, `expiredUnits` (red when above 0) and a "View N batches" button (`batchCount`); the
      panel head says how many expired units are waiting to be written off (a red or green chip). Same columns, wording,
      solid status badges and buttons as before, restyled lightly in December 2026: a card edged like the chart cards, a
      grey heading strip, hairline rows that tint under the pointer, a dot in the level's colour beside each group, usable
      units in bold, expiring units in amber. Above it (December 2026, the four summary
      cards unchanged) two chart cards (`components/InventoryStock.jsx`, styles `inventory.css`, figures
      `lib/inventoryStock.js`, tested): **the stock trend** (December 2026, the project owner's choice, replacing a column
      chart of usable units by group that the table below already gave: this bank's usable units at the end of each of the
      last 30 days as a navy line with a light area, all groups or one from a blood group menu, with the Low and Critical
      lines when one group is shown, today's figure and the change since the first day under the title, the lowest day
      underneath, and a day's figure on pointing or with the arrow keys; Business Rule 44's stock-trend endpoint) and **Stock health** (a donut of usable units by level, then each level
      with its groups, units and share). **The table never scrolls:** from 1025px wide it takes the height its eight rows
      need and the chart cards take what is left (rows of about 33px at 720px tall); where its card is under 900px wide
      (a tablet) Last Updated steps aside; on a phone (640px and under) it slides sideways inside its card, as before.
      Checked at 1920×1080, 1366×768, 1280×720, 1100×720, 820×1180 and 390×844. The browser no longer works anything out from dates. The button opens `BloodBankBatches.jsx`: one card per batch (units left of
      received, expiry date with "Expires in 5 days" / "Expired 3 days ago", state badge, source), expired
      batches holding units in red with a line asking for a write-off; each card opens its **history**
      (issues to hospitals, write-offs) and, for bank staff only, the **write-off form**: units (1 to what
      is left), reason (the five, labelled as the audit log words them, each with a one-line hint), note
      (500-character counter, required for Other), then a confirmation step saying it cannot be undone.
      An expired batch's form starts filled in (all its units, reason Expired). 400s land under their field,
      a 409 shows the server's sentence and re-reads the batch and the totals; success re-reads both. The
      form's checks live in `lib/batchStock.js` (tested) and mirror the server's; the server still decides.
      Add New Batch, Record Donation and Write off show only for BLOOD_BANK_STAFF (ADMIN is routed to the
      Admin Console and never reaches this page; hospitals read the per-group totals only).
25. **A donor can accept a donation appeal, and the bank that sent it is told.** "Respond" on the Donor
    Portal's appeals panel used to do nothing. Schema: `V20`–`V22` (columns on `notifications`, see its
    schema section); built by the other project member and merged on 2026-10-24.
    - **`POST /api/notifications/{id}/accept`**, DONOR only (SecurityConfig, matched before the general
      notifications rule; any other role 403). `NotificationService.acceptAppeal`: the notification must
      be a DONATION_APPEAL addressed to the caller — another user's id, or any other type, is a 404 like a
      missing one. Answers with the notification, now `accepted` and `read`.
    - **An ineligible donor cannot accept (409, nothing written)** — read from `Donor.isEligibleToDonate()`,
      the same Business Rule 2 calculation every other eligibility gate uses. The Donor Portal hides the button
      (now "I can donate", Business Rule 40) for an ineligible donor, and on a 409 re-reads the profile so the button
      disappears.
    - **Accepting is a statement of intent, nothing more.** It books no slot, reserves no stock and changes
      no eligibility; the donation is still recorded by bank staff when the donor arrives (Record Donation).
      Acceptance is not withdrawable.
    - **Every ACTIVE BLOOD_BANK_STAFF account assigned to the sending bank gets a DONATION_APPEAL_ACCEPTED
      notification** (the same recipient query as a low-stock alert) ("<donor name> accepted your appeal for O+."), routed by the appeal row's
      `source_blood_bank_id` — never by parsing the message. Written in the same transaction as the
      acceptance, like every other notification, then pushed.
    - **Idempotent, and exactly one staff alert per acceptance.** The row is locked
      (`NotificationRepository.findByIdAndRecipientIdForUpdate`, PESSIMISTIC_WRITE) and
      `acceptance_alert_sent` records that the alert went out, so a double click or a retry sends nothing
      twice; a retry also repairs an acceptance recorded before alerts existed (what V22 did in bulk).
      An appeal with no `source_blood_bank_id` (one V21 could not attribute) is still accepted, but alerts
      nobody.
    - **Answering either way with a note: `POST /api/notifications/{id}/respond` `{ decision, reason }`** (V36, the
      route the Donor Appeals page uses since Business Rule 40; `/accept` above is kept). DONOR only (SecurityConfig, as
      `/accept`). `decision` is `ACCEPTED` or `DECLINED` (any case), `reason` 5–500 characters after trimming; otherwise a
      400. Accepting still needs an eligible donor (409); declining does not. `NotificationService.respondToAppeal`
      locks the row as `/accept` does and records the answer only once: an appeal already answered (or already
      accepted through `/accept`) is returned unchanged, nothing sent again. A first answer stores `appeal_response` and
      `appeal_response_reason`, sets `accepted` to whether it was a yes, marks the row read and, when the appeal carries
      its bank and group, sends the bank's active staff **DONATION_APPEAL_ACCEPTED for either answer** ("<donor name>
      accepted your appeal for O+. Reason: …" or "… declined your appeal for O+. Reason: …"). A decline leaves
      `appealAccepted` below false, so the Inventory row's "Donor Responded" still means a yes.
    - **The Inventory row shows "Donor Responded".** `InventoryItemResponse.appealAccepted` (appended after
      `batchCount`, so the contract fields Business Rule 24 pins are unchanged) is true when the group has a
      running cooldown (Business Rule 12) and a donor accepted an appeal sent at or after that cooldown's
      `last_sent_at` (`NotificationService.acceptedAppealTimes`). The button stays disabled exactly as
      before — acceptance changes no appeal rule. Wording lives in `frontend/src/lib/appealStatus.js`. The
      Inventory screen refreshes on a DONATION_APPEAL_ACCEPTED push.
    - **Every portal re-reads its notifications every 30 seconds** (`useNotifications`), so a staff member
      whose socket dropped still sees an acceptance — the socket stays an accelerator, the row the record.
    - **Known limits:** the demo seed's three appeals (`V905`) are inserted after V21's back-fill, so they
      carry no source bank and accepting one in the demo alerts no staff; an appeal can be accepted however
      old it is.
    - **Migration renumbering:** this feature was written as V18–V20 on code older than the batch-stock
      work, colliding with V18/V19 (batch stock, already applied to `bloodlink_dev`) and the V20 reserved for
      dropping `blood_inventory_pre_batches`. It was renumbered V20 / V21 / V22 with contents unchanged, and
      the drop became V23, then **V24** (Stage 6) since Business Rule 26 took V23. None of the three touches stock tables. The applied V18/V19 files
      and `V19CutoverMigrationIT` (which migrates only up to V19) still say "V20": left as they are, since
      editing an applied migration changes its checksum and Flyway would then refuse to start on
      `bloodlink_dev`. The stale table comment went with the table when V24 dropped it.
26. **Every day, a blood bank's active staff are told which of its batches expire in 7 days, and which
    have expired and still hold units.** The project owner's decisions, final. Schema: `V23` (the two
    notification types only; no table or column).
    - **Seven-day reminder (BATCH_EXPIRY_REMINDER), informational only:** a usable batch with units left
      that is exactly 7 days from its expiry date (`BatchStockService.EXPIRY_REMINDER_DAYS`) is listed
      once — "2 batches at X will expire on 31 Oct 2026: O+ (5 units), A- (1 unit)." It never tells staff
      to remove anything. **Separate from Business Rule 24's 28-day "expiring soon"**, which is unchanged.
    - **Expired notice (BATCH_EXPIRED):** from the day **after** the expiry date (expired under Business
      Rule 24: `expiry_date < today` UTC), a batch still holding units is listed every day until it has
      none left — "2 batches at X have expired and still hold units. Please write them off: O+ (5 units,
      expired 21 Oct 2026), …". Nothing is sent on the expiry date itself, a written-off (or issued-out)
      batch drops out, and a batch with 0 units is never listed by either notice. Batches V19 stamped as
      already expired at the cutover are included: they still need writing off.
    - **At most one notice of each type per bank per UTC day, listing all its batches**, sent to that
      bank's **ACTIVE** BLOOD_BANK_STAFF only (`UserRepository.findByRoleAndBloodBankIdAndStatus`) — no
      suspended staff, administrators, hospital staff or donors. (Every other notification type now
      goes to active accounts only as well.) Each row is a normal Notification —
      written first, pushed after commit, re-read by the 30-second poll — with `source_blood_bank_id` set to
      the bank and `created_at` from the injected Clock.
    - **The job** (`BatchExpiryNotificationJob`, enabled by `@EnableScheduling` in `SchedulingConfig` — the
      only scheduled task) runs at `bloodlink.expiry-notifications.cron`, default `0 0 6 * * *` read in UTC,
      and **also once at startup if today's time has already passed**, so a server that was off at 06:00
      (a laptop) still sends that day's notices. `bloodlink.expiry-notifications.enabled=false` removes it;
      `application-test.properties` does, since a startup run would write outside any test transaction.
      The date judged comes from the injected `Clock`, never the system clock. Each bank is its own
      transaction (`NotificationService.notifyBatchExpiry`), so one bank failing is logged and the others
      still run.
    - **No duplicates, no migration for the record.** In one transaction per bank: lock the bank row
      (`BloodBankRepository.lockById`), then send a type only if no notice of that type exists for the bank
      with `created_at` inside today (`NotificationRepository.existsForBankBetween`). So a second run the
      same day — a restart, or two servers — sends nothing. The reminder's once-per-batch record is the
      existing `expiry_noticed_at` column (V18, unused until now), stamped by a one-column bulk update so it
      can never overwrite a concurrent stock change nor touch `last_updated`.
    - **Catch-up after downtime:** a reminder due on a day the job did not run is sent by the next run, as
      long as the batch was already in stock on its seventh day before expiry (received on or before
      expiry − 7, UTC) and is still usable with units. A batch entered with fewer than 7 days left never gets
      one (staff entered that date themselves). Batches caught up with different dates read "will expire
      within 7 days" and each carries its own date. A bank with no active staff gets nothing and nothing is
      stamped, so the reminder still reaches staff assigned later. A missed day's expired notice is not
      repeated — the next day's lists the same batches.
    - **Frontend:** the bell lists every type; since Stage 4 the reminder has an amber dot and the expired
      notice a red one (`NotificationBell.jsx`), and either one arriving re-reads the Inventory page quietly,
      as a low-stock alert does (`lib/batchStock.js` `refreshesInventory`).
27. **The first administrator is created from startup settings, and every password someone else set must be
    replaced at the first sign-in.** Before this rule a fresh database had no way in at all (the first ADMIN was
    inserted by hand), and the password Business Rule 14 shows the administrator stayed usable indefinitely by
    whoever saw it. Schema: `V25` (`users.must_change_password`).
    - **Bootstrap (`BootstrapAdminService`, run at `ApplicationReadyEvent` by `BootstrapAdminRunner`).** Four
      environment variables — `BLOODLINK_BOOTSTRAP_ADMIN_PHONE`, `_NAME`, `_EMAIL`, `_PASSWORD` (also readable
      as `bloodlink.bootstrap-admin.phone|name|email|password`). **Email is the fourth setting by the owner's
      decision**: V13's `users_email_required_for_staff` requires one for every non-DONOR, and was not relaxed.
      In one transaction: take a PostgreSQL advisory lock (`UserRepository.waitForAdvisoryLock`,
      `pg_advisory_xact_lock`, held until commit), then —
      1. **any ACTIVE ADMIN exists → nothing at all**, settings ignored (an INFO line says so if any are set). No
         existing account is ever changed, reset or reactivated.
      2. a setting unset or blank → nothing created; **a WARN line** names the variables, the missing ones and
         the README section. The application starts normally.
      3. phone through `PhoneNumber.normalize`, email through `EmailAddress.normalizeOptional`, name ≤ 255,
         password through `PasswordPolicy.problemWith` (Business Rule 30, the rule registration and password
         changes share) — any refusal is an ERROR line naming the variable, nothing created.
      4. a phone or email already belonging to any account (a suspended administrator included) → ERROR,
         nothing created.
      5. otherwise one ADMIN: ACTIVE, BCrypt hash, `must_change_password` true, audited as **ACCOUNT_CREATED with
         the new account as both actor and subject** (V14's one-target CHECK allows it; no constraint changed),
         details "… from the startup settings, because no active administrator existed."
      **Concurrent starts:** the advisory lock makes a second server wait, then find the first one's
      administrator — never two, even with different settings (`BootstrapAdminRaceIT`, and rehearsed with two
      real servers on one empty database). **The password is never logged:** `BootstrapAdminSettings.toString`
      hides it, refusal messages never include it, and the runner logs only an unexpected exception's type,
      since a database error can quote the row. An unexpected failure is logged and the app still starts.
      `bloodlink.bootstrap-admin.enabled=false` removes the runner; `application-test.properties` sets it.
      Documented with placeholders only (`application.properties.example`, `backend/.env.example`, README).
    - **Forced change.** `must_change_password` is set by `AdminUserService.createStaffAccount` (all three roles)
      and by the bootstrap; self-registered donors and every pre-V25 account are false. Login still succeeds and
      `AuthResponse.user.mustChangePassword` (also on `GET /api/users/me`) tells the frontend.
      **While it is true the server refuses everything except `GET /api/users/me`, `PATCH /api/users/me/password`,
      `POST /api/users/me/session` (Business Rule 47's renewal, so the screen is not signed out while in use)
      and the public endpoints** (`/api/auth/login`, `/api/auth/register`, `/api/health`, which never read a
      token) — a **403 with `code: "PASSWORD_CHANGE_REQUIRED"`** (`ApiError.code`, absent on every other error),
      answered by `JwtAuthenticationFilter` before any rule or controller (`PasswordChangeGate` holds the list).
      The same lookup that enforces suspension reads the flag (`UserRepository.findAccessById`, one query by
      primary key), so nothing extra per request. **The STOMP CONNECT is refused** too
      (`StompAuthChannelInterceptor`). Signing out is client-side (a stateless JWT has nothing to revoke), so it
      is always possible — by the owner's decision no logout endpoint was added.
    - **Lifting it:** Business Rule 16's password change, unchanged — current (temporary) password required
      (401 on `currentPassword` if wrong), new one meeting Business Rule 30 and different (400) — now also clears the flag. Since
      Business Rule 32 the token used for the change stops working with it, and the answer carries **a fresh token that works
      everywhere straight after** (except where Business Rule 46's recovery key gate still holds an account with no key).
    - **Frontend:** `App.jsx` shows only `pages/SetOwnPassword.jsx` while `user.mustChangePassword` is true — no
      portal, so no socket either — with a Sign out button; on success it updates the stored session and opens
      "Make your recovery key" when the account has no key (Business Rule 46, the password just chosen handed over in memory
      so it is not asked again), otherwise the normal portal. A reload keeps the gate (the flag is in the stored user). Checks in
      `lib/passwordChange.js` (tested), mirroring the server's.
    - **Known limits:** an account created before V25 with an administrator-shown password is not flagged; a
      flagged account whose temporary password is lost must be recreated (as Business Rule 14 already says).
28. **A donor's profile blood group comes from the blood bank's test.** The project owner's decisions, final.
    Registration is unchanged: a donor may choose a group or "I don't know yet" (null). The group blood bank staff
    record from a test is the source of truth for the profile. Schema: `V26` (the audit action only; no column).
    All of it lives in `DonorBloodGroupService` (`com.bloodlink.donor`).
    - **Record Donation updates the profile** (`DonationService`, same transaction, donor row locked by
      `findByIdForUpdate`): an empty profile group is set to the tested group; the same group changes nothing and
      writes no audit entry; a **different** group replaces the profile's only when the request carries
      `confirmBloodGroupChange: true`. Without it: **409 with `code: "BLOOD_GROUP_CHANGE_UNCONFIRMED"`** ("This
      donor's profile says A+, but the tested group is B+. Confirm the change …") and **nothing is written, not even
      the donation** — checked after the eligibility check and before the first write. The donation row still keeps
      the tested group exactly as before (Business Rule 4). The receipt's `profileBloodTypeUpdated` says whether the
      profile changed. `ConflictException` gained an optional code for this, sent as `ApiError.code`.
    - **Manual correction after a test, no donation: `PATCH /api/donors/{donorId}/blood-group`** with
      `{ bloodType, note }`. **ACTIVE BLOOD_BANK_STAFF of any bank, for any donor** (donors are city-wide), through
      `ActingBankResolver.resolveForStockChange` before anything is read; ADMIN, hospital staff and donors are a 403
      (SecurityConfig, matched before `/api/donors/**`, and again in the service); a suspended account's token is
      already a 401 at the filter. `note` is required (not blank) and at most 500 characters (400 on `note`); the
      same group as now is a 400 on `bloodType`; an unknown donor a 404. The donor row is locked as for a donation.
      Answers `{ donorId, fullName, previousBloodType, bloodType }`.
    - **Every profile change is audited as DONOR_BLOOD_GROUP_UPDATED**, in the same transaction: actor the staff
      member, target the donor's user account (`target_user_id`, like the ACCOUNT_ actions — `AuditAction.isAccountAction`
      includes it), `created_at` the time, and details such as "Blood group changed from A+ to B+. Source: donation
      at X." / "Blood group set to B+ (none was recorded before). Source: manual correction by staff of X. Note: …".
      The Admin Audit Log labels it "Blood group" (amber) with subject kind "Donor".
    - **Appeals follow at once.** `DonorRepository.findByBloodTypeWithUser` matches the profile group, so a donor
      with none receives no appeal; once a group is set they receive appeals for it, subject as always to Business
      Rule 2's eligibility (a donor typed by their first donation is in recovery for 90 days, so is counted in the
      reach preview's `donorsInRecovery` until then) and to the active-account rule.
    - **Frontend.** Record Donation (`BloodBankInventory.jsx`): with no group on file it says "This donor's blood
      group will be saved to their profile."; with a different tested group it warns before saving, and Record
      Donation opens a confirmation step ("Change X's blood group from A+ to B+ and record this donation?"); the
      flag is sent only from that step. A coded 409 (the profile changed since the lookup) re-reads the donor. The
      Donors page has an "Edit blood group" button per row: group, required note (500 counter), then "Change X's
      blood group from A+ to B+?" or "Set X's blood group to B+?". The Donor Portal shows "Not recorded" and "Your
      blood group isn't recorded yet. Visit a blood bank to be tested, and it will be added after your first
      donation." when there is none. Wording and checks in `lib/bloodGroup.js` (tested).
    - **Known limits:** the confirmation is a yes/no flag, not "I confirm replacing A+": if another staff member
      changes the profile between the lookup and a confirmed submit, the confirmed donation still replaces it (both
      changes are audited). A donor is not notified when their group is set or changed.
29. **An eligible donor books a donation visit: one blood bank, one date and one time.** The project owner's
    decisions. No capacity limits; **a booking never changes stock.** Schema: `V27`
    (`donation_bookings`, three notification types) and `V40` (an exact time replaced "morning or afternoon", December
    2026, the project owner's request: a half-day was too broad). Package `com.bloodlink.booking` (`DonationBookingService`).
    "Today" is the UTC date from the injected `Clock` everywhere in this rule.
    - **Who may book: ACTIVE donors ELIGIBLE TODAY** (Business Rule 2, `Donor.isEligibleToDonate()`). The Donor Portal
      shows "Book a Donation" only to an eligible donor without an open booking; the server refuses anyway: an
      ineligible donor is a 409 naming the date they may book from, a suspended one is a 401 at the filter (and a 403
      in the service), any other role a 403 (SecurityConfig `/api/bookings/**` DONOR only, and the service).
    - **What: `POST /api/bookings` `{ bloodBankId, bookingDate, visitTime }`** → 201. The date must be today to today
      + 30 (`MAX_DAYS_AHEAD`), else a 400 on `bookingDate`. `visitTime` is "HH:mm", 24-hour, Sierra Leone time (UTC):
      **every half hour from 08:00 to 16:00**, and for a visit today later than now — one rule, `VisitTimes`
      (`com.bloodlink.booking`), held in the database too by V40's CHECK. A 400 on `visitTime` otherwise: "Choose a
      time" (missing or not a time), "Choose a time between 8:00 am and 4:00 pm", "Choose a time on the hour or at half
      past", "That time has already passed today. Choose a later time or another day". Any number of donors may book the
      same time (no capacity limits). An unknown bank a 404. **One open booking per donor:** a second is a 409 (and V27's partial unique index guards
      it); the donor row is write-locked (`DonorRepository.findByUserIdForUpdate`, the lock Record Donation takes) so
      booking, cancelling and a donation for one donor never interleave. An open booking whose date has already
      passed (the daily job has not reached it yet) is closed as MISSED instead of blocking the new one.
    - **`GET /api/bookings/me`** → the donor's open booking dated today or later, or **204**. **`POST
      /api/bookings/me/cancel`** → cancels it while BOOKED and its date is today or later (409 once the date has
      passed, 404 when there is none). There is no booking id in either address, so a donor can only ever reach their own.
    - **Statuses:** BOOKED → ATTENDED (a donation recorded at that bank, linked by `donation_id`), CANCELLED (by the
      donor, automatically when they donate at a different bank, or when an administrator suspends them) or MISSED (the
      date passed with no donation).
      `closed_at` is stamped on every close.
    - **Record Donation closes the open booking in its own transaction** (`DonationBookingService.closeOnDonation`,
      `Propagation.MANDATORY`, under the donor row lock): ATTENDED and linked if it was at the recording bank,
      otherwise CANCELLED, and the booked bank's staff are told ("…was cancelled automatically: they have since donated
      at another blood bank.") — whatever the booking's date.
    - **Staff list: `GET /api/bookings/upcoming`** → the caller's bank's BOOKED visits dated today or later, by date
      then time: date, time ("09:30"), donor name and profile blood group (null → "Not recorded" on screen). Active
      BLOOD_BANK_STAFF of that bank only, through `ActingBankResolver.resolveForStockChange` before anything is read
      (ADMIN, hospital staff and donors 403). Shown on Requests & Visits as "Upcoming Donation Visits" (Business Rule 44).
    - **Notifications** (each a row first, pushed after commit; `source_blood_bank_id` is the booked bank):
      DONATION_BOOKED ("Aminata Kamara booked a donation for 31 Oct 2026 at 9:30 am.") and DONATION_BOOKING_CANCELLED
      ("… cancelled their donation booking for 31 Oct 2026 at 9:30 am.") to the bank's ACTIVE staff;
      DONATION_BOOKING_REMINDER ("Your donation at X is tomorrow at 9:30 am." / "… is today at 9:30 am.") to the ACTIVE
      donor. Every notice words the time the same way (`VisitTimes.inWords`, twin of `lib/donationBooking.js`
      `visitTimeLabel`). Notices sent before V40 keep their old wording.
    - **The daily job** (`BatchExpiryNotificationJob.runBookings`, after the expiry notices, same 06:00 UTC schedule and
      same startup catch-up): marks every BOOKED visit dated before today MISSED (one bulk update, no notification),
      then reminds every BOOKED visit whose `reminder_sent_at` is null and is dated **tomorrow** ("is tomorrow
      at 9:30 am.") or **today** ("is today at 9:30 am." — a visit booked after that day's run for the next day, or whose
      day-before run never happened). **Once per booking, so never both:**
      `reminder_sent_at` is stamped by a conditional update (`… where reminder_sent_at is null`) before the notice is
      written, so a second run or a second server sends nothing; a suspended donor is skipped and not stamped. Each
      step is its own transaction and a failure is logged without stopping the other.
    - **Frontend.** Donor Portal: "Book a Donation" opens a form (blood bank list, date limited to today..+30 in UTC,
      a Time menu of the half-hour slots grouped Morning and Afternoon, today's past ones greyed out and "No times left
      today" after 4:00 pm, under it "Sierra Leone time. Please arrive a few minutes early."; then "Donate at X on 31 Oct
      2026 at 9:30 am?"; choosing another date clears a time that date no longer offers); after booking, the dashboard's Recovery &
      Eligibility panel shows the visit with Cancel visit and a confirmation ("Cancel this visit?", Business Rule 42). A 409 re-reads the profile and booking.
      Bell dots: booked green, cancelled navy, reminder amber. Blood bank staff see the visits on Requests & Visits
      (Business Rule 44): Upcoming donation visits (grouped by day, then scrolling; empty: "No visits booked") beside Incoming
      Hospital Requests, stacked under them on phones and tablets; the Dashboard counts them on its Upcoming Visits card and
      in Needs attention. The list is re-read when a booked or cancelled notice arrives. Checks and wording
      in `lib/donationBooking.js` (tested).
    - **Suspending a donor cancels their open booking** (`AdminUserService.updateStatus` →
      `DonationBookingService.cancelOnSuspension`, `Propagation.MANDATORY`, donor row locked), in the suspension's
      transaction: CANCELLED with `closed_at`, and the bank's active staff told "…was cancelled because the donor's
      account was suspended." — no more about why. One whose date had already passed is just MISSED, with no notice. Only
      a real ACTIVE → SUSPENDED change of a DONOR does this; reactivating restores nothing; no booking, nothing happens.
    - **Known limits:** a visit booked after the day's run for that same day gets no reminder (the next run is the day
      after, which marks it MISSED). Changing the date of a booking means cancelling and booking again. Staff cannot
      mark a no-show by hand; the daily job does it the next morning.
30. **Every password set or changed meets one rule: 8–72 characters with at least one capital letter (A–Z), one
    small letter (a–z), one number (0–9) and one special character.** The project owner's decision. No migration:
    stored hashes are never re-judged, so existing passwords keep working; the rule runs only when a password is chosen.
    - **Special** means any character that is not a letter, a number or whitespace, in any script: `é` and `٣` are
      not special (nor do they count as A–Z / 0–9), a space, tab or no-break space is not special, `£`, `_` or an emoji
      is. Spelled out identically on both sides (`[^\p{L}\p{N}\p{Z}\t\n\x0B\f\r]`) so the two cannot disagree.
    - **One implementation, `PasswordPolicy` (`com.bloodlink.common`)**: `missing(password)` (the unmet
      `Requirement`s) and `problemWith(password)` (one sentence or null). Used by registration (`RegisterRequest.password`)
      and the password change (`ChangePasswordPayload.newPassword`, which serves Profile Settings and the forced
      "Set your own password" screen of Business Rule 27) through the `@StrongPassword` constraint
      (`StrongPasswordValidator`; null or blank is left to `@NotBlank`), by the first-administrator bootstrap
      (Business Rule 27), by `HostedDemoPasswordSettings` (the hosted demo, DEPLOYMENT.md) and by
      `TemporaryPasswordGenerator` (Business Rule 14), whose every password meets it.
    - **The 400 names exactly what is missing**, on the field: "Add a capital letter and a special character.",
      "Use at least 8 characters, and add a number.", "Use no more than 72 characters." Never the password itself.
    - **Frontend:** `lib/passwordRules.js` is the twin, word for word (same messages, tested against the same cases);
      `components/PasswordChecklist.jsx` shows the five parts under every box where a password is chosen
      (Register, Profile Settings' Change password, Set your own password), each ticking green as it is met (on Register the
      five run side by side and wrap onto two lines, `pwc-root--inline`, so the page stays short), and
      the submit button stays disabled until `meetsPasswordRule` is true. The server still decides. Sign in's and
      Register's password boxes also have a show/hide button (`components/PasswordVisibilityToggle.jsx`), display only.
31. **An administrator can reset another account's password to a temporary one, which that account must replace at
    its next sign-in.** The project owner's decisions, final. Before it there was no way back into an account whose
    password was forgotten. Schema: `V28` (the audit action and the notification type only; no column). Since recovery
    keys reached every role (Business Rule 46) it is the fallback for someone who lost their key, not advertised but kept.
    - **`POST /api/admin/users/{id}/password-reset`**, ADMIN only (SecurityConfig's `/api/admin/**`: any other role
      403, no token 401), `AdminUserService.resetPassword`. It generates a password with Business Rule 14's
      `TemporaryPasswordGenerator` (always meeting Business Rule 30), stores only its BCrypt hash, so the old password
      stops working at once, and sets `must_change_password` (Business Rule 27), so the next sign-in opens only the
      "Set your own password" screen. **200 with `{ account, temporaryPassword }`** (`PasswordResetResponse`), sent with
      `Cache-Control: no-store`; it is the only time the password is readable. It never appears in a log, an audit
      entry, a notification or an exception message. The account row is locked first (`UserRepository.lockById`), so
      two administrators resetting at once take turns and the password shown last is the one that works.
    - **Who:** never your own account (409, "…Change it in Profile Settings…", nothing read or written); another
      administrator's, yes. A **suspended** account may be reset and **stays suspended**: the reset never changes status.
      An unknown id is a 404.
    - **Audited** as `ADMIN_PASSWORD_RESET` in the same transaction (actor the administrator, subject the account,
      `AuditAction.isAccountAction`), details "Password reset to a temporary one; they must choose a new password at
      their next sign-in." plus " Their recovery key was removed; they make a new one after choosing their password." when
      it had one, and " The account stays suspended." when it is. The Audit Log labels it "Password reset" (amber).
    - **The holder is notified** with `PASSWORD_RESET_BY_ADMIN` ("Your password was reset by an administrator. If you
      did not ask for this, contact your blood bank or BloodLink administrator."), a row first then a push, to an
      **active** account only (a suspended one gets nothing). They read it once they have set their own password,
      since the gate (Business Rule 27) holds back everything else. Bell dot red.
    - **The reset removes the account's recovery key** (Business Rule 46, December 2026, `RecoveryKeys.clear`): a key someone
      else may hold must not set a password after it. The holder, having set their own password, is asked for a new key
      next (`RECOVERY_KEY_REQUIRED`). The confirmation says so: "Their current password and recovery key will stop working."
      (Before December 2026 the reset also closed a waiting "Forgot password?" request, Business Rule 33, now retired.)
    - **The reset also clears that number's sign-in lock and failed count** (Business Rule 34), so a lock never stands
      between the holder and their temporary password.
    - **Sign-ins made before the reset stop working at once** (Business Rule 32): every token the holder had is
      refused with a 401 `PASSWORD_CHANGED`, and their open notification sockets are closed. The administrator's own
      session is untouched.
    - **Frontend (Admin Console › All Accounts):** the Action column has one "Manage" button (the name opens it too),
      opening `ManageAccountDialog` with three sections: **Details** (Business Rule 17's phone and facility, "Save
      changes"), **Password** ("Reset password", a confirmation naming the account, then the temporary password shown
      once, large, with Copy and "Give this to the user. It will not be shown again."; cleared when the box closes. As on
      Business Rule 14's Account created box, the box cannot be closed until the password is copied: "I have saved the
      password" under it is disabled, with "Copy the password to continue.", and × and Escape do nothing; Copy, a hand
      copy or a refused Copy unlocks all three, December 2026)
      and **Account status** (Suspend, confirmed, or Reactivate; a red band). On your own row the box shows your phone
      and a note pointing to Profile Settings for your phone number and password, with no reset or suspend (`lib/manageAccount.js`, tested). Suspend is
      never disabled in advance: the last-active-administrator rule (Business Rule 17) is the server's alone and cannot
      arise on another person's row, since the caller is itself an active administrator. Escape closes the box (or
      an open confirmation first), Tab stays inside it, and it fits a 390px phone. The table row is fetched again after
      every change.
32. **A password change signs out every session made before it: each token issued before the account's password was
    last set or changed is refused, and the device that changed it stays signed in.** The project owner's decision.
    Before it a stolen or forgotten-open session survived a password change for up to 24 hours. Schema: `V29`
    (`users.password_changed_at`, nullable, no data change).
    - **Set** to the moment a password is set or changed, through `User.replacePassword(hash, at)`: an administrator's
      reset (Business Rule 31), the account holder's own change (Profile Settings and the "Set your own password"
      screen, Business Rules 16 and 27), the first-administrator bootstrap, an administrator creating an account
      (Business Rule 14) and donor registration. **NULL means no restriction**, so accounts untouched since V29 keep
      their tokens until they expire.
    - **Checked on every authenticated request** by `JwtAuthenticationFilter`, in the same one-query lookup that already
      reads status and the must-change flag (`UserRepository.findAccessById` → `AccountAccess`, nothing extra per
      request). **Whole seconds:** a token's issued-at has no fractions, so it is refused only when its second is
      earlier than the change's (`AccountAccess.issuedBefore`); a token from the change's own second still works. The
      request is left unauthenticated and, on any address that needs a sign-in, `RestAuthenticationEntryPoint` answers
      **401 with `code: "PASSWORD_CHANGED"`** and "Your password was changed. Please sign in again." (public endpoints
      such as sign-in are never blocked by a stale token). Checked before the must-change gate, so a token from before
      an administrator's reset gets this 401, not the gate's 403.
    - **The person who changed their own password stays signed in:** `PATCH /api/users/me/password` answers with a fresh
      token issued at the change's own instant (`JwtService.issueToken(user, at)`), which the frontend stores in place
      of the old one (`api/account.js`, `auth/session.js` `replaceSessionToken`). Their other devices are signed out.
      **After an administrator's reset, every token the holder had stops working**; the administrator is unaffected.
    - **Notification sockets.** The STOMP CONNECT is refused with the same message for an older token
      (`StompAuthChannelInterceptor`). **Sockets already open are closed:** `NotificationSocketRegistry` knows every open
      socket (a decorator registered in `WebSocketConfig`) and the token issued-at each one signed in with (recorded at
      CONNECT before the account is read, so a change committing in between still finds it). The reset and the own
      change publish `PasswordChangedEvent`; after the transaction commits the registry closes that account's sockets
      signed in before the change (close code 1008, the same message) and leaves newer ones open. The client's reconnect
      then reads the current token: the changer's fresh one connects, an older one is refused, and that refusal signs
      the tab out. In memory, like the simple broker: one server.
    - **Frontend:** `api/client.js` turns the coded 401 into `endSession(message)` (`auth/session.js`), which clears
      the session and fires `bloodlink:session-ended`; `App.jsx` closes the portal and opens Sign in with the message
      in a navy notice (`Login.jsx`), cleared by the next sign-in. A refused socket does the same. Other session-level
      401s still just clear the stored session, as before. Logic in `lib/sessionEnd.js` (tested).
    - **Hosted demo** (`HostedDemoPasswords`, DEPLOYMENT.md): the passwords re-applied at each start change, and so
      stamp, only accounts not already on the configured password — when the most common hash still matches, only the
      others get it back; on a first start or after the secret changes, every demo account does. So a restart signs
      out only visitors who changed a demo account's password. The local demo (nothing set) is unchanged.
    - **Known limits:** a token issued earlier within the same second as a change still works (issued-at has no
      fractions); sockets on another server would not be closed if BloodLink ever runs on more than one (their CONNECT
      would still be refused on reconnect, and the 30-second REST poll signs the tab out); suspension and other account
      changes do not use this mechanism (suspension is already checked on every request).
33. **Retired (December 2026, the project owner's decision): "Forgot password?" no longer asks an administrator to call back;
    everyone resets their own password with their recovery key (Business Rule 46, widened to every role).** It used to record
    a request (`POST /api/auth/password-reset-requests`), alert every active administrator (PASSWORD_RESET_REQUESTED), and
    list the requests on the Admin Console's Password requests page, where an administrator called the registered number,
    checked who it was and reset the password (Business Rule 31) or marked it done (PASSWORD_REQUEST_CLOSED). All of that is
    gone: the `com.bloodlink.passwordreset` package, its two controllers and the admin routes, the per-address "Forgot
    password?" rate limit (Business Rule 34), its minimum answer time setting, the Password requests page with its menu badge
    and User Accounts link, and `lib/passwordRequests.js`. **Kept on purpose:** the `password_reset_requests` table and its
    rows (history; no migration drops anything), and the values PASSWORD_RESET_REQUESTED (older notices still read, amber
    dot) and PASSWORD_REQUEST_CLOSED (older audit entries, "Request closed"). **Also kept:** the support phone,
    `bloodlink.support-phone` (`BLOODLINK_SUPPORT_PHONE`, empty by default, display only), read by the public
    `GET /api/auth/support-contact` → `{ phone }` (now `auth/SupportContactController`), which "Forgot password?" shows
    under the recovery key form for someone who lost their key (Business Rule 46). The administrator's Reset password in
    Manage (Business Rule 31) stays, unadvertised, for that case.

34. **Sign-in (and a reset with a recovery key, which counts as one) and registration are rate limited, in server memory, to stop password guessing,
    leaked-password-list attacks and flooding of the one small server.** The project owner's decisions, final. Schema: `V31`
    (the audit action and a nullable actor only; the counts are not stored). Package `com.bloodlink.ratelimit`. Every number is
    a setting (`RateLimitSettings`, with its default in code because a local `application.properties` may predate it), listed
    in `application.properties.example`, `backend/.env.example` and DEPLOYMENT.md, "Rate limits".
    - **The limits** (`AuthRateLimits`): (1) sign-in per phone number, 3 FAILED attempts within 15 minutes lock that number for
      15 minutes, from every address; (2) sign-in per internet address, 30 FAILED attempts within 15 minutes mean a 15-minute
      wait for that address; (3) registration per address, 10 accounts actually created per hour (a refused one, such as a
      409, is not counted). A fourth, "Forgot password?" requests per address, went with Business Rule 33 (December 2026):
      "Forgot password?" is now the recovery key form, whose wrong keys count as failed sign-ins (Business Rule 46).
    - **While locked or waiting, every attempt is refused before any password is read**, even the correct one. A refusal
      neither counts nor extends the wait. A block ends cleanly: the next failure is the first of a new count.
    - **What counts as a failure:** only `InvalidCredentialsException`, the wrong phone-and-password answer. A malformed number
      stays sign-in's 400 (Business Rule 13) and counts nothing, and so does a suspended account's correct password (its 403)
      or a server fault: no password was judged wrong. The third failure itself still answers 401; the fourth attempt is the 429.
    - **The phone is `PhoneNumber.normalize`d exactly as sign-in does**, by `AuthController`, so `076900005` and
      `+232 76 900 005` are one count. **Unregistered numbers are treated identically**, status, message and Retry-After alike,
      because nothing in the limiter reads the database and the wording never mentions the number (`RateLimitedException`).
    - **A successful sign-in clears that number's count, never the address's:** otherwise anyone with their own account could
      wipe the address count between guesses. **An administrator's reset (Business Rule 31) clears the number's lock and count**
      (`AdminUserService.resetPassword`, last in the method: a commit failing after it only forgets a count).
    - **Over a limit: HTTP 429, `Retry-After` in seconds and "Too many attempts. Please wait 15 minutes and try again."**,
      the real time left rounded up to whole minutes ("1 minute" singular). The same words for all three limits. The address
      check runs first, so a blocked address adds no phone entry.
    - **Parallel guessing is stopped by claiming a place before the password is checked** (`SlidingWindowLimit.reserve`, then
      `commit` or `cancel`, atomic per key through Caffeine's `compute`). BCrypt takes long enough that twenty parallel guesses
      would otherwise all pass a "fewer than 3 failures?" check. When attempts still being checked hold the last places, a
      further one gets a 429 with a one-minute wait. `try`-with-resources on `SignInAttempt` / `RegistrationAttempt` gives the
      place back if the outcome was neither success nor failure.
    - **Bounded memory, thread-safe:** one Caffeine cache per limit (`SlidingWindowLimit`), `maximumSize`
      `bloodlink.rate-limit.max-entries` (default 10,000) and `expireAfterWrite` of window plus block, ticking on the injected
      `Clock`, with eviction on the calling thread so the bound holds at once. Estimated worst case about 5 MB per limit (one entry is
      about 500 bytes at most). A key with nothing to remember is removed, so successful users take no memory. Caffeine, not Bucket4j:
      these rules are "N failures, then locked, cleared by success", not a token bucket, so only the bounded store was needed,
      and its eviction resists a flood of one-time keys better than a plain least-recently-used list.
    - **The client address** (`ClientAddressResolver`): by default `request.getRemoteAddr()`, the real connection. With
      `BLOODLINK_TRUST_PROXY_HEADERS=true`, the X-Forwarded-For entry `BLOODLINK_TRUSTED_PROXY_HOPS` (default 1) from the right,
      since a visitor can write the left. All X-Forwarded-For headers are read as one list. A missing, too-short or malformed
      value falls back to the connection, never to something a visitor chose. Addresses are parsed by `InetAddress.ofLiteral`
      (no DNS), and IPv6 is counted per /64 network, because one home is given 2^64 addresses to rotate through.
      **Render's hop count is not documented**: DEPLOYMENT.md's check, using a DEBUG log line, confirms it after a deploy.
    - **One audit entry per lock, none for an address limit.** `SignInLockAudit.record` writes SIGN_IN_LOCKED, "Sign-in locked
      for +23276900005 after 3 failed attempts", only for the one `commit` that started the lock. **Nobody signed in caused it, so
      `actor_user_id` is NULL** and V31's CHECK makes that true of this action and no other. The bootstrap's way (the account as
      its own actor, Business Rule 27) would say the holder locked themselves out, and an unregistered number has no account.
      The subject is the account holding the number, or none. `AuditLogEntryResponse` gives `actorName` "System", `actorId` null
      and, with no account, `targetType` PHONE_NUMBER and `targetName` "Unregistered number"; the page labels it "Sign-in
      locked" (red). It runs in its own transaction after the failed sign-in's has ended, and `AuditLog`'s readers left-join the
      actor. If the write fails the lock still stands and only the failure's type is logged.
    - **Tests:** `application-test.properties` sets the limits out of reach, because every integration test signs in from one
      address and counters outlive a test; `RateLimitIT` names the real numbers, with a `MutableClock`, and its own numbers and
      addresses per test. No test sleeps.
    - **Frontend: a live countdown from the `Retry-After` header**, on Sign in, "Forgot password?" (the recovery key form, which shares Sign in's per-number wait) and Register. The page
      and the API are on different addresses, so SecurityConfig's CORS exposes `Retry-After` (otherwise the browser hides it);
      this changes no limit, status or message. `ApiError.retryAfterSeconds` carries it, and `lib/rateLimitCountdown.js`
      (tested) holds the wording, sums and storage; `lib/useRateLimitCountdown.js` is the one hook and
      `components/RateLimitNotice.jsx` the one banner. The banner reads "Too many attempts. Please wait 14:32 before trying
      again.", then green "You can try again now." at 0:00, cleared by the next attempt. Submit is disabled meanwhile:
      Sign in only while the box holds the locked number (the same number typed either way counts, `phoneIdentity`), and so does
      the recovery key form; Register for the whole wait. The end time (never the seconds left) is kept in sessionStorage, per form and per number for
      Sign in, so a refresh continues it once that number is typed again (since December 2026 the box is no longer refilled
      with it: Sign in always opens empty, see Conventions); the value is cleared when
      the wait ends, and every Sign in value on a successful sign-in. **Sign in alone (the one per-number limit) shows a link
      under the banner while a wait runs: "Did an administrator reset your password? Try now."**, because an administrator's
      reset clears the lock on the server (Business Rule 31) and the browser cannot see that. It forgets that number's wait in
      this tab only (`cancelWait`): the banner goes, the button is enabled and the password box takes focus. The server still
      decides: if the lock stands, the next attempt is a 429 and the countdown restarts from its Retry-After, and a refused
      attempt never extends a lock. A screen reader hears the start and the end only: one
      `aria-live` line, the ticking banner having no live role. With no usable header the form shows the server's own
      message, as before. `sessionEndFor` ignores a 429. The server still decides every attempt.
    - **Known limits:** anyone who knows a phone number can keep it locked by failing three times every 15 minutes (an
      administrator's reset clears a lock, but it can be set again); one address hitting its limit stops everyone sharing it for 15
      minutes; a restart, including Render sleeping a free service, forgets every count; a flood can evict a lock, but it takes
      over 10,000 failed attempts from hundreds of addresses to win three more guesses; an entry for an unregistered number is
      permanent, as all audit entries are; `POST /api/auth/register`'s 409 still tells anyone a number is registered, and only
      created accounts count towards its limit, so it is not slowed down; `/api/users/me/password` is not limited.

35. **The hospital that raised a blood request can cancel it while it is still open.** The project owner's decisions, final.
    Before it a hospital that no longer needed the blood had no way to withdraw a request, so banks kept working on it. There
    is no "reserved" state and appeals are not linked to requests, so nothing else has to be released: units either left
    stock in a contribution or never moved. Schema: `V32`. `RequestService.cancel`.
    - **`POST /api/requests/{id}/cancel` `{ reason, note }`** → 200 with the request. **Who:** active HOSPITAL_STAFF of the
      hospital that made it. Bank staff, donors and ADMIN are a 403 (SecurityConfig, matched before the general
      `/api/requests/**` rule, and again in the service), no token a 401, a suspended account a 401 at the filter (and a 403
      in the service). **Another hospital's request is a 404 like a missing one**, as hospitals see only their own (Business
      Rule 9).
    - **When:** PENDING or PARTIALLY_FULFILLED only. Otherwise a 409: "This request was just fully supplied, so it can no
      longer be cancelled.", "Every blood bank declined this request, so it is already closed." or "This request has already
      been cancelled."
    - **Reason required**, matched exactly: NO_LONGER_NEEDED, PATIENT_TRANSFERRED, OBTAINED_ELSEWHERE, ENTERED_BY_MISTAKE, OTHER
      (`RequestCancellationReason`; anything else a 400 on `reason`). **Note** optional, at most 200 characters, blank stored as
      none, required for OTHER (a 400 on `note`). V32's CHECKs hold the same rules, and that reason, who and when are present
      exactly on a CANCELLED request.
    - **Units already supplied stay supplied; stock is not returned.** Only the remaining part is cancelled: no contribution,
      allocation or batch is touched, `unitsContributed` keeps its figure and `unitsOutstanding` reads 0. Blood at the hospital
      is not back on a bank's shelf, and this system has no concept of a return (V15).
    - **Notification REQUEST_CANCELLED** ("Request #3F2A9C1B (O+, 5 units) was cancelled by Holy Spirit Hospital: No longer
      needed."), a row first then a push, in the cancellation's transaction, to the **active** BLOOD_BANK_STAFF of every bank that
      has not declined the request (`NotificationService.notifyRequestCancelled`): every such bank could see it, and a
      contributor can never have declined, so that set includes every contributor. A bank that declined is left out: the
      request had already left its queue. The wider set is deliberate: NEW_REQUEST goes only to banks holding some of the group
      (Business Rule 20), but every bank sees every open request. The hospital's own staff are not notified, and **the note never appears in a
      notification or an audit entry**, since it may name a patient.
    - **The reference.** `BloodRequest.getReference()`, the UUID's first eight characters in capitals, sent as
      `BloodRequestResponse.reference` and shown as `#3F2A9C1B` on both portals' rows, so the notice can be matched to a row.
      It is a display label, not an identifier: the API takes the full id.
    - **Audited as REQUEST_CANCELLED**, in the same transaction, stamped with the same injected-`Clock` instant as `cancelled_at`:
      actor the hospital staff member, subject the request (`target_blood_request_id`, V32), details such as "Cancelled request
      #3F2A9C1B (O+, 5 units) for X. Reason: No longer needed. 3 of 5 units had been supplied and stay supplied." The ward
      reference is left out for the same reason as the note. `AuditLogEntryResponse.targetType` is REQUEST, and the Audit Log
      labels it "Request cancelled" (grey) with subject kind "Blood request".
    - **Race safety:** `findByIdForUpdate` is the same row lock contribute and decline take, and the status is judged after it
      is granted, so exactly one of a cancellation and a contribution wins. The loser gets a 409: "This request was just
      cancelled, so it cannot take more units." or "This request was just fully supplied, so it can no longer be cancelled."
      A contribution that only part-fills it goes first and the cancellation then succeeds with those units supplied, which
      is correct. `PartialFulfilmentRaceIT` proves it with real threads.
    - **What each side sees.** The hospital: reason, note, who and when. **Bank staff get the reason and time only**
      (`BloodRequestResponse.forBank`; note and name are null): data minimisation. A cancelled request leaves every bank's
      list (Business Rule 36); a bank that contributed or declined finds it on Request history with the reason alone. An ADMIN
      sees all of it in the API.
    - **Reports:** CANCELLED is a row in Business Rule 23's "By status" and CSV and in the Dashboard's Request Outcomes donut
      (grey), counts in "raised", and is not "decided", so the fulfilment rate is unchanged.
    - **Frontend.** Hospital Portal: open rows carry "Cancel request", opening `components/CancelRequestDialog.jsx` (reason
      dropdown, note with a 200 counter, required for Other, then "Cancel request #X? Blood banks will stop working on it. This
      cannot be undone."; a partly supplied request also says what stays supplied). The confirm button stays disabled until the
      box is valid. Escape or the scrim closes it, and Tab stays inside. A 409 closes the box, shows the server's sentence on the
      row and re-reads the list. A cancelled request leaves the dashboard list ("Request #X was cancelled. It is now in Request
      history.", Business Rule 36), where it has a grey badge, "Cancelled · 3 of 5 supplied", and the reason, note, who and when. Requests & Visits (Business Rule 44): REQUEST_CANCELLED re-reads the list (Business Rule 20's refresh). A refused Contribute or Decline on a
      request that then leaves the list shows above the list, as its row is gone. On a phone the badge and button drop under the
      text. Bell dot navy, like the booking cancellation. Checks and wording in `lib/requestCancellation.js` (tested).
    - **Known limits:** a cancellation cannot be undone (raise a new request); a bank whose staff are all suspended is told
      nothing; other staff of the hospital are not notified and see it at their next reload; a batch already on its way is
      not recalled, as the system tracks no transport: a contribution is the moment units are counted as supplied.

36. **Finished requests have their own page, Request history; both dashboards list open requests only.** The project
    owner's decisions, final. Before it fulfilled, rejected and cancelled requests stayed mixed with open ones and the lists kept
    growing; the dashboards are now a summary plus today's work. Schema: `V33` (`blood_requests.closed_at`). Package
    `com.bloodlink.request` (`RequestHistoryService`).
    - **Dashboards:** `GET /api/requests` returns a hospital's own **open** requests (PENDING, PARTIALLY_FULFILLED; still with
      Cancel) and a bank's open requests it has not declined (`findOpenForHospital`, `findActionableForBank`). A request leaves
      the moment it finishes. The ADMIN feed is unchanged. Everything else on the dashboards stays (cards, stock, availability,
      live refresh). The Hospital dashboard's four cards used to be counted in the browser from the full list, so they now come
      from **`GET /api/requests/summary`** (HOSPITAL_STAFF only; `{ requestsThisMonth, awaitingUnits, unitsReceived,
      openEmergencies }`, counted in the database over open and finished requests; "this month" is the UTC calendar month).
      The Blood Bank dashboard's four cards were already counted by the server (`BloodBankService.getDashboard`: usable
      units, donations this month, registered donors, `countOpenForBank`) and are unchanged; its open requests card
      (headed Hospital Requests) now matches the open-only list row for row (`RequestHistoryIT` checks it), where the old
      list also held finished requests.
    - **`GET /api/requests/history`**: FULFILLED, REJECTED and CANCELLED only, **newest closed first** (`closed_at desc, id
      desc`), in the usual `{ content, page, size, totalElements, totalPages }` envelope. `page` (0-based) and `size` (default
      **20**, max 100) as the Audit Log; `status` FULFILLED|REJECTED|CANCELLED; `from` / `to` ISO dates on the **closed date**,
      both inclusive, UTC (a backwards range is a 400 on `from`); `bloodType`; `hospitalId` for bank staff only (a hospital
      sending one is a 400 on `hospitalId`, never ignored). Every bad value is a 400 naming the field. Each item is
      `{ request, unitsFromYourBank, declinedByYourBank }`: `request` is the dashboards' `BloodRequestResponse` (now with
      `closedAt`), and the two bank fields are null for a hospital.
    - **Whose:** a hospital's staff see that hospital's requests; a bank's staff see the requests their bank **contributed to or
      declined** (a request another bank finished without them never appears). Active HOSPITAL_STAFF / BLOOD_BANK_STAFF assigned
      to a facility only: SecurityConfig (`GET /api/requests/history` matched before the general rule) and again in the
      service. **ADMIN and DONOR are a 403** (an administrator has the Audit Log and Reports), no token a 401, a suspended
      account a 401 at the filter.
    - **The cancellation note stays private (Business Rule 35):** banks get `BloodRequestResponse.forBank`, the reason with no
      note and no canceller's name; the hospital sees both.
    - **The closing time.** It was not reliably derivable for every request: REJECTED requests from before V9 have no decline
      rows, and V15 dated converted fulfilments at `created_at`. So `closed_at` is stored. **Set on every close, in the same
      transaction, from the injected `Clock`:** the completing contribution (whose `contributed_at` is the same instant), the
      last decline (same instant as its `declined_at`) and the cancellation (`BloodRequest.close` / `cancel`). **V33
      back-filled** existing rows from the best evidence: CANCELLED `cancelled_at`; FULFILLED the latest `contributed_at`;
      REJECTED the latest `declined_at`; **`created_at` when there is no such row** (an honest lower bound, not a guess at a
      later time). CHECKs: an open request has no `closed_at`; a cancelled one's equals `cancelled_at`. "Finished means it has
      one" is the application's job rather than a CHECK, because the demo seed inserts finished requests after V33 runs; demo
      file `V907` fills theirs in by the same rules (a fresh demo database was built to prove it: 20 fulfilled and 8 rejected,
      every one with a closing time). Index `idx_blood_requests_hospital_closed`. `V33ClosedAtMigrationIT` proves the
      back-fill row by row.
    - **Frontend.** One shared component, `components/RequestHistoryPanel.jsx`, logic and wording in `lib/requestHistory.js`
      (tested). Blood Bank: the dead "Report" sidebar button is now **"Request history"** on every bank page, opening
      `pages/BloodBankRequestHistory.jsx`. Hospital: the sidebar's "Request history" opens it inside the portal. Both
      dashboards' list headers link to it. Columns: `#REF`, Hospital (bank) or "Supplied by" (hospital), units and group, an
      outcome badge ("Fulfilled · 3 from us", "Fulfilled · we declined", "Cancelled · 2 of 5 supplied", "Rejected"), urgency,
      closed date. Filters: outcome, closed date (All time, last 7 / 30 / 90 days, or a custom from-to; a preset is sent as
      from-to, "last 7 days" being today and the six before), blood group, and hospital (bank). A row opens a details box:
      raised and closed times, each contribution (bank, units, time), how it ended ("All 5 units were supplied.", "Every blood
      bank declined this request.", or the cancellation reason), who cancelled and the ward reference for the hospital only.
      Escape or the scrim closes it. On a phone the rows become small wrapping cards and the filters stack.
      **Redesigned December 2026 in the Donors table's design** (Business Rule 21, the project owner's request; styles in
      `requestHistory.css`, imported by the component, both portals): one card, "Finished requests" with the total (and
      "Updating…" while a page loads), the filters as `FilterMenu`s (outcome with coloured dots, closed date with "Closed
      any time" as its All, blood group, hospital for banks; Clear filters, which keeps the page size, `clearHistoryFilters`),
      then a framed table with a tinted upper-case header and **one line per request**: Request (#REF), Blood (group chip and
      units), Urgency (a coloured dot), Outcome (a soft badge — green fulfilled, red rejected, grey cancelled —
      with "3 from us" or "2 of 5 supplied" beside it, `outcomeParts`), Raised and Closed (dates, the time on hover) and View.
      **The same columns on both sides** (the project owner's choices, December 2026): a bank's table has no Hospital column
      and a hospital's no Supplied by. The details box names the hospital under its title and lists each bank that supplied
      the request with its units and time, and the Hospital filter still narrows a bank's list; Outcome takes the freed room.
      Request is left-aligned, every other column centred. Then the Donors pager: **Rows per page
      13 (the default), 20 or 50** (`HISTORY_PAGE_SIZES`), "Showing 1-13 of N", Previous / Page 1 of N / Next. 13 rows fit
      without the table scrolling from 1100×720 up (checked at 1920×1080, 1366×768, 1280×720 and 1100×720, both portals).
      Every column shows down to a 1100px window (Raised steps aside where the table is under 800px); under 1025px wide the
      table scrolls sideways in its frame, as on Donors. Skeleton rows on first load, the old page dimmed while a new one
      loads, empty and error states (with Clear filters / Try again). The details box is unchanged: the outcome with a bar of
      units supplied, the facts in two columns and each contribution as a line.
    - **Known limits:** a request rejected before V9, or a demo one, shows its raising time as its closing time; history is not
      refreshed live (it is read when the page opens or a filter changes); a bank that only *saw* a request (neither gave nor
      declined) has no record of it once it closes.

37. **A blood bank's staff have their own Reports page: Business Rule 23's sections, limited to their own bank.**
    Added December 2026. No migration. `BankReportController` / `BankReportSummaryService` (package `com.bloodlink.bloodbank`).
    - **Endpoints**, all GET: `GET /api/blood-banks/{bloodBankId}/reports/summary/stock`, `/requests?from&to`,
      `/donations?from&to`, `/write-offs?from&to`, `/donors`, and each with `/export` appended for its CSV. Same response shapes as Business Rule 23
      (`ReportDtos`), same date range rules (`ReportRange`: default six months, a 400 naming the field, never corrected), same
      CSV rules (`ReportCsv`, with a "Scope" row), named `bloodlink-report-bank-<bankId>-<section>-<from>-to-<to>.csv` (or
      `-<date>.csv` for Stock and Donors).
    - **Who: active BLOOD_BANK_STAFF assigned to that bank only.** SecurityConfig admits any signed-in role to
      `GET /api/blood-banks/**`, so the refusal is in the controller: `ActingBankResolver.resolveOwnBank` (BLOOD_BANK_STAFF,
      ACTIVE, assigned to a bank, before anything is read; ADMIN, hospital staff and donors a 403), then a 403 if the bank in
      the path is not the caller's own ("You can only view reports for your own blood bank."). An administrator has the
      citywide page (Business Rule 23).
    - **What each section counts, for this bank only:** Stock — its usable units per group with Business Rule 3's status
      (a group with none is Critical), expiring soon (28 days) and expired units awaiting write-off (Business Rule 24).
      Requests — the requests it **contributed to or declined** (the same reach as Business Rule 36's history), raised in the
      range: by status, by urgency, fulfilment rate (FULFILLED ÷ (FULFILLED + REJECTED), null when nothing is decided) and
      "filled by more than one bank"; "Units contributed by blood group" is **its own** contributions by `contributed_at`.
      Donations — recorded at this bank in the range, per month and per tested group. Donors — its roster (Business Rule 21:
      donors with a donation here): total, eligible now, in recovery, per profile group plus "Unknown". Aggregates only, no
      personal donor data, as Business Rule 23.
      Business Rule 23's further figures follow the same scope: time to fill, urgency, months, demand and hospitals over the
      requests it contributed to or declined (units received still count every bank's, so the hospital's real cover shows),
      with no bank share; first-time donors and appeals among donations recorded at, and appeals sent by, this bank (a
      first-time donor is still one whose first donation anywhere was here); write-offs of its own batches only; eligible
      donors per group over its roster (`DonorRepository.countBankRosterEligibleByBloodType`).
    - **Frontend:** the bank sidebar's inert "Blood Logistics" button is now **Reports** on every bank page, opening
      `pages/BloodBankReports.jsx`, which renders the admin page `AdminReports.jsx` with `bankId` set (one component, worded
      "this blood bank" when scoped; calls in `api/bankReports.js`).
    - **Known limit:** `ReportsIT` checks the request section's scoping (`bankRequestReportGroupsOnlyItsOwnContributionUnitsByContributionDate`)
      but no integration test yet covers the refusals (another bank's id, ADMIN, hospital staff, donor).
38. **Hospital staff have a Reports page about their own hospital's requests, and a detailed Blood Availability page.**
    Added December 2026. No migration. `HospitalReportController` / `HospitalReportSummaryService` (package `com.bloodlink.hospital`).
    - **`GET /api/hospital/reports/requests?from&to`** → `HospitalRequestReportResponse` `{ from, to, totalRequests,
      unitsRequested, unitsReceived, openRequests, openEmergencies, byMonth[{ month, label, requestCount, unitsRequested }],
      byBloodType[{ bloodType, requestedUnits, receivedUnits }], byStatus[{ label, count }], fulfilmentRate, medianHoursToFill,
      byUrgency[{ urgency, raised, fulfilled, rejected, fulfilmentRate, medianHoursToFill }], unitsByBank[{ label, count }] }`
      (the last four, and `byMonth`'s `unitsReceived` and `fulfilledCount`, appended in December 2026 for the redesigned
      page), every month, group, status, urgency and bank zero-filled. The fulfilment rate is Business Rule 23's formula
      (null when nothing is decided) and the time to fill its median from raised to closed over FULFILLED requests; units
      by bank are the units the cohort received from each bank, most first. Range as Business Rule 23 (`ReportRange`, UTC, both ends inclusive, 400 naming the field).
    - **The range picks a cohort of requests by when they were raised** (`created_at`); units received count every
      contribution to those requests, **even one that arrived after the range** — the page says so under the dates. Open
      requests and open emergencies are PENDING / PARTIALLY_FULFILLED requests of that cohort.
    - **Who:** HOSPITAL_STAFF only (SecurityConfig `/api/hospital/reports/**`), and again in the service: ACTIVE and assigned
      to a hospital, or a 403. The hospital comes from the account, never the request. Aggregates only; no CSV export.
    - **Frontend:** the Hospital Portal's "Reports" sidebar link opens `pages/HospitalReports.jsx`, **redesigned in December
      2026 in the Admin Reports look** (Business Rule 23): it imports that page's toolbar pieces, headline card (`Kpi`),
      `MiniStat`, `Skeleton`, icons and styles (`REPORT_PAGE_STYLES`, exported from `AdminReports.jsx`) and the charts of
      `ReportCharts.jsx`, so the two cannot drift apart. A sticky toolbar (the period shortcuts, Custom From / To with Apply,
      Compare with previous period, on by default, Print, and "Units received include any that arrived after these dates");
      four headline figures with their change against the previous period of the same length (the same endpoint fetched
      for those dates): Requests raised (with a monthly sparkline), Units received, Fulfilment rate (in points) and Typical
      time to fill; then **Requests** (still open with its emergencies, fully supplied, declined by every bank, the
      emergencies' time to fill; requests raised per month against the previous period; how they ended; a By urgency table)
      and **Blood received** (units requested, received, not received, banks that supplied; requested against received by
      blood group; Who supplied you, each bank's share; requested against received by month raised). Every chart has the
      Chart / Table switch; each section has its loading, empty and error-with-Try-again states; Print prints the report
      alone with the hospital's name. No CSV. Call in `api/hospitalReports.js`; wording and arrangement in
      `lib/hospitalReports.js` (tested); range checks and comparisons from `lib/reports.js`. The inert "New Request" sidebar item was removed
      (requests are raised from the dashboard's form). **Blood Availability** shows a chart of stock by blood group or a table (redesigned
      December 2026, Business Rule 43); the table gives, for each blood group, every bank's usable units with its status badge and
      the citywide total, plus the most recent stock change; it is re-read by the 30-second poll while open, as the dashboard is. Sidebar since Business Rule 43: Dashboard, Blood Requests, Request History, Blood Availability, Reports, Settings.
    - Tested in `ReportsIT` (`hospitalReportSummarisesOnlyRequestsRaisedInRangeAndIncludesTheirLaterContributions`,
      `onlyHospitalStaffCanReadTheHospitalReport`).
39. **The Admin Console's Dashboard shows citywide stock, stock alerts, totals and 2026 trends, read-only and counted by the
    database.** Added December 2026. No schema migration (V34 and V35 are local sample data, below).
    - **`GET /api/admin/dashboard/stock`** (`AdminDashboardController`) → `DashboardStockResponse` `{ totalUsableUnits,
      criticalGroups, lowGroups, healthyGroups, criticalBelow, lowBelow, groups[{ bloodType, units, status }] }`: usable units
      per group summed across every bank, judged by Business Rule 3's thresholds, status CRITICAL, LOW or HEALTHY (the
      dashboard's word for SUFFICIENT). Built by `ReportSummaryService.stockGroups`, the same query and zero-fill as Business
      Rule 23's stock section, so the two cannot disagree.
    - **`GET /api/admin/dashboard/stock-alerts`** → `DashboardStockAlertsResponse` `{ expiringSoon{ units, batches, bloodBanks,
      windowDays }, expired{ units, batches, bloodBanks }, criticalGroups{ count, bloodGroups, totalUnits, criticalBelow },
      writtenOff{ units, entries, bloodBanks, lastMonthUnits } }`:
      expiring soon is usable batches with units expiring today to today + 28 (`StockPolicy`, Business Rule 24); expired is
      batches past expiry still holding units (awaiting write-off); critical groups are the citywide groups under 15 units;
      written off is the units bank staff wrote off this UTC calendar month across every bank (Business Rule 24's
      `batch_write_offs` by `written_off_at`, `BatchWriteOffRepository.summariseBetween`), with last month's units beside it
      (appended last, December 2026).
    - **`GET /api/admin/reports/donations/total`** → the all-time count of donation rows. **`GET /api/admin/reports/donor-registrations`**
      → twelve `{ month, totalDonors }` rows: DONOR accounts by `users.created_at` UTC month, January–December 2026.
      **`GET /api/admin/reports/donations`** now covers January–December 2026 too (it was the last six months). Both years are
      `AdminReportService.TREND_YEAR = 2026`. All ADMIN only (`/api/admin/**`).
    - **Frontend (`AdminConsole.jsx` `DashboardView`):** five cards (Total Users, Registered Donors, Total Donations, Partner
      Facilities, Pending Requests); **Current Blood Stock** (`components/AdminStockPanel.jsx`: a bar per group coloured by
      status, with the Critical / Low / Healthy counts) beside four alert cards (`components/AdminStockAlerts.jsx`: Critical
      Groups, Expiring Soon, Expired Units and Written Off — the last navy, "This month · N last month" its one line under
      the number — each with its own loading, error and Retry, and a link to Reports; on a short window the four tighten so
      every line fits, and on a tablet they sit two by two); then four
      charts: Donors Trend (registrations), Donation Trend, Donors by Blood Group (from `/summary/donors`, untyped donors left
      out) and Request Outcomes. The stock panel and alerts are re-read by the 30-second poll (`useNotifications` `onPoll`);
      `refreshesAdminStock` also reacts to LOW_STOCK_ALERT and the two batch notices, though those are addressed to bank staff,
      so in practice the poll does it. Card and chart logic in `lib/adminStockPanel.js` and `lib/adminStockAlerts.js` (tested,
      with `adminStockDashboard.test.js`). **The dashboard fits the window at 1100px wide and 720px high or more**
      (`ADMIN_DASHBOARD_MIN_WIDTH` / `_HEIGHT`) and scrolls below either, text never under 11px. The stock chart never scrolls sideways: `AdminStockPanel` measures its box and draws it at the box’s proportions (`getAdminStockChartGeometry(compact, box)`, at least 600 units across, 300 on a phone), scaled evenly. From 1025px the four alert cards are exactly as wide as the Pending Requests card above them and line up with it; a card under 230px wide hides its icon.
    - **Sample data for the trends.** Demo seed `V908` adds older donations by existing demo donors (each at least 120 days
      before their first), and `V909` adds 20–200 fictional donor registrations per month, January–November 2026 (phones from
      `+23276000220`). **`V34` and `V35` are in the main migration folder but act only on a database named `bloodlink_dev`**
      (anywhere else Flyway records them and nothing changes): V34 inserts 958 fictional donor accounts with donor rows in
      the phone range `+23276000220`–`+23276002419` and 1,160 donations for them, setting only their own
      `last_donation_date`; V35 adds donations by those donors until March 2026 has 90 and June 2026 has 150, respecting the
      recovery interval. Both insert only, refuse (nothing written) if the range is partly filled, there is no blood bank or a
      total would have to go down, and are skipped quietly once complete. **Their donations create no stock batch**, unlike
      Record Donation, so stock is unchanged.
    - Tested in `ReportsIT` (`dashboardStockZeroFillsAllGroupsAndExcludesExpiredBatches`,
      `dashboardStockAlertsRespectExpiryWindowRemaindersAndSharedCriticalClassification`,
      `dashboardWrittenOffCountsThisMonthAndLastMonthCitywide`,
      `donorRegistrationsAreGroupedByUtcMonthAndLimitedToDonorsIn2026`, and the 403s for other roles).
    - **Known limit:** the trend year is fixed at 2026; from January 2027 the charts need `TREND_YEAR` changed (or made
      relative to today).
40. **The Donor Portal has Donation History, Donation Appeals and Certificate pages.** Added December 2026. No migration.
    Sidebar: Dashboard, Donation History, Donation Appeals, Certificate, Settings ("My Impact" was removed).
    - **Donation History** reads the existing `GET /api/donors/me/donations` (the donor's own, newest first). Redesigned in
      December 2026 (styles in `donationHistory.css`, logic and wording in `lib/donationHistory.js`, tested): four summary
      cards (Donations with "Since <Mon year>", Units Given with about how many litres, Blood Banks with the one most given
      at, Last Donation with how many days ago); then every donation, newest first, one row each with a hairline between
      rows and a tint under the pointer as the admin tables have (no year headings), each with a date tile, the bank (its dashboard colour), the weekday and date, the days since the one before ("243 days
      later", "Your first donation"), the tested blood group, the units and its number ("No. 8"). Filters: a year menu (the
      years with a donation, newest first) and a month menu, both the Admin Console's `FilterMenu` (Business Rule 22), dressed
      as the User Accounts filters. The page is the record only, the whole width: summaries live on the dashboard (the project owner's
      decision), whose By year and Highlights cards come from the same file. From 1100 × 720 the page fits the window and
      the list scrolls inside its panel; phones stack everything. Dates only: a donation has no time.
    - **Donation Appeals: `GET /api/notifications/appeals`** → every DONATION_APPEAL addressed to the caller, newest first,
      each with `bloodType` and `bloodBankName` (two fields appended to `NotificationResponse`, null on other types and on
      appeals V21 could not attribute). **`GET /api/notifications/unread-appeal-count`** → `{ unreadCount }`, unread appeals
      only. Both DONOR only (SecurityConfig, matched before the general notifications rule; other roles 403). The page
      (redesigned December 2026, no summary cards; styles in `donationAppeals.css`, imported by `DonorPortal.jsx`, logic and wording in
      `lib/donationAppeals.js`, tested) is one panel: "Your appeals" with an All / Waiting / Answered switch and counts;
      notes ("Saying you can donate tells the blood bank you are willing; it does not book or record a donation.", an amber
      one naming the date a recovering donor may say yes from, and a green one confirming an answer just sent); then
      **Waiting for your answer** (red edge, a "New" tag while unread) above **Answered**, newest first in each (a declined
      appeal counts as answered), each a card in the style of Requests & Visits' cards (Business Rule 44; December 2026, the
      project owner's request): a navy-grey border (`#8FA0B5`), near-full navy under the pointer, a gap between cards and a
      left edge red while waiting, green once they said yes, grey once they said no. Each row: the group asked for, the bank, "Needs O+
      donors · 2 days ago", the message, a status chip (amber "Waiting for you", green "You said yes", grey "You said no")
      and, once answered, the donor's note. A waiting appeal offers **"I can donate"** (Business Rule 25's acceptance,
      hidden for an ineligible donor) and **"I can't this time"**; either opens a note for the bank (required, 5–500
      characters, checked as the server checks it, with a counter) sent to `POST /api/notifications/{id}/respond`. Pushes
      merge in as they arrive. The sidebar item carries a red unread badge
      ("99+" over 99), refreshed on a DONATION_APPEAL push, on the 30-second poll and after Mark all read. The dashboard shows the
      newest appeal and an answers chart rather than a list (Business Rule 42). Tested in `NotificationAppealsIT`.
    - **Certificate:** a five-donation milestone (`lib/donorCertificate.js`, tested; `FIRST_DONATION_MILESTONE = 5`), worked
      out in the browser from the donation history; nothing is stored. **Redesigned December 2026** (artwork in
      `components/DonorCertificate.jsx`, styles and print rules in `donorCertificate.css`, imported by `DonorPortal.jsx`):
      the certificate on the left, A4 landscape, as large as the window allows, and a panel on the right; from 1100 × 720 up
      nothing scrolls. The certificate: ivory paper with a fine grain, a faint guilloche rosette behind the words, navy and red
      bands edged in gold across two corners, a gold double frame, the BloodLink logo, "Certificate of Appreciation", the
      donor's name, "the Five-Donation Milestone: five voluntary blood donations recorded with BloodLink in Makeni City", the
      date of the fifth donation, a gold seal ("5 DONATIONS"), a certificate number (`certificateNumber`: "BL-<year of the
      fifth donation>-<first eight characters of the account id>", a display label, not an identifier) and "A BloodLink
      milestone recognition, not an official certificate issued by a blood bank." Drawn as one SVG on a 1414 × 1000 sheet with
      the words sized in units of the certificate's width (`cqi`), so it scales as one picture. The panel: Earned, or "2 of 5
      donations"; how many donations are still needed (`donationsToGo`); the first five donations as numbered steps with their
      dates (`milestoneSteps`); once earned, awarded to, the date and the number; and **Print or save as PDF**. **Only an earned
      certificate can be printed:** before the fifth donation the certificate is greyed under a "Locked" card, the button is
      disabled ("Unlocks at five donations"), and printing anyway (Ctrl+P) prints a one-line note instead of the certificate.
      Printed, the certificate fills one A4 landscape page alone (about 0.6 MB as a PDF: the paper grain is left off). Phones and
      tablets stack the certificate above the panel and scroll.
41. **Every account may have a profile photo, seen only by its holder and by administrators.** Added December 2026, the
    project owner's decisions. Schema: `V37` (`user_avatars`, `users.avatar_updated_at`, one notification type, one audit
    action). Package `com.bloodlink.avatar` (`AvatarService`, `AvatarController`, `AvatarImages`).
    - **Stored in the database, one small picture per account:** `user_avatars` holds the JPEG bytes (`bytea`, at most
      256 KB, CHECKs on the type and the size); `users.avatar_updated_at` is when it last changed and doubles as its version
      (`avatarVersion`, epoch milliseconds, sent on `AuthResponse.user`, `GET /api/users/me`, `AdminUserResponse` and, for the
      actor, `AuditLogEntryResponse.actorAvatarVersion`). No version means no photo: the initials are shown.
    - **`PUT /api/users/me/avatar`** (the picture's raw bytes as the body, not a form upload) → 200 with the account. Any
      signed-in role. The server never stores what it was sent: `AvatarImages.normalise` reads the size from the header first
      (64 to 2048 pixels a side), accepts JPEG or PNG only (recognised from the bytes, not the name), takes the centre square,
      draws it on white (no transparency), shrinks it to 256 × 256 and writes a fresh JPEG — so no hidden data (location,
      camera) survives. Over 2 MB is refused before it is read whole. Every refusal is a 400 on `photo` in plain words
      ("Choose a JPEG or PNG picture.", "This picture is too large. Choose one under 2 MB.", "This file isn't a picture we
      can read. …"). An account that must change its password (Business Rule 27) is refused by the gate as for everything else.
      **`DELETE /api/users/me/avatar`** removes it (nothing to remove is not an error).
    - **`GET /api/users/{id}/avatar`**: the JPEG, to **the holder or an ADMIN only**; anyone else, and an account with no
      photo, gets the same 404, so a bank cannot learn who has one. Bank staff never see donor photos (data minimisation, as
      Business Rule 21). Served `private, no-cache` with the version as its ETag (a 304 when unchanged), so a shared browser
      never shows one person's photo to the next without asking the server.
    - **An administrator may remove another account's photo** (`DELETE /api/admin/users/{id}/avatar`, `/api/admin/**`): not
      their own (409, "Remove your own photo in Profile Settings."), and only one that exists (409, "This account has no
      profile photo."); an unknown id is a 404. Audited as **AVATAR_REMOVED_BY_ADMIN** (actor the administrator, subject the
      account, "Profile photo removed by an administrator."), and the holder, if active, is told with the notification of the
      same name ("An administrator removed your profile photo. You can choose a new one in Profile Settings."). Nobody can
      put a photo on someone else's account.
    - **Uploads can be turned off** (`bloodlink.avatars.uploads-enabled`, `BLOODLINK_AVATAR_UPLOADS_ENABLED`, default true;
      `false` on the public demo, DEPLOYMENT.md): an upload is then a 409 with `code: "PHOTO_UPLOADS_DISABLED"`, while
      removing and viewing still work. `AccountResponse.photoUploadsEnabled` tells the page.
    - **Frontend.** The initials circle at the top right of every portal (every bank page too, which had none) is now the
      **account menu** (`components/AccountMenu.jsx`): the photo, name, role and email or phone, then **Add a photo** /
      **Change photo**, **Profile settings** and **Sign out**, with a native menu's keys (Up / Down, Home / End, Escape
      returning to the avatar). Profile Settings shows the photo in **Your details**, beside the name and email (a round
      button with a camera badge), and the page still fits 1100×720 without scrolling. Both open
      **`components/PhotoEditorDialog.jsx`**: choose (drag and drop, paste or a file chooser; JPEG, PNG or WebP up to 10 MB;
      the current photo with Remove, confirmed; "Only you and BloodLink administrators can see your photo."), then position
      it under a round frame (drag, pinch, scroll wheel, a zoom slider from 100% to 400%, arrow keys and + / −) with live
      previews at the sizes BloodLink shows it. Save crops it in the browser to a 512 px JPEG (about 50 KB) and sends that.
      Every round avatar is **`components/Avatar.jsx`**: the initials first and the photo fading in over them, falling back
      to the initials if it cannot be fetched. Photos are fetched with the token once each and kept as local addresses
      (`api/avatars.js`, `lib/avatarCache.js`, tested), forgotten at sign-out. The Admin Console shows photos in User Accounts,
      Password requests and the Audit Log's "Performed by", and the Manage box shows the account's photo in its heading and,
      when there is one, a **Profile photo** section with Remove photo (confirmed; `lib/manageAccount.js`). The Audit Log labels
      the action "Photo removed" (amber); the bell's dot is navy. When a portal opens it re-reads the account, so a photo
      changed on another device shows. Checks and crop arithmetic in `lib/avatar.js` (tested).
    - Tested in `ProfilePhotoIT`, `AvatarImagesTest` and `AvatarServiceTest`.
    - **Known limits:** a photo removed by an administrator stays in the holder's open page until it re-reads the account (a
      reload, or the next sign-in); photos are stored in the database, fine at this size for a few thousand accounts (256 KB
      at most, about 20 KB typical).
42. **The Donor Portal's Dashboard is laid out like the Admin Dashboard and shows only the donor's own figures, plus one citywide
    figure about their own blood group.** Added December 2026, the project owner's decisions. No migration.
    - **`GET /api/donors/me/group-need`** (`DonorController` → `DonorGroupNeedService`, package `com.bloodlink.donor`) →
      `DonorGroupNeedResponse` `{ bloodType, usableUnits, status, criticalBelow, lowBelow }`: the usable units of the donor's
      **profile** group summed across every bank (`BatchStockService.usableUnitsByBank`, the query the new-request alert uses,
      so expired units never count, Business Rule 24) and its level by `StockStatus.fromUnits` (Business Rule 3: CRITICAL, LOW
      or SUFFICIENT). **One citywide figure only: no bank is named and nothing per bank is returned** (a count of banks short
      of the group was removed in December 2026, the project owner's decision: it could read "2 of 2 banks are short" under a
      Healthy city total). With no group on the profile (Business Rule 28) the three figures are null.
      DONOR only in effect: SecurityConfig's `/api/donors/**` rule admits DONOR and ADMIN, and an account with no donor profile
      (an ADMIN) gets the donor endpoints' usual 404; any other role a 403, no token a 401. Read-only; the caller's own donor
      row, from the token. Tested in `DonorGroupNeedIT`.
    - **Frontend (`pages/DonorPortal.jsx`, charts in `components/DonorDashboardCharts.jsx`, styles in `donorDashboard.css`,
      figures and wording in `lib/donorDashboard.js`, tested).** Top to bottom:
      - **Five summary cards** in the portals' colours, styled as the Admin Dashboard's `.ad-stat`, all but the first with a small picture
        along its foot (`Stat`'s `foot`; logic in `lib/donorDashboard.js`, tested):
        **Blood Group** (no picture, by the project owner's choice: "Confirmed by test", or "Universal Donor" for O- and
        "Universal Recipient" for AB+; "Not recorded" / "Tested when you give" until a bank tests it); **Donations** ("Since <Mon year>"
        and twelve segments, one per month of the last 12, lit where they gave); **Appeals Waiting** (red while any is
        unanswered, green otherwise; the newest one's group and bank, and "Latest 2 hrs ago"; the card opens Donation
        Appeals); **Units Given** ("About 1.4 litres in all", a unit counted as 450 ml,
        `WHOLE_BLOOD_UNIT_ML`, and a "2 this year" chip for the UTC calendar year, `unitsSummary`); **Next Donation** (amber
        "N days" and the date while recovering, green "Now" when eligible, and a bar filling as the 90 days pass).
        There is no "lives helped" figure: a donor cannot know whose life their blood saved (the project owner's decision),
        and no Certificate card (removed in December 2026; the Certificate page is in the sidebar). A card under 180px wide (a
        1100px window, or a phone) drops its icon so its words are not cut short.
      - **Recovery & Eligibility**, a large panel: a ring (the share of the 90 days passed and the days left, or a green tick
        once eligible), a line of words, a timeline (last donation, today, eligible from), a care tip, and the **Donate** button
        (Business Rule 29's booking form) while eligible with no visit booked. Once one is booked, the same place shows it:
        "Visit booked", the date and time, the bank, and Cancel visit with a short confirmation ("Cancel this visit?",
        Keep it / Yes, cancel); this replaced the Next Visit card. A donor who never
        gave sees "You can donate now" and three steps (book, tested, give). Eligibility is the server's `eligibilityStatus`
        and `eligibleSince` (Business Rule 2); the browser only counts the days between, in UTC.
      - **Two small white cards beside it**, exactly as wide as the last summary card (the project owner's choice, December
        2026, moved from Donation History): **By year** (a bar per year for the latest three years, newest first, with the
        count; `donationsPerYear` in `lib/donationHistory.js`) and **Highlights** (first donation, the usual gap between
        donations and the busiest year, `historyHighlights`; the gap row appears from the second donation). Each has a short
        empty message before the first donation.
      - **Four chart cards, two by two**, each a `ChartPanel`: a tinted icon tile, the title with a one-line explanation under
        it, a chip on the right where the card has one (no links to other pages: Where You Gave's "View history" and Your
        Answers to Appeals' "View appeals" were removed in December 2026, the project owner's choice; the sidebar opens both pages), a hairline under the header, a short
        accent on the top edge and a soft wash in the corner, all in the card's tone (trend red, appeals wine, where you gave
        navy, the city card the colour of the level it shows). The city card's "Live" chip has a pulsing dot (it stays still
        when the system asks for reduced motion); the figure is re-read every 30 seconds. On a phone the titles wrap rather than being cut.
        The charts: **Donation Trend** (donations per month over the last 12 months as the Admin Dashboard's 3D
        columns, with each 90-day recovery shaded behind them); **<group> Across Makeni** (a half-circle dial with the Critical,
        Low and Healthy zones, the city's usable units, its level and a one-line headline, from the endpoint above); **Where You
        Gave** (a donut of donations per bank, each bank keeping its colour by name, more than four folded into "Other"); **Your
        Answers to Appeals** (received, said yes, said no, not answered, from the appeals' `response`, or the older `accepted`
        flag). Each has a designed empty state. The dashboard now also reads the full appeal list (`GET
        /api/notifications/appeals`), and re-reads the city figure on the 30-second poll.
      - The old dashboard lists (recent donations, appeals with answer forms, the eligibility banner, the booking strip and the
        milestone strip) are gone; Donation History and Donation Appeals hold those. `ExtrudedBar`, the 3D column, is now shared
        (`components/ExtrudedBar.jsx`) by both dashboards.
      - **Fits the window from 1100 × 720** (rows sharing the height: cards, then the panel, then the charts, 2 : 3), scrolls
        below that, and stacks on tablets and phones; checked in headless Chrome at 1920×1080, 1366×768, 1280×720, 1100×720,
        820×1180 and 390×844 for a donor who is eligible, recovering, brand new and without a blood group.
    - **Known limits:** the recovery shading assumes Business Rule 2's 90 days for every donation; the trend counts donations,
      not units (the tooltip gives both).

43. **The Hospital Portal's Dashboard is a read-only summary; requests are raised and followed on a new Blood Requests page.**
    Added December 2026, the project owner's decisions (open to change). No migration.
    - **`GET /api/hospital/dashboard`** (`HospitalDashboardController` → `HospitalDashboardService`, package `com.bloodlink.hospital`) →
      `HospitalDashboardResponse`: cards (requests raised this UTC month, open requests, units awaiting, units received this month,
      open emergencies, fulfilment rate by Business Rule 23's formula, null when nothing is decided; appended December 2026,
      `totalRequests`, every request the hospital has raised, and `unitsReceivedTotal`, every unit any bank has given it), attention (the oldest open
      request and the oldest open emergency), citywide stock (`ReportSummaryService.dashboardStock`, Business Rule 39's), and over
      the last 12 calendar months (UTC, this one included): raised and filled per month, units requested against received per
      group (CANCELLED left out), requests by status, and units received from each bank. The caller's own hospital only;
      HOSPITAL_STAFF only (SecurityConfig, and `HospitalStaffAccess`, shared with Business Rule 38's report: ACTIVE and assigned,
      else a 403). Tested in `HospitalDashboardIT`.
    - **Frontend:** sidebar Dashboard, Blood Requests, Request History, Blood Availability, Reports, Settings. The Dashboard
      (`pages/HospitalOverview.jsx`, charts `components/HospitalDashboardCharts.jsx`, styles `hospitalDashboard.css`, logic
      `lib/hospitalDashboard.js`, tested): laid out as the Blood Bank Dashboard is (December 2026, the project owner's
      choice; its layout rules in `bankDashboard.css` apply under `.hp-root` too): five summary cards (December 2026, the
      project owner's choices): **Total Requests** (every request raised, "10 new this month" under it), **Open Requests** (how
      many requests still wait for blood, and how many are emergencies), **Units Awaiting** (the blood units still owed on
      them), **Total Units Received** (all time, "52 this month" under it) and **Fulfilment Rate**; Open Emergencies has no card,
      since Needs attention lists them. The hospital keeps its own five-column card row, and from 1025px the middle row shares
      those five columns so every edge lines up: **Blood Across Makeni** under cards 1-2, a line chart over the eight blood groups (`GroupLine`: Makeni's
      usable units of each group as a navy line with a light area, each point in its level's colour with its units above it,
      the group and its level under the axis, dashed Low and Critical lines, a group's figure on pointing or with the arrow
      keys; it replaced a 3D column per group), **Needs attention** under cards 3-4 (the Blood Bank Dashboard's white list:
      open emergencies, the oldest open request and the group Makeni holds least of, each green when calm; plain rows that
      only inform, as on the Blood Bank Dashboard, `attentionItems`) and three stock alert cards under card 5 (Critical Groups,
      Low Groups, each green when there are none, and In Stock, `stockAlertCards`); then Request Trend, Requested vs
      Received, Request Outcomes and Who Supplied You. Request Trend is a two-line
      chart (`DoubleLine`, December 2026, replacing paired columns): raised (navy) and filled (green) per month, each line with
      a light area of its own colour under it, as Blood Across Makeni has, each line's total in the legend and both figures on
      pointing or with the arrow keys (`requestTrendLines`). Requested vs Received is a stacked 3D column per blood group
      asked for (`StackedSupply`, December 2026, the project owner's choice), most requested first: as tall as the units
      requested (the figure above it), green below for the units received and red above for those never received, the
      totals in the legend and the subtitle, each column's figures on pointing, "Most short" under it (`supplyStack`). Re-read on
      request notices and the 30-second poll. Fits the window from 1100×720; stacks on tablets and phones (checked at 1920×1080,
      1366×768, 1280×720, 1100×720, 820×1180, 390×844). **Blood Requests** (`pages/HospitalBloodRequests.jsx`, styles
      `bloodRequests.css`, checks and wording `lib/bloodRequestDesk.js`, tested; the form's values and the actions stay in
      `HospitalDashboard.jsx`, so a half-typed request survives a visit elsewhere), redesigned December 2026: a **New blood
      request** card (blood group as eight buttons, units with a − / + stepper kept to 1–500, urgency as three buttons with
      their colours, an optional ward or patient reference, then "You are requesting 2 units of O- · Emergency" and **Send
      request**, disabled while the units or reference would be refused; the outcome line clears on the next change) beside
      **Open requests** (a strip of open, emergencies, units needed and units received; then one row per request with an
      urgency edge and tag, the reference, ward and age, a bar of units received with each bank's units added up, the status
      — Pending or Partly filled — and Cancel request, Business Rule 35). From 1025px the cards share the window and only the
      list scrolls; a narrow list card puts each row's status and button underneath (a container query). Checked at the six
      sizes above.
    - **Blood Availability** (redesigned December 2026, the project owner's requests).
      **`GET /api/hospital/stock-trend?days=7|30|90&bloodType=`** (`HospitalStockTrendController` →
      `HospitalStockTrendService`, HOSPITAL_STAFF only by SecurityConfig and `HospitalStaffAccess`; days default 30, anything
      else a 400 on `days`; a group not one of the eight a 400 on `bloodType`; blank means all groups) →
      `StockTrendResponse` `{ from, to, days, bloodType, dates[], banks[{ bloodBankId, name, units[] }], total[] }`: usable units
      at the end of each UTC day, today included, per bank (every bank, A-Z, zero-filled) and citywide. **Nothing stores stock
      history, so each day is rebuilt from the batch records** (one native query, `com.bloodlink.stock.StockHistoryQuery`, shared
      with the Blood Inventory page's trend, Business Rule 44): a batch counts on day d when it was received
      before the end of d and its expiry date is d or later, holding its units received less the allocations of contributions
      made and the write-offs recorded before the end of d. By the stock identity (Business Rule 24) today's figure equals
      today's usable stock. Per-bank totals only, never a batch. Tested in `HospitalStockTrendIT` (a week of known answers
      with a write-off, an issue, an expired batch and another group; the refusals). **No page reads it since December 2026**, when the chart changed to stock by blood group (below); it is
      kept for a later trend view. **Frontend**
      (`pages/HospitalBloodAvailability.jsx`, styles `bloodAvailability.css`, logic and wording `lib/bloodAvailability.js`,
      tested; the table's rows still come from the portal's quiet re-read). **One card at a time**, chosen with the Admin
      Reports' **Chart / Table** switch (`ReportCharts.jsx` `ChartBlock`'s look) at the top right of the card shown: Chart
      (the default) and Table read the same rows. Chart: **Current blood stock** (December 2026, the project owner's choice,
      in the Admin Dashboard's Current Blood Stock style, replacing a 30-day trend): the eight blood groups along the bottom,
      each with its citywide level under it when not Sufficient; a line for all blood banks in navy with a light area, each
      point in its citywide level's colour with its units above it, and a thinner line per bank (its colour by name); dashed
      Low (40) and Critical (15) lines labelled on the right, which apply to each bank and to the city; four figures above
      (usable across Makeni, the critical groups, the low groups, the lowest group); a plain legend. Drawn in SVG at the
      box's real pixel size; hover, or focus and the arrow keys / Home / End, tints a group and shows each line's units in a
      tooltip; a hidden table gives screen readers the same figures (`groupChartLines`, `lowestGroup`). **Every line is drawn
      raised, as the Admin Dashboard's Donation Trend is** (the project owner's choice, December 2026): a soft shadow just below
      it, the line shaded from a lighter start to its colour, a thin highlight along its top, and each point with its own
      shadow and a small glint (`lineShades`). Table: **Stock by
      blood group** in the Admin Console's table style: each bank's units and status badge, the citywide total with a bar
      in its level's colour, **Expiring soon** (the citywide units expiring within 28 days, Business Rule 24's figure summed
      from each bank's `expiringSoonUnits` — a per-group total, never a batch — with "First on 14 Dec", "First tomorrow" or
      "First today" from the earliest usable expiry date, amber when that is within 7 days, grey "None" otherwise, and each
      bank's share in the tooltip and for screen readers; `expiringSoonCell`); a
      status key underneath, with what "Expiring soon" means; the card's line under its title adds the citywide units
      expiring. The page scrolls inside the portal when the window is short; narrow cards stack the controls, and on a phone
      the table scrolls sideways with the blood group column held in place (container queries). Checked at 1920×1080, 1366×768, 1100×720 and 390×844.

44. **The Blood Bank Dashboard is a read-only summary of the staff member's own bank, laid out as the Admin Dashboard is;
    incoming requests and booked visits moved to a new Requests & Visits page.** Added December 2026, the project owner's
    decisions ("option 1", the last 12 months). No migration.
    - **`GET /api/blood-banks/{bloodBankId}/overview`** (`BankDashboardController` → `BankDashboardService`, package
      `com.bloodlink.bloodbank`) → `BankDashboardResponse` `{ bloodBankId, bloodBankName, today, from, to, cards, stock,
      criticalBelow, lowBelow, alerts, attention, byMonth, outcomes }`. **Who:** active BLOOD_BANK_STAFF of the bank in the
      path only. SecurityConfig admits any signed-in role to `GET /api/blood-banks/**`, so the service refuses first, before
      anything is read: `ActingBankResolver.resolveOwnBank` (ADMIN, hospital staff and donors a 403), then a 403 if the path
      names another bank. An administrator has the citywide Admin Dashboard (Business Rule 39). Tested in `BankDashboardIT`.
    - **What it counts**, "today" and "this month" in UTC from the injected `Clock`, every figure for this bank only:
      - `cards`: usable units and those expiring within 28 days (summed from `InventoryService.listInventory`, the Inventory
        screen's own rows, so the two never disagree, Business Rule 24); open requests this bank can still act on (open and
        not declined by it, the Requests & Visits list's scope, Business Rule 20), their emergencies and the units still
        needed (requested minus received from every bank); donations this month, last month and in all (`donationsTotal`,
        every donation recorded here to today, appended last), by `donation_date`; units this bank has given to hospital
        requests in all and this UTC month (`unitsIssuedTotal`, `unitsIssuedThisMonth`, appended last: the sum of its
        contributions' `units_contributed`, Business Rule 20);
        BOOKED visits dated today or later, today's, and the first one after today with its time (Business Rule 29; the Upcoming Visits card reads "Next: Fri 12 Dec, 9:30 am" or "Next: tomorrow at 9:30 am");
        its roster (Business Rule 21) and, of it, the donors Business Rule 2 lets give today (`Donor.eligibilityCutoff`).
      - `stock`: all eight groups' usable units with Business Rule 3's level.
      - `alerts`: expiring soon (usable batches with units expiring today to today + 28) and expired (past expiry, units
        left): units, batches, groups and the earliest expiry date of each.
      - `attention`: the oldest open emergency and the oldest open request it can act on (display reference, hospital, group,
        units outstanding, raised at; never the ward or patient reference).
      - `byMonth`, every month of the last twelve, this one included, zero-filled: donations recorded here; units in (new
        batches from a donation or Add New Batch, by `received_at`; V19's MIGRATED batches were stock already held, so are
        left out); units this bank supplied to hospitals (its contributions, by `contributed_at`); units written off.
      - `outcomes`: requests this bank answered in the period (its first contribution or its decline, whichever came first),
        by its answer: gave every unit asked for, gave some, or declined (a contributor cannot decline, so each request is
        counted once).
    - **Frontend.** Sidebar on every bank page: Dashboard, **Requests & Visits** (new), Blood Inventory, Reports, Donors,
      Request history, Settings. **Dashboard** (`pages/BloodBankOverview.jsx`, chart `components/BankDashboardCharts.jsx`
      `MonthBars`, styles `bankDashboard.css`, figures and wording `lib/bankDashboard.js`, tested): six summary cards, the blood
      and hospitals half then the donors half (December 2026, the project owner's choice): Usable Units, red, "87 expiring
      soon"; Hospital Requests, amber (the open hospital requests it can act on), "5 emergencies · 51 units"; **Total Units
      Issued**, navy, every unit this bank has given to hospital requests, "37 units this month" or "None this month yet";
      Total Donations, green, every donation recorded at this bank, "12 this month" or "None this month yet"; Upcoming
      Visits, wine, "3 today · next tomorrow" or "Next: Fri 12 Dec"; Registered Donors, red, "268 can donate today" (five
      colours for six cards, so red is at both ends and never beside itself); then, on the same six columns, so every
      edge lines up with a card above as the Admin Dashboard's alerts line up with its Pending Requests card (December 2026), **Current Blood Stock** under cards 1-3 (a column per group coloured by level, the Low and Critical lines) beside
      **Needs attention** under cards 4-5 (its title inside its white card, so its top meets the stock chart's; the oldest
      open emergency, today's visits, expired stock to write off; plain cards
      that only inform, not buttons) and, under the last card, **Stock alerts** (no visible heading, as on the Admin
      Dashboard; Critical Groups naming the groups under 15 units;
      Expiring Soon with the first expiry date; **Written Off**, the units this bank wrote off
      this UTC month, with last month beside it, read from `byMonth`'s `unitsWrittenOff`, navy as a
      record rather than a warning (`writtenOffCard`); each green when clear; each card's heading and number share its
      top line; three cards since December 2026, when Expired Units was removed as the same figure Needs attention
      already lists as a task; plain cards that only inform, not buttons — Blood Inventory is where staff act); then four charts over the last 12 months, with the same gap, so
      their middle edge meets the stock chart's: Donation Trend,
      Units Supplied, Stock In and Out (in against supplied plus written off) and Request Outcomes (gave all, gave some,
      declined). Donation Trend and Units Supplied are line charts (December 2026, the project owner's choice, Blood Bank Dashboard
      only): `BankDashboardCharts.jsx` `TrendLine`, a navy line with a light area in the Admin Dashboard's Donation Trend
      style, drawn at the box's measured size; with room every month carries its number, and where months are under 34px
      apart only the highest and the latest do and every other month is named (`trendScale`, `trendPoints`,
      `labelledTrendPoints`, `namesTrendMonth` in `lib/bankDashboard.js`, tested); pointing, or focus and Left / Right /
      Home / End, shows a month's figure in a tooltip. The four charts are navy (Stock In and Out, still columns: navy in, grey-blue `#7B91A8` out) with white headings and navy icons:
      red, amber and green are kept for status, the stock columns and the request outcomes, so problems stand out (December
      2026, the project owner's choice; a coloured band behind each heading was tried and removed as too colourful). The stock columns, chart cards, donut and alert cards are the Hospital Dashboard's own parts
      (`HospitalDashboardCharts.jsx`; `hospitalDashboard.css`'s rules now apply under `.bb-root` too), so the two dashboards
      look alike. Re-read quietly on request, stock and booking notices and the 30-second poll. Fits the window from
      1100×720 with nothing cut short (a summary card under 215px, or an alert card under 240px, drops its icon; a summary
      card under 180px, six across at 1100px, wraps its label and note onto a second line); stacks on
      tablets and phones; checked at 1920×1080, 1366×768, 1280×720, 1100×720, 820×1180 and 390×844. **Requests & Visits**
      (`pages/BloodBankRequestsVisits.jsx`, styles `requestsVisits.css`, figures and wording `lib/bankRequestDesk.js`, tested;
      the data, the actions and the Decline dialog stay in `BloodBankDashboard.jsx`, which shows the Dashboard, this page
      and Settings), redesigned in December 2026 in the Hospital Portal's Blood Requests look (Business Rule 43): an
      **Incoming hospital requests** card (a strip of open requests, emergencies, units still needed and how many this bank
      can help with, meaning it holds at least one usable unit of the group; All / Emergencies / You can help filters with
      counts, in the server's order; then one row per request, framed by a clear navy-grey border (`#8FA0B5`, made stronger at the owner's request so it shows without hovering; near-full navy under
      the pointer; December 2026, the project owner's request, so the requests are clearly separated), with an urgency edge and tag, its status, the hospital,
      reference, ward and age, a bar of units received with each bank's units added up and this bank's called "from you",
      and what this bank holds, "You hold 60 B+ · can cover all 3", "can give 1 of 3" or "No usable B- here"; on the right a
      − / + units box kept to 1 up to the most it can give, Contribute, and Decline, confirmed as before but **not offered
      once this bank has given to the request**, which the server refuses anyway, Business Rule 20) beside **Upcoming
      donation visits** (today, the next 7 days and all booked; the visits grouped under Today, Tomorrow or the date, each a small
      card in the request cards' style, December 2026: the same navy-grey border, a navy edge for today and grey for later days,
      the blood group tile, the donor with "Blood group O+" or "Blood group not recorded yet" under the name, and the
      time ("9:30 am") as a chip on the right, amber with a sun before noon, navy with a sunset from noon). Skeleton
      rows while loading, an error with Try again, and designed empty states. From 1025px the cards share the window and only
      the lists scroll; a narrow request card puts each row's units box and buttons under it; phones and tablets stack the
      cards, requests first. Checked at the six sizes above. The old dashboard's stock table is gone (Blood Inventory has it).
    - **Sample stock history (`V38`, the project owner's request, December 2026).** In the main migration folder but acting
      only on a database named `bloodlink_dev`, like V34/V35, and insert only: each V34/V35 sample donation dated 1 January
      to 10 December 2026 with no batch gets the batch Record Donation would have made (expiry + 42 days), plus a few Add
      New Batch deliveries; most are issued in weekly rounds through FULFILLED hospital requests (shared by both banks when
      both issue a group that week, so "Gave some" appears), with contributions and allocations; some are damaged, fail
      testing or expire and are written off with their STOCK_WRITTEN_OFF audit entries; about one week in three a request is
      declined by every bank (REJECTED). Batches received in the last weeks keep their units, so current usable stock rose
      (Makeni Regional 143 to 225, Holy Spirit 116 to 172 on the owner's database). No notification is written. It checks
      the stock identity of every new batch before it finishes. Backup taken first:
      `C:\Users\abdul\Desktop\MyFile\RealProjects\BloodLink-backups\bloodlink_dev-before-V38-2026-12-11.dump`.
      **`V39`** (same rules, the owner asked for bars that rise and fall rather than climb with the donations) adds Add
      New Batch deliveries in January to August, most of each issued to the hospitals in the same month through new FULFILLED
      requests and the rest written off when it expires, so February, March and June outrank October; current stock is
      unchanged. Backup first: `bloodlink_dev-before-V39-2026-12-11.dump`, same folder.
    - **Blood Inventory's stock trend: `GET /api/blood-banks/{bloodBankId}/stock-trend?bloodType=`** (`BankDashboardController`
      → `BankStockTrendService`) → `BankStockTrendResponse` `{ bloodBankId, bloodBankName, from, to, days, bloodType, dates[],
      total[] }`: this bank's usable units at the end of each of the last 30 UTC days, today included (zero-filled), for one
      blood group or, with none, all eight; rebuilt from the batch records by `StockHistoryQuery`, the Hospital Portal chart's
      own calculation (Business Rule 43) limited to this bank, so today's figure is today's usable stock. Who: as the
      overview, active BLOOD_BANK_STAFF of the bank in the path only (`resolveOwnBank`, then a 403 for another bank); a
      group not one of the eight is a 400 on `bloodType`. Tested in `BankStockTrendIT` (the known answers, another bank's
      stock left out, the refusals). Drawn by `InventoryStock.jsx` `StockTrendCard`, re-read when the page re-reads the
      inventory (a new batch, a write-off or a stock notice).
    - **Known limit:** the endpoint was not added to the Postman collection (nor were the other dashboards').

45. **Every name, the donor's area, age and agreement to the terms are checked by one shared rule each, on the server
    and, as a twin, in the browser as the form is filled in.** Added December 2026, the project owner's decisions. Schema:
    `V41` (`donors.terms_accepted_on`). Existing rows are never re-judged: each rule runs only when a value is entered
    or changed.
    - **Tidying first** (`TypedText.tidy`, `com.bloodlink.common`; twin `lib/typedText.js`): one Unicode form (NFC),
      curly apostrophes made straight, any run of spaces, tabs, line breaks or no-break spaces made one space, plain
      spaces trimmed. Nothing else is changed: a character that does not belong is refused, never deleted (Business
      Rule 13's reasoning). Capitals are kept as typed.
    - **Full name (`PersonName`, twin `lib/personName.js`), for every account wherever a name is entered:** donor
      registration, Profile Settings (every role), an administrator creating a staff account and the first-administrator
      settings (Business Rule 27). At most 100 characters; only letters of the Latin alphabet (accents such as é
      included), spaces, hyphens, apostrophes and full stops, so no numbers, symbols, emoji or invisible characters
      (zero-width spaces and direction overrides, which can make one name look like another, for example in the Audit
      Log); each name starts with a letter, a hyphen or apostrophe sits between letters ("Mary-Jane", "O'Neil") and a full
      stop follows a letter (initials: "Mohamed S. Kamara", "Jr."); **at least two names of two or more letters, in the
      one field** (initials do not count: "A. Kamara" and "M.S. Kamara" are refused). Refusals are a 400 on `fullName`
      naming the mistake ("A name can't contain numbers.", "Enter both a first name and a last name." …), from the
      payloads' `@ValidPersonName` constraint (so several fields are reported together) and again in each service
      (`PersonName.normalize`, which stores the tidied form). The bootstrap refuses a bad name with an ERROR line.
    - **Area or community (`AreaName`, twin `lib/areaName.js`), at registration:** at most 100 characters; Latin
      letters (accents included), the digits 0-9, spaces and `, . - ' /`; starts with a letter or number, ends with a
      letter, number or full stop, never two marks side by side, and at least two letters ("12345" is refused). A 400 on
      `address` (`@ValidAreaName`, then `AreaName.normalize`).
    - **Age (`DonorAge`, `com.bloodlink.donor`, twin `lib/donorAge.js`): 18 to 65 years old on the day of
      registration**, today being the UTC date from the injected `Clock` (`AuthService` now takes it). A 400 on
      `dateOfBirth` ("You must be at least 18 years old to register as a blood donor.", "You must be 65 or younger to
      register as a blood donor.", or a future date). Someone born on 29 February turns a year older on 1 March in a year
      without one. Judged at registration only: a donor who later turns 66 is not affected (donation eligibility is
      Business Rule 2's, unchanged). The Register form's date box starts **empty** (it used to start at 1 January 2000) and
      its picker offers only dates the rule accepts (`dateOfBirthBounds`).
    - **Terms and conditions:** `RegisterRequest.acceptedTerms` must be `true` (`@NotNull @AssertTrue`, and again in
      `AuthService`), or a 400 on `acceptedTerms` with nothing written; the date it was accepted (UTC, the day only, the
      owner's choice) is stored as `donors.terms_accepted_on`. Donors who registered before V41 have none. The terms text
      itself is still to be written (the link goes to `#terms`).
    - **Email for staff and administrators** (Business Rule 18 widened): creation (Business Rule 14) and Profile Settings
      now use `EmailAddress.normalizeRequired`, the donor's strict format check made required ("Enter a valid email
      address, like name@example.com."), in place of Bean Validation's `@Email` (which accepted `name@gmail`) and, in
      Profile Settings, no check at all. Twin `lib/emailAddress.js`.
    - **The phone number is checked as it is typed** (the owner's request), by `lib/phoneNumber.js`, the twin of
      `PhoneNumber.normalize` (Business Rule 13): a letter, a symbol, too many digits or a start no Sierra Leone number
      has shows the server's sentence at once; a correct start still too short only once the box is left; a whole number
      shows "You'll sign in with +232 76 900 005" in green. The server still normalises and decides.
    - **Frontend.** Register (`pages/Register.jsx`, logic `lib/registration.js`, tested): a field's problem shows once the
      donor leaves it (the server's own answer first, until the field changes), Create account stays disabled until the
      whole form would be accepted, and once the donor has started a short line under it says what is still needed
      ("To continue, complete: gender and the terms box.", or one general sentence when more than three parts are missing;
      nothing on an empty form, so the page still fits 1100×720). Profile Settings and the Admin Console's Create staff
      account form check the name and email the same way (and the phone, in Create), and disable their button while either
      would be refused. **Create also requires the hospital or blood bank the role needs** (December 2026, the project owner's
      request; `lib/manageAccount.js` `missingFacilityProblems`, shared with the Manage box, tested): Create account stays
      disabled until one is chosen, and the server's own sentence ("Choose the hospital this staff member works at.") shows
      under the menu, with a red border, once another box has been left; Profile Settings points out a stored name from before this rule as soon as anything else is
      changed, since the server would refuse it. Continue with Google is unchanged and still inert (to be built later).
      **The Manage box's Details section (Business Rule 17)** does the same for what it edits (`AccountDetailsForm`, logic
      `lib/manageAccount.js` `accountDetailsProblems`, `accountDetailsChanged`, `newPhoneNote`, tested): the phone by the
      sign-in phone rule as it is typed, with "They will sign in with +232 77 123 456 from their next sign-in." in green
      under a whole new number; the facility the role uses required (the server's own sentence); Save disabled until a
      real change would be accepted, their own number typed another way being no change. The server already judged both
      (`PhoneNumber.normalize`, `assignFacility`); `AdminEditAndAuditLogIT` now also proves a malformed number is
      refused with nothing changed or recorded.
      **Record Donation's donor lookup (Business Rule 8)** too (`RecordDonationModal`, logic `lib/donorLookup.js`
      `lookupPhoneProblem`, `donorMatchesTypedPhone`, tested): the number checked by the sign-in phone rule as it is typed,
      Find donor disabled until it is a whole number (so a mistyped one is never sent), and **editing the number to any
      other clears the found donor and the half-filled form**, since a donor left beside a different number is how a
      donation gets recorded for the wrong person (the same number typed another way keeps them). The server already
      normalised it (`DonorLookupService`); `DonorLookupServiceTest` now names seven malformed numbers.
      **Sign in** too (`Login.jsx`, logic `lib/signIn.js` `signInProblems`, tested): the number checked by the sign-in phone
      rule as it is typed (wrong characters and extra digits at once, an unfinished number once the box is left), and the
      password **only required**, never judged by Business Rule 30, since a password set before that rule must still sign
      in. Pressing Sign in with a problem shows it under the box and sends nothing. **Unlike the other forms the button is
      not disabled while the boxes look wrong:** a browser filling in a saved password may hide it from the page until the
      next click, which a disabled button would swallow. A malformed number was already a 400 that counts as no failed
      attempt (Business Rule 34); `RateLimitIT` now cycles six of them and checks the message.
    - **New blood banks and hospitals (Business Rule 19), added the same month at the owner's request.** Each field of
      `POST /api/admin/blood-banks` and `/api/admin/hospitals` meets a shared rule, through `@ValidFacilityField` on
      `CreateFacilityPayload` (so every problem is reported together) and again in `AdminFacilityService`:
      - **Name (`FacilityName`):** tidied as above; at most 100 characters; Latin letters (accents included), the digits
        0-9 (real names carry them: "34 Military Hospital"), spaces and `. , - ' & ( )`; starts with a letter or number,
        ends with a letter, number, full stop or closing bracket; never two of `. , - ' &` side by side; brackets in single
        pairs around words ("Princess Christian Maternity Hospital (PCMH)"); at least three letters. Capitals as typed.
        Uniqueness is unchanged (Business Rule 19).
      - **Location (`AreaName.normalizeLocation`):** the donor's area rule above, worded for a location ("Enter the
        location in words, e.g. Kabala Road, Makeni.") and reported on `location`.
      - **Contact phone (`FacilityPhone`, the project owner's decision):** a Sierra Leone number, 8 digits after the
        country code, typed local (`076900005`) or international (`+232 76 900 005`), judged by Business Rule 13's
        `PhoneNumber.normalize` with its own message ("Enter a valid Sierra Leone phone number — 8 digits after the country
        code, …"; blank is "Enter a contact phone number.") and **stored as `+232` and 8 digits**. Landlines with other
        lengths, extensions, dashes and brackets are refused. Not unique. The Facilities list shows it grouped
        (`formatPhoneForDisplay`, "+232 76 900 005"); a number stored before this rule is shown as it was entered.
      - **Frontend:** the Admin Console's Create New form (`CreateFacilityForm`, logic `lib/facilityForm.js`, the
        location's wording in `lib/areaName.js` `locationProblem`, the phone's `lib/phoneNumber.js`) shows a field's problem
        once it is left or Create is pressed (the phone's wrong characters and extra digits as they are typed, as on
        Register), the server's own answer first until that field changes, and keeps Create disabled until all three would
        be accepted; it sends the tidied values (`facilityPayload`).
    - Tested in `PersonNameTest`, `AreaNameTest`, `DonorAgeTest`, `FacilityNameTest`, `FacilityPhoneTest`,
      `AuthServiceTest`, `AdminFacilityServiceTest`, `RegistrationValidationIT` and `AdminFacilityCreationIT`; the browser
      twins in `personName.test.js`, `areaName.test.js`, `donorAge.test.js`, `phoneNumber.test.js`,
      `emailAddress.test.js`, `registration.test.js` and `facilityForm.test.js`, with the same cases as the server's tests.
    - **Known limits:** names in other alphabets (Arabic, for example) are refused; a single-name person cannot register;
      existing names, areas, emails, facility names, locations and phones that break these rules stay as they are (a
      facility cannot be edited at all, Business Rule 19).

46. **Every account holds a recovery key, and with it anyone can set a new password from the Sign in page without staff
    or an administrator.** Added December 2026 for donors, the project owner's decision (chosen over security questions,
    whose answers are often guessable or findable), and **widened to every role the same month** (the owner's decisions:
    every role, an account without a key must make one at its next sign-in, the recovery key only and no SMS, and the
    administrator's reset kept). Schema: `V42` (`users.recovery_key_hash`, `users.recovery_key_created_at`, one audit
    action) and `V43` (drops V42's donor-only check; no row changed). Package `com.bloodlink.recovery` (`RecoveryKeys`,
    `RecoveryKeyService`, `RecoveryKeyController`, `RecoveryKeyDrafts`), the gate in `com.bloodlink.security`
    (`RecoveryKeyPolicy`, `RecoveryKeyGate`). "Forgot password?" no longer asks an administrator to call back (Business
    Rule 33, retired); the administrator's reset (Business Rule 31) stays for someone who lost their key.
    - **The key:** 12 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (no O or 0, no I, L or 1, since it is copied by
      hand), drawn from a `SecureRandom`, shown `K7MP-4QXD-9WRT`. Typed back, spaces, hyphens and small letters are
      ignored (`RecoveryKeys.normalize`); anything else is a 400 on `recoveryKey` ("Enter your 12-character recovery key,
      like K7MP-4QXD-9WRT. Letters and numbers only."). **Only its BCrypt hash is stored**; the key itself is readable once,
      in the answer that made it (`Cache-Control: no-store`), and appears in no log, audit entry or notification.
    - **Made at registration** for a donor: `POST /api/auth/register` answers `RegistrationResponse`, the sign-in shape plus
      `recoveryKey` (no-store). `AccountResponse.recoveryKeyCreatedAt` (on `GET /api/users/me`) says when the current key
      was made, null when there is none. Staff and administrators make theirs at their first sign-in (the gate below).
    - **The gate: an account with no key must make one before anything else** (server-enforced, like Business Rule 27's).
      `UserRepository.findAccessById` reads `recoveryKeyMissing` in the same one query per request (`AccountAccess`), and
      `JwtAuthenticationFilter` answers every other request with a **403 `code: "RECOVERY_KEY_REQUIRED"`** ("Make your
      recovery key before you use BloodLink. …"). Allowed meanwhile (`RecoveryKeyGate`): `GET /api/users/me`,
      `POST /api/users/me/recovery-key/draft`, `POST /api/users/me/recovery-key`, `POST /api/users/me/session` (Business
      Rule 47), OPTIONS and the public endpoints. The STOMP CONNECT is refused too. **A temporary password is replaced
      first**: the must-change gate answers before this one, and the password change itself is not held by it.
      `AuthResponse.user.recoveryKeyRequired` and `AccountResponse.recoveryKeyRequired` tell the page. The setting
      `bloodlink.recovery-keys.required` (`BLOODLINK_RECOVERY_KEYS_REQUIRED`, default true; leave it) is false only in
      `application-test.properties`, since most integration tests build accounts without keys; `RecoveryKeyGateIT` turns it
      on. Who has no key: every staff and administrator account made before V43, a donor who registered before V42 and has
      not made one, and any account an administrator has reset (Business Rule 31 removes the key).
    - **Reset with the key: `POST /api/auth/recovery-key-reset` `{ phone, recoveryKey, newPassword }`, public, any role**
      (SecurityConfig and `PasswordChangeGate`'s public list). The phone through `PhoneNumber.normalize` (sign-in's 400;
      not the mobile prefix list, so an older number still recovers), the key's shape, and the new password by Business
      Rule 30, are checked first and count nothing. Then **it counts as a sign-in attempt for that number and address**
      (`AuthRateLimits.beginSignIn`, Business Rule 34): a wrong key is a failed sign-in, so three wrong keys or passwords
      in any mix lock the number for 15 minutes (a 429 with Retry-After), and a success clears the number's count. In one
      transaction, the account row locked: the key is compared, **always with one BCrypt comparison** (a stand-in hash for
      an unknown number or an account with no key), and either is the same **401 with a field error on `recoveryKey`**,
      "That phone number and recovery key don't match. Check both and try again.", so nothing tells a registered number
      from an unregistered one; a suspended account with the right key is sign-in's 403. Then the password is replaced
      (`User.replacePassword`, so every earlier session stops working, Business Rule 32, through `PasswordChangedEvent`), a
      forced change is lifted (Business Rule 27: they chose this password), **a new key replaces the used one** and is
      returned once as `{ recoveryKey, createdAt }` (no-store), and the reset is audited as
      **PASSWORD_RESET_WITH_RECOVERY_KEY** with the account holder as actor and subject ("Password reset with the account's
      recovery key from the Sign in page. The key was used up and a new one issued."). Nobody is signed in: they sign in next.
    - **A new key, shown first and saved only once kept**, every role, in two steps, for any signed-in account.
      (1) **`POST /api/users/me/recovery-key/draft` `{ currentPassword }`** → `{ recoveryKey, expiresAt, proof }` (no-store):
      a wrong current password is a 401 on `currentPassword` that keeps the session (Business Rule 16); **nothing is
      written**, so the earlier key keeps working. (2) **`POST /api/users/me/recovery-key` `{ recoveryKey, expiresAt, proof }`**
      → `{ createdAt }` (no-store), storing the key's hash and replacing the earlier key, which stops working only then.
      The draft is not stored anywhere: `RecoveryKeyDrafts` stamps it with a proof, an HMAC-SHA256 (a keyed fingerprint
      only this server can make) over the account, the key and `expiresAt`, 15 minutes ahead (`LIFETIME`), with a secret
      drawn at random at each start and held only in memory; Save checks it in constant time. A key altered, made for
      another account or by another server (or before a restart) is a 400 on `recoveryKey` ("This recovery key couldn't be
      saved. Close this box and make a new one."), and one past its 15 minutes a 400 saying it wasn't saved in time;
      nothing is written either way. Used by the gate's screen and after every password change in Profile Settings.
    - **The demo:** demo seed `V910` gives every demo account without a key one hash of 48 random bytes made once and
      thrown away, so demo visitors sign straight in and nobody knows a demo key (a typed key is 12 characters, so nothing
      typed matches it); a demo account gets a real key by changing its password in Profile Settings.
    - **Frontend.** One panel shows a key wherever one is made, `components/RecoveryKeyCard.jsx` (styles
      `recoveryKey.css`): the key large in a monospace face, Copy, Download (a .txt with the key and how to use it, never the
      phone number), three plain rules (write it down, keep it private, it works once) and either "I have written down or
      saved my recovery key", ticked before Continue, or (`requireCopy`, for a key not yet saved) Save unlocked only once the
      key is copied with Copy or downloaded (`lib/recoveryKey.js` `canSaveNewKey`, `keptKeyLine`).
      - **Register** shows it in place of the form after Create account ("Your account is ready"; Continue to my dashboard
        opens the portal); `api/auth.js` `registerDonor` takes the key out of the answer before the session is stored, so
        it never reaches browser storage.
      - **Make your recovery key** (`pages/MakeRecoveryKey.jsx`, wording `lib/recoveryKeyGate.js`, tested), opened by
        `App.jsx` after sign-in while `user.recoveryKeyRequired` is true, before any portal: the account's password (a
        `useBlankUntilTouched` box), then the key in `requireCopy` mode with "Save and continue", then the portal; Sign out
        at the foot; a key not saved in time offers "Make a new key". The screens' order is `gateScreen`: "Set your own
        password" first, then this, then the portal. Straight after "Set your own password" the password just chosen is
        handed over in memory only, so the password box is skipped. A session stored before the gate learns the flag from
        the portal's account re-read.
      - **Sign in's "Forgot password?"** (`#forgot`, and `#recover` for older links) is the recovery key form
        (`Login.jsx` `RecoverWithKeyForm`), "Forgot your password?": phone, key, new password with the checklist, and the
        password again; each box checked as it is filled in (a look-alike such as O or 1 is pointed out at once), Set new
        password disabled until the form would be accepted, the sign-in countdown shared (`countdownKey(SIGN_IN_FORM,
        phone)`). Under it one line, "Lost your recovery key? A BloodLink administrator can reset your password." and,
        when the support phone is set, "Or call BloodLink on <number>." (`lib/supportContact.js`). After success the panel
        shows the new key ("Your new password is set"), then Go to sign in.
      - **Profile Settings, every role:** **after Update password succeeds, a box opens at once with the new key**
        (`components/RecoveryKeyDialog.jsx`, `requireCopy`, "Save recovery key"). **No Cancel**, and Escape and the
        backdrop do not close it. Saved, the box says "Your password has been changed" ("You will now be signed out on all
        your devices. Use your new password the next time you sign in.") with OK, which signs this device out too
        (`endSession(null)`, the landing page; the project owner's choice). If the key cannot be made, the password stays
        changed and the footer says the old key still works. The Audit Log labels the action "Reset with key" (amber).
        Sign in's form side scrolls when a form is taller than the window, rather than cutting it off.
    - Tested in `RecoveryKeysTest`, `RecoveryKeyDraftsTest`, `JwtAuthenticationFilterTest`, `StompAuthChannelInterceptorTest`,
      `RecoveryKeyIT` (every role makes, saves and uses a key), `RecoveryKeyGateIT`, `AdminPasswordResetIT` (the reset
      removes the key) and `RateLimitIT` (`wrongRecoveryKeysAndWrongPasswordsShareTheNumbersThreeTries`); the browser in
      `recoveryKey.test.js`, `recoveryKeyGate.test.js` and `supportContact.test.js`.
    - **Known limits:** someone holding both the phone number and the key can set a new password, which is the point, so
      the key must be kept private; someone who loses the key and forgets the password needs an administrator's reset
      (Business Rule 31), arranged outside BloodLink (the support phone helps); leaving or reloading a key screen loses that
      key (a new one is made at the next sign-in, or with a password change); the current-password check for a new key is
      not rate limited (as Business Rule 16's is not); SIGN_IN_LOCKED's "after 3 failed attempts" includes wrong keys.

47. **Ten minutes without activity signs anyone out, and the server enforces it.** The project owner's decisions,
    December 2026: counted from the last action, for every role, Remember me or not, a screen left open on purpose
    included; no warning first; signed out, the page opens the landing page with no message. No migration.
    - **Activity** is the person using BloodLink in any tab: a click, a tap, a key, the mouse moving, a wheel or a scroll
      (`lib/idleSession.js` `ACTIVITY_EVENTS`). The pages' own refreshes (the 30-second poll, pushes) are not activity.
    - **The browser** (`lib/useIdleSession.js`, run by `App.jsx` while signed in): activity is written down at most
      every 5 seconds as `bloodlink.lastActivity`, in the same store as the token (`auth/session.js` `recordActivity`),
      so every tab of a remembered session shares it; a check every 5 seconds, and when the tab comes back into view or
      another tab writes, signs out once 10 minutes (`IDLE_LIMIT_MS`) have passed, or when another tab signed out.
      Activity after the limit never revives a session (the check comes first). **Remember me** now only carries a
      session across a closed browser within those 10 minutes: `main.jsx` discards a stored session whose last activity
      is 10 minutes old or more, or was never recorded (every session from before this rule), before anything opens
      (`dropSessionIfIdle`). Without Remember me, closing the tab signs out at once, as before.
    - **The server: a token lasts 10 minutes** (`bloodlink.jwt.expiration-ms` default 600000, was 24 hours) **and is
      renewed while the person is active: `POST /api/users/me/session`** (`AccountService.renewSession`) answers like
      sign-in with a fresh token (`Cache-Control: no-store`), for any signed-in role, a must-change-password account
      included (`PasswordChangeGate`). The filter has already refused an expired, suspended or pre-password-change token
      (401), so nothing else is checked and nothing is written. The browser renews at most once a minute, only after
      activity since its token arrived (`shouldRenew`, timed by this browser's clock, never the token's, so a computer
      clock set wrong cannot stop it), one at a time, and retries a failed one after 30 seconds. So a token outlives the
      last action by 10 minutes at most, and an abandoned or copied token stops working by itself, whatever a tampered
      page does.
    - **A refused token now signs out to the landing page:** any 401 without a code or a field error (a token that ran
      out, for one) calls `endSession(null)` (`api/client.js`); `App.jsx` opens the landing page when there is no
      message, and Sign in with the message otherwise (Business Rule 32's PASSWORD_CHANGED, unchanged). Before, such a
      401 only cleared the stored session and left the portal open.
    - Tested in `SessionRenewalIT` (ten-minute tokens; a nine-minute-old token renewed to ten minutes from now; an
      eleven-minute-old one refused everywhere; suspended refused; a must-change account allowed) and
      `idleSession.test.js`; `AccountSettingsIT`'s "older tokens" case now uses a nine-minute-old token.
    - **Known limits:** a token can outlive the last action by up to 10 minutes on the server (renewals are a minute
      apart); an open notification socket is not closed when its token runs out (it carries notifications only, and the
      page signs itself out); a person reading a long page without touching anything is signed out; the 10 minutes is
      two settings that must agree, `bloodlink.jwt.expiration-ms` and `IDLE_LIMIT_MS`.

48. **The landing page's figures are the database's own, not text written into the page.** Added December 2026, the project
    owner's request (the cards used to say "850+", "98% Availability Rate" and "320+", which nothing counted). No migration.
    - **`GET /api/public/stats`** (`com.bloodlink.landing`: `LandingStatsController`, `LandingStatsService`) →
      `{ registeredDonors, requestsFulfilled, usableUnits }`: donor profiles (`DonorRepository.count()`), requests with status
      FULFILLED (`BloodRequestRepository.countByStatus`), and usable units across every bank today from the Admin Dashboard's
      own stock query (`ReportSummaryService.dashboardStock`, Business Rule 24). **Public, totals only**: no sign-in
      (SecurityConfig, and `PasswordChangeGate`'s public list, so a signed-in visitor held by a gate still reads it), and
      nothing about any person. **Counted at most once every five minutes** (`LandingStatsService.CACHE_FOR`, in memory,
      on the injected `Clock`), so a public page reloaded in a loop costs the database nothing more.
    - **Frontend** (`BloodLinkLanding.jsx`, call in `api/landing.js`, wording in `lib/landingStats.js`, tested): the cards
      show the exact numbers with thousands separators ("1,208"); the second card is now **Units in Stock**, "Usable blood
      across Makeni right now", in place of the availability rate BloodLink never measured. The page opens at once and
      fills the numbers in when they arrive; until then, or if the server cannot be reached (a hosted server asleep), each
      shows "—", never a number nobody counted. Read once per visit, without the token.
    - Tested in `LandingStatsServiceTest` (the figures; five minutes kept, then counted again) and `LandingStatsIT`
      (public, exactly three fields, equal to the database's counts).
    - **Known limit:** the figures are whichever database the server runs on, so a fresh deployment shows small numbers.

## Pending documentation updates (dissertation chapters — not acted on here)

The code and this file are the source of truth; these are the places the written chapters have
fallen behind and need a pass of their own. Nothing here is a task for a coding session — they are
listed so nothing is forgotten when the chapters are next revised.

- **Chapters 3, 4 and 5 — ERD.** Add `BloodRequestContribution` (Business Rule 20, V15) and its two
  relationships (BloodRequest 1–N, BloodBank 1–N). On `BloodRequest`, rename
  `fulfilled_by_blood_bank_id` to `last_contributed_by_blood_bank_id` and change its meaning to
  "most recent contributor", and update the status enum: PARTIALLY_FULFILLED in, APPROVED out.
- **Chapters 3, 4 and 5 — request lifecycle narrative and Figure 3.5.** The approve-then-fulfil
  sequence is gone; a request is now filled by one or more contributions (Business Rule 20).
- **Chapter 3/4 — notification types.** A fifth type, REQUEST_PROGRESS, exists (V15), a sixth,
  DONATION_APPEAL_ACCEPTED (Business Rule 25, V21), and a seventh and eighth, BATCH_EXPIRY_REMINDER and
  BATCH_EXPIRED (Business Rule 26, V23), sent by a daily scheduled job — the first scheduled task in the system — and a
  ninth to eleventh, DONATION_BOOKED, DONATION_BOOKING_CANCELLED and DONATION_BOOKING_REMINDER (Business Rule 29, V27).
- **Chapters 3, 4 and 5 — ERD, use cases and narrative for first sign-in (Business Rule 27, V25).** `User` gains
  `must_change_password`; the "create account" use case now ends with the holder setting their own password, and
  the first administrator is created from startup settings rather than by hand.
- **Chapters 3, 4 and 5 — use cases and narrative for donor blood groups (Business Rule 28, V26).** The profile
  group now comes from the blood bank's test: set or changed when a donation is recorded (a change confirmed by
  staff), or corrected by staff after a test; `audit_log` gains DONOR_BLOOD_GROUP_UPDATED, actor bank staff.
- **Chapters 3, 4 and 5 — ERD, use cases and narrative for donation visits (Business Rule 29, V27).** New entity
  `DonationBooking` (Donor 1–N, BloodBank 1–N, Donation 0..1–1) with its four statuses; use cases "book a donation
  visit" and "cancel it" for the donor, "view upcoming visits" for bank staff; the daily job now also closes and reminds.
- **Chapters 3, 4 and 5 — ERD, use cases and narrative for appeal acceptance (Business Rule 25, V20–V22).**
  `Notification` gains `accepted`, `source_blood_bank_id` (BloodBank 1–N Notification), `blood_type` and
  `acceptance_alert_sent`; the donor's "respond to donation appeals" use case now has a real flow. Since V36 it has
  two answers, "I can donate" and "I can't this time", each with a note (`appeal_response`, `appeal_response_reason`).
- **Chapters 3, 4 and 5 — ERD and narrative for facilities.** Blood banks and hospitals are no
  longer purely seeded: an administrator creates them (Business Rule 19, V14), names are unique per
  type, and `audit_log` gained `target_blood_bank_id` / `target_hospital_id` with two new actions.
- **Chapters 3, 4 and 5 — ERD and narrative for stock (Business Rule 24, V18/V19; old table dropped by V24).** `BloodInventory`
  is replaced by `BloodInventoryBatch` (one row per batch, own expiry date; usable stock derived, not
  stored), with `ContributionAllocation` (Contribution 1–N, Batch 1–N), `BatchWriteOff` (Batch 1–N,
  User 1–N), Donation 0..1–1 Batch, and `audit_log.target_batch_id` / STOCK_WRITTEN_OFF. Narrative: why
  per-batch stock (expired units were counted as stock), the expired / usable / expiring-soon
  definitions, first-expiry-first-out issuing (a sequence figure), and the "discard stock" use case
  (Stage 3). Business Rule 7's merging is gone.
- **Chapters 3, 4 and 5 — use cases and narrative for admin password reset (Business Rule 31, V28).** A new
  administrator use case "reset an account's password"; `audit_log` gains ADMIN_PASSWORD_RESET and `notifications`
  PASSWORD_RESET_BY_ADMIN.
- **Chapters 3, 4 and 5 — ERD and narrative for session sign-out (Business Rule 32, V29).** `User` gains
  `password_changed_at`; a password change or reset now ends every earlier session, and the security narrative's
  "tokens stay valid until they expire" limit is gone.
- **Chapters 3, 4 and 5 — ERD, use cases and narrative for "Forgot password?" (Business Rule 33, V30).** New entity
  `PasswordResetRequest` (User 1–N as requester and as handler); use cases "ask for a password reset" (any visitor) and
  "handle password reset requests" (administrator); `audit_log` gains PASSWORD_REQUEST_CLOSED and `notifications`
  PASSWORD_RESET_REQUESTED, the first type addressed to administrators.
- **Chapters 3, 4 and 5 — security narrative for rate limiting (Business Rule 34, V31).** Failed sign-ins, "Forgot password?"
  and registration are limited in server memory; `audit_log` gains SIGN_IN_LOCKED, the first action with no acting user, so
  `actor_user_id` becomes optional on the ERD; a new non-functional point on bounded memory and on finding a client's address
  behind a proxy.
- **Chapters 3, 4 and 5 — ERD, use cases and narrative for cancelling a request (Business Rule 35, V32).** `BloodRequest` gains
  CANCELLED and four cancellation columns (User 1–N as canceller); `audit_log` gains `target_blood_request_id` and REQUEST_CANCELLED,
  the first action by hospital staff; a fourteenth notification type; the lifecycle figure gains a transition from each open
  status; a new hospital use case "cancel a blood request".
- **Chapters 3, 4 and 5 — ERD, use cases and narrative for Request history (Business Rule 36, V33).** `BloodRequest` gains
  `closed_at`; new use cases "view request history" for hospital staff and for bank staff; the dashboards now show open requests
  only, and the Hospital dashboard's cards are counted by the server.
- **Chapters 3, 4 and 5 — use cases and narrative for reports and the dashboards (Business Rules 37–39).** New use cases "view
  my bank's reports" (bank staff) and "view my hospital's request report" (hospital staff); the Admin Dashboard's citywide stock
  overview and stock alerts; Admin Reports' "by blood group" now counts units contributed.
- **Chapters 3, 4 and 5 — use cases for the donor (Business Rule 40).** "View donation history", "view donation appeals" and
  "print a milestone certificate".
- **Chapters 3, 4 and 5 — ERD, use cases and narrative for profile photos (Business Rule 41, V37).** New entity `UserAvatar`
  (User 1–0..1) and `users.avatar_updated_at`; use cases "set or remove my profile photo" (every role) and "remove an
  account's photo" (administrator); a fifteenth notification type and the AVATAR_REMOVED_BY_ADMIN audit action; the privacy
  narrative: photos re-encoded on the server and seen only by their holder and administrators.
- **Chapters 3, 4 and 5 — use cases and narrative for the donor dashboard (Business Rule 42).** "View my dashboard" for the
  donor: recovery countdown and booked visit, appeals waiting, donations by year, highlights, donation trend, where they gave, answers to appeals, and how much
  of their blood group Makeni holds (citywide only, no bank named).
- **Chapters 3, 4 and 5 — use cases for blood bank staff (Business Rule 44).** "View my bank's dashboard" (stock and its
  alerts, open requests, donations, visits, donors, and twelve months of donations, supplies, stock in and out and how the
  bank answered requests); answering requests and seeing booked visits now happen on Requests & Visits.
- **Chapters 3, 4 and 5 — ERD and narrative for input validation (Business Rule 45, V41).** `Donor` gains
  `terms_accepted_on`; the registration use case now requires accepting the terms and an age of 18 to 65; the security
  and data-quality narrative: one shared rule per field on the server, a tested twin in the browser, invisible characters
  refused.
- **Chapters 3, 4 and 5 — ERD, use cases and narrative for recovery keys (Business Rule 46, V42).** `User` gains
  `recovery_key_hash` and `recovery_key_created_at`; registration now ends with the donor saving a recovery key; new donor
  use cases "reset my password with my recovery key" and "make a new recovery key"; `audit_log` gains
  PASSWORD_RESET_WITH_RECOVERY_KEY; the security narrative: only a hash stored, wrong keys counted as failed sign-ins.
  **Widened (V43):** every role holds a key, an account without one makes it at its next sign-in, the administrator
  call-back of Business Rule 33 is retired (its entity `PasswordResetRequest` stays on the ERD as history only), and an
  administrator's reset removes the key.
- **Chapters 3, 4 and 5 — security narrative for idle sign-out (Business Rule 47).** Ten minutes without activity signs
  out; tokens last 10 minutes and are renewed while active (no longer 24 hours); Remember me only bridges those minutes.

## Actors (roles) and what each can do

- **Donor** — view own profile/history/eligibility (the blood group as a blood bank recorded it, Business Rule 28), change their own sign-in phone number with their current password (Business Rule 16), accept donation appeals while eligible (Business Rule 25), book one donation visit at a time while eligible and cancel it (Business Rule 29), see every appeal they were sent on Donation Appeals with an unread count, and print a five-donation milestone certificate (Business Rule 40); save a recovery key when they register (Business Rule 46); see on their dashboard their recovery countdown and booked visit, appeals waiting, donations by year and highlights, donation trend, where they gave, how they answered appeals, and how much of their own blood group Makeni holds, citywide (Business Rule 42)
- **Hospital Staff** — change their own sign-in phone number with their current password (Business Rule 16), submit blood requests, track their hospital's requests including how many units have arrived and from which banks (Business Rule 20), cancel their hospital's open requests with a reason (Business Rule 35), look back over its finished requests on Request history (Business Rule 36), view live inventory across blood banks (read-only; per bank and group on Blood Availability), view a report of its own requests over a date range (Business Rule 38)
- **Blood Bank/Lab Staff** — change their own sign-in phone number with their current password (Business Rule 16), manage own bank's inventory, batch by batch (each batch with its own expiry date; view their own bank's batches and each batch's history, and write units off a batch with a reason — Business Rule 24; every stock change — adding, writing off, recording donations, contributing — is theirs alone, Business Rule 8), contribute units to incoming requests or decline them (Business Rule 20), look back over the finished requests their bank contributed to or declined on Request history (Business Rule 36), send donation appeals and be told when a donor accepts one (Business Rule 25), be told daily of their bank's batches 7 days from expiry and of expired batches still to write off (Business Rule 26), view the roster of donors who have given at their own bank and each one's donation history there (Business Rule 21), set or correct any donor's blood group from a test — when recording a donation or by hand with a note (Business Rule 28), see their bank's upcoming booked donation visits and be told when one is booked or cancelled (Business Rule 29), view their own bank's stock, requests, donations and donors reports with CSV export (Business Rule 37); see on their dashboard their bank's usable stock per group with its alerts and appeal states, open requests, units issued to hospitals in all, donations, booked visits and donors, what needs attention, and twelve months of donations, units supplied, stock in and out and how they answered requests, answering requests and seeing visits on Requests & Visits (Business Rule 44)
- **Administrator** — create staff and administrator accounts (Business Rule 14), add new blood banks and
  hospitals and edit their name, location and contact phone (Business Rule 19), manage all user accounts (search, filter, sort and page through them — Business Rule 22 — edit another account's phone and facility, change their own sign-in phone number with their current password — Business Rule 16, reset another account's password to a temporary one — Business Rule 31 — activate/suspend, remove an unsuitable profile photo — Business Rule 41 — all from one Manage box per account), view every bank's stock and batches read-only — an administrator cannot add a batch, write one off, record a donation or contribute units to a request, though they may still decline a request on a named bank's behalf (Business Rules 8, 20, 24), view the audit log of administrator actions, stock write-offs, donor blood group changes, sign-in locks and request cancellations (Business Rules 17, 28, 34, 35), view aggregate reports (on the Dashboard: citywide usable stock per group, stock alerts, totals, 2026 donor and donation trends, donors by blood group and request outcomes — Business Rule 39; the Reports page's stock, requests, donations and donors summaries with CSV export — Business Rule 23)
- **Every role** — edit own name, email and password from Profile Settings (Business Rule 16; any new password meets Business Rule 30); an account an administrator created (or the first administrator), or whose password an administrator reset (Business Rule 31), must set its own password at its next sign-in before anything else (Business Rule 27); a password change or reset signs out every earlier session, while the device that made the change stays signed in (Business Rule 32); every account holds a recovery key and, having forgotten the password, sets a new one with it from the Sign in page; an account without a key makes one at its next sign-in before anything else (Business Rule 46); repeated failed sign-ins (wrong recovery keys included) lock a number for 15 minutes, and sign-in and registration are limited per internet address (Business Rule 34); add, change or remove their own profile photo from the account menu or Profile Settings, seen only by themselves and administrators (Business Rule 41); signed out after 10 minutes without activity, to the landing page (Business Rule 47)

## Conventions

- **Frontend logic worth testing goes in a plain `.js` file under `frontend/src/lib/` with a
  `*.test.js` beside it, run by `npm test`** (Node's built-in test runner — no test dependency added,
  keeping the fixed tech stack). Component wording or rules that only exist inside a `.jsx` file cannot
  be tested this way, so extract the function first (as `appealReach.js` was).
- **Every commit is authored and committed solely by Abdulrahim Jalloh <abdulrahim.jalloh.1710@gmail.com>, and commit messages carry no `Co-Authored-By:` or "Generated with Claude Code" lines — no exceptions.** This overrides any default attribution a tool would otherwise add. The history was rewritten to this standard on 2026-09-21 with `git filter-repo`. On the owner's machine it is also enforced by local hooks in `.git/hooks/` (`pre-commit` refuses any other author or committer; `commit-msg` strips those lines) and `user.useConfigOnly=true`; those are not versioned, so on any other clone this line is the rule.
- **At the end of every task, after listing files changed, commit locally as the closing step — not optional — and do NOT push.** Run `git add`, then `git commit` with a clear, specific message describing what changed. The project owner pushes to `origin/main` themselves, after reviewing and browser-testing. State in the summary that the commit was made, including the resulting commit hash, and that nothing was pushed.
- **`bloodlink_dev` holds real data. Testing must never delete or overwrite a row it did not itself create.**
  This is not a style preference — it was violated in Phase 6 and destroyed the project owner's manually
  entered stock batches, which were unrecoverable (no backup, `archive_mode` is off). The rules:
  - **Never write a `DELETE` whose `WHERE` clause selects by a shared attribute** (`blood_bank_id`,
    `hospital_id`, `status`, a date range). With only two blood banks and two hospitals seeded,
    `where blood_bank_id in (...)` is the entire table wearing a disguise. Delete **only** by primary keys
    captured from the test run's own inserts — use `insert ... returning id` and delete exactly those ids.
  - **Never use `on conflict ... do update`** in a test seed. It silently overwrites live rows and reports
    the same `INSERT 0 n` whether it inserted or clobbered, so the damage is invisible in the output.
    A test seed must use plain `insert` and fail loudly if the row already exists.
  - **Prefer not touching `bloodlink_dev` at all.** Create a throwaway database for the run
    (`createdb bloodlink_smoke`, point `spring.datasource.url` at it, `dropdb` afterwards). Flyway builds
    the schema from scratch, so this costs seconds and cannot damage anything.
  - **Take a `pg_dump` before any manual write to `bloodlink_dev`**, and say in the summary where it was saved.
  - **Migrations V34, V35, V38 and V39 are the one deliberate exception: they write sample rows into `bloodlink_dev` itself**
    (Business Rules 39 and 44). They only insert, touch only the donors they created themselves (V38: their donations; V39: deliveries of its own),
    and refuse rather than change anything else. Never write another migration like them without the owner asking.
  - **Never report "test data cleaned up" without evidence.** State the exact statements run and the row
    counts they affected, and confirm the deleted count equals the count inserted. If those two numbers
    disagree, something that was not yours was destroyed — say so immediately rather than reporting success.
  - **`bloodlink_test` is a third, deliberate exception to "prefer a fresh throwaway database" above** —
    it is a dedicated, *persistent* fixture for the integration tests in `com.bloodlink.integration`
    (`BloodRequestLifecycleIT`, `AdminAccountCreationIT`, `AccountSettingsIT`, `AdminEditAndAuditLogIT`,
    `DonorOptionalEmailIT`, `AdminFacilityCreationIT`, `PartialFulfilmentIT`, `DonorRosterIT`,
    `AdminUserSearchIT`, `ReportsIT`, `BatchStockSchemaIT`, `BatchStockCutoverIT`, `InventoryApiContractIT`,
    `BatchWriteOffIT`, `AdminStockLockoutIT`, `BatchExpiryNotificationIT`, `NotificationRecipientsIT`,
    `ForcedPasswordChangeIT`, `BootstrapAdminIT`, `DonorBloodGroupIT`, `DonationBookingIT`, `AdminPasswordResetIT`, `RateLimitIT`, `RequestCancellationIT`, `RequestHistoryIT`, `NotificationAppealsIT`, `ProfilePhotoIT`, `DonorGroupNeedIT`, `HospitalDashboardIT`, `HospitalStockTrendIT`, `BankDashboardIT`, `BankStockTrendIT`, `RegistrationValidationIT`, `RecoveryKeyIT`, `RecoveryKeyGateIT`, `SessionRenewalIT`, `LandingStatsIT`),
    every one of which is `@Transactional` and rolls back everything it writes,
    so re-running them never leaves residue to clean up.
    Create it once with `createdb bloodlink_test`; Flyway builds the schema on first use like anywhere else.
    Never point it at `bloodlink_dev`, and **never add a consumer that is not `@Transactional`** — that,
    not the number of test classes, is what would break the "always safe to rerun" guarantee this
    convention exists for. A test that genuinely cannot roll back belongs on a database of its own:
    `PartialFulfilmentRaceIT` (Business Rule 20) needs two real committed transactions to race, so it
    creates `bloodlink_race_test` before its Spring context starts and drops it afterwards, touching
    nothing shared. That is the pattern for any future test in the same position — and the one
    `V19CutoverMigrationIT` follows: it must stop the schema at V17 and run real, committed Flyway
    migrations, so it creates `bloodlink_migration_test` before each test (plain JUnit, no Spring
    context) and drops it afterwards. `BootstrapAdminRaceIT` (Business Rule 27) races six first-administrator
    bootstraps in real transactions, so it creates and drops `bloodlink_bootstrap_race_test` the same way, and
    `V33ClosedAtMigrationIT` (Business Rule 36) stops at V32 like V19's test, on `bloodlink_v33_migration_test`.
    **Enforced, not just stated:** an environment variable outranks `application-test.properties`, so a
    `SPRING_DATASOURCE_URL` left set in a terminal would silently redirect the tests. `IntegrationDatabaseGuard`
    (test classpath only, registered in `src/test/resources/META-INF/spring.factories`) refuses any start
    under the `test` profile whose database is not `bloodlink_test`, `bloodlink_race_test` or
    `bloodlink_bootstrap_race_test`, before a
    connection is opened. (Originally worded as "exactly one test, `BloodRequestLifecycleIT`";
    widened deliberately when `AdminAccountCreationIT` was added, since the guarantee comes from the
    rollback, not from there being a single class.)
- **Explain what you did in plain, non-technical language in every summary**, in addition to the technical detail. Assume the project owner is not a professional software engineer. If a technical term is genuinely necessary (e.g. "race condition," "pessimistic lock," "BCrypt"), briefly define it in one plain sentence the first time it's used in that summary, rather than leaving it unexplained.
- **At the end of every task, list every file created or modified**, grouped as New / Modified, and for each new or changed method/function, give its name and a one-line purpose. This is a structured list in addition to any prose summary, not a replacement for it — the project owner reviews this list against `git status` before verifying anything in the browser.
- **Work directly on the `main` branch.** Do not create feature branches, task branches, or any other branch unless explicitly instructed to. This is a two-person project working phase-by-phase in turns; branching adds coordination overhead we've deliberately chosen not to use.
- **Browser storage goes only through `frontend/src/lib/safeStorage.js`** (`safeLocalStorage`, `safeSessionStorage`); nothing else may touch `localStorage` or `sessionStorage`. A browser can refuse them, even on reading the property, and one unprotected read blanks the whole app. Nothing in the helper throws: what cannot be stored stays in memory until the page reloads, so with storage blocked a user can sign in and use the app, and signs in again after a refresh. Those stores are the session (`auth/session.js`) and the rate-limit countdown (`lib/rateLimitCountdown.js`).
- **Every fresh visit starts on the landing page** (December 2026, the project owner's request): opening BloodLink by
  typing its address, a bookmark or a link shows the landing page, signed in or not, even when the browser fills in an
  old screen such as `/#login` (`main.jsx` drops the hash before the first render, rule in `lib/startRoute.js`, tested).
  A refresh and the back / forward buttons keep the screen. **The landing page looks the same for everyone** (Login and
  Register; the project owner's choice, December 2026, after a signed-in version with "My dashboard" and Sign out was
  tried and removed): a signed-in person who clicks either goes straight to their portal, since every screen but the
  landing page opens it. The portal is `#dashboard` after sign-in, so a refresh keeps it.
- **Sign in always opens with empty boxes** (December 2026, the project owner's request): `App.jsx` gives the page a fresh
  key per screen, so returning from "Forgot password?" empties it too; a locked number is not put back (Business Rule 34);
  and the phone and password boxes stay read-only until clicked, tapped or tabbed into, because a browser never fills a
  read-only box by itself (a saved login is still offered once the box is touched). The boxes' icons let clicks through.
  **The same holds for Profile Settings** (the new phone number and its current password, and the Password section's
  three boxes; the new number is also `autoComplete="off"`, being a new one) and the "Make a new recovery key" box:
  one helper, `lib/useBlankUntilTouched.js`, spread on each such box (`{...blank}`), so a browser's saved sign-in
  number and password never appear in them. Any new box asking for a password or a phone number should use it.
- **Comment all non-trivial code**, especially service-layer methods and business logic (eligibility checks, threshold calculations, request status transitions, WebSocket event triggers). A short comment above each method explaining *what it does and why*, not just what the code says. This matters for two people maintaining this together, and for explaining the implementation later.
- Configuration file: `application.properties` (not `.yml`) — chosen for this project, keep consistent across all phases
- REST endpoints: `/api/<resource>`, plural nouns, standard verbs (GET/POST/PATCH)
- All timestamps UTC
- All monetary/unit fields are integers (no fractional blood units)
- Every entity has a UUID primary key, not auto-increment integers
- Frontend fetches use the JWT from auth; role-gated UI must also be role-gated server-side — never trust the frontend alone for access control

## What NOT to do

- Don't invent additional entities or fields not listed above without asking
- Don't let the frontend design (colours, layout, copy) drift from the existing mockup components
- Don't build features out of dependency order — see the phased build plan for sequencing
