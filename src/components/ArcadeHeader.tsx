import React, { useMemo } from 'react';
import { computeCareerRank } from '../game/carDossier';
import { ALL_CARS } from '../game/stages';
import { loadCareerStats } from '../game/stats';
import { loadUnlockState } from '../game/unlocks';

interface ArcadeHeaderProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  backLabel?: string;
  rightSlot?: React.ReactNode;
  compact?: boolean;
}

export const TricolorIdentityStripe: React.FC<{ className?: string }> = ({
  className = 'h-1 w-full',
}) => (
  <div
    data-testid="tricolor-identity-stripe"
    aria-hidden="true"
    className={`flex shrink-0 ${className}`}
  >
    <span className="flex-1 bg-[#8A1538]" />
    <span className="flex-1 bg-[#F5F7FA]" />
    <span className="flex-1 bg-[#008B5E]" />
  </div>
);

export const PixelHelmetIcon: React.FC<{ className?: string }> = ({
  className = 'h-7 w-7 shrink-0',
}) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    {/* Outer 16-bit dark outline */}
    <rect x="4" y="3" width="16" height="18" fill="#05080d" />
    <rect x="3" y="5" width="18" height="14" fill="#05080d" />
    {/* Metallic graphite/white helmet dome */}
    <rect x="5" y="4" width="14" height="15" fill="#1e293b" />
    <rect x="6" y="4" width="12" height="7" fill="#cbd5e1" />
    <rect x="7" y="5" width="10" height="3" fill="#f5f7fa" />
    {/* Tricolor motorsport racing stripe */}
    <rect x="10" y="4" width="1" height="15" fill="#8A1538" />
    <rect x="11" y="4" width="2" height="15" fill="#F5F7FA" />
    <rect x="13" y="4" width="1" height="15" fill="#008B5E" />
    {/* Tinted cockpit visor */}
    <rect x="5" y="10" width="14" height="5" fill="#05080d" />
    <rect x="6" y="11" width="12" height="3" fill="#0f2922" />
    <rect x="7" y="11" width="5" height="1" fill="#34d399" />
    <rect x="15" y="12" width="2" height="1" fill="#f5f7fa" />
    {/* Chin guard & vents */}
    <rect x="6" y="16" width="12" height="3" fill="#334155" />
    <rect x="9" y="17" width="6" height="1" fill="#94a3b8" />
  </svg>
);

export const PilotBadgeCard: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { rank, totalCars } = useMemo(() => {
    const stats = loadCareerStats();
    const unlocks = loadUnlockState();
    const rp = computeCareerRank(stats, unlocks);
    return {
      rank: rp.rank,
      totalCars: 6 + unlocks.unlockedCars.length,
    };
  }, []);

  if (compact) {
    return (
      <div
        data-testid="pilot-badge-compact"
        className="flex items-center gap-1.5 rounded-lg border border-slate-700/75 bg-[#11171F] px-2.5 py-1 shadow-[0_2px_8px_rgba(0,0,0,0.4)]"
      >
        <PixelHelmetIcon className="h-5 w-5 shrink-0" />
        <div className="flex flex-col leading-tight min-w-0">
          <span className="font-arcade text-[10px] font-bold uppercase tracking-wider text-slate-300 truncate">
            {rank}
          </span>
          <span className="font-arcade text-[10.5px] font-bold text-[#F5F7FA] tabular-nums whitespace-nowrap">
            {totalCars}/{ALL_CARS.length} CARROS
          </span>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="pilot-badge-card"
      className="overflow-hidden rounded-lg border border-slate-700/80 bg-[#0B0F14] shadow-[0_6px_18px_rgba(0,0,0,0.55)]"
    >
      <TricolorIdentityStripe className="h-1 w-full" />
      <div className="px-2.5 py-2">
        <div className="border-b border-slate-800/90 pb-1 text-center font-motorsport-title text-[10px] tracking-wider text-slate-300">
          CRACHÁ DO PILOTO
        </div>
        <div className="mt-1.5 flex items-center gap-2.5">
          <div className="rounded border border-slate-700/80 bg-[#11171F] p-1">
            <PixelHelmetIcon className="h-9 w-9" />
          </div>
          <div className="min-w-0 flex-1 leading-tight">
            <div className="font-arcade text-[9px] font-bold uppercase tracking-wider text-slate-400">
              PATENTE
            </div>
            <div className="mt-0.5 font-motorsport-title text-xs text-[#F5F7FA] truncate">
              {rank}
            </div>
            <div className="mt-1 flex items-center justify-between border-t border-slate-800 pt-1">
              <span className="font-arcade text-[9px] font-bold text-slate-400">GARAGEM</span>
              <span className="font-arcade text-[11px] font-bold text-emerald-300 tabular-nums">
                {totalCars}/{ALL_CARS.length}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export const ArcadeHeader: React.FC<ArcadeHeaderProps> = ({
  title,
  subtitle,
  onBack,
  backLabel = 'VOLTAR',
  rightSlot,
  compact = false,
}) => {
  return (
    <div className="shrink-0 bg-[#0B0F14] border-b border-slate-800/90">
      <TricolorIdentityStripe className="h-1 w-full" />
      <header
        className={`relative flex items-center justify-between gap-1.5 ${
          compact ? 'px-3 py-2' : 'px-3.5 py-2.5'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          {onBack && (
            <button
              type="button"
              data-menu-back="true"
              onClick={onBack}
              className="cursor-pointer shrink-0 rounded-lg border border-slate-700/80 bg-[#11171F] px-2 py-1.5 font-arcade text-[11px] font-bold uppercase tracking-wide text-[#F5F7FA] transition-colors hover:border-slate-500 hover:bg-[#161e29] active:scale-[0.98] whitespace-nowrap"
            >
              &lt; {backLabel}
            </button>
          )}

          <div className="min-w-0">
            <h2 className="font-motorsport-title text-sm sm:text-base uppercase tracking-wider text-[#F5F7FA] truncate">
              {title}
            </h2>
            {subtitle && (
              <p className="mt-0.5 font-arcade text-[10px] font-semibold uppercase tracking-wider text-slate-400 truncate">
                {subtitle}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {rightSlot}
          <PilotBadgeCard compact />
        </div>
      </header>
    </div>
  );
};
