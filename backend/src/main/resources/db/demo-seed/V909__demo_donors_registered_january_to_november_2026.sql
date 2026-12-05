-- Add fictional donor registrations across January–November 2026 for the demo.
-- The monthly total is independently randomized from 20 to 200, and each user
-- receives a registration timestamp inside that month. Phones are stored in the
-- canonical +232 format corresponding to local numbers 076000220 onward.
-- Password123! is hashed with this project's BCryptPasswordEncoder.

with monthly_counts as materialized (
    select month_number,
           (20 + floor(random() * 181))::int as donor_count
    from generate_series(1, 11) as months(month_number)
),
generated_donors as materialized (
    select month_number,
           donor_in_month,
           row_number() over (order by month_number, donor_in_month) as donor_number,
           date_trunc('month', make_date(2026, month_number, 1)::timestamp at time zone 'UTC')
               + random() * interval '1 month' as registered_at,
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
),
donor_details as materialized (
    select generated_donors.*,
           '+23276' || lpad((219 + donor_number)::text, 6, '0') as phone,
           registered_at::date - (6570 + floor(random() * 17155))::int as date_of_birth
    from generated_donors
),
inserted_users as (
    insert into users (full_name, email, password_hash, role, phone, created_at, status)
    select full_name,
           null,
           '$2a$10$i.lfqwUFE7I7Zm/q94cG7e.kZvKT.9oaDQtDs7nEiWIMAriyMGvxW',
           'DONOR',
           phone,
           registered_at,
           'ACTIVE'
    from donor_details
    returning id, phone
)
insert into donors (id, user_id, blood_type, date_of_birth, gender, last_donation_date, address)
select gen_random_uuid(),
       inserted_users.id,
       donor_details.blood_type,
       donor_details.date_of_birth,
       donor_details.gender,
       null,
       donor_details.address
from inserted_users
join donor_details using (phone);