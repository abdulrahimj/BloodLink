-- Add older demo donation records so the Admin Console's January–December 2026
-- trend has activity before the recent donations created by V903.
--
-- This demo-only migration keeps existing donors and their bank associations:
-- each added row belongs to a donor who already donated, at least 120 days
-- before that donor's earliest existing record. The selected counts vary by
-- month, and the fixed dates are all in the past for the 2026 demo dataset.
-- Since these records predate each donor's existing history, last_donation_date
-- remains correct and needs no update.

with donor_history as (
    select donor_id, min(donation_date) as first_donation_date
    from donations
    group by donor_id
),
latest_donation as (
    select distinct on (donor_id) donor_id, blood_bank_id
    from donations
    order by donor_id, donation_date desc, id
),
ranked_donors as (
    select d.id as donor_id,
           d.blood_type,
           latest.blood_bank_id,
           history.first_donation_date,
           row_number() over (order by d.id) as donor_number
    from donors d
    join donor_history history on history.donor_id = d.id
    join latest_donation latest on latest.donor_id = d.id
),
month_targets(month_number, additions) as (
    values (1, 18), (2, 30), (3, 24), (4, 35), (5, 28)
),
eligible_donors as (
    select months.month_number,
           months.additions,
           donors.donor_id,
           donors.blood_type,
           donors.blood_bank_id,
           row_number() over (partition by months.month_number order by donors.donor_id) as candidate_number
    from month_targets months
    join ranked_donors donors
      on mod(donors.donor_number - 1, 5) = months.month_number - 1
    where donors.first_donation_date >= make_date(2026, months.month_number, 15) + 120
)
insert into donations (donor_id, blood_bank_id, donation_date, units_donated, blood_type)
select donor_id,
       blood_bank_id,
       make_date(2026, month_number, 15),
       1,
       blood_type
from eligible_donors
where candidate_number <= additions;