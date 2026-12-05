-- Reproducible local development data for the 2026 dashboard trends.
-- The sample is restricted to bloodlink_dev; other databases only record this
-- migration as a no-op. Existing generated records are kept untouched.

do $$
declare
    existing_accounts integer;
    existing_donors integer;
    existing_donations integer;
    donors_without_history integer;
    last_date_mismatches integer;
    bank_ids uuid[];
begin
    if current_database() <> 'bloodlink_dev' then
        return;
    end if;

    select count(*) into existing_accounts
    from users
    where phone between '+23276000220' and '+23276002419';

    select count(*) into existing_donors
    from donors d
    join users u on u.id = d.user_id
    where u.phone between '+23276000220' and '+23276002419';

    select count(*) into existing_donations
    from donations x
    join donors d on d.id = x.donor_id
    join users u on u.id = d.user_id
    where u.phone between '+23276000220' and '+23276002419';

    select count(*) into donors_without_history
    from donors d
    join users u on u.id = d.user_id
    left join donations x on x.donor_id = d.id
    where u.phone between '+23276000220' and '+23276002419'
      and x.id is null;

    select count(*) into last_date_mismatches
    from donors d
    join users u on u.id = d.user_id
    left join (
        select donor_id, max(donation_date) as latest_date
        from donations
        group by donor_id
    ) history on history.donor_id = d.id
    where u.phone between '+23276000220' and '+23276002419'
      and d.last_donation_date is distinct from history.latest_date;

    if existing_accounts = 958
       and existing_donors = 958
       and existing_donations = 1160
       and donors_without_history = 0
       and last_date_mismatches = 0 then
        return;
    end if;

    if existing_accounts <> 0 then
        raise exception 'Refusing to seed bloodlink_dev: found % accounts, % donors and % donations in the generated phone range',
            existing_accounts, existing_donors, existing_donations;
    end if;

    select array_agg(id order by id) into bank_ids from blood_banks;
    if coalesce(cardinality(bank_ids), 0) = 0 then
        raise exception 'Refusing to seed bloodlink_dev without a blood bank';
    end if;

    create temporary table local_donor_seed on commit drop as
    with monthly_counts as materialized (
        select month_number,
               (20 + floor(random() * 181))::int as donor_count
        from generate_series(1, 11) as months(month_number)
    ),
    generated_donors as materialized (
        select month_number,
               donor_in_month,
               row_number() over (order by month_number, donor_in_month) as donor_number,
               case when donor_in_month = 1 then
                   make_date(2026, month_number, 1)::timestamp at time zone 'UTC'
               else
                   date_trunc('month', make_date(2026, month_number, 1)::timestamp at time zone 'UTC')
                       + random() * interval '1 month'
               end as registered_at,
               (array['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'])[floor(random() * 8)::int + 1]
                   as blood_type,
               (array['MALE', 'FEMALE', 'PREFER_NOT_TO_SAY'])[floor(random() * 3)::int + 1]
                   as gender,
               (array['Wusum, Makeni', 'Rogbaneh, Makeni', 'Kroo Bay Road, Makeni', 'Teko Road, Makeni',
                      'Stadium Road, Makeni', 'Kandeh Town, Makeni', 'Kolisokor, Makeni', 'Kortimaw Road, Makeni'])
                   [floor(random() * 8)::int + 1] as address,
               (array['Aminata', 'Mohamed', 'Fatmata', 'Ibrahim', 'Isatu', 'Alusine', 'Mariatu', 'Abdul',
                      'Adama', 'Foday', 'Kadiatu', 'Sorie', 'Hawa', 'Alimamy', 'Yeanoh', 'Sallay', 'Umaru',
                      'Zainab', 'Bockarie', 'Marie', 'Amara', 'Kumba', 'Santigie', 'Fanta', 'Mustapha',
                      'Ramatulai', 'Sahr', 'Isata', 'Momoh', 'Aisha'])[floor(random() * 30)::int + 1]
                   || ' ' ||
               (array['Kamara', 'Sesay', 'Bangura', 'Koroma', 'Turay', 'Conteh', 'Jalloh', 'Kargbo', 'Mansaray',
                      'Kanu', 'Sankoh', 'Fofanah', 'Bah', 'Sillah', 'Tarawally', 'Kabba', 'Sheriff', 'Yillah',
                      'Vandi', 'Kondeh'])[floor(random() * 20)::int + 1] as full_name
        from monthly_counts
        cross join lateral generate_series(1, donor_count) as rows(donor_in_month)
    )
    select generated_donors.*,
           '+23276' || lpad((219 + donor_number)::text, 6, '0') as phone,
           (registered_at at time zone 'UTC')::date - (6570 + floor(random() * 17155))::int as date_of_birth
    from generated_donors;

    if (select count(*) from local_donor_seed) not between 220 and 2200 then
        raise exception 'Generated local donor count is outside the expected 220-2200 range';
    end if;

    insert into users (full_name, email, password_hash, role, phone, created_at, status)
    select full_name,
           null,
           '$2a$10$i.lfqwUFE7I7Zm/q94cG7e.kZvKT.9oaDQtDs7nEiWIMAriyMGvxW',
           'DONOR',
           phone,
           registered_at,
           'ACTIVE'
    from local_donor_seed;

    insert into donors (user_id, blood_type, date_of_birth, gender, last_donation_date, address)
    select u.id,
           seed.blood_type,
           seed.date_of_birth,
           seed.gender,
           null,
           seed.address
    from local_donor_seed seed
    join users u on u.phone = seed.phone;

    create temporary table local_donation_seed on commit drop as
    with first_dates as materialized (
        select d.id as donor_id,
               d.blood_type,
               seed.month_number,
               seed.donor_in_month,
               (u.created_at at time zone 'UTC')::date as registered_on,
               case when seed.donor_in_month = 1 then make_date(2026, seed.month_number, 2)
                    else (u.created_at at time zone 'UTC')::date + 1
                         + floor(random() * (date '2026-12-05' - ((u.created_at at time zone 'UTC')::date + 1) + 1))::int
               end as first_date
        from local_donor_seed seed
        join users u on u.phone = seed.phone
        join donors d on d.user_id = u.id
    ),
    selected as materialized (
        select first_dates.*,
               (month_number = 1 and donor_in_month = 1)
                   or (first_date <= date '2026-09-05' and random() < 0.30) as wants_second
        from first_dates
    )
    select donor_id,
           blood_type,
           registered_on,
           first_date,
           case when month_number = 1 and donor_in_month = 1 then date '2026-12-01'
                when wants_second then first_date + 91
                     + floor(random() * (date '2026-12-05' - (first_date + 91) + 1))::int
           end as second_date,
           bank_ids[1 + floor(random() * cardinality(bank_ids))::int] as blood_bank_id
    from selected;

    if (select count(*) from local_donation_seed) <> (select count(*) from local_donor_seed)
       or exists (
           select 1
           from generate_series(1, 11) as months(month_number)
           where not exists (
               select 1 from local_donation_seed seed
               join donors d on d.id = seed.donor_id
               join users u on u.id = d.user_id
               where (u.created_at at time zone 'UTC')::date >= make_date(2026, months.month_number, 1)
                 and (u.created_at at time zone 'UTC')::date < (make_date(2026, months.month_number, 1) + interval '1 month')::date
                 and seed.first_date >= make_date(2026, months.month_number, 1)
                 and seed.first_date < (make_date(2026, months.month_number, 1) + interval '1 month')::date
           )
       )
       or not exists (select 1 from local_donation_seed where second_date = date '2026-12-01')
       or exists (
           select 1 from local_donation_seed
           where first_date <= registered_on
              or first_date > date '2026-12-05'
              or (second_date is not null and (second_date - first_date < 91 or second_date > date '2026-12-05'))
       ) then
        raise exception 'Generated local donation plan failed its coverage or date checks';
    end if;

    insert into donations (donor_id, blood_bank_id, donation_date, units_donated, blood_type)
    select donor_id, blood_bank_id, first_date, 1, blood_type
    from local_donation_seed
    union all
    select donor_id, blood_bank_id, second_date, 1, blood_type
    from local_donation_seed
    where second_date is not null;

    update donors d
    set last_donation_date = planned.latest_date
    from (
        select donor_id, max(donation_date) as latest_date
        from (
            select donor_id, first_date as donation_date from local_donation_seed
            union all
            select donor_id, second_date from local_donation_seed where second_date is not null
        ) all_dates
        group by donor_id
    ) planned
    where d.id = planned.donor_id;
end;
$$;