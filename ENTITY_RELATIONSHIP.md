# BloodLink — Entity Relationship Diagram (description)

How BloodLink's entity relationship diagram (ERD) is drawn: its 17 entities, every relationship with its cardinality, and a
suggested layout. It follows the foreign keys in [`LOGICAL_SCHEMA.md`](LOGICAL_SCHEMA.md), which lists each table's columns
and constraints.

## Entities (17 boxes)

Each box has the table name as its header, with the primary key first (underlined or marked PK), then the foreign keys (FK),
then the other columns. Use the column lists from `LOGICAL_SCHEMA.md`.

## Suggested layout: five zones

```
                 ┌──────────── PEOPLE ────────────┐
                 │  USER_AVATARS — USERS — DONORS  │
                 └───────────────┬─────────────────┘
        FACILITIES (left)        │          DONATIONS (right)
   BLOOD_BANKS     HOSPITALS     │     DONATIONS  DONATION_BOOKINGS
                                 │     APPEAL_COOLDOWNS
   STOCK (bottom left)           │     REQUESTS (bottom right)
   BLOOD_INVENTORY_BATCHES       │     BLOOD_REQUESTS
   BATCH_WRITE_OFFS              │     BLOOD_REQUEST_CONTRIBUTIONS
   CONTRIBUTION_ALLOCATIONS      │     BLOOD_REQUEST_DECLINES
                                 │
     SYSTEM RECORDS (along the bottom): NOTIFICATIONS · AUDIT_LOG · PASSWORD_RESET_REQUESTS
```

- **Put USERS in the centre top**, since most tables link to it.
- **Put BLOOD_BANKS on the left middle,** the second most connected entity.

## Relationships (crow's foot notation)

"1 — 0..N" means one row on the left relates to zero or many on the right. "Optional" means the foreign key can be empty.

### People

| From | To | Cardinality | Meaning |
|---|---|---|---|
| USERS | DONORS | 1 — 0..1 | A donor account has exactly one donor profile; staff accounts have none |
| USERS | USER_AVATARS | 1 — 0..1 | An account may have one profile photo |
| BLOOD_BANKS | USERS | 0..1 — 0..N | A blood bank employs staff (optional: only blood bank staff have one) |
| HOSPITALS | USERS | 0..1 — 0..N | A hospital employs staff (optional: only hospital staff have one) |

### Donations

| From | To | Cardinality | Meaning |
|---|---|---|---|
| DONORS | DONATIONS | 1 — 0..N | A donor makes donations |
| BLOOD_BANKS | DONATIONS | 1 — 0..N | A bank receives donations |
| DONORS | DONATION_BOOKINGS | 1 — 0..N | A donor books visits (at most one open at a time) |
| BLOOD_BANKS | DONATION_BOOKINGS | 1 — 0..N | A bank is booked for visits |
| DONATIONS | DONATION_BOOKINGS | 0..1 — 0..1 | An attended booking is linked to the donation it produced |
| BLOOD_BANKS | APPEAL_COOLDOWNS | 1 — 0..N | One cooldown per bank and blood group at most |

### Stock

| From | To | Cardinality | Meaning |
|---|---|---|---|
| BLOOD_BANKS | BLOOD_INVENTORY_BATCHES | 1 — 0..N | A bank holds batches |
| DONATIONS | BLOOD_INVENTORY_BATCHES | 0..1 — 0..1 | A recorded donation creates one batch (manual batches have no donation) |
| BLOOD_INVENTORY_BATCHES | BATCH_WRITE_OFFS | 1 — 0..N | Units written off a batch |
| USERS | BATCH_WRITE_OFFS | 1 — 0..N | The staff member who wrote the units off |
| BLOOD_INVENTORY_BATCHES | CONTRIBUTION_ALLOCATIONS | 1 — 0..N | Where a batch's units went |

### Requests

| From | To | Cardinality | Meaning |
|---|---|---|---|
| HOSPITALS | BLOOD_REQUESTS | 1 — 0..N | A hospital raises requests |
| BLOOD_REQUESTS | BLOOD_REQUEST_CONTRIBUTIONS | 1 — 0..N | Units given towards a request |
| BLOOD_BANKS | BLOOD_REQUEST_CONTRIBUTIONS | 1 — 0..N | The bank that gave them |
| BLOOD_REQUEST_CONTRIBUTIONS | CONTRIBUTION_ALLOCATIONS | 1 — 1..N | Which batches each contribution drew on |
| BLOOD_REQUESTS | BLOOD_REQUEST_DECLINES | 1 — 0..N | Banks that declined it |
| BLOOD_BANKS | BLOOD_REQUEST_DECLINES | 1 — 0..N | A bank's declines (once per request) |
| BLOOD_BANKS | BLOOD_REQUESTS | 0..1 — 0..N | The most recent contributor (optional display link) |
| USERS | BLOOD_REQUESTS | 0..1 — 0..N | Who cancelled it (optional, only on cancelled requests) |

### System records

| From | To | Cardinality | Meaning |
|---|---|---|---|
| USERS | NOTIFICATIONS | 1 — 0..N | Notifications an account receives |
| BLOOD_BANKS | NOTIFICATIONS | 0..1 — 0..N | The bank behind an appeal, expiry notice or booking notice |
| USERS | AUDIT_LOG | 0..1 — 0..N | As actor (empty only for automatic sign-in locks) |
| USERS | AUDIT_LOG | 0..1 — 0..N | As target (account actions) |
| BLOOD_BANKS | AUDIT_LOG | 0..1 — 0..N | As target (bank created or edited) |
| HOSPITALS | AUDIT_LOG | 0..1 — 0..N | As target (hospital created or edited) |
| BLOOD_INVENTORY_BATCHES | AUDIT_LOG | 0..1 — 0..N | As target (stock written off) |
| BLOOD_REQUESTS | AUDIT_LOG | 0..1 — 0..N | As target (request cancelled) |
| USERS | PASSWORD_RESET_REQUESTS | 1 — 0..N | As requester (history only) |
| USERS | PASSWORD_RESET_REQUESTS | 0..1 — 0..N | As the administrator who handled it (history only) |

## Drawing tips

- **Two lines between the same pair of boxes** (USERS–AUDIT_LOG, USERS–PASSWORD_RESET_REQUESTS): label each line with its
  role, such as "actor" and "target", or "requested by" and "handled by".
- **Dashed lines for optional links.** Draw links whose foreign key can be empty dashed (or with the "zero" circle on the
  crow's foot): staff to facility, donation to batch, and every audit_log target.
- **Contribution allocations is a link table between contributions and batches.** It resolves the many-to-many relationship
  "a contribution draws on many batches; a batch supplies many contributions". Draw it between them. The same idea applies
  to contributions and declines, which link requests to banks.
- **Mark the three append-only tables:** AUDIT_LOG, BATCH_WRITE_OFFS and CONTRIBUTION_ALLOCATIONS. A small note or a shaded
  header works.
- **Grey out PASSWORD_RESET_REQUESTS** or label it "history", since nothing uses it any more.
- **For a simpler first-page diagram,** leave out the system records zone (notifications, audit_log,
  password_reset_requests) and show it as a second figure. The first diagram then has 14 entities.
