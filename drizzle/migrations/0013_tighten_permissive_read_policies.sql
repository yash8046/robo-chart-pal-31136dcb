-- Tighten USING(true) read policies on tables the client app never reads directly.
-- Backend access (service_role) is unchanged via existing ALL policies.

-- system_settings: was readable by any signed-in user
DROP POLICY IF EXISTS "Anyone authenticated can read system settings" ON public.system_settings;
CREATE POLICY "Admins can read system settings" ON public.system_settings
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

-- invalid_stock_fundamentals: internal data-quality table
DROP POLICY IF EXISTS "Authenticated users can view invalid stock fundamentals" ON public.invalid_stock_fundamentals;
CREATE POLICY "Admins can view invalid stock fundamentals" ON public.invalid_stock_fundamentals
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

-- stock_logo_fetch_logs: internal diagnostics
DROP POLICY IF EXISTS "Authenticated users can view stock logo fetch logs" ON public.stock_logo_fetch_logs;
CREATE POLICY "Admins can view stock logo fetch logs" ON public.stock_logo_fetch_logs
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

-- stock_logo_domains: logo domain mapping, only the backend uses it
DROP POLICY IF EXISTS "Public read stock logo domains" ON public.stock_logo_domains;
CREATE POLICY "Admins can read stock logo domains" ON public.stock_logo_domains
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

-- seo_pages: managed by admins/backend only; public site content is static
DROP POLICY IF EXISTS "Anyone can read indexable seo pages" ON public.seo_pages;
CREATE POLICY "Admins can read seo pages" ON public.seo_pages
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));