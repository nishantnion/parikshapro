-- New paid plan id 'plus' (Monthly Plus, feat/pricing-v2). Production runs DB_SYNC=none, so this is applied by hand:
-- test cluster first, then prod.
--
-- !! RUN THIS BEFORE DEPLOYING THE CODE. !! Until the ENUM has 'plus', buying Monthly Plus (activatePlan) or an admin
-- setting plan_type = 'plus' fails the write ("Data truncated" / invalid enum value). Nothing else is affected: no existing
-- row or route reads the new value until somebody has it.
--
-- One ALTER (TiDB). 'plus' is APPENDED at the END, every existing value keeps its position: TiDB only does this as a cheap
-- metadata change when elements are added at the end; inserting in the middle would need a table rewrite or be rejected.
-- The column was created by Sequelize as a nullable ENUM with DEFAULT 'free', and this keeps exactly that.
-- Re-running is harmless: the statement just restates the same list.
-- transactions.plan_type and subscriptions.plan_type are VARCHAR(30)/STRING: nothing to do there.
ALTER TABLE users MODIFY COLUMN plan_type
  ENUM('free','starter','monthly','semester','annual','elite','plus')
  DEFAULT 'free';

-- Verify:   SHOW COLUMNS FROM users LIKE 'plan_type';   -- the Type column ends in ...,'elite','plus')
-- Rollback (only while no user has 'plus'; check first: SELECT COUNT(*) FROM users WHERE plan_type = 'plus'):
-- ALTER TABLE users MODIFY COLUMN plan_type ENUM('free','starter','monthly','semester','annual','elite') DEFAULT 'free';
