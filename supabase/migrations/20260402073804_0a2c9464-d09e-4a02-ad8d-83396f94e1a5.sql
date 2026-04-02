ALTER TABLE paper_trades ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE paper_positions ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE portfolio_balance ALTER COLUMN user_id SET NOT NULL;