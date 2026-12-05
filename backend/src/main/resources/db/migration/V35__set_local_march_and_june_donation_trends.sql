-- Raise the local 2026 dashboard totals to 90 donations in March and 150 in June.
-- This sample adjustment is restricted to bloodlink_dev; other databases are untouched.
-- New records belong to generated donors, follow registration, and respect the 91-day
-- recovery interval from every donation already recorded for that donor.

do $$
declare
    march_total integer;
    june_total integer;
    march_needed integer;
    june_needed integer;
    planned_count integer;
    bank_ids uuid[];
begin
    if current_database() <> 'bloodlink_dev' then
        return;
    end if;

    select count(*) into march_total
    from donations
    where donation_date >= date '2026-03-01'
      and donation_date < date '2026-04-01';

    select count(*) into june_total
    from donations
    where donation_date >= date '2026-06-01'
      and donation_date < date '2026-07-01';

    if march_total > 90 or june_total > 150 then
        raise exception 'Refusing to lower existing donation totals (March %, June %); expected targets are March 90 and June 150',
            march_total, june_total;
    end if;

    march_needed := 90 - march_total;
    june_needed := 150 - june_total;
    if march_needed = 0 and june_needed = 0 then
        return;
    end if;

    select array_agg(id order by id) into bank_ids from blood_banks;
    if coalesce(cardinality(bank_ids), 0) = 0 then
        raise exception 'Refusing to add local trend donations without a blood bank';
    end if;

    create temporary table local_trend_donation_plan on commit drop as
    with sample_donors as materialized (
        select d.id as donor_id,
               d.blood_type,
               (u.created_at at time zone 'UTC')::date as registered_on,
               array_remove(array_agg(existing.donation_date), null) as existing_dates
        from donors d
        join users u on u.id = d.user_id
        left join donations existing on existing.donor_id = d.id
        where u.phone between '+23276000220' and '+23276002419'
        group by d.id, d.blood_type, u.created_at
    ),
    valid_dates as materialized (
        select sample.donor_id,
               sample.blood_type,
               targets.month_number,
               candidate.donation_date::date as donation_date
        from sample_donors sample
        cross join lateral (values
            (3, date '2026-03-01', date '2026-04-01'),
            (6, date '2026-06-01', date '2026-07-01')
        ) as targets(month_number, first_day, next_month)
        cross join lateral generate_series(
            targets.first_day,
            targets.next_month - interval '1 day',
            interval '1 day'
        ) as candidate(donation_date)
        where candidate.donation_date::date > sample.registered_on
          and not exists (
              select 1
              from unnest(sample.existing_dates) as prior(donation_date)
              where abs(prior.donation_date - candidate.donation_date::date) < 91
          )
    ),
    one_date_per_donor as materialized (
        select distinct on (month_number, donor_id)
               donor_id, blood_type, month_number, donation_date
        from valid_dates
        order by month_number, donor_id, random()
    ),
    march_ranked as materialized (
        select donor_id, blood_type, donation_date,
               row_number() over (order by random()) as selection_number
        from one_date_per_donor
        where month_number = 3
    ),
    selected_march as materialized (
        select donor_id, blood_type, donation_date
        from march_ranked
        where selection_number <= march_needed
    ),
    june_ranked as materialized (
        select available.donor_id, available.blood_type, available.donation_date,
               row_number() over (order by random()) as selection_number
        from one_date_per_donor available
        where available.month_number = 6
          and not exists (
              select 1 from selected_march chosen
              where chosen.donor_id = available.donor_id
          )
    )
    select donor_id,
           blood_type,
           donation_date,
           bank_ids[1 + floor(random() * cardinality(bank_ids))::int] as blood_bank_id
    from selected_march
    union all
    select donor_id,
           blood_type,
           donation_date,
           bank_ids[1 + floor(random() * cardinality(bank_ids))::int] as blood_bank_id
    from june_ranked
    where selection_number <= june_needed;

    select count(*) into planned_count from local_trend_donation_plan;
    if planned_count <> march_needed + june_needed then
        raise exception 'Could not find enough eligible generated donors for the requested totals: planned %, needed %',
            planned_count, march_needed + june_needed;
    end if;

    insert into donations (donor_id, blood_bank_id, donation_date, units_donated, blood_type)
    select donor_id, blood_bank_id, donation_date, 1, blood_type
    from local_trend_donation_plan;

    update donors donor
    set last_donation_date = latest.latest_date
    from (
        select planned.donor_id, max(all_donations.donation_date) as latest_date
        from local_trend_donation_plan planned
        join donations all_donations on all_donations.donor_id = planned.donor_id
        group by planned.donor_id
    ) latest
    where donor.id = latest.donor_id;

    select count(*) into march_total
    from donations
    where donation_date >= date '2026-03-01'
      and donation_date < date '2026-04-01';

    select count(*) into june_total
    from donations
    where donation_date >= date '2026-06-01'
      and donation_date < date '2026-07-01';

    if march_total <> 90 or june_total <> 150 then
        raise exception 'Donation trend adjustment verification failed: March %, June %', march_total, june_total;
    end if;
end;
$$;