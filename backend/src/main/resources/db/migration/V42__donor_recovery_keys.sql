-- Business Rule 46: a donor's recovery key, shown once after Create account, lets them set a new password from the
-- Sign in page without staff or an administrator. Only its BCrypt hash is stored, never the key itself.

alter table users
    add column recovery_key_hash       varchar(100),
    add column recovery_key_created_at timestamp with time zone;

-- Both or neither: a key always has the date it was made, and a date never stands without a key.
alter table users
    add constraint users_recovery_key_both_or_neither
        check ((recovery_key_hash is null) = (recovery_key_created_at is null));

-- Donors only: staff and administrators recover by email (planned) or through an administrator.
alter table users
    add constraint users_recovery_key_donor_only
        check (recovery_key_hash is null or role = 'DONOR');

-- PASSWORD_RESET_WITH_RECOVERY_KEY: the donor set a new password with their key. An account action, actor the donor.
alter table audit_log
    drop constraint audit_log_action_check;
alter table audit_log
    add constraint audit_log_action_check
        check (action in ('ACCOUNT_CREATED', 'ACCOUNT_EDITED', 'ACCOUNT_SUSPENDED', 'ACCOUNT_REACTIVATED',
                          'BLOOD_BANK_CREATED', 'HOSPITAL_CREATED', 'STOCK_WRITTEN_OFF',
                          'DONOR_BLOOD_GROUP_UPDATED', 'ADMIN_PASSWORD_RESET', 'PASSWORD_REQUEST_CLOSED',
                          'SIGN_IN_LOCKED', 'REQUEST_CANCELLED', 'AVATAR_REMOVED_BY_ADMIN',
                          'PASSWORD_RESET_WITH_RECOVERY_KEY'));

-- Existing rows are only read to validate this, so V12's append-only triggers are not involved.
alter table audit_log
    drop constraint audit_log_target_matches_action;
alter table audit_log
    add constraint audit_log_target_matches_action check (
        (action in ('ACCOUNT_CREATED', 'ACCOUNT_EDITED', 'ACCOUNT_SUSPENDED', 'ACCOUNT_REACTIVATED',
                    'DONOR_BLOOD_GROUP_UPDATED', 'ADMIN_PASSWORD_RESET', 'PASSWORD_REQUEST_CLOSED',
                    'AVATAR_REMOVED_BY_ADMIN', 'PASSWORD_RESET_WITH_RECOVERY_KEY')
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
