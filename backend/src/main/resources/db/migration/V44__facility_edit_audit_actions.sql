-- Business Rule 19, widened (December 2026, the project owner's decision): an administrator may now edit an existing
-- blood bank's or hospital's name, location and contact phone, and every edit is audited. Two new actions,
-- BLOOD_BANK_EDITED and HOSPITAL_EDITED, each pointing at its facility and at nothing else, like the _CREATED pair.
-- No row is changed; facilities are still never deleted.

alter table audit_log
    drop constraint audit_log_action_check;
alter table audit_log
    add constraint audit_log_action_check
        check (action in ('ACCOUNT_CREATED', 'ACCOUNT_EDITED', 'ACCOUNT_SUSPENDED', 'ACCOUNT_REACTIVATED',
                          'BLOOD_BANK_CREATED', 'HOSPITAL_CREATED', 'STOCK_WRITTEN_OFF',
                          'DONOR_BLOOD_GROUP_UPDATED', 'ADMIN_PASSWORD_RESET', 'PASSWORD_REQUEST_CLOSED',
                          'SIGN_IN_LOCKED', 'REQUEST_CANCELLED', 'AVATAR_REMOVED_BY_ADMIN',
                          'PASSWORD_RESET_WITH_RECOVERY_KEY', 'BLOOD_BANK_EDITED', 'HOSPITAL_EDITED'));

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
     or (action in ('BLOOD_BANK_CREATED', 'BLOOD_BANK_EDITED')
            and target_blood_bank_id is not null and target_user_id is null
            and target_hospital_id is null and target_batch_id is null and target_blood_request_id is null)
     or (action in ('HOSPITAL_CREATED', 'HOSPITAL_EDITED')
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
