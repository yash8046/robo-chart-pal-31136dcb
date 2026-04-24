DROP POLICY IF EXISTS "Public read stock logos" ON storage.objects;

CREATE POLICY "Public read stock logo files"
ON storage.objects
FOR SELECT
TO public
USING (
  bucket_id = 'stock-logos'
  AND lower(storage.extension(name)) IN ('png', 'jpg', 'jpeg', 'webp', 'svg')
);