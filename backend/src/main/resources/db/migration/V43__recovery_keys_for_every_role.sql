-- Business Rule 46, widened (the project owner's decision, December 2026): every role has a recovery key, so anyone can
-- set a new password themselves from the Sign in page; "Forgot password?" no longer asks an administrator to call back
-- (Business Rule 33, retired). V42 allowed a key on DONOR accounts only, so that check goes.
-- Drops one check; changes no row. The both-or-neither check (a key always has its date) stays.

alter table users
    drop constraint users_recovery_key_donor_only;
