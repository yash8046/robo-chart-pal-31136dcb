
DO $$
BEGIN
  ALTER TABLE public.profiles DISABLE TRIGGER USER;
  UPDATE public.profiles
     SET notification_timezone = CASE notification_timezone
       WHEN 'Asia/Calcutta' THEN 'Asia/Kolkata'
       WHEN 'Asia/Katmandu' THEN 'Asia/Kathmandu'
       WHEN 'Asia/Rangoon' THEN 'Asia/Yangon'
       WHEN 'Asia/Saigon' THEN 'Asia/Ho_Chi_Minh'
       WHEN 'Europe/Kiev' THEN 'Europe/Kyiv'
       WHEN 'America/Buenos_Aires' THEN 'America/Argentina/Buenos_Aires'
       ELSE notification_timezone
     END
   WHERE notification_timezone IN ('Asia/Calcutta','Asia/Katmandu','Asia/Rangoon','Asia/Saigon','Europe/Kiev','America/Buenos_Aires');
  ALTER TABLE public.profiles ENABLE TRIGGER USER;
END $$;
