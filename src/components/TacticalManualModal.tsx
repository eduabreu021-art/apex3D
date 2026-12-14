import React, { useEffect, useState } from 'react';
import {
  Award,
  Car,
  Crosshair,
  Flame,
  Fuel,
  Gauge,
  HelpCircle,
  Lightbulb,
  Navigation,
  Radio,
  ShieldAlert,
  Sparkles,
  Target,
  Trophy,
  Wind,
  X,
  Zap,
} from 'lucide-react';
import {
  ManualIconKey,
  ManualTabId,
  TACTICAL_MANUAL_TABS,
} from '../game/tacticalGuide';
import { TricolorIdentityStripe } from './ArcadeHeader';

interface TacticalManualContentProps {
  tutorialEnabled: boolean;
  onToggleTutorial: () => void;
  onUiToggleSound?: () => void;
  initialTab?: ManualTabId;
}

interface TacticalManualModalProps {
  open: boolean;
  tutorialEnabled: boolean;
  onToggleTutorial: () => void;
  onClose: () => void;
  onUiToggleSound?: () => void;
  initialTab?: ManualTabId;
}

const renderManualIcon = (key: ManualIconKey) => {
  const cls = 'h-3.5 w-3.5 shrink-0';
  switch (key) {
    case 'gears':
      return <Gauge className={`${cls} text-slate-200`} />;
    case 'drift':
      return <Navigation className={`${cls} text-slate-200`} />;
    case 'nearmiss':
      return <Zap className={`${cls} text-emerald-300`} />;
    case 'slipstream':
      return <Wind className={`${cls} text-emerald-300`} />;
    case 'jump':
      return <Sparkles className={`${cls} text-emerald-300`} />;
    case 'target':
      return <Target className={`${cls} text-emerald-300`} />;
    case 'goals':
      return <Crosshair className={`${cls} text-slate-200`} />;
    case 'trophy':
      return <Trophy className={`${cls} text-emerald-300`} />;
    case 'record':
      return <Award className={`${cls} text-rose-200`} />;
    case 'wanted':
      return <ShieldAlert className={`${cls} text-rose-200`} />;
    case 'jammer':
      return <Radio className={`${cls} text-emerald-300`} />;
    case 'evade':
      return <Wind className={`${cls} text-slate-200`} />;
    case 'tanker':
      return <Flame className={`${cls} text-rose-200`} />;
    case 'pitstop':
      return <Fuel className={`${cls} text-emerald-300`} />;
    case 'special':
      return <ShieldAlert className={`${cls} text-rose-200`} />;
    case 'legendary':
      return <Sparkles className={`${cls} text-emerald-300`} />;
    case 'garage':
      return <Car className={`${cls} text-slate-200`} />;
  }
};

export const TacticalManualContent: React.FC<TacticalManualContentProps> = ({
  tutorialEnabled,
  onToggleTutorial,
  onUiToggleSound,
  initialTab = 'driving',
}) => {
  const [activeTab, setActiveTab] = useState<ManualTabId>(initialTab);
  const currentSpec =
    TACTICAL_MANUAL_TABS.find((t) => t.id === activeTab) ?? TACTICAL_MANUAL_TABS[0];

  const ledClass = (on: boolean) =>
    on
      ? 'h-2 w-2 shrink-0 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.75)]'
      : 'h-2 w-2 shrink-0 rounded-full bg-slate-600';

  return (
    <div className="flex flex-1 min-h-0 flex-col gap-2.5">
      {/* Top Synced Live Tutorial Switch */}
      <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-700/80 bg-[#11171F] px-3 py-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Lightbulb
            className={`h-4 w-4 shrink-0 ${
              tutorialEnabled ? 'text-emerald-300' : 'text-slate-500'
            }`}
            aria-hidden="true"
          />
          <div className="min-w-0 leading-tight">
            <div className="font-motorsport-title text-[11px] uppercase tracking-wider text-[#F5F7FA] truncate">
              TUTORIAL / DICAS NA CORRIDA
            </div>
            <div className="font-arcade text-[10px] font-medium text-slate-400 truncate">
              {tutorialEnabled
                ? 'Dica inicial e avisos táticos ativos'
                : 'Apenas telemetria limpa (Finas, Pouso, Estilingue)'}
            </div>
          </div>
        </div>

        <button
          type="button"
          data-testid="manual-tutorial-toggle"
          onClick={onToggleTutorial}
          aria-pressed={tutorialEnabled}
          className="cursor-pointer shrink-0 flex items-center gap-2 rounded-md border border-slate-700/85 bg-[#0B0F14] px-2.5 py-1.5 font-arcade text-[11px] font-bold uppercase tracking-wider text-[#F5F7FA] transition-colors hover:border-slate-500 hover:bg-[#161e29] active:scale-[0.98]"
        >
          <span className={ledClass(tutorialEnabled)} aria-hidden="true" />
          <span className={tutorialEnabled ? 'text-emerald-300' : 'text-slate-400'}>
            {tutorialEnabled ? 'ON' : 'OFF'}
          </span>
        </button>
      </div>

      {/* 4 Compact Category Tabs */}
      <div
        role="tablist"
        aria-label="Seções do Manual Tático"
        className="grid grid-cols-4 gap-1 rounded-lg border border-slate-800/90 bg-[#080c11] p-1 shrink-0"
      >
        {TACTICAL_MANUAL_TABS.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`manual-tab-${tab.id}`}
              onClick={() => {
                onUiToggleSound?.();
                setActiveTab(tab.id);
              }}
              className={`cursor-pointer rounded py-1.5 px-1 font-motorsport-title text-[10px] sm:text-[11px] uppercase tracking-wider transition-colors truncate ${
                active
                  ? 'border border-[#008B5E]/75 bg-[#111c1a] text-[#F5F7FA]'
                  : 'border border-transparent bg-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.shortLabel}
            </button>
          );
        })}
      </div>

      {/* Section Header */}
      <div className="flex flex-col gap-0.5 px-0.5 shrink-0">
        <span className="font-motorsport-title text-xs uppercase tracking-wider text-[#F5F7FA] leading-none">
          {currentSpec.label}
        </span>
        <span className="font-arcade text-[10px] font-medium text-slate-400 leading-tight">
          {currentSpec.subtitle}
        </span>
      </div>

      {/* Concise Cards List (scrollable in 9:16) */}
      <div
        data-testid={`manual-panel-${currentSpec.id}`}
        className="flex-1 min-h-0 overflow-y-auto pr-0.5 flex flex-col gap-1.5"
      >
        {currentSpec.items.map((item) => {
          const badgeCls =
            item.tone === 'emerald'
              ? 'border-[#008B5E]/65 bg-[#008B5E]/15 text-emerald-300'
              : item.tone === 'grena'
              ? 'border-[#8A1538]/75 bg-[#8A1538]/20 text-rose-200'
              : 'border-slate-700/80 bg-[#0B0F14] text-[#F5F7FA]';

          return (
            <div
              key={item.id}
              className="rounded-lg border border-slate-800/90 bg-[#11171F] px-3 py-2 flex flex-col gap-1"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  {renderManualIcon(item.icon)}
                  <span className="font-motorsport-title text-xs uppercase tracking-wide text-[#F5F7FA] truncate">
                    {item.title}
                  </span>
                </div>
                <span
                  className={`shrink-0 rounded border px-1.5 py-0.5 font-arcade text-[9.5px] font-bold uppercase tracking-wider leading-none ${badgeCls}`}
                >
                  {item.badge}
                </span>
              </div>
              <p className="font-arcade text-[11px] font-medium leading-snug text-slate-300">
                {item.description}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const TacticalManualModal: React.FC<TacticalManualModalProps> = ({
  open,
  tutorialEnabled,
  onToggleTutorial,
  onClose,
  onUiToggleSound,
  initialTab = 'driving',
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onUiToggleSound?.();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose, onUiToggleSound]);

  if (!open) return null;

  return (
    <div
      data-testid="tactical-manual-modal"
      onClick={(e) => {
        e.stopPropagation();
        onUiToggleSound?.();
        onClose();
      }}
      className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-[#06090e]/85 backdrop-blur-[4px] p-3"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="tactical-manual-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[410px] max-h-[88dvh] flex flex-col overflow-hidden rounded-lg border border-slate-700/80 bg-[#0B0F14] text-left shadow-[0_24px_60px_rgba(0,0,0,0.9)]"
      >
        <TricolorIdentityStripe className="h-1.5 w-full" />

        <div className="flex items-center justify-between border-b border-slate-800/90 px-4 py-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded border border-[#008B5E]/60 bg-[#008B5E]/15 text-emerald-300">
              <HelpCircle className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="tactical-manual-title"
                className="font-motorsport-title text-base uppercase tracking-wider text-[#F5F7FA] leading-none truncate"
              >
                MANUAL TÁTICO
              </h2>
              <p className="mt-0.5 font-arcade text-[10px] font-semibold uppercase tracking-wider text-slate-400 truncate">
                GUIA RÁPIDO DO COCKPIT
              </p>
            </div>
          </div>

          <button
            type="button"
            data-testid="manual-close-btn"
            onClick={() => {
              onUiToggleSound?.();
              onClose();
            }}
            aria-label="Fechar Manual Tático"
            className="cursor-pointer flex h-7 w-7 shrink-0 items-center justify-center rounded border border-slate-700/80 bg-[#11171F] font-arcade text-xs font-bold text-slate-300 transition-colors hover:border-slate-500 hover:bg-[#161e29] hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-1 min-h-0 flex-col p-3.5 gap-3">
          <TacticalManualContent
            tutorialEnabled={tutorialEnabled}
            onToggleTutorial={onToggleTutorial}
            onUiToggleSound={onUiToggleSound}
            initialTab={initialTab}
          />

          <button
            type="button"
            onClick={() => {
              onUiToggleSound?.();
              onClose();
            }}
            className="w-full shrink-0 cursor-pointer rounded border border-emerald-400/35 bg-[#008B5E] py-2.5 font-motorsport-title text-sm uppercase tracking-[0.14em] text-white shadow-[0_4px_14px_rgba(0,139,94,0.35)] transition-colors hover:bg-[#00a36f] active:scale-[0.99]"
          >
            ENTENDIDO
          </button>
        </div>
      </div>
    </div>
  );
};
