-- Whether a site appears in the gallery on garage.co.nz.
--
-- On by default: everything built here shows up. The flag exists so that a
-- single site can be taken out of the gallery later without taking it offline
-- — update_site with listed false.
ALTER TABLE sites ADD COLUMN listed INTEGER NOT NULL DEFAULT 1;
