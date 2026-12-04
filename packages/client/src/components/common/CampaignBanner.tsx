import React, { useEffect, useState } from 'react';
import { Palette, Send, Share2, Sparkles, Terminal, TrendingUp } from 'lucide-react';
import { parseCategories } from '../../utils/campaignMeta.js';

export interface BannerTheme {
  gradientClass: string;
  orbPrimaryClass: string;
  orbSecondaryClass: string;
  borderClass: string;
  pillClass: string;
  label: string;
  accentHex: string;
}

const BANNER_THEMES: Record<string, BannerTheme> = {
  COMMUNITY: {
    gradientClass: 'from-[#08152C] via-[#0B1E3D] to-[#070B16]',
    orbPrimaryClass: 'bg-[#2D8CFF]/30',
    orbSecondaryClass: 'bg-[#20E3B2]/20',
    borderClass: 'border-[#38BDF8]/25',
    pillClass: 'bg-[#2D8CFF]/15 text-[#7DD3FC] border-[#38BDF8]/30',
    label: 'Community',
    accentHex: '#38BDF8',
  },
  SOCIAL: {
    gradientClass: 'from-[#101233] via-[#181748] to-[#080B18]',
    orbPrimaryClass: 'bg-indigo-500/30',
    orbSecondaryClass: 'bg-[#38BDF8]/20',
    borderClass: 'border-indigo-400/25',
    pillClass: 'bg-indigo-500/15 text-indigo-300 border-indigo-400/30',
    label: 'Social Boost',
    accentHex: '#818CF8',
  },
  GROWTH: {
    gradientClass: 'from-[#061C1B] via-[#0A2925] to-[#060B12]',
    orbPrimaryClass: 'bg-[#20E3B2]/28',
    orbSecondaryClass: 'bg-[#2D8CFF]/20',
    borderClass: 'border-[#20E3B2]/25',
    pillClass: 'bg-[#20E3B2]/15 text-[#5EEAD4] border-[#20E3B2]/30',
    label: 'Growth',
    accentHex: '#20E3B2',
  },
  CREATIVE: {
    gradientClass: 'from-[#1B0F30] via-[#1F143F] to-[#080B16]',
    orbPrimaryClass: 'bg-fuchsia-500/26',
    orbSecondaryClass: 'bg-[#38BDF8]/20',
    borderClass: 'border-fuchsia-400/25',
    pillClass: 'bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-400/30',
    label: 'Creative',
    accentHex: '#E879F9',
  },
  TESTING: {
    gradientClass: 'from-[#1B140C] via-[#191829] to-[#080B14]',
    orbPrimaryClass: 'bg-amber-400/24',
    orbSecondaryClass: 'bg-[#38BDF8]/20',
    borderClass: 'border-amber-400/25',
    pillClass: 'bg-amber-500/15 text-amber-300 border-amber-400/30',
    label: 'Testnet',
    accentHex: '#FBBF24',
  },
};

export function getBannerTheme(category?: string): BannerTheme {
  const primary = parseCategories(category)[0] || 'COMMUNITY';
  return BANNER_THEMES[primary] || BANNER_THEMES.COMMUNITY;
}

function CategoryGlyph({ category, className }: { category?: string; className?: string }) {
  const primary = parseCategories(category)[0] || 'COMMUNITY';
  switch (primary) {
    case 'SOCIAL':
      return <Share2 className={className} />;
    case 'GROWTH':
      return <TrendingUp className={className} />;
    case 'CREATIVE':
      return <Palette className={className} />;
    case 'TESTING':
      return <Terminal className={className} />;
    default:
      return <Send className={className} />;
  }
}

interface CampaignBannerProps {
  bannerUrl?: string | null;
  category?: string;
  sponsorName?: string;
  title?: string;
  subtitle?: string;
  heightClass?: string;
  roundedClass?: string;
  topRight?: React.ReactNode;
  bottomLeft?: React.ReactNode;
  bottomRight?: React.ReactNode;
  showSponsorBadge?: boolean;
  className?: string;
}

export const CampaignBanner: React.FC<CampaignBannerProps> = ({
  bannerUrl,
  category = 'COMMUNITY',
  sponsorName,
  title,
  subtitle,
  heightClass = 'h-28 sm:h-32',
  roundedClass = 'rounded-xl',
  topRight,
  bottomLeft,
  bottomRight,
  showSponsorBadge = true,
  className = '',
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [bannerUrl]);

  const categoriesList = parseCategories(category);
  const theme = getBannerTheme(categoriesList[0]);
  const showCustomImage = Boolean(bannerUrl && !imgFailed);
  const sponsorInitials = (sponsorName || 'NQ')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');

  return (
    <div
      className={`relative overflow-hidden ${heightClass} ${roundedClass} bg-gradient-to-br ${theme.gradientClass} border border-white/[0.08] select-none ${className}`}
    >
      {showCustomImage ? (
        <>
          <img
            src={bannerUrl!}
            alt={title ? `${title} campaign banner` : `${sponsorName || 'Sponsor'} campaign banner`}
            onError={() => setImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#06080E]/92 via-[#06080E]/35 to-[#06080E]/45" />
        </>
      ) : (
        <>
          {/* Web3 Geometric Grid + Dual Radial Glows */}
          <div
            className="absolute inset-0 opacity-45"
            style={{
              backgroundImage: 'radial-gradient(rgba(255,255,255,0.14) 1px, transparent 1px)',
              backgroundSize: '16px 16px',
            }}
          />
          <div
            className={`pointer-events-none absolute -top-10 -right-8 w-40 h-40 rounded-full blur-2xl ${theme.orbPrimaryClass}`}
          />
          <div
            className={`pointer-events-none absolute -bottom-12 -left-8 w-36 h-36 rounded-full blur-2xl ${theme.orbSecondaryClass}`}
          />
          <div className="pointer-events-none absolute right-4 bottom-2 opacity-[0.11] text-white">
            <CategoryGlyph category={category} className="w-20 h-20 -rotate-12" />
          </div>
          <div className="absolute inset-0 bg-gradient-to-t from-[#06080E]/75 via-transparent to-[#06080E]/20" />
        </>
      )}

      {/* Overlay Badges */}
      <div className="relative z-10 h-full flex flex-col justify-between p-3 sm:p-3.5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            {showSponsorBadge && sponsorName && (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-[#06080E]/75 backdrop-blur-md border border-white/[0.14] text-[11px] font-medium text-white truncate max-w-[160px]">
                <span
                  className="w-4 h-4 rounded-md flex items-center justify-center text-[9px] font-display font-bold shrink-0"
                  style={{
                    backgroundColor: `${theme.accentHex}26`,
                    color: theme.accentHex,
                  }}
                >
                  {sponsorInitials || 'NQ'}
                </span>
                <span className="truncate">{sponsorName}</span>
              </span>
            )}
            {categoriesList.slice(0, 2).map((catKey) => {
              const catTheme = getBannerTheme(catKey);
              return (
                <span
                  key={catKey}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg backdrop-blur-md border text-[10px] font-semibold tracking-wide uppercase ${catTheme.pillClass}`}
                >
                  <Sparkles className="w-2.5 h-2.5 shrink-0" />
                  <span>{catTheme.label}</span>
                </span>
              );
            })}
            {categoriesList.length > 2 && (
              <span
                title={categoriesList.map((c) => getBannerTheme(c).label).join(', ')}
                className="inline-flex items-center px-1.5 py-0.5 rounded-lg bg-[#06080E]/75 backdrop-blur-md border border-white/[0.14] text-[10px] font-mono text-slate-200"
              >
                +{categoriesList.length - 2}
              </span>
            )}
          </div>

          {topRight && <div className="shrink-0">{topRight}</div>}
        </div>

        {(subtitle || bottomLeft || bottomRight) && (
          <div className="flex items-end justify-between gap-2">
            <div className="min-w-0">
              {bottomLeft}
              {subtitle && !bottomLeft && (
                <p className="text-[11px] text-slate-200/90 font-medium truncate">{subtitle}</p>
              )}
            </div>
            {bottomRight && <div className="shrink-0">{bottomRight}</div>}
          </div>
        )}
      </div>
    </div>
  );
};

