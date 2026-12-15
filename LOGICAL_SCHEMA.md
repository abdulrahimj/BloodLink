# BloodLink — Logical Database Schema

BloodLink's PostgreSQL database has **17 tables**. Each is listed below with its columns and main constraints, read from the
schema the Flyway migrations build (as of V44, December 2026). Flyway's own bookkeeping table, `flyway_schema_history`, is
not part of the design and is left out.

**Key:** PK = primary key · FK = foreign key · UQ = unique · CHECK = rule the database enforces · every id is a UUID ·
every timestamp is stored in UTC (TIMESTAMPTZ) · columns are NOT NULL unless marked *nullable*.

---

## 1. users

| Table Name | Columns | Main Constraints |
|---|---|---|
| users | id (UUID), full_name (VARCHAR), email (VARCHAR, nullable), password_hash (VARCHAR), role (VARCHAR), phone (VARCHAR), created_at (TIMESTAMPTZ), blood_bank_id (UUID, nullable), hospital_id (UUID, nullable), status (VARCHAR), must_change_password (BOOLEAN), password_changed_at (TIMESTAMPTZ, nullable), avatar_updated_at (TIMESTAMPTZ, nullable), recovery_key_hash (VARCHAR, nullable), recovery_key_created_at (TIMESTAMPTZ, nullable) | PK id; UQ phone; UQ email; FK blood_bank_id → blood_banks; FK hospital_id → hospitals; CHECK role ∈ {DONOR, HOSPITAL_STAFF, BLOOD_BANK_STAFF, ADMIN}; CHECK status ∈ {ACTIVE, SUSPENDED}; CHECK email required unless role = DONOR; CHECK email never blank; CHECK recovery_key_hash and recovery_key_created_at both set or both empty |

## 2. donors

| Table Name | Columns | Main Constraints |
|---|---|---|
| donors | id (UUID), user_id (UUID), blood_type (VARCHAR, nullable), date_of_birth (DATE), gender (VARCHAR), last_donation_date (DATE, nullable), address (VARCHAR), terms_accepted_on (DATE, nullable) | PK id; FK user_id → users, UQ (one donor per account); CHECK blood_type ∈ {A+, A-, B+, B-, O+, O-, AB+, AB-}; CHECK gender ∈ {MALE, FEMALE, PREFER_NOT_TO_SAY} |

## 3. user_avatars

| Table Name | Columns | Main Constraints |
|---|---|---|
| user_avatars | user_id (UUID), image (BYTEA), content_type (VARCHAR), byte_size (INT), updated_at (TIMESTAMPTZ) | PK user_id, also FK → users (one photo per account); CHECK content_type = image/jpeg; CHECK byte_size > 0, ≤ 262,144 bytes (256 KB) and equal to the image's length |

## 4. blood_banks

| Table Name | Columns | Main Constraints |
|---|---|---|
| blood_banks | id (UUID), name (VARCHAR), location (VARCHAR), contact_phone (VARCHAR) | PK id; UQ name, ignoring capitals (unique index on lower(name)) |

## 5. hospitals

| Table Name | Columns | Main Constraints |
|---|---|---|
| hospitals | id (UUID), name (VARCHAR), location (VARCHAR), contact_phone (VARCHAR) | PK id; UQ name, ignoring capitals (unique index on lower(name)) |

## 6. blood_inventory_batches

| Table Name | Columns | Main Constraints |
|---|---|---|
| blood_inventory_batches | id (UUID), blood_bank_id (UUID), blood_type (VARCHAR), units_received (INT), units_remaining (INT), expiry_date (DATE), received_at (TIMESTAMPTZ), last_updated (TIMESTAMPTZ), donation_id (UUID, nullable), source (VARCHAR), expiry_noticed_at (TIMESTAMPTZ, nullable) | PK id; FK blood_bank_id → blood_banks; FK donation_id → donations, UQ; CHECK blood_type ∈ the 8 groups; CHECK units_received > 0; CHECK 0 ≤ units_remaining ≤ units_received; CHECK source ∈ {DONATION, MANUAL, MIGRATED}; CHECK donation_id is set exactly when source = DONATION; trigger: bank, group, units received, expiry and source can never change once saved |

## 7. batch_write_offs

| Table Name | Columns | Main Constraints |
|---|---|---|
| batch_write_offs | id (UUID), batch_id (UUID), units (INT), reason (VARCHAR), note (TEXT, nullable), written_off_by_user_id (UUID), written_off_at (TIMESTAMPTZ) | PK id; FK batch_id → blood_inventory_batches; FK written_off_by_user_id → users; CHECK units > 0; CHECK reason ∈ {EXPIRED, DAMAGED, FAILED_TESTING, DATA_ENTRY_ERROR, OTHER}; CHECK note never blank, ≤ 500 characters, required when reason = OTHER; append-only (triggers refuse UPDATE, DELETE and TRUNCATE) |

## 8. contribution_allocations

| Table Name | Columns | Main Constraints |
|---|---|---|
| contribution_allocations | id (UUID), contribution_id (UUID), batch_id (UUID), units_allocated (INT) | PK id; FK contribution_id → blood_request_contributions; FK batch_id → blood_inventory_batches; UQ (contribution_id, batch_id); CHECK units_allocated > 0; append-only (triggers refuse UPDATE, DELETE and TRUNCATE) |

## 9. donations

| Table Name | Columns | Main Constraints |
|---|---|---|
| donations | id (UUID), donor_id (UUID), blood_bank_id (UUID), donation_date (DATE), units_donated (INT), blood_type (VARCHAR) | PK id; FK donor_id → donors; FK blood_bank_id → blood_banks; CHECK blood_type ∈ the 8 groups (the group tested at donation, not copied from the donor's profile) |

## 10. donation_bookings

| Table Name | Columns | Main Constraints |
|---|---|---|
| donation_bookings | id (UUID), donor_id (UUID), blood_bank_id (UUID), booking_date (DATE), visit_time (TIME), status (VARCHAR), donation_id (UUID, nullable), created_at (TIMESTAMPTZ), closed_at (TIMESTAMPTZ, nullable), reminder_sent_at (TIMESTAMPTZ, nullable) | PK id; FK donor_id → donors; FK blood_bank_id → blood_banks; FK donation_id → donations, UQ; CHECK status ∈ {BOOKED, CANCELLED, ATTENDED, MISSED}; CHECK donation_id is set exactly when status = ATTENDED; CHECK closed_at is empty exactly while status = BOOKED; CHECK visit_time between 08:00 and 16:00, on the hour or half past; UQ partial index: at most one BOOKED row per donor |

## 11. appeal_cooldowns

| Table Name | Columns | Main Constraints |
|---|---|---|
| appeal_cooldowns | id (UUID), blood_bank_id (UUID), blood_type (VARCHAR), last_sent_at (TIMESTAMPTZ), triggered_tier (VARCHAR) | PK id; FK blood_bank_id → blood_banks (ON DELETE CASCADE); UQ (blood_bank_id, blood_type); CHECK blood_type ∈ the 8 groups; CHECK triggered_tier ∈ {CRITICAL, LOW} |

## 12. blood_requests

| Table Name | Columns | Main Constraints |
|---|---|---|
| blood_requests | id (UUID), hospital_id (UUID), blood_type (VARCHAR), units_requested (INT), urgency_level (VARCHAR), status (VARCHAR), last_contributed_by_blood_bank_id (UUID, nullable), patient_reference (VARCHAR, nullable), created_at (TIMESTAMPTZ), cancellation_reason (VARCHAR, nullable), cancellation_note (VARCHAR(200), nullable), cancelled_by (UUID, nullable), cancelled_at (TIMESTAMPTZ, nullable), closed_at (TIMESTAMPTZ, nullable) | PK id; FK hospital_id → hospitals; FK last_contributed_by_blood_bank_id → blood_banks; FK cancelled_by → users; CHECK blood_type ∈ the 8 groups; CHECK urgency_level ∈ {ROUTINE, URGENT, EMERGENCY}; CHECK status ∈ {PENDING, PARTIALLY_FULFILLED, FULFILLED, REJECTED, CANCELLED}; CHECK cancellation_reason ∈ {NO_LONGER_NEEDED, PATIENT_TRANSFERRED, OBTAINED_ELSEWHERE, ENTERED_BY_MISTAKE, OTHER}; CHECK reason, cancelled_by and cancelled_at are set exactly when status = CANCELLED; CHECK cancellation_note never blank, required when reason = OTHER; CHECK closed_at set only on a finished request (FULFILLED, REJECTED or CANCELLED), and equal to cancelled_at when cancelled |

## 13. blood_request_contributions

| Table Name | Columns | Main Constraints |
|---|---|---|
| blood_request_contributions | id (UUID), blood_request_id (UUID), blood_bank_id (UUID), units_contributed (INT), contributed_at (TIMESTAMPTZ) | PK id; FK blood_request_id → blood_requests (ON DELETE CASCADE); FK blood_bank_id → blood_banks (ON DELETE CASCADE); CHECK units_contributed > 0; deliberately no UQ on (request, bank), so a bank may contribute several times |

## 14. blood_request_declines

| Table Name | Columns | Main Constraints |
|---|---|---|
| blood_request_declines | id (UUID), blood_request_id (UUID), blood_bank_id (UUID), declined_at (TIMESTAMPTZ) | PK id; FK blood_request_id → blood_requests (ON DELETE CASCADE); FK blood_bank_id → blood_banks (ON DELETE CASCADE); UQ (blood_request_id, blood_bank_id), so a bank declines a request once |

## 15. notifications

| Table Name | Columns | Main Constraints |
|---|---|---|
| notifications | id (UUID), recipient_user_id (UUID), message (TEXT), type (VARCHAR), is_read (BOOLEAN), created_at (TIMESTAMPTZ), accepted (BOOLEAN), source_blood_bank_id (UUID, nullable), blood_type (VARCHAR, nullable), acceptance_alert_sent (BOOLEAN), appeal_response (VARCHAR(16), nullable), appeal_response_reason (VARCHAR(500), nullable) | PK id; FK recipient_user_id → users; FK source_blood_bank_id → blood_banks; CHECK type ∈ the 15 notification types (LOW_STOCK_ALERT, DONATION_APPEAL, NEW_REQUEST, REQUEST_STATUS_CHANGE …) |

## 16. audit_log

| Table Name | Columns | Main Constraints |
|---|---|---|
| audit_log | id (UUID), actor_user_id (UUID, nullable), action (VARCHAR), target_user_id (UUID, nullable), target_blood_bank_id (UUID, nullable), target_hospital_id (UUID, nullable), target_batch_id (UUID, nullable), target_blood_request_id (UUID, nullable), details (TEXT), created_at (TIMESTAMPTZ) | PK id; FK actor_user_id and target_user_id → users; FK target_blood_bank_id → blood_banks; FK target_hospital_id → hospitals; FK target_batch_id → blood_inventory_batches; FK target_blood_request_id → blood_requests; CHECK action ∈ the 16 audit actions; CHECK exactly one target, matching the action; CHECK actor is empty only for SIGN_IN_LOCKED; append-only (triggers refuse UPDATE, DELETE and TRUNCATE) |

## 17. password_reset_requests

Kept as history only; nothing writes to it any more.

| Table Name | Columns | Main Constraints |
|---|---|---|
| password_reset_requests | id (UUID), user_id (UUID), requested_at (TIMESTAMPTZ), status (VARCHAR), resolution (VARCHAR, nullable), handled_by (UUID, nullable), handled_at (TIMESTAMPTZ, nullable), note (VARCHAR(200), nullable) | PK id; FK user_id → users; FK handled_by → users; CHECK status ∈ {WAITING, DONE}; CHECK resolution ∈ {RESET, CLOSED}; CHECK a WAITING request has no resolution, handler, time or note, and a DONE one has them; CHECK note never blank, only when resolution = CLOSED; UQ partial index: at most one WAITING row per account |

---

## Notes

- **Foreign keys do not cascade on delete,** apart from the four marked ON DELETE CASCADE. So a user, facility or batch that
  other rows point to can never be deleted.
- **Three tables are append-only:** `audit_log`, `batch_write_offs` and `contribution_allocations`. Database triggers refuse
  any change or deletion to them.
- **Some rules are not CHECKs,** because a CHECK cannot see other rows. A request cannot receive more units than it asked
  for, and a contribution's allocations must add up to its units. BloodLink's code enforces both, with a database row lock.
