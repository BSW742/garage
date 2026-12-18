-- Rollback for 0008_auth.sql. Additive only, so this returns the database to
-- its pre-auth state and touches no site, page, asset, version or wheel.
--
-- It signs everybody out and deletes every account. Ownership rows in
-- site_memberships survive but point at users that no longer exist, so run
-- 0007_phase1_rollback.sql as well if you are undoing the whole phase.
DROP TABLE IF EXISTS auth_throttle;
DROP TABLE IF EXISTS sessions;
DROP TABLE IF EXISTS auth_codes;
