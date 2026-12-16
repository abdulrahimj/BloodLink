# BloodLink — Mapping Cardinalities

How many rows of one entity can relate to how many rows of another, for every relationship in BloodLink's database
(17 tables). Written so that a person or an AI tool can draw the entity relationship diagram from it: the
[Mermaid diagram](#diagram-mermaid) below can be pasted into any Mermaid renderer (GitHub, mermaid.live, draw.io's
Mermaid import), and the [relationship list](#every-relationship-machine-readable) gives the same facts as plain rows.
Columns and constraints are in [`LOGICAL_SCHEMA.md`](LOGICAL_SCHEMA.md); the layout advice in
[`ENTITY_RELATIONSHIP.md`](ENTITY_RELATIONSHIP.md).

## Notation

| Written | Meaning | Crow's foot end |
|---|---|---|
| 1 | exactly one | `\|\|` (bar, bar) |
| 0..1 | zero or one (optional) | `\|o` / `o\|` (bar, circle) |
| 0..N | zero or many | `o{` / `}o` (circle, crow's foot) |
| 1..N | one or many | `\|{` / `}\|` (bar, crow's foot) |

## The four mapping cardinalities

### 1. One-to-one (1 : 1) — 4 relationships

| Entity A | Entity B | A : B | Meaning |
|---|---|---|---|
| USERS | DONORS | 1 : 0..1 | A donor account has exactly one donor profile; a staff account has none |
| USERS | USER_AVATARS | 1 : 0..1 | An account has at most one profile photo |
| DONATIONS | BLOOD_INVENTORY_BATCHES | 0..1 : 0..1 | A recorded donation creates exactly one batch; manual batches have no donation |
| DONATIONS | DONATION_BOOKINGS | 0..1 : 0..1 | An attended booking is linked to the one donation it produced |

### 2. One-to-many (1 : N) and 3. many-to-one (N : 1)

The same relationship read in the two directions: one row on the "one" side, many on the "many" side (many DONATIONS
belong to one DONOR). Every foreign key not listed under one-to-one is of this kind.

| One | Many |
|---|---|
| BLOOD_BANKS | USERS (staff), DONATIONS, DONATION_BOOKINGS, BLOOD_INVENTORY_BATCHES, APPEAL_COOLDOWNS, BLOOD_REQUEST_CONTRIBUTIONS, BLOOD_REQUEST_DECLINES, NOTIFICATIONS (as source), BLOOD_REQUESTS (as last contributor), AUDIT_LOG (as target) |
| HOSPITALS | USERS (staff), BLOOD_REQUESTS, AUDIT_LOG (as target) |
| USERS | NOTIFICATIONS, BATCH_WRITE_OFFS, AUDIT_LOG (as actor and as target), BLOOD_REQUESTS (as canceller), PASSWORD_RESET_REQUESTS (as requester and as handler) |
| DONORS | DONATIONS, DONATION_BOOKINGS |
| BLOOD_INVENTORY_BATCHES | BATCH_WRITE_OFFS, CONTRIBUTION_ALLOCATIONS, AUDIT_LOG (as target) |
| BLOOD_REQUESTS | BLOOD_REQUEST_CONTRIBUTIONS, BLOOD_REQUEST_DECLINES, AUDIT_LOG (as target) |
| BLOOD_REQUEST_CONTRIBUTIONS | CONTRIBUTION_ALLOCATIONS |

### 4. Many-to-many (M : N) — 5, each through a link table

A relational database cannot store many-to-many directly, so each is two one-to-many relationships meeting in a link
table. Draw the link table between the two entities, with a crow's foot pointing into it from both sides.

| Entity A | Entity B | Link table | Meaning |
|---|---|---|---|
| BLOOD_REQUESTS | BLOOD_BANKS | BLOOD_REQUEST_CONTRIBUTIONS | A request can be filled by several banks; a bank gives to many requests (and may give to one request more than once) |
| BLOOD_REQUESTS | BLOOD_BANKS | BLOOD_REQUEST_DECLINES | A request can be declined by several banks; a bank declines many requests (once per request) |
| BLOOD_REQUEST_CONTRIBUTIONS | BLOOD_INVENTORY_BATCHES | CONTRIBUTION_ALLOCATIONS | A contribution can draw on several batches; a batch can supply many contributions |
| DONORS | BLOOD_BANKS | DONATIONS | A donor can give at many banks; a bank receives from many donors |
| DONORS | BLOOD_BANKS | DONATION_BOOKINGS | A donor books visits at many banks over time; a bank is booked by many donors |

## Diagram (Mermaid)

```mermaid
erDiagram
    %% ---------- People ----------
    USERS ||--o| DONORS : "has profile"
    USERS ||--o| USER_AVATARS : "has photo"
    BLOOD_BANKS |o--o{ USERS : "employs"
    HOSPITALS |o--o{ USERS : "employs"

    %% ---------- Donations ----------
    DONORS ||--o{ DONATIONS : "makes"
    BLOOD_BANKS ||--o{ DONATIONS : "receives"
    DONORS ||--o{ DONATION_BOOKINGS : "books"
    BLOOD_BANKS ||--o{ DONATION_BOOKINGS : "is booked for"
    DONATIONS |o--o| DONATION_BOOKINGS : "fulfils"
    BLOOD_BANKS ||--o{ APPEAL_COOLDOWNS : "limits appeals"

    %% ---------- Stock ----------
    BLOOD_BANKS ||--o{ BLOOD_INVENTORY_BATCHES : "holds"
    DONATIONS |o--o| BLOOD_INVENTORY_BATCHES : "creates"
    BLOOD_INVENTORY_BATCHES ||--o{ BATCH_WRITE_OFFS : "written off in"
    USERS ||--o{ BATCH_WRITE_OFFS : "writes off"
    BLOOD_INVENTORY_BATCHES ||--o{ CONTRIBUTION_ALLOCATIONS : "supplies"

    %% ---------- Requests ----------
    HOSPITALS ||--o{ BLOOD_REQUESTS : "raises"
    BLOOD_REQUESTS ||--o{ BLOOD_REQUEST_CONTRIBUTIONS : "receives"
    BLOOD_BANKS ||--o{ BLOOD_REQUEST_CONTRIBUTIONS : "gives"
    BLOOD_REQUEST_CONTRIBUTIONS ||--|{ CONTRIBUTION_ALLOCATIONS : "draws on"
    BLOOD_REQUESTS ||--o{ BLOOD_REQUEST_DECLINES : "declined in"
    BLOOD_BANKS ||--o{ BLOOD_REQUEST_DECLINES : "declines"
    BLOOD_BANKS |o--o{ BLOOD_REQUESTS : "last contributed to"
    USERS |o--o{ BLOOD_REQUESTS : "cancels"

    %% ---------- System records ----------
    USERS ||--o{ NOTIFICATIONS : "receives"
    BLOOD_BANKS |o--o{ NOTIFICATIONS : "is source of"
    USERS |o--o{ AUDIT_LOG : "acts in"
    USERS |o--o{ AUDIT_LOG : "is target of"
    BLOOD_BANKS |o--o{ AUDIT_LOG : "is target of"
    HOSPITALS |o--o{ AUDIT_LOG : "is target of"
    BLOOD_INVENTORY_BATCHES |o--o{ AUDIT_LOG : "is target of"
    BLOOD_REQUESTS |o--o{ AUDIT_LOG : "is target of"
    USERS ||--o{ PASSWORD_RESET_REQUESTS : "requests"
    USERS |o--o{ PASSWORD_RESET_REQUESTS : "handles"

    %% ---------- Entities and their columns ----------
    USERS {
        uuid id PK
        varchar full_name
        varchar email UK
        varchar password_hash
        varchar role
        varchar phone UK
        timestamptz created_at
        uuid blood_bank_id FK
        uuid hospital_id FK
        varchar status
        boolean must_change_password
        timestamptz password_changed_at
        timestamptz avatar_updated_at
        varchar recovery_key_hash
        timestamptz recovery_key_created_at
    }
    DONORS {
        uuid id PK
        uuid user_id FK
        varchar blood_type
        date date_of_birth
        varchar gender
        date last_donation_date
        varchar address
        date terms_accepted_on
    }
    USER_AVATARS {
        uuid user_id PK
        bytea image
        varchar content_type
        int byte_size
        timestamptz updated_at
    }
    BLOOD_BANKS {
        uuid id PK
        varchar name UK
        varchar location
        varchar contact_phone
    }
    HOSPITALS {
        uuid id PK
        varchar name UK
        varchar location
        varchar contact_phone
    }
    BLOOD_INVENTORY_BATCHES {
        uuid id PK
        uuid blood_bank_id FK
        varchar blood_type
        int units_received
        int units_remaining
        date expiry_date
        timestamptz received_at
        timestamptz last_updated
        uuid donation_id FK
        varchar source
        timestamptz expiry_noticed_at
    }
    BATCH_WRITE_OFFS {
        uuid id PK
        uuid batch_id FK
        int units
        varchar reason
        text note
        uuid written_off_by_user_id FK
        timestamptz written_off_at
    }
    CONTRIBUTION_ALLOCATIONS {
        uuid id PK
        uuid contribution_id FK
        uuid batch_id FK
        int units_allocated
    }
    DONATIONS {
        uuid id PK
        uuid donor_id FK
        uuid blood_bank_id FK
        date donation_date
        int units_donated
        varchar blood_type
    }
    DONATION_BOOKINGS {
        uuid id PK
        uuid donor_id FK
        uuid blood_bank_id FK
        date booking_date
        time visit_time
        varchar status
        uuid donation_id FK
        timestamptz created_at
        timestamptz closed_at
        timestamptz reminder_sent_at
    }
    APPEAL_COOLDOWNS {
        uuid id PK
        uuid blood_bank_id FK
        varchar blood_type
        timestamptz last_sent_at
        varchar triggered_tier
    }
    BLOOD_REQUESTS {
        uuid id PK
        uuid hospital_id FK
        varchar blood_type
        int units_requested
        varchar urgency_level
        varchar status
        uuid last_contributed_by_blood_bank_id FK
        varchar patient_reference
        timestamptz created_at
        varchar cancellation_reason
        varchar cancellation_note
        uuid cancelled_by FK
        timestamptz cancelled_at
        timestamptz closed_at
    }
    BLOOD_REQUEST_CONTRIBUTIONS {
        uuid id PK
        uuid blood_request_id FK
        uuid blood_bank_id FK
        int units_contributed
        timestamptz contributed_at
    }
    BLOOD_REQUEST_DECLINES {
        uuid id PK
        uuid blood_request_id FK
        uuid blood_bank_id FK
        timestamptz declined_at
    }
    NOTIFICATIONS {
        uuid id PK
        uuid recipient_user_id FK
        text message
        varchar type
        boolean is_read
        timestamptz created_at
        boolean accepted
        uuid source_blood_bank_id FK
        varchar blood_type
        boolean acceptance_alert_sent
        varchar appeal_response
        varchar appeal_response_reason
    }
    AUDIT_LOG {
        uuid id PK
        uuid actor_user_id FK
        varchar action
        uuid target_user_id FK
        uuid target_blood_bank_id FK
        uuid target_hospital_id FK
        uuid target_batch_id FK
        uuid target_blood_request_id FK
        text details
        timestamptz created_at
    }
    PASSWORD_RESET_REQUESTS {
        uuid id PK
        uuid user_id FK
        timestamptz requested_at
        varchar status
        varchar resolution
        uuid handled_by FK
        timestamptz handled_at
        varchar note
    }
```

## Every relationship (machine-readable)

One row per foreign key: the parent (referenced) entity, the child (referencing) entity, the foreign key column, the
cardinality read parent : child, and the mapping cardinality.

| # | Parent | Child | Foreign key | Parent : Child | Mapping |
|---|---|---|---|---|---|
| 1 | USERS | DONORS | donors.user_id (unique) | 1 : 0..1 | one-to-one |
| 2 | USERS | USER_AVATARS | user_avatars.user_id (primary key) | 1 : 0..1 | one-to-one |
| 3 | BLOOD_BANKS | USERS | users.blood_bank_id (nullable) | 0..1 : 0..N | one-to-many |
| 4 | HOSPITALS | USERS | users.hospital_id (nullable) | 0..1 : 0..N | one-to-many |
| 5 | DONORS | DONATIONS | donations.donor_id | 1 : 0..N | one-to-many |
| 6 | BLOOD_BANKS | DONATIONS | donations.blood_bank_id | 1 : 0..N | one-to-many |
| 7 | DONORS | DONATION_BOOKINGS | donation_bookings.donor_id | 1 : 0..N | one-to-many |
| 8 | BLOOD_BANKS | DONATION_BOOKINGS | donation_bookings.blood_bank_id | 1 : 0..N | one-to-many |
| 9 | DONATIONS | DONATION_BOOKINGS | donation_bookings.donation_id (nullable, unique) | 0..1 : 0..1 | one-to-one |
| 10 | BLOOD_BANKS | APPEAL_COOLDOWNS | appeal_cooldowns.blood_bank_id | 1 : 0..N | one-to-many |
| 11 | BLOOD_BANKS | BLOOD_INVENTORY_BATCHES | blood_inventory_batches.blood_bank_id | 1 : 0..N | one-to-many |
| 12 | DONATIONS | BLOOD_INVENTORY_BATCHES | blood_inventory_batches.donation_id (nullable, unique) | 0..1 : 0..1 | one-to-one |
| 13 | BLOOD_INVENTORY_BATCHES | BATCH_WRITE_OFFS | batch_write_offs.batch_id | 1 : 0..N | one-to-many |
| 14 | USERS | BATCH_WRITE_OFFS | batch_write_offs.written_off_by_user_id | 1 : 0..N | one-to-many |
| 15 | BLOOD_INVENTORY_BATCHES | CONTRIBUTION_ALLOCATIONS | contribution_allocations.batch_id | 1 : 0..N | one-to-many |
| 16 | BLOOD_REQUEST_CONTRIBUTIONS | CONTRIBUTION_ALLOCATIONS | contribution_allocations.contribution_id | 1 : 1..N | one-to-many |
| 17 | HOSPITALS | BLOOD_REQUESTS | blood_requests.hospital_id | 1 : 0..N | one-to-many |
| 18 | BLOOD_BANKS | BLOOD_REQUESTS | blood_requests.last_contributed_by_blood_bank_id (nullable) | 0..1 : 0..N | one-to-many |
| 19 | USERS | BLOOD_REQUESTS | blood_requests.cancelled_by (nullable) | 0..1 : 0..N | one-to-many |
| 20 | BLOOD_REQUESTS | BLOOD_REQUEST_CONTRIBUTIONS | blood_request_contributions.blood_request_id | 1 : 0..N | one-to-many |
| 21 | BLOOD_BANKS | BLOOD_REQUEST_CONTRIBUTIONS | blood_request_contributions.blood_bank_id | 1 : 0..N | one-to-many |
| 22 | BLOOD_REQUESTS | BLOOD_REQUEST_DECLINES | blood_request_declines.blood_request_id | 1 : 0..N | one-to-many |
| 23 | BLOOD_BANKS | BLOOD_REQUEST_DECLINES | blood_request_declines.blood_bank_id | 1 : 0..N | one-to-many |
| 24 | USERS | NOTIFICATIONS | notifications.recipient_user_id | 1 : 0..N | one-to-many |
| 25 | BLOOD_BANKS | NOTIFICATIONS | notifications.source_blood_bank_id (nullable) | 0..1 : 0..N | one-to-many |
| 26 | USERS | AUDIT_LOG | audit_log.actor_user_id (nullable) | 0..1 : 0..N | one-to-many |
| 27 | USERS | AUDIT_LOG | audit_log.target_user_id (nullable) | 0..1 : 0..N | one-to-many |
| 28 | BLOOD_BANKS | AUDIT_LOG | audit_log.target_blood_bank_id (nullable) | 0..1 : 0..N | one-to-many |
| 29 | HOSPITALS | AUDIT_LOG | audit_log.target_hospital_id (nullable) | 0..1 : 0..N | one-to-many |
| 30 | BLOOD_INVENTORY_BATCHES | AUDIT_LOG | audit_log.target_batch_id (nullable) | 0..1 : 0..N | one-to-many |
| 31 | BLOOD_REQUESTS | AUDIT_LOG | audit_log.target_blood_request_id (nullable) | 0..1 : 0..N | one-to-many |
| 32 | USERS | PASSWORD_RESET_REQUESTS | password_reset_requests.user_id | 1 : 0..N | one-to-many |
| 33 | USERS | PASSWORD_RESET_REQUESTS | password_reset_requests.handled_by (nullable) | 0..1 : 0..N | one-to-many |

**Totals:** 33 relationships (one per foreign key): 4 one-to-one, 29 one-to-many, and 5 many-to-many formed by link tables
from pairs of those one-to-many relationships.

## Drawing notes

- **Two lines between the same pair of boxes** (USERS–AUDIT_LOG, USERS–PASSWORD_RESET_REQUESTS): label each with its role.
- **Optional links (0..1 on the parent side) can be drawn dashed:** staff to facility, donation to batch, donation to booking,
  and every audit_log target.
- **Append-only tables** (rows never changed or deleted): AUDIT_LOG, BATCH_WRITE_OFFS, CONTRIBUTION_ALLOCATIONS.
- **PASSWORD_RESET_REQUESTS is history only** (nothing writes to it any more): grey it out or label it "history".
- **For a simpler first diagram,** leave out NOTIFICATIONS, AUDIT_LOG and PASSWORD_RESET_REQUESTS (14 entities) and show them
  as a second figure.
