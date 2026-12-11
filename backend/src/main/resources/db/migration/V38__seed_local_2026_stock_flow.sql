-- Local sample stock history for 2026, so the Blood Bank Dashboard's Units Supplied and Stock In and Out charts
-- (Business Rule 44) show a year of real-looking movement. Restricted to bloodlink_dev, like V34 and V35: on any
-- other database Flyway records this migration and nothing changes. The project owner asked for it (December 2026).
--
-- Insert only. Nothing existing is updated or deleted, and every new row is linked the way the application links it,
-- so the figures agree on every page that reads them (dashboards, Request history, Reports, the Audit Log):
--   * Stock in: each sample 2026 donation (V34/V35 donors only, phones +23276000220 to +23276002419) dated
--     1 January to 10 December that has no stock batch gets the batch Record Donation would have created (same bank,
--     tested group and units, expiry donation date + 42 days), plus a few Add New Batch deliveries (MANUAL, 35 days).
--   * Units out to hospitals: most batches are issued in a weekly round (Thursday 11:00 UTC) through FULFILLED
--     requests from the hospitals, one per blood group and week, a contribution per bank and an allocation per batch
--     (Business Rules 20 and 24); when both banks issue a group the same week they share the request.
--   * Write-offs: a few batches are damaged or fail testing the day after arriving, some expire unused and are written
--     off the morning after their expiry date (Expired), and a delivery's last units may expire too; each write-off has
--     its STOCK_WRITTEN_OFF audit entry, recorded against the bank's staff member, worded as BatchWriteOffService does.
--   * Declined requests: in about one week in three a request is declined by every blood bank (REJECTED).
--   * Batches received in the last weeks keep their units, so they join the current usable stock; no expired batch is
--     left holding units except one that expires on the last day covered.
-- No notification is written: these are past events, and the bell would fill with them.
-- Every stock identity (units received = remaining + allocated + written off) is checked before the migration ends.

do $$
declare
    cutoff constant timestamptz := timestamptz '2026-12-10 18:00:00+00';
    hospital_ids uuid[];
    added_batches integer;
    added_requests integer;
    broken integer;
begin
    if current_database() <> 'bloodlink_dev' then
        return;
    end if;
    -- Weeks and days are judged in UTC, as everywhere in BloodLink.
    perform set_config('TimeZone', 'UTC', true);

    select array_agg(id order by name, id) into hospital_ids from hospitals;
    if coalesce(cardinality(hospital_ids), 0) = 0 then
        raise notice 'V38: no hospital, so no sample stock history was added';
        return;
    end if;

    -- The banks to fill: those with a staff member to record their write-offs (the first one created), ranked so the
    -- second bank in a shared request contributes 95 minutes after the first.
    create temporary table v38_banks on commit drop as
    select bank.id as bank_id, bank.name as bank_name, bank.staff_id,
           row_number() over (order by bank.id) as bank_rank
      from (select b.id, b.name,
                   (select u.id from users u
                     where u.role = 'BLOOD_BANK_STAFF' and u.blood_bank_id = b.id
                     order by u.created_at, u.id limit 1) as staff_id
              from blood_banks b) bank
     where bank.staff_id is not null;

    -- Every batch to create, with a key that makes each one's fate repeatable.
    create temporary table v38_source on commit drop as
    select d.blood_bank_id as bank_id, d.blood_type, d.units_donated as units,
           ((d.donation_date + time '09:00') at time zone 'UTC')
               + make_interval(mins => abs(hashtext(d.id::text)) % 420) as received_at,
           d.donation_date + 42 as expiry_date, 'DONATION' as source, d.id as donation_id, d.id::text as key
      from donations d
      join donors dn on dn.id = d.donor_id
      join users u on u.id = dn.user_id
      join v38_banks vb on vb.bank_id = d.blood_bank_id
     where u.phone between '+23276000220' and '+23276002419'
       and d.donation_date between date '2026-01-01' and date '2026-12-10'
       and not exists (select 1 from blood_inventory_batches x where x.donation_id = d.id)
    union all
    select m.bank_id, m.blood_type, m.units, (m.received_on + time '10:30') at time zone 'UTC',
           m.received_on + 35, 'MANUAL', null::uuid, m.bank_id::text || m.blood_type || m.received_on::text
      from (values
            (uuid '11111111-1111-1111-1111-111111111111', 'O+', 14, date '2026-01-08'),
            (uuid '11111111-1111-1111-1111-111111111111', 'A+', 10, date '2026-01-22'),
            (uuid '11111111-1111-1111-1111-111111111111', 'B+', 12, date '2026-02-12'),
            (uuid '11111111-1111-1111-1111-111111111111', 'O-',  6, date '2026-02-26'),
            (uuid '11111111-1111-1111-1111-111111111111', 'O+', 16, date '2026-04-09'),
            (uuid '11111111-1111-1111-1111-111111111111', 'AB+', 5, date '2026-05-21'),
            (uuid '11111111-1111-1111-1111-111111111111', 'A-',  8, date '2026-07-16'),
            (uuid '11111111-1111-1111-1111-111111111111', 'O+', 18, date '2026-09-03'),
            (uuid '11111111-1111-1111-1111-111111111111', 'B-',  6, date '2026-11-19'),
            (uuid '22222222-2222-2222-2222-222222222222', 'O+', 12, date '2026-01-15'),
            (uuid '22222222-2222-2222-2222-222222222222', 'A+',  9, date '2026-02-05'),
            (uuid '22222222-2222-2222-2222-222222222222', 'B-',  5, date '2026-03-12'),
            (uuid '22222222-2222-2222-2222-222222222222', 'O+', 15, date '2026-04-23'),
            (uuid '22222222-2222-2222-2222-222222222222', 'AB-', 4, date '2026-06-11'),
            (uuid '22222222-2222-2222-2222-222222222222', 'O-', 10, date '2026-07-30'),
            (uuid '22222222-2222-2222-2222-222222222222', 'A+', 12, date '2026-10-15'),
            (uuid '22222222-2222-2222-2222-222222222222', 'O+', 10, date '2026-12-03')
           ) m(bank_id, blood_type, units, received_on)
      join v38_banks vb on vb.bank_id = m.bank_id;

    -- Each batch's fate. roll 0-3: damaged or failed testing the day after arriving; 4-12: never issued, so it expires
    -- and is written off; 13-99: issued in the weekly round 4 to 25 days after arriving (a delivery keeping 0-2 units
    -- that expire). A round after the cutoff is not held yet, so that batch is still on the shelf.
    create temporary table v38_fate on commit drop as
    with rolled as (
        select s.*, abs(hashtext(s.key || ':fate')) % 100 as roll,
               date_trunc('week', s.received_at + make_interval(days => 4 + abs(hashtext(s.key || ':delay')) % 22))
                   + interval '3 days 11 hours' as round_at
          from v38_source s
    ), timed as (
        select r.*,
               case when r.roll >= 13
                         and r.round_at > r.received_at
                         and r.round_at::date <= r.expiry_date
                         and r.round_at <= cutoff - interval '6 hours'
                    then r.round_at end as supply_at,
               r.roll < 4 and r.received_at + interval '29 hours' <= cutoff as damaged,
               (r.expiry_date + 1 + time '08:30') at time zone 'UTC' as expired_off_at
          from rolled r
    ), supplied as (
        select t.*,
               case when t.supply_at is null then 0
                    when t.source = 'MANUAL' then t.units - t.roll % 3
                    else t.units end as supplied
          from timed t
    )
    select s.*,
           case when s.damaged then s.units
                when s.expired_off_at <= cutoff then s.units - s.supplied
                else 0 end as written,
           case when s.damaged then (case when s.roll % 2 = 0 then 'DAMAGED' else 'FAILED_TESTING' end)
                else 'EXPIRED' end as reason,
           case when s.damaged then s.received_at + interval '29 hours' else s.expired_off_at end as written_at,
           gen_random_uuid() as batch_id
      from supplied s;

    -- One FULFILLED request per blood group and weekly round, shared by every bank issuing that group that week.
    create temporary table v38_requests on commit drop as
    select gen_random_uuid() as id, g.blood_type, g.supply_at, g.units,
           hospital_ids[1 + abs(hashtext(g.blood_type || g.supply_at::text || ':hospital')) % cardinality(hospital_ids)]
               as hospital_id,
           case when abs(hashtext(g.blood_type || g.supply_at::text || ':urgency')) % 10 < 2 then 'EMERGENCY'
                when abs(hashtext(g.blood_type || g.supply_at::text || ':urgency')) % 10 < 5 then 'URGENT'
                else 'ROUTINE' end as urgency_level,
           g.supply_at - make_interval(hours => 6 + abs(hashtext(g.blood_type || g.supply_at::text || ':raised')) % 40)
               as created_at
      from (select blood_type, supply_at, sum(supplied) as units
              from v38_fate where supplied > 0 group by blood_type, supply_at) g;

    create temporary table v38_contributions on commit drop as
    select gen_random_uuid() as id, r.id as request_id, f.bank_id, sum(f.supplied) as units,
           f.supply_at + (vb.bank_rank - 1) * interval '95 minutes' as contributed_at
      from v38_fate f
      join v38_requests r on r.blood_type = f.blood_type and r.supply_at = f.supply_at
      join v38_banks vb on vb.bank_id = f.bank_id
     where f.supplied > 0
     group by r.id, f.bank_id, f.supply_at, vb.bank_rank;

    -- The batches, already holding what is left after their issues and write-offs.
    insert into blood_inventory_batches (id, blood_bank_id, blood_type, units_received, units_remaining, expiry_date,
                                         received_at, last_updated, donation_id, source)
    select f.batch_id, f.bank_id, f.blood_type, f.units, f.units - f.supplied - f.written, f.expiry_date, f.received_at,
           greatest(f.received_at, coalesce(c.contributed_at, f.received_at),
                    case when f.written > 0 then f.written_at else f.received_at end),
           f.donation_id, f.source
      from v38_fate f
      left join v38_requests r on r.blood_type = f.blood_type and r.supply_at = f.supply_at
      left join v38_contributions c on c.request_id = r.id and c.bank_id = f.bank_id;
    get diagnostics added_batches = row_count;

    insert into blood_requests (id, hospital_id, blood_type, units_requested, urgency_level, status,
                                last_contributed_by_blood_bank_id, created_at, closed_at)
    select r.id, r.hospital_id, r.blood_type, r.units, r.urgency_level, 'FULFILLED', last.bank_id, r.created_at,
           last.contributed_at
      from v38_requests r
      join lateral (select c.bank_id, c.contributed_at from v38_contributions c
                     where c.request_id = r.id order by c.contributed_at desc limit 1) last on true;
    get diagnostics added_requests = row_count;

    insert into blood_request_contributions (id, blood_request_id, blood_bank_id, units_contributed, contributed_at)
    select id, request_id, bank_id, units, contributed_at from v38_contributions;

    insert into contribution_allocations (contribution_id, batch_id, units_allocated)
    select c.id, f.batch_id, f.supplied
      from v38_fate f
      join v38_requests r on r.blood_type = f.blood_type and r.supply_at = f.supply_at
      join v38_contributions c on c.request_id = r.id and c.bank_id = f.bank_id
     where f.supplied > 0;

    -- Write-offs, each with its audit entry (Business Rules 17 and 24).
    insert into batch_write_offs (batch_id, units, reason, written_off_by_user_id, written_off_at)
    select f.batch_id, f.written, f.reason, vb.staff_id, f.written_at
      from v38_fate f join v38_banks vb on vb.bank_id = f.bank_id
     where f.written > 0;

    insert into audit_log (actor_user_id, action, target_batch_id, details, created_at)
    select vb.staff_id, 'STOCK_WRITTEN_OFF', f.batch_id,
           format('Wrote off %s of %s from a batch at %s expiring %s%s. Reason: %s. %s of %s units remain in the batch.',
                  case when f.written = 1 then '1 unit' else f.written || ' units' end, f.blood_type, vb.bank_name,
                  f.expiry_date, case when f.expiry_date < f.written_at::date then ' (already expired)' else '' end,
                  case f.reason when 'EXPIRED' then 'Expired' when 'DAMAGED' then 'Damaged' else 'Failed testing' end,
                  f.units - f.supplied - f.written, f.units),
           f.written_at
      from v38_fate f join v38_banks vb on vb.bank_id = f.bank_id
     where f.written > 0;

    -- Requests every blood bank declined (Business Rule 11): about one week in three, on the Tuesday.
    create temporary table v38_declined on commit drop as
    select gen_random_uuid() as id, w.week,
           (array['O-', 'AB-', 'B-', 'A-', 'AB+'])[1 + abs(hashtext(w.week::text || ':group')) % 5] as blood_type,
           2 + abs(hashtext(w.week::text || ':units')) % 4 as units,
           hospital_ids[1 + abs(hashtext(w.week::text || ':hospital')) % cardinality(hospital_ids)] as hospital_id,
           case when abs(hashtext(w.week::text || ':urgency')) % 3 = 0 then 'URGENT' else 'ROUTINE' end as urgency_level,
           ((w.week + 1 + time '08:00') at time zone 'UTC')
               + make_interval(hours => abs(hashtext(w.week::text || ':raised')) % 9) as created_at
      from (select generate_series(date '2026-01-05', date '2026-12-07', interval '7 days')::date as week) w
     where abs(hashtext(w.week::text || ':declined')) % 3 = 0;

    insert into blood_requests (id, hospital_id, blood_type, units_requested, urgency_level, status, created_at, closed_at)
    select d.id, d.hospital_id, d.blood_type, d.units, d.urgency_level, 'REJECTED', d.created_at,
           d.created_at + (select count(*) from blood_banks) * interval '3 hours'
      from v38_declined d;
    get diagnostics broken = row_count;
    added_requests := added_requests + broken;

    insert into blood_request_declines (blood_request_id, blood_bank_id, declined_at)
    select d.id, b.id, d.created_at + (row_number() over (partition by d.id order by b.id)) * interval '3 hours'
      from v38_declined d cross join blood_banks b;

    -- Refuse to finish unless every new batch and request adds up.
    select count(*) into broken
      from blood_inventory_batches b
     where b.id in (select batch_id from v38_fate)
       and b.units_received <> b.units_remaining
           + coalesce((select sum(a.units_allocated) from contribution_allocations a where a.batch_id = b.id), 0)
           + coalesce((select sum(w.units) from batch_write_offs w where w.batch_id = b.id), 0);
    if broken > 0 then
        raise exception 'V38: % sample batches break the stock identity', broken;
    end if;

    select count(*) into broken
      from v38_requests r
     where r.units <> (select sum(c.units_contributed) from blood_request_contributions c where c.blood_request_id = r.id);
    if broken > 0 then
        raise exception 'V38: % sample requests do not add up to their contributions', broken;
    end if;

    raise notice 'V38: added % sample batches and % sample requests', added_batches, added_requests;
end
$$;
