-- Profile photos (Business Rule 41): every account may have one, set and removed by its holder; an administrator may
-- remove another account's photo. No existing row is changed.

-- The picture itself, kept apart from users so no account query ever loads image bytes. One row per account at most
-- (the user id is the key). Always the server's own re-encoded 256×256 JPEG, never the uploaded file.
-- NO ACTION, like every foreign key to users: accounts are never deleted.
create table user_avatars (
    user_id      uuid primary key references users (id),
    image        bytea                    not null,
    content_type varchar(32)              not null,
    byte_size    integer                  not null,
    updated_at   timestamp with time zone not null,
    constraint user_avatars_content_type_check check (content_type = 'image/jpeg'),
    -- 256 KB is far above what a 256×256 JPEG ever needs; anything larger is not one of ours.
    constraint user_avatars_byte_size_check check (byte_size > 0 and byte_size <= 262144
                                                    and byte_size = octet_length(image))
);

-- When the photo was last set: also its version, so browsers fetch a changed photo and cache an unchanged one.
-- Null exactly when the account has no photo (kept in step with user_avatars by the application, in one transaction).
alter table users
    add column avatar_updated_at timestamp with time zone;

alter table notifications
    drop constraint notifications_type_check;
alter table notifications
    add constraint notifications_type_check
        check (type in ('LOW_STOCK_ALERT', 'DONATION_APPEAL', 'DONATION_APPEAL_ACCEPTED',
                        'NEW_REQUEST', 'REQUEST_STATUS_CHANGE', 'REQUEST_PROGRESS',
                        'BATCH_EXPIRY_REMINDER', 'BATCH_EXPIRED',
                        'DONATION_BOOKED', 'DONATION_BOOKING_CANCELLED', 'DONATION_BOOKING_REMINDER',
                        'PASSWORD_RESET_BY_ADMIN', 'PASSWORD_RESET_REQUESTED', 'REQUEST_CANCELLED',
                        'AVATAR_REMOVED_BY_ADMIN'));

alter table audit_log
    drop constraint audit_log_action_check;
alter table audit_log
    add constraint audit_log_action_check
        check (action in ('ACCOUNT_CREATED', 'ACCOUNT_EDITED', 'ACCOUNT_SUSPENDED', 'ACCOUNT_REACTIVATED',
                          'BLOOD_BANK_CREATED', 'HOSPITAL_CREATED', 'STOCK_WRITTEN_OFF',
                          'DONOR_BLOOD_GROUP_UPDATED', 'ADMIN_PASSWORD_RESET', 'PASSWORD_REQUEST_CLOSED',
                          'SIGN_IN_LOCKED', 'REQUEST_CANCELLED', 'AVATAR_REMOVED_BY_ADMIN'));

-- AVATAR_REMOVED_BY_ADMIN is an account action: its subject is the account whose photo was removed.
-- Existing rows are only read to validate this, so V12's append-only triggers are not involved.
alter table audit_log
    drop constraint audit_log_target_matches_action;
alter table audit_log
    add constraint audit_log_target_matches_action check (
        (action in ('ACCOUNT_CREATED', 'ACCOUNT_EDITED', 'ACCOUNT_SUSPENDED', 'ACCOUNT_REACTIVATED',
                    'DONOR_BLOOD_GROUP_UPDATED', 'ADMIN_PASSWORD_RESET', 'PASSWORD_REQUEST_CLOSED',
                    'AVATAR_REMOVED_BY_ADMIN')
            and target_user_id is not null and target_blood_bank_id is null
            and target_hospital_id is null and target_batch_id is null and target_blood_request_id is null)
     or (action = 'BLOOD_BANK_CREATED'
            and target_blood_bank_id is not null and target_user_id is null
            and target_hospital_id is null and target_batch_id is null and target_blood_request_id is null)
     or (action = 'HOSPITAL_CREATED'
            and target_hospital_id is not null and target_user_id is null
            and target_blood_bank_id is null and target_batch_id is null and target_blood_request_id is null)
     or (action = 'STOCK_WRITTEN_OFF'
            and target_batch_id is not null and target_user_id is null
            and target_blood_bank_id is null and target_hospital_id is null and target_blood_request_id is null)
     or (action = 'SIGN_IN_LOCKED'
            and target_blood_bank_id is null and target_hospital_id is null and target_batch_id is null
            and target_blood_request_id is null)
     or (action = 'REQUEST_CANCELLED'
            and target_blood_request_id is not null and target_user_id is null
            and target_blood_bank_id is null and target_hospital_id is null and target_batch_id is null)
    );
