import { useTranslation } from 'react-i18next';
import { Check } from 'lucide-react';
import { SUPPORTED_LANGUAGES, type LangCode, setAppLanguage, getCurrentLang } from '@/i18n';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';

interface Props {
  /** Optional callback after selection (e.g. close modal). */
  onSelected?: (code: LangCode) => void;
  /** Compact list (no big title). */
  compact?: boolean;
}

/**
 * Scrollable list of supported languages. Persists selection to:
 *  - localStorage (immediate, drives i18next)
 *  - profiles.preferred_language (when signed in, cross-device)
 */
export default function LanguagePicker({ onSelected, compact = false }: Props) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const current = getCurrentLang();

  const handlePick = async (code: LangCode) => {
    await setAppLanguage(code);
    if (user) {
      try {
        await supabase
          .from('profiles')
          .update({ preferred_language: code } as any)
          .eq('id', user.id);
      } catch (e) {
        console.warn('[LanguagePicker] failed to persist to profile', e);
      }
    }
    onSelected?.(code);
  };

  return (
    <div className="space-y-2">
      {!compact && (
        <div className="mb-3">
          <h2 className="text-[20px] font-black tracking-tight text-foreground">
            {t('language.title')}
          </h2>
          <p className="text-[12px] text-muted-foreground mt-1.5 leading-relaxed">
            {t('language.subtitle')}
          </p>
        </div>
      )}

      <div className="space-y-1.5">
        {SUPPORTED_LANGUAGES.map(({ code, native, english, flag }) => {
          const active = current === code;
          return (
            <button
              key={code}
              onClick={() => handlePick(code)}
              className={`w-full flex items-center gap-3 p-3 rounded-2xl border-2 transition-all active:scale-[0.98] text-left ${
                active
                  ? 'border-[#2DD4BF] bg-[#2DD4BF]/10'
                  : 'border-border/40 bg-card/60'
              }`}
            >
              <span className="text-xl leading-none">{flag}</span>
              <div className="flex-1 min-w-0">
                <p className="text-[14px] font-bold text-foreground truncate">{native}</p>
                <p className="text-[11px] text-muted-foreground truncate">{english}</p>
              </div>
              {active && <Check className="w-4 h-4 text-[#2DD4BF]" strokeWidth={3} />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
