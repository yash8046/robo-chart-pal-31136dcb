-- Remove delisted/private US tickers
DELETE FROM public.watchlist_stocks
WHERE symbol IN ('PXD', 'K', 'WBA', 'MMC');

-- Rename SQ → XYZ (Block ticker change)
UPDATE public.watchlist_stocks
SET symbol = 'XYZ', yahoo_symbol = 'XYZ', name = 'Block Inc. (XYZ)'
WHERE symbol = 'SQ';