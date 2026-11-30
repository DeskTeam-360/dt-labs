-- The backup rule: back up before the work starts, work and check everything, make a final backup when it is safe, then remove the old ones.
-- The two Monthly items "Monthly backup" and "Monthly backup - removed the current one" are renamed to say so. They stay manual.
-- Reports already made keep their names. Safe to run as postgres or dtlabs, and safe to run twice.

UPDATE maintenance_template_items
   SET label = 'Backup before maintenance'
 WHERE label ~* '^\s*monthly backup\s*$';

UPDATE maintenance_template_items
   SET label = 'Final backup after all checks are safe + remove old backups'
 WHERE label ~* '^\s*monthly backup\s*-\s*removed';
