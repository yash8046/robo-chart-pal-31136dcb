-- Fix broken Yahoo ticker mappings
UPDATE public.watchlist_stocks
SET symbol = 'AEGISLOG', name = 'Aegis Logistics', yahoo_symbol = 'AEGISLOG.NS'
WHERE symbol = 'AEGISCHEM';