-- Business Rule 46: an account with no recovery key must make one at its next sign-in. The demo's accounts were seeded
-- before keys existed, so without this every demo sign-in would stop at "Make your recovery key" first (the project
-- owner chose to let demo visitors go straight in). Each account still without a key is given this one hash.
--
-- Nobody knows the key behind it: it is the BCrypt hash of 48 random bytes, written as 64 characters, made once and
-- thrown away. A typed recovery key is always 12 characters, so nothing anyone can type matches it, and no demo
-- account can be reset with a key until its holder makes a real one (any password change in Profile Settings does).
-- Accounts registered in the demo later get their own key at registration, as everywhere.

update users
   set recovery_key_hash       = '$2a$10$5TOIOSdhJ.2UpP.Ru52g5.IW2mEDZIV./u1HVEFfjckZu31nyD2pS',
       recovery_key_created_at = now()
 where recovery_key_hash is null;
