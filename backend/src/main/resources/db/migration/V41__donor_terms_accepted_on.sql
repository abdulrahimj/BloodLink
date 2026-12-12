-- Business Rule 45 (the project owner's decision, December 2026): registration now requires the donor to accept the
-- terms and conditions, and records the day they did (the date only, not the time), in UTC.
-- Nullable: donors who registered before this migration ticked a box that only the browser checked, so nothing records
-- when (or whether) they agreed, and no date is invented for them. Adds one column; changes no existing row.

alter table donors add column terms_accepted_on date;

comment on column donors.terms_accepted_on is
    'UTC date the donor accepted the terms and conditions at registration (Business Rule 45); null before V41.';
