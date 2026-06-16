DO $$
BEGIN
  BEGIN
    PERFORM cron.unschedule('notify-us-opening-bell');
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  BEGIN
    PERFORM cron.unschedule('notify-us-closing-bell');
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
END $$;