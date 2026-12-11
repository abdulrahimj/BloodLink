-- Business Rule 29, changed by the project owner (December 2026): a donation visit is booked for an exact time, every
-- half hour from 08:00 to 16:00 (Sierra Leone time, UTC), instead of "morning" or "afternoon".
-- Every existing booking keeps its day and gets the time its half-day stood for: morning 09:00, afternoon 14:00.
-- Insert-free and touches no other table; the half-day column (and its CHECK) is dropped once its value is carried over.

alter table donation_bookings add column visit_time time;

update donation_bookings
   set visit_time = case time_of_day when 'MORNING' then time '09:00' else time '14:00' end;

alter table donation_bookings alter column visit_time set not null;

alter table donation_bookings
    add constraint donation_bookings_visit_time_slot
        check (visit_time between time '08:00' and time '16:00'
               and extract(second from visit_time) = 0
               and extract(minute from visit_time) in (0, 30));

alter table donation_bookings drop column time_of_day;
