-- Create public bucket for stock logos
INSERT INTO storage.buckets (id, name, public)
VALUES ('stock-logos', 'stock-logos', true)
ON CONFLICT (id) DO UPDATE SET public = true;

-- Public read access
CREATE POLICY "Public read stock logos"
ON storage.objects FOR SELECT
USING (bucket_id = 'stock-logos');

-- Authenticated users can upload (used by background seeder)
CREATE POLICY "Authenticated upload stock logos"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (bucket_id = 'stock-logos');

-- Authenticated users can overwrite (upsert) logos
CREATE POLICY "Authenticated update stock logos"
ON storage.objects FOR UPDATE
TO authenticated
USING (bucket_id = 'stock-logos')
WITH CHECK (bucket_id = 'stock-logos');