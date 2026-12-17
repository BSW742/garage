-- Rollback for 0007_phase1.sql.
--
-- Safe to run: 0007 only ADDED tables. Nothing existing was altered, so
-- dropping these returns the database exactly to its pre-Phase-1 state and no
-- site, page, asset, version or prize wheel is touched.
--
-- It does destroy ownership records and customer history, which is the whole
-- point of a rollback and worth saying out loud before anybody runs it in
-- production with real owners in there.
DROP TABLE IF EXISTS audit_log;
DROP TABLE IF EXISTS customer_events;
DROP TABLE IF EXISTS customers;
DROP TABLE IF EXISTS site_features;
DROP TABLE IF EXISTS site_memberships;
DROP TABLE IF EXISTS users;
