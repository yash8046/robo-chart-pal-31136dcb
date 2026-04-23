-- Add unique constraint to prevent duplicate daily missions per user per date
-- First clean up existing duplicates keeping the earliest 3
DELETE FROM daily_missions
WHERE id IN (
  SELECT id FROM (
    SELECT id, ROW_NUMBER() OVER (PARTITION BY user_id, mission_date ORDER BY created_at ASC) as rn
    FROM daily_missions
  ) sub
  WHERE rn > 3
);

-- Add unique constraint on user_id + mission_date + mission_id
ALTER TABLE daily_missions ADD CONSTRAINT daily_missions_user_date_mission_unique 
  UNIQUE (user_id, mission_date, mission_id);