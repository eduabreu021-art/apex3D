import React, { useMemo, useState } from 'react';
import {
  Flag,
  ShieldAlert,
  Zap,
  Timer,
  Sliders,
  Gamepad2,
  Sun,
  Sparkles,
  Smartphone,
  Volume2,
  Music,
  Monitor,
  FlipHorizontal2,
  Gauge,
  Lightbulb,
} from 'lucide-react';
import { computeCareerRank } from '../game/carDossier';
import { DIFFICULTY_OPTIONS, GAME_MODE_OPTIONS } from '../game/menuState';
import { ALL_CARS } from '../game/stages';
import { loadCareerStats } from '../game/stats';
import { SteerSensitivity, getSteerSensitivityLabel } from '../game/touchControls';
import { GameMode, GameSettings, StandardDifficulty } from '../game/types';
import { loadUnlockState } from '../game/unlocks';
import { PixelHelmetIcon, TricolorIdentityStripe } from './ArcadeHeader';

export const BRIGHTNESS_STEPS = [85, 100, 115, 130] as const;

interface ModeSetupOverlayProps {
  settings: GameSettings;
  bgmMuted: boolean;
  sfxMuted: boolean;
  crtEnabled: boolean;
  autoGas?: boolean;
  brightnessPct?: number;
  vividColors?: boolean;
  vibrationEnabled?: boolean;
  steerSensitivity?: SteerSensitivity;
  tutorialEnabled?: boolean;
  isLandscape?: boolean;
  activeSection?: number; // 0 = mode, 1 = difficulty, 2 = options, 3 = footer
  onChangeSettings: (partial: Partial<GameSettings>) => void;
  onToggleBgm: () => void;
  onToggleSfx: () => void;
  onToggleCrt: () => void;
  onToggleAutoGas?: () => void;
  onChangeBrightness?: (pct: number) => void;
  onToggleVividColors?: () => void;
  onToggleVibration?: () => void;
  onCycleSteerSensitivity?: () => void;
  onToggleTutorial?: () => void;
  onBack: () => void;
  onNextGarage: () => void;
}

export const ModeSetupOverlay: React.FC<ModeSetupOverlayProps> = ({
  settings,
  bgmMuted,
  sfxMuted,
  crtEnabled,
  autoGas = false,
  brightnessPct = 100,
  vividColors = true,
  vibrationEnabled = true,
  steerSensitivity = 'standard',
  tutorialEnabled = true,
  isLandscape = false,
  activeSection,
  onChangeSettings,
  onToggleBgm,
  onToggleSfx,
  onToggleCrt,
  onToggleAutoGas,
  onChangeBrightness,
  onToggleVividColors,
  onToggleVibration,
  onCycleSteerSensitivity,
  onToggleTutorial,
  onBack,
  onNextGarage,
}) => {
  const [activeTab, setActiveTab] = useState<'mode' | 'settings'>('mode');

  const { rank, totalCars } = useMemo(() => {
    const stats = loadCareerStats();
    const unlocks = loadUnlockState();
    const rp = computeCareerRank(stats, unlocks);
    return {
      rank: rp.rank,
      totalCars: 6 + unlocks.unlockedCars.length,
    };
  }, []);

  const activeModeMeta =
    GAME_MODE_OPTIONS.find((m) => m.id === settings.mode) ?? GAME_MODE_OPTIONS[0];
  const activeDiff: StandardDifficulty =
    settings.difficultySystem === 'standard' ? settings.standardDifficulty : 'medium';
  const activeDiffMeta =
    DIFFICULTY_OPTIONS.find((d) => d.id === activeDiff) ?? DIFFICULTY_OPTIONS[1];

  const triggerHaptic = () => {
    if (vibrationEnabled && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(14);
      } catch {
        // Ignore on unsupported devices
      }
    }
  };

  const handleSelectMode = (mode: GameMode) => {
    triggerHaptic();
    onChangeSettings({ mode });
  };

  const handleSelectDifficulty = (standardDifficulty: StandardDifficulty) => {
    triggerHaptic();
    onChangeSettings({ difficultySystem: 'standard', standardDifficulty });
  };

  const handleToggleTransmission = () => {
    triggerHaptic();
    onChangeSettings({
      transmission: settings.transmission === 'MANUAL' ? 'AUTO' : 'MANUAL',
    });
  };

  const handleToggleMirror = () => {
    triggerHaptic();
    onChangeSettings({ mirrorMode: !settings.mirrorMode });
  };

  // Same uniform Cockpit LED indicator as Pause Menu
  const ledClass = (active: boolean) =>
    active
      ? 'h-2 w-2 shrink-0 rounded-full bg-[#008B5E] shadow-[0_0_6px_rgba(0,139,94,0.9)]'
      : 'h-2 w-2 shrink-0 rounded-full bg-slate-600/75';

  const renderModeIcon = (modeId: GameMode, active: boolean) => {
    const cls = `h-4 w-4 shrink-0 ${active ? 'text-emerald-300' : 'text-slate-400'}`;
    if (modeId === 'takedown') return <ShieldAlert className={cls} />;
    if (modeId === 'endless') return <Zap className={cls} />;
    if (modeId === 'time_attack') return <Timer className={cls} />;
    return <Flag className={cls} />;
  };

  const topHeaderAndTabs = (
    <div className="relative z-10 shrink-0 border-b border-slate-800/90 bg-[#0B0F14]">
      <TricolorIdentityStripe className="h-1 w-full" />

      <header className="flex items-center justify-between gap-1.5 px-3 pt-2.5 pb-2">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            data-menu-back="true"
            onClick={() => {
              triggerHaptic();
              onBack();
            }}
            className="cursor-pointer shrink-0 rounded-lg border border-slate-700/80 bg-[#11171F] px-2 py-1.5 font-arcade text-[11px] font-bold uppercase tracking-wide text-[#F5F7FA] transition-colors hover:border-slate-500 hover:bg-[#161e29] active:scale-[0.98] whitespace-nowrap"
          >
            &lt; VOLTAR
          </button>

          <h2 className="font-motorsport-title text-sm sm:text-base uppercase tracking-wider text-[#F5F7FA] whitespace-nowrap">
            MODO &amp; OPÇÕES
          </h2>
        </div>

        <div
          data-testid="pilot-badge-compact"
          className="flex items-center gap-1.5 rounded-lg border border-slate-700/75 bg-[#11171F] px-2 py-1 shrink-0"
        >
          <PixelHelmetIcon className="h-4 w-4 shrink-0" />
          <span className="font-arcade text-[10px] font-bold uppercase tracking-wide text-slate-300">
            {rank}
          </span>
          <span className="h-3 w-[1px] bg-slate-700" aria-hidden="true" />
          <span className="font-arcade text-[11px] font-bold text-[#F5F7FA] tabular-nums">
            {totalCars}/{ALL_CARS.length}
          </span>
        </div>
      </header>

      {/* Clean 2-Tab Cockpit Selector */}
      <div className="grid grid-cols-2 gap-2 px-3.5 pb-2.5">
        <button
          type="button"
          data-testid="tab-race-mode"
          onClick={() => {
            triggerHaptic();
            setActiveTab('mode');
          }}
          aria-selected={activeTab === 'mode'}
          className={`cursor-pointer relative overflow-hidden rounded-lg border px-3 py-2 font-motorsport-title text-xs uppercase tracking-wider transition-colors ${
            activeTab === 'mode'
              ? 'border-[#008B5E]/80 bg-[#11171F] text-[#F5F7FA]'
              : 'border-slate-800 bg-[#0d1219] text-slate-400 hover:border-slate-700 hover:text-slate-200'
          }`}
        >
          <span className="flex items-center justify-center gap-1.5 whitespace-nowrap">
            <Gamepad2 className={`h-3.5 w-3.5 ${activeTab === 'mode' ? 'text-emerald-300' : 'text-slate-500'}`} />
            <span>MODO DE CORRIDA</span>
          </span>
          {activeTab === 'mode' && (
            <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#008B5E]" />
          )}
        </button>

        <button
          type="button"
          data-testid="tab-settings"
          onClick={() => {
            triggerHaptic();
            setActiveTab('settings');
          }}
          aria-selected={activeTab === 'settings'}
          className={`cursor-pointer relative overflow-hidden rounded-lg border px-3 py-2 font-motorsport-title text-xs uppercase tracking-wider transition-colors ${
            activeTab === 'settings'
              ? 'border-[#008B5E]/80 bg-[#11171F] text-[#F5F7FA]'
              : 'border-slate-800 bg-[#0d1219] text-slate-400 hover:border-slate-700 hover:text-slate-200'
          }`}
        >
          <span className="flex items-center justify-center gap-1.5 whitespace-nowrap">
            <Sliders className={`h-3.5 w-3.5 ${activeTab === 'settings' ? 'text-emerald-300' : 'text-slate-500'}`} />
            <span>CONFIGURAÇÕES</span>
          </span>
          {activeTab === 'settings' && (
            <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#008B5E]" />
          )}
        </button>
      </div>
    </div>
  );

  // TAB 1: MODO DE CORRIDA + DIFICULDADE (Zero duplicate labels, uniform Cockpit Tricolor)
  const modeAndDifficultyTabContent = (
    <div className="flex flex-1 flex-col justify-between gap-3">
      <section aria-label="Escolha do Modo" className="flex flex-1 flex-col justify-between gap-2.5">
        <div className="flex items-center justify-between px-0.5">
          <span
            className={`font-motorsport-title text-xs uppercase tracking-widest ${
              activeSection === 0 ? 'text-emerald-300' : 'text-slate-300'
            }`}
          >
            SELECIONE O EVENTO
          </span>
          <span className="font-arcade text-[11px] font-bold uppercase tracking-wider text-slate-400">
            {activeModeMeta.badge}
          </span>
        </div>

        <div className="grid flex-1 grid-cols-2 gap-2">
          {GAME_MODE_OPTIONS.map((opt) => {
            const active = settings.mode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                data-mode-btn={opt.id}
                onClick={() => handleSelectMode(opt.id)}
                aria-pressed={active}
                className={`group relative overflow-hidden cursor-pointer flex flex-col justify-between rounded-lg border p-3 text-left transition-colors active:scale-[0.98] ${
                  active
                    ? 'border-[#008B5E] bg-[#101c1a] text-[#F5F7FA]'
                    : 'border-slate-800 bg-[#11171F] text-slate-200 hover:border-slate-600 hover:bg-[#161e29]'
                }`}
              >
                {active && (
                  <TricolorIdentityStripe className="absolute inset-x-0 top-0 h-[3px]" />
                )}

                <div className="flex items-start justify-between gap-2 pt-0.5">
                  <div className="font-motorsport-title text-sm sm:text-[15px] uppercase tracking-wide leading-tight text-[#F5F7FA]">
                    {opt.label}
                  </div>
                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded border ${
                      active
                        ? 'border-[#008B5E]/60 bg-[#008B5E]/15'
                        : 'border-slate-800 bg-[#0B0F14]'
                    }`}
                  >
                    {renderModeIcon(opt.id, active)}
                  </span>
                </div>

                <div className="mt-2.5 flex items-center justify-between gap-1.5">
                  <span
                    className={`font-arcade text-[10.5px] font-bold uppercase tracking-wider truncate ${
                      active ? 'text-emerald-300' : 'text-slate-400'
                    }`}
                  >
                    {opt.badge}
                  </span>
                  <span className={ledClass(active)} aria-hidden="true" />
                </div>
              </button>
            );
          })}
        </div>

        {/* Clean Briefing Strip (No thick neon left bar, zero duplicated badge) */}
        <div className="rounded-lg border border-slate-800/90 bg-[#11171F] px-3.5 py-2.5">
          <p className="font-arcade text-xs font-medium text-slate-200 leading-snug">
            {activeModeMeta.description}
          </p>
        </div>
      </section>

      {/* Segmented Difficulty Control */}
      <section
        aria-label="Dificuldade"
        className="flex flex-col gap-2 rounded-lg border border-slate-800/90 bg-[#11171F] p-3"
      >
        <div className="flex items-center justify-between px-0.5">
          <span
            className={`font-motorsport-title text-xs uppercase tracking-widest ${
              activeSection === 1 ? 'text-emerald-300' : 'text-slate-300'
            }`}
          >
            DIFICULDADE
          </span>
          <span className="font-arcade text-[11px] font-semibold text-slate-400">
            NÍVEL DA IA
          </span>
        </div>

        <div className="grid grid-cols-3 gap-1.5 rounded-lg border border-slate-800 bg-[#0B0F14] p-1">
          {DIFFICULTY_OPTIONS.map((lvl) => {
            const active = activeDiff === lvl.id;
            const activeStyle =
              lvl.id === 'hard'
                ? 'border-[#8A1538] bg-[#8A1538]/25 text-[#F5F7FA]'
                : 'border-[#008B5E]/80 bg-[#101c1a] text-[#F5F7FA]';

            const shortLabel = lvl.label.replace(/\s*\([^)]*\)/, '');
            return (
              <button
                key={lvl.id}
                type="button"
                onClick={() => handleSelectDifficulty(lvl.id)}
                aria-pressed={active}
                className={`cursor-pointer flex items-center justify-center gap-1.5 rounded border px-2 py-2 font-arcade text-xs font-bold uppercase tracking-wider whitespace-nowrap transition-colors active:scale-[0.98] ${
                  active
                    ? activeStyle
                    : 'border-transparent bg-transparent text-slate-400 hover:bg-[#11171F] hover:text-slate-200'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={
                    active
                      ? lvl.id === 'hard'
                        ? 'h-2 w-2 rounded-full bg-[#e11d48] shadow-[0_0_6px_rgba(225,29,72,0.85)]'
                        : ledClass(true)
                      : ledClass(false)
                  }
                />
                <span>{shortLabel}</span>
              </button>
            );
          })}
        </div>

        <p className="px-0.5 font-arcade text-xs font-medium text-slate-300 leading-snug">
          {activeDiffMeta.description}
        </p>
      </section>
    </div>
  );

  // TAB 2: CONFIGURAÇÕES — Exact Cockpit Panel Switches matching Pause Menu
  const switchBtnBase =
    'cursor-pointer flex items-center justify-between gap-2 rounded-lg border border-slate-700/75 bg-[#11171F] px-3 py-2.5 text-left transition-colors hover:bg-[#161e29] active:scale-[0.99]';

  const settingsTabContent = (
    <section aria-label="Opções do Cockpit" className="flex flex-1 flex-col justify-start gap-3">
      {/* Group 1: Pilotagem & Controles */}
      <div className="flex flex-col gap-1.5">
        <span className="px-0.5 font-motorsport-title text-[11px] uppercase tracking-widest text-slate-400">
          PILOTAGEM &amp; CONTROLES
        </span>

        <div className="grid grid-cols-1 gap-1.5">
          <button
            type="button"
            data-testid="opt-transmission"
            onClick={handleToggleTransmission}
            aria-pressed={settings.transmission === 'AUTO'}
            className={switchBtnBase}
          >
            <span className="flex items-center gap-2 font-arcade text-xs font-bold uppercase tracking-wide text-slate-200">
              <Gauge className="h-3.5 w-3.5 text-slate-400 shrink-0" />
              <span>CÂMBIO</span>
            </span>
            <span className="flex items-center gap-2 font-arcade text-xs font-bold tracking-wider text-[#F5F7FA]">
              <span>{settings.transmission}</span>
              <span className={ledClass(settings.transmission === 'MANUAL')} aria-hidden="true" />
            </span>
          </button>

          <button
            type="button"
            data-testid="opt-autogas"
            onClick={() => {
              triggerHaptic();
              onToggleAutoGas?.();
            }}
            aria-pressed={autoGas}
            className={switchBtnBase}
          >
            <span className="flex items-center gap-2 font-arcade text-xs font-bold uppercase tracking-wide text-slate-200">
              <Zap className="h-3.5 w-3.5 text-slate-400 shrink-0" />
              <span>AUTO-GÁS</span>
            </span>
            <span className="flex items-center gap-2 font-arcade text-xs font-bold tracking-wider text-[#F5F7FA]">
              <span className={autoGas ? 'text-[#F5F7FA]' : 'text-slate-400'}>
                {autoGas ? 'ON' : 'OFF'}
              </span>
              <span className={ledClass(autoGas)} aria-hidden="true" />
            </span>
          </button>

          {onCycleSteerSensitivity && (
            <button
              type="button"
              data-testid="opt-steer-sensitivity"
              onClick={() => {
                triggerHaptic();
                onCycleSteerSensitivity();
              }}
              className={switchBtnBase}
            >
              <span className="flex items-center gap-2 font-arcade text-xs font-bold uppercase tracking-wide text-slate-200">
                <Sliders className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                <span>SENSIBILIDADE</span>
              </span>
              <span className="flex items-center gap-2 font-arcade text-xs font-bold tracking-wider text-[#F5F7FA]">
                <span>{getSteerSensitivityLabel(steerSensitivity)}</span>
                <span className={ledClass(true)} aria-hidden="true" />
              </span>
            </button>
          )}

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              data-testid="opt-vibration"
              onClick={() => {
                onToggleVibration?.();
                if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
                  try {
                    navigator.vibrate(20);
                  } catch {
                    // Ignore
                  }
                }
              }}
              aria-pressed={vibrationEnabled}
              className={switchBtnBase}
            >
              <span className="flex items-center gap-1.5 min-w-0 font-arcade text-xs font-bold uppercase tracking-wide text-slate-200">
                <Smartphone className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                <span className="truncate">VIBRAÇÃO</span>
              </span>
              <span className="flex items-center gap-1.5 shrink-0 font-arcade text-[11px] font-bold">
                <span className={vibrationEnabled ? 'text-[#F5F7FA]' : 'text-slate-400'}>
                  {vibrationEnabled ? 'ON' : 'OFF'}
                </span>
                <span className={ledClass(vibrationEnabled)} aria-hidden="true" />
              </span>
            </button>

            <button
              type="button"
              data-testid="opt-mirror"
              onClick={handleToggleMirror}
              aria-pressed={settings.mirrorMode}
              className={switchBtnBase}
            >
              <span className="flex items-center gap-1.5 min-w-0 font-arcade text-xs font-bold uppercase tracking-wide text-slate-200">
                <FlipHorizontal2 className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                <span className="truncate">ESPELHADA</span>
              </span>
              <span className="flex items-center gap-1.5 shrink-0 font-arcade text-[11px] font-bold">
                <span className={settings.mirrorMode ? 'text-[#F5F7FA]' : 'text-slate-400'}>
                  {settings.mirrorMode ? 'ON' : 'OFF'}
                </span>
                <span className={ledClass(settings.mirrorMode)} aria-hidden="true" />
              </span>
            </button>
          </div>

          <button
            type="button"
            data-testid="opt-tutorial"
            onClick={() => {
              triggerHaptic();
              onToggleTutorial?.();
            }}
            aria-pressed={tutorialEnabled}
            className={switchBtnBase}
          >
            <span className="flex items-center gap-2 font-arcade text-xs font-bold uppercase tracking-wide text-slate-200">
              <Lightbulb className="h-3.5 w-3.5 text-emerald-300 shrink-0" />
              <span>TUTORIAL / DICAS NA CORRIDA</span>
            </span>
            <span className="flex items-center gap-2 font-arcade text-xs font-bold tracking-wider">
              <span className={tutorialEnabled ? 'text-emerald-300' : 'text-slate-400'}>
                {tutorialEnabled ? 'ON' : 'OFF'}
              </span>
              <span className={ledClass(tutorialEnabled)} aria-hidden="true" />
            </span>
          </button>
        </div>
      </div>

      {/* Group 2: Vídeo & Imagem */}
      <div className="flex flex-col gap-1.5">
        <span className="px-0.5 font-motorsport-title text-[11px] uppercase tracking-widest text-slate-400">
          VÍDEO &amp; IMAGEM
        </span>

        <div className="flex flex-col gap-1.5">
          <div
            data-testid="opt-brightness"
            className="flex items-center justify-between gap-2 rounded-lg border border-slate-700/75 bg-[#11171F] px-3 py-2"
          >
            <span className="flex items-center gap-2 font-arcade text-xs font-bold uppercase tracking-wide text-slate-200">
              <Sun className="h-3.5 w-3.5 text-slate-400 shrink-0" />
              <span>BRILHO</span>
            </span>
            <div className="flex items-center gap-1">
              {BRIGHTNESS_STEPS.map((pct) => {
                const active = brightnessPct === pct;
                return (
                  <button
                    key={pct}
                    type="button"
                    data-brightness-step={pct}
                    onClick={() => {
                      triggerHaptic();
                      onChangeBrightness?.(pct);
                    }}
                    aria-pressed={active}
                    className={`cursor-pointer rounded border px-2 py-1 font-arcade text-[11px] font-bold tabular-nums transition-colors ${
                      active
                        ? 'border-[#008B5E] bg-[#008B5E] text-white'
                        : 'border-slate-700/80 bg-[#0B0F14] text-slate-300 hover:border-slate-500 hover:text-white'
                    }`}
                  >
                    {pct}%
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              data-testid="opt-vivid"
              onClick={() => {
                triggerHaptic();
                onToggleVividColors?.();
              }}
              aria-pressed={vividColors}
              className={switchBtnBase}
            >
              <span className="flex items-center gap-1.5 min-w-0 font-arcade text-xs font-bold uppercase tracking-wide text-slate-200">
                <Sparkles className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                <span className="truncate">CORES VIVAS</span>
              </span>
              <span className="flex items-center gap-1.5 shrink-0 font-arcade text-[11px] font-bold">
                <span className={vividColors ? 'text-[#F5F7FA]' : 'text-slate-400'}>
                  {vividColors ? 'ON' : 'OFF'}
                </span>
                <span className={ledClass(vividColors)} aria-hidden="true" />
              </span>
            </button>

            <button
              type="button"
              data-testid="opt-crt"
              onClick={() => {
                triggerHaptic();
                onToggleCrt();
              }}
              aria-pressed={crtEnabled}
              className={switchBtnBase}
            >
              <span className="flex items-center gap-1.5 min-w-0 font-arcade text-xs font-bold uppercase tracking-wide text-slate-200">
                <Monitor className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                <span className="truncate">FILTRO CRT</span>
              </span>
              <span className="flex items-center gap-1.5 shrink-0 font-arcade text-[11px] font-bold">
                <span className={crtEnabled ? 'text-[#F5F7FA]' : 'text-slate-400'}>
                  {crtEnabled ? 'ON' : 'OFF'}
                </span>
                <span className={ledClass(crtEnabled)} aria-hidden="true" />
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Group 3: Áudio */}
      <div className="flex flex-col gap-1.5">
        <span className="px-0.5 font-motorsport-title text-[11px] uppercase tracking-widest text-slate-400">
          ÁUDIO
        </span>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            data-testid="opt-bgm"
            onClick={() => {
              triggerHaptic();
              onToggleBgm();
            }}
            aria-pressed={!bgmMuted}
            className={switchBtnBase}
          >
            <span className="flex items-center gap-1.5 font-arcade text-xs font-bold uppercase text-slate-200">
              <Music className="h-3.5 w-3.5 text-slate-400 shrink-0" />
              <span>MÚSICA</span>
            </span>
            <span className="flex items-center gap-1.5 font-arcade text-[11px] font-bold">
              <span className={!bgmMuted ? 'text-[#F5F7FA]' : 'text-slate-400'}>
                {!bgmMuted ? 'ON' : 'OFF'}
              </span>
              <span className={ledClass(!bgmMuted)} aria-hidden="true" />
            </span>
          </button>

          <button
            type="button"
            data-testid="opt-sfx"
            onClick={() => {
              triggerHaptic();
              onToggleSfx();
            }}
            aria-pressed={!sfxMuted}
            className={switchBtnBase}
          >
            <span className="flex items-center gap-1.5 font-arcade text-xs font-bold uppercase text-slate-200">
              <Volume2 className="h-3.5 w-3.5 text-slate-400 shrink-0" />
              <span>EFEITOS</span>
            </span>
            <span className="flex items-center gap-1.5 font-arcade text-[11px] font-bold">
              <span className={!sfxMuted ? 'text-[#F5F7FA]' : 'text-slate-400'}>
                {!sfxMuted ? 'ON' : 'OFF'}
              </span>
              <span className={ledClass(!sfxMuted)} aria-hidden="true" />
            </span>
          </button>
        </div>
      </div>
    </section>
  );

  const integratedFooter = (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800/90 bg-[#11171F] px-3 py-1.5">
        <div className="flex items-center gap-1.5 flex-wrap font-arcade text-[11px] font-semibold text-slate-300">
          <span>CÂMBIO: <strong className="text-[#F5F7FA]">{settings.transmission}</strong></span>
          <span className="text-slate-600">·</span>
          <span>
            AUTO-GÁS:{' '}
            <strong className={autoGas ? 'text-emerald-300' : 'text-slate-400'}>
              {autoGas ? 'ON' : 'OFF'}
            </strong>
          </span>
          {settings.mirrorMode && (
            <>
              <span className="text-slate-600">·</span>
              <strong className="text-rose-200">ESPELHADA</strong>
            </>
          )}
        </div>
        <button
          type="button"
          onClick={() => {
            triggerHaptic();
            setActiveTab(activeTab === 'mode' ? 'settings' : 'mode');
          }}
          className="cursor-pointer shrink-0 font-arcade text-[11px] font-bold uppercase tracking-wider text-emerald-300 hover:text-emerald-200"
        >
          {activeTab === 'mode' ? 'AJUSTAR >' : '< EVENTOS'}
        </button>
      </div>

      <button
        type="button"
        data-menu-next="true"
        onClick={() => {
          triggerHaptic();
          onNextGarage();
        }}
        className="w-full cursor-pointer rounded-lg border border-emerald-400/35 bg-[#008B5E] px-5 py-3 font-motorsport-title text-sm sm:text-base uppercase tracking-[0.14em] text-white shadow-[0_6px_18px_rgba(0,139,94,0.34)] transition-colors duration-150 hover:bg-[#00a36f] active:scale-[0.99] whitespace-nowrap"
      >
        ENTRAR NA GARAGEM ►
      </button>
    </div>
  );

  return (
    <div
      data-testid="mode-setup-overlay"
      className="pointer-events-auto absolute inset-0 z-20 flex flex-col justify-between overflow-hidden bg-[#0B0F14]/95 backdrop-blur-md"
    >
      {topHeaderAndTabs}

      {isLandscape ? (
        <div className="relative z-10 mx-auto flex w-full max-w-[860px] flex-1 min-h-0 flex-col justify-between overflow-y-auto px-5 py-3">
          {activeTab === 'mode' ? modeAndDifficultyTabContent : settingsTabContent}
        </div>
      ) : (
        <div className="relative z-10 flex flex-1 min-h-0 flex-col justify-between overflow-y-auto px-3.5 py-2.5">
          {activeTab === 'mode' ? modeAndDifficultyTabContent : settingsTabContent}
        </div>
      )}

      <div
        className={`relative z-10 border-t border-slate-800/90 bg-[#0B0F14] px-3.5 py-2.5 shrink-0 ${
          isLandscape ? 'mx-auto w-full max-w-[860px] px-5' : ''
        }`}
      >
        {integratedFooter}
      </div>
    </div>
  );
};
