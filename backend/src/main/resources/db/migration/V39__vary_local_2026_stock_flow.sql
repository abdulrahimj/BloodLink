-- Varies the local 2026 sample stock history V38 added, so the Blood Bank Dashboard's Units Supplied and Stock In and
-- Out bars rise and fall from month to month instead of climbing steadily with the sample donations (the project
-- owner's request, December 2026). Restricted to bloodlink_dev, like V34, V35 and V38: on any other database Flyway
-- records this migration and nothing changes.
--
-- Insert only, linked exactly as V38 links its rows: in chosen months each bank receives extra Add New Batch deliveries
-- (MANUAL, 35-day expiry) early in the month, and most of each is issued to the hospitals in that same month through
-- FULFILLED requests (one per blood group and weekly round, shared by the banks issuing that group that round), with a
-- contribution per bank and an allocation per batch. What a month keeps back expires and is written off (Expired) the
-- morning after its expiry date, with its STOCK_WRITTEN_OFF audit entry. No notification is written. Every new batch's
-- stock identity and every new request's total is checked before the migration ends.

do $$
declare
    hospital_ids uuid[];
    added_batches integer;
    added_requests integer;
    broken integer;
begin
    if current_database() <> 'bloodlink_dev' then
        return;
    end if;
    perform set_config('TimeZone', 'UTC', true);

    select array_agg(id order by name, id) into hospital_ids from hospitals;
    if coalesce(cardinality(hospital_ids), 0) = 0 then
        raise notice 'V39: no hospital, so nothing was added';
        return;
    end if;

    create temporary table v39_banks on commit drop as
    select bank.id as bank_id, bank.name as bank_name, bank.staff_id,
           row_number() over (order by bank.id) as bank_rank
      from (select b.id, b.name,
                   (select u.id from users u
                     where u.role = 'BLOOD_BANK_STAFF' and u.blood_bank_id = b.id
                     order by u.created_at, u.id limit 1) as staff_id
              from blood_banks b) bank
     where bank.staff_id is not null;

    -- Units each bank receives and issues on top of V38, by month (units received >= units issued; the rest expires).
    create temporary table v39_plan on commit drop as
    select p.bank_id, p.month, p.units_in, p.units_out
      from (values
            (uuid '11111111-1111-1111-1111-111111111111', date '2026-01-01',  40,  38),
            (uuid '11111111-1111-1111-1111-111111111111', date '2026-02-01', 125, 120),
            (uuid '11111111-1111-1111-1111-111111111111', date '2026-03-01', 115, 110),
            (uuid '11111111-1111-1111-1111-111111111111', date '2026-04-01',  20,  18),
            (uuid '11111111-1111-1111-1111-111111111111', date '2026-05-01',  60,  55),
            (uuid '11111111-1111-1111-1111-111111111111', date '2026-06-01', 100,  98),
            (uuid '11111111-1111-1111-1111-111111111111', date '2026-07-01',  10,  10),
            (uuid '11111111-1111-1111-1111-111111111111', date '2026-08-01',  45,  45),
            (uuid '22222222-2222-2222-2222-222222222222', date '2026-01-01',  50,  45),
            (uuid '22222222-2222-2222-2222-222222222222', date '2026-02-01', 110, 105),
            (uuid '22222222-2222-2222-2222-222222222222', date '2026-03-01', 120, 112),
            (uuid '22222222-2222-2222-2222-222222222222', date '2026-04-01',  15,  12),
            (uuid '22222222-2222-2222-2222-222222222222', date '2026-05-01',  70,  60),
            (uuid '22222222-2222-2222-2222-222222222222', date '2026-06-01',  85,  82),
            (uuid '22222222-2222-2222-2222-222222222222', date '2026-07-01',  25,  20),
            (uuid '22222222-2222-2222-2222-222222222222', date '2026-08-01',  50,  50)
           ) p(bank_id, month, units_in, units_out)
      join v39_banks vb on vb.bank_id = p.bank_id;

    -- Each month's units split into deliveries of about 14 units, arriving between the 2nd and the 11th; the last
    -- delivery of the month keeps back what is not issued. Each is issued in the first or second Thursday round at
    -- least two days after it arrives (14:00 UTC), which always falls in the same month.
    create temporary table v39_fate on commit drop as
    with split as (
        select p.*, greatest(1, round(p.units_in / 14.0))::int as deliveries
          from v39_plan p
    ), batches as (
        select s.bank_id, s.month, s.units_in, s.units_out, s.deliveries, i.n,
               s.units_in / s.deliveries + case when i.n <= s.units_in % s.deliveries then 1 else 0 end as units,
               s.bank_id::text || s.month::text || i.n::text as key
          from split s cross join lateral generate_series(1, s.deliveries) i(n)
    ), placed as (
        select b.*,
               (array['O+', 'O+', 'A+', 'B+', 'O-', 'A-', 'B-', 'AB+', 'AB-', 'O+'])[1 + abs(hashtext(b.key || ':group')) % 10]
                   as blood_type,
               ((b.month + 1 + abs(hashtext(b.key || ':day')) % 10 + time '10:30') at time zone 'UTC') as received_at
          from batches b
    ), rounds as (
        select p.*,
               date_trunc('week', p.received_at + interval '2 days') + interval '3 days 14 hours'
                   + case when abs(hashtext(p.key || ':round')) % 2 = 1 then interval '7 days' else interval '0 days' end
                   as round_at
          from placed p
    )
    select r.bank_id, r.blood_type, r.units, r.received_at, (r.received_at at time zone 'UTC')::date + 35 as expiry_date,
           case when r.round_at <= r.received_at then r.round_at + interval '7 days' else r.round_at end as supply_at,
           r.units - case when r.n = r.deliveries then r.units_in - r.units_out else 0 end as supplied,
           case when r.n = r.deliveries then r.units_in - r.units_out else 0 end as written,
           gen_random_uuid() as batch_id
      from rounds r;

    select count(*) into broken from v39_fate where supplied < 0;
    if broken > 0 then
        raise exception 'V39: % deliveries would keep back more units than they hold', broken;
    end if;

    create temporary table v39_requests on commit drop as
    select gen_random_uuid() as id, g.blood_type, g.supply_at, g.units,
           hospital_ids[1 + abs(hashtext(g.blood_type || g.supply_at::text || ':v39hospital')) % cardinality(hospital_ids)]
               as hospital_id,
           case when abs(hashtext(g.blood_type || g.supply_at::text || ':v39urgency')) % 10 < 2 then 'EMERGENCY'
                when abs(hashtext(g.blood_type || g.supply_at::text || ':v39urgency')) % 10 < 5 then 'URGENT'
                else 'ROUTINE' end as urgency_level,
           g.supply_at - make_interval(hours => 5 + abs(hashtext(g.blood_type || g.supply_at::text || ':v39raised')) % 30)
               as created_at
      from (select blood_type, supply_at, sum(supplied) as units
              from v39_fate where supplied > 0 group by blood_type, supply_at) g;

    create temporary table v39_contributions on commit drop as
    select gen_random_uuid() as id, r.id as request_id, f.bank_id, sum(f.supplied) as units,
           f.supply_at + (vb.bank_rank - 1) * interval '95 minutes' as contributed_at
      from v39_fate f
      join v39_requests r on r.blood_type = f.blood_type and r.supply_at = f.supply_at
      join v39_banks vb on vb.bank_id = f.bank_id
     where f.supplied > 0
     group by r.id, f.bank_id, f.supply_at, vb.bank_rank;

    insert into blood_inventory_batches (id, blood_bank_id, blood_type, units_received, units_remaining, expiry_date,
                                         received_at, last_updated, source)
    select f.batch_id, f.bank_id, f.blood_type, f.units, f.units - f.supplied - f.written, f.expiry_date, f.received_at,
           case when f.written > 0 then (f.expiry_date + 1 + time '08:30') at time zone 'UTC'
                else coalesce(c.contributed_at, f.received_at) end,
           'MANUAL'
      from v39_fate f
      left join v39_requests r on r.blood_type = f.blood_type and r.supply_at = f.supply_at
      left join v39_contributions c on c.request_id = r.id and c.bank_id = f.bank_id;
    get diagnostics added_batches = row_count;

    insert into blood_requests (id, hospital_id, blood_type, units_requested, urgency_level, status,
                                last_contributed_by_blood_bank_id, created_at, closed_at)
    select r.id, r.hospital_id, r.blood_type, r.units, r.urgency_level, 'FULFILLED', last.bank_id, r.created_at,
           last.contributed_at
      from v39_requests r
      join lateral (select c.bank_id, c.contributed_at from v39_contributions c
                     where c.request_id = r.id order by c.contributed_at desc limit 1) last on true;
    get diagnostics added_requests = row_count;

    insert into blood_request_contributions (id, blood_request_id, blood_bank_id, units_contributed, contributed_at)
    select id, request_id, bank_id, units, contributed_at from v39_contributions;

    insert into contribution_allocations (contribution_id, batch_id, units_allocated)
    select c.id, f.batch_id, f.supplied
      from v39_fate f
      join v39_requests r on r.blood_type = f.blood_type and r.supply_at = f.supply_at
      join v39_contributions c on c.request_id = r.id and c.bank_id = f.bank_id
     where f.supplied > 0;

    insert into batch_write_offs (batch_id, units, reason, written_off_by_user_id, written_off_at)
    select f.batch_id, f.written, 'EXPIRED', vb.staff_id, (f.expiry_date + 1 + time '08:30') at time zone 'UTC'
      from v39_fate f join v39_banks vb on vb.bank_id = f.bank_id
     where f.written > 0;

    insert into audit_log (actor_user_id, action, target_batch_id, details, created_at)
    select vb.staff_id, 'STOCK_WRITTEN_OFF', f.batch_id,
           format('Wrote off %s of %s from a batch at %s expiring %s (already expired). Reason: Expired. 0 of %s units remain in the batch.',
                  case when f.written = 1 then '1 unit' else f.written || ' units' end, f.blood_type, vb.bank_name,
                  f.expiry_date, f.units),
           (f.expiry_date + 1 + time '08:30') at time zone 'UTC'
      from v39_fate f join v39_banks vb on vb.bank_id = f.bank_id
     where f.written > 0;

    -- Refuse to finish unless every new batch and request adds up, and no batch was issued outside its life.
    select count(*) into broken
      from blood_inventory_batches b
     where b.id in (select batch_id from v39_fate)
       and b.units_received <> b.units_remaining
           + coalesce((select sum(a.units_allocated) from contribution_allocations a where a.batch_id = b.id), 0)
           + coalesce((select sum(w.units) from batch_write_offs w where w.batch_id = b.id), 0);
    if broken > 0 then
        raise exception 'V39: % new batches break the stock identity', broken;
    end if;

    select count(*) into broken
      from v39_fate f join v39_contributions c on c.bank_id = f.bank_id
      join v39_requests r on r.id = c.request_id and r.blood_type = f.blood_type and r.supply_at = f.supply_at
     where f.supplied > 0 and (c.contributed_at <= f.received_at or (c.contributed_at at time zone 'UTC')::date > f.expiry_date);
    if broken > 0 then
        raise exception 'V39: % new batches would be issued outside their usable life', broken;
    end if;

    select count(*) into broken
      from v39_requests r
     where r.units <> (select sum(c.units_contributed) from blood_request_contributions c where c.blood_request_id = r.id);
    if broken > 0 then
        raise exception 'V39: % new requests do not add up to their contributions', broken;
    end if;

    raise notice 'V39: added % deliveries and % requests', added_batches, added_requests;
end
$$;
