import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { formatDistanceToNow } from 'date-fns';
import { ExternalLink, Newspaper, RefreshCw } from 'lucide-react';
import DesktopLayout from '@/components/DesktopLayout';
import TopBar from '@/components/TopBar';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { supabase } from '@/integrations/supabase/client';
import { cn } from '@/lib/utils';

const PAGE_SIZE = 15;
const COLUMNS = 'id,title,summary,source_name,source_url,image_url,image_credit,category,related_symbols,published_at,expires_at';

const CATEGORIES = [
  { id: 'all', label: 'All' },
  { id: 'indian_markets', label: 'Indian Markets' },
  { id: 'us_markets', label: 'US Markets' },
  { id: 'crypto', label: 'Crypto' },
  { id: 'business', label: 'Business' },
  { id: 'earnings', label: 'Earnings' },
  { id: 'economy', label: 'Economy' },
  { id: 'global_markets', label: 'Global Markets' },
] as const;
const LABEL: Record<string, string> = Object.fromEntries(CATEGORIES.map((c) => [c.id, c.label]));

type Story = {
  id: string; title: string; summary: string; source_name: string; source_url: string;
  image_url: string | null; image_credit: string | null; category: string;
  related_symbols: string[]; published_at: string; expires_at: string;
};
type Cursor = { published_at: string; id: string } | null;

async function fetchPage(category: string, cursor: Cursor): Promise<Story[]> {
  // Expiry is enforced by the database (row policy uses server now()); this
  // filter is a second guard and keeps the index range tight.
  let q = supabase.from('news_stories').select(COLUMNS)
    .eq('status', 'published')
    .gt('expires_at', new Date().toISOString())
    .order('published_at', { ascending: false }).order('id', { ascending: false })
    .limit(PAGE_SIZE);
  if (category !== 'all') q = q.eq('category', category);
  if (cursor) q = q.or(`published_at.lt.${cursor.published_at},and(published_at.eq.${cursor.published_at},id.lt.${cursor.id})`);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as Story[];
}

const NewsCard = memo(function NewsCard({ s }: { s: Story }) {
  const [imgState, setImgState] = useState<'loading' | 'ok' | 'error'>(s.image_url ? 'loading' : 'error');
  const published = new Date(s.published_at);
  return (
    <article className="glass-card rounded-2xl overflow-hidden border border-border/40">
      {s.image_url && imgState !== 'error' && (
        <div className="relative aspect-[16/9] bg-muted">
          {imgState === 'loading' && <Skeleton className="absolute inset-0 rounded-none" />}
          <img
            src={s.image_url} alt="" loading="lazy" decoding="async"
            className={cn('h-full w-full object-cover transition-opacity duration-300', imgState === 'ok' ? 'opacity-100' : 'opacity-0')}
            onLoad={() => setImgState('ok')} onError={() => setImgState('error')}
          />
          {s.image_credit && imgState === 'ok' && (
            <span className="absolute bottom-1.5 right-2 rounded bg-background/70 px-1.5 py-0.5 text-[9px] text-muted-foreground">
              Image: {s.image_credit}
            </span>
          )}
        </div>
      )}
      <div className="p-4 space-y-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-semibold text-primary">{LABEL[s.category] ?? s.category}</span>
          {s.related_symbols.map((sym) => (
            <span key={sym} className="rounded-full bg-muted px-2 py-0.5 font-mono text-[10px] text-foreground">{sym}</span>
          ))}
        </div>
        <h2 className="text-[15px] font-semibold leading-snug text-foreground">{s.title}</h2>
        <p className="text-[13px] leading-relaxed text-muted-foreground">{s.summary}</p>
        <div className="flex items-center justify-between gap-2 pt-1">
          <div className="min-w-0 text-[11px] text-muted-foreground">
            <span className="font-medium text-foreground">{s.source_name}</span>
            {' · '}
            <time dateTime={s.published_at} title={published.toLocaleString()}>
              {formatDistanceToNow(published, { addSuffix: true })}
            </time>
            <span className="hidden sm:inline"> · {published.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</span>
          </div>
          <a
            href={s.source_url} target="_blank" rel="noopener noreferrer"
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1 px-2 text-[12px] font-semibold text-primary"
          >
            Read full story <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>
    </article>
  );
});

function CardSkeleton() {
  return (
    <div className="glass-card rounded-2xl overflow-hidden">
      <Skeleton className="aspect-[16/9] w-full rounded-none" />
      <div className="p-4 space-y-2">
        <Skeleton className="h-3 w-24" /><Skeleton className="h-4 w-full" /><Skeleton className="h-3 w-full" /><Skeleton className="h-3 w-2/3" />
      </div>
    </div>
  );
}

export default function NewsPage() {
  const [category, setCategory] = useState<string>('all');
  const [now, setNow] = useState(() => Date.now());
  const sentinel = useRef<HTMLDivElement>(null);

  const q = useInfiniteQuery({
    queryKey: ['news-feed', category],
    initialPageParam: null as Cursor,
    queryFn: ({ pageParam }) => fetchPage(category, pageParam),
    getNextPageParam: (last) => (last.length < PAGE_SIZE ? undefined : { published_at: last[last.length - 1].published_at, id: last[last.length - 1].id }),
    staleTime: 2 * 60_000,
    gcTime: 10 * 60_000,
    refetchOnWindowFocus: true,
  });

  // Drop stories that expire while the screen is open (no network polling).
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  const stories = useMemo(() => {
    const seen = new Set<string>();
    const out: Story[] = [];
    for (const page of q.data?.pages ?? []) for (const s of page) {
      if (seen.has(s.id) || new Date(s.expires_at).getTime() <= now) continue;
      seen.add(s.id); out.push(s);
    }
    return out;
  }, [q.data, now]);

  const { hasNextPage, isFetchingNextPage, fetchNextPage } = q;
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasNextPage) return;
    const io = new IntersectionObserver((e) => { if (e[0].isIntersecting && !isFetchingNextPage) fetchNextPage(); }, { rootMargin: '600px' });
    io.observe(el);
    return () => io.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, stories.length]);

  return (
    <DesktopLayout>
      <div className="flex h-[100dvh] flex-col overflow-hidden bg-background">
        <div className="md:hidden"><TopBar /></div>
        <div className="flex-1 overflow-y-auto overscroll-contain pb-36 md:pb-10">
          <div className="mx-auto w-full max-w-2xl px-4 pt-4">
            <div className="flex items-center justify-between">
              <div>
                <h1 className="text-xl font-bold text-foreground">Market News</h1>
                <p className="text-[11px] text-muted-foreground">AI-summarised headlines · always check the original source</p>
              </div>
              <Button variant="ghost" size="icon" aria-label="Refresh news" className="h-11 w-11" onClick={() => q.refetch()} disabled={q.isFetching}>
                <RefreshCw className={cn('h-4 w-4', q.isFetching && 'animate-spin')} />
              </Button>
            </div>
            <div className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-2 scrollbar-hide">
              {CATEGORIES.map((c) => (
                <button
                  key={c.id} onClick={() => setCategory(c.id)}
                  className={cn('min-h-[36px] shrink-0 rounded-full border px-3 text-[12px] font-medium transition-colors',
                    category === c.id ? 'border-primary bg-primary/15 text-primary' : 'border-border/50 text-muted-foreground')}
                >
                  {c.label}
                </button>
              ))}
            </div>

            <div className="mt-2 space-y-3">
              {q.isPending && Array.from({ length: 3 }).map((_, i) => <CardSkeleton key={i} />)}

              {q.isError && !stories.length && (
                <div className="glass-card rounded-2xl p-6 text-center">
                  <p className="text-sm text-foreground">Couldn't load news right now.</p>
                  <Button className="mt-3" onClick={() => q.refetch()}>Try again</Button>
                </div>
              )}

              {q.isSuccess && !stories.length && (
                <div className="glass-card rounded-2xl p-8 text-center">
                  <Newspaper className="mx-auto h-8 w-8 text-muted-foreground" />
                  <p className="mt-2 text-sm font-medium text-foreground">No fresh stories here yet</p>
                  <p className="mt-1 text-xs text-muted-foreground">New stories arrive every 30 minutes. Older news is removed automatically.</p>
                </div>
              )}

              {stories.map((s) => <NewsCard key={s.id} s={s} />)}
              {isFetchingNextPage && <CardSkeleton />}
              <div ref={sentinel} className="h-1" />
              {!hasNextPage && stories.length > 0 && (
                <p className="py-4 text-center text-[11px] text-muted-foreground">You're all caught up</p>
              )}
              <p className="pb-2 text-center text-[10px] text-muted-foreground/80">
                Summaries are for information only and are not investment advice.
              </p>
            </div>
          </div>
        </div>
      </div>
    </DesktopLayout>
  );
}
