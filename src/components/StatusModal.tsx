import React, { useEffect, useState } from 'react';
import {
  Volume2,
  VolumeX,
  Music,
  Monitor,
  Lightbulb,
  SkipBack,
  SkipForward,
  Upload,
  Gauge,
  Trash2,
} from 'lucide-react';
import { RadioStateSnapshot } from '../game/audio';
import { STAGE_ORDER } from '../game/stages';
import { formatCareerTime, formatPtNumber } from '../game/stats';
import { formatGhostDelta, formatTimeAttackClock } from '../game/timeAttack';
import { WeatherOverrideMode, getWeatherOverrideLabel } from '../game/renderer3d';
import { SteerSensitivity, getSteerSensitivityLabel } from '../game/touchControls';
import { HudSnapshot } from '../game/types';
import { TacticalManualModal } from './TacticalManualModal';

interface StatusModalProps {
  hud: HudSnapshot;
  bgmMuted?: boolean;
  sfxMuted?: boolean;
  engineMuted?: boolean;
  crtEnabled?: boolean;
  autoGas?: boolean;
  steerSensitivity?: SteerSensitivity;
  weatherOverride?: WeatherOverrideMode;
  tutorialEnabled?: boolean;
  radioState?: RadioStateSnapshot;
  onToggleBgm?: () => void;
  onToggleSfx?: () => void;
  onToggleEngineMute?: () => void;
  onPrevTrack?: () => void;
  onNextTrack?: () => void;
  onRequestLoadMp3?: () => void;
  onClearRadioList?: () => void;
  onToggleCrt?: () => void;
  onToggleTransmission?: () => void;
  onToggleAutoGas?: () => void;
  onCycleSteerSensitivity?: () => void;
  onCycleWeatherOverride?: () => void;
  onToggleTutorial?: () => void;
  onUiToggleSound?: () => void;
  onResume: () => void;
  onNextStage: () => void;
  onRestart: () => void;
  onTitle: () => void;
}

export const StatusModal: React.FC<StatusModalProps> = ({
  hud,
  bgmMuted = false,
  sfxMuted = false,
  engineMuted = false,
  crtEnabled = false,
  autoGas = true,
  steerSensitivity = 'standard',
  weatherOverride = 'auto',
  tutorialEnabled = true,
  radioState,
  onToggleBgm,
  onToggleSfx,
  onToggleEngineMute,
  onPrevTrack,
  onNextTrack,
  onRequestLoadMp3,
  onClearRadioList,
  onToggleCrt,
  onToggleTransmission,
  onToggleAutoGas,
  onCycleSteerSensitivity,
  onCycleWeatherOverride,
  onToggleTutorial,
  onUiToggleSound,
  onResume,
  onNextStage,
  onRestart,
  onTitle,
}) => {
  const [showManual, setShowManual] = useState(false);

  useEffect(() => {
    if (hud.phase !== 'paused' && showManual) {
      setShowManual(false);
    }
  }, [hud.phase, showManual]);

  if (hud.phase === 'title' || hud.phase === 'garage' || hud.phase === 'playing') {
    return null;
  }

  const isPaused = hud.phase === 'paused';
  const isStageClear = hud.phase === 'stage_clear';
  const isVictory = hud.phase === 'victory';
  const isGameOver = hud.phase === 'gameover';
  const isFinished = isVictory || isGameOver;
  const isPostRace = isStageClear || isVictory || isGameOver;
  const isPositiveOutcome = isStageClear || isVictory;

  let statusTag = "APEX '96";
  let title = 'PAUSADO';
  let subtitle = hud.bonusTrackId
    ? `CIRCUITO · ${hud.stageName}`
    : hud.mode === 'endless'
    ? `SETOR ${hud.sectorCount} · ${hud.stageName}`
    : `FASE ${hud.stageId} · ${hud.stageName}`;
  let cardBorderClass = 'border-slate-700/80';
  let titleColorClass = 'text-[#F5F7FA]';
  let tagClass = 'border-slate-700/80 bg-[#11171F] text-slate-300';

  if (isStageClear) {
    statusTag = 'VITÓRIA';
    title = 'FASE CONCLUÍDA!';
    subtitle = 'Bônus de integridade e progresso registrados';
    cardBorderClass = 'border-[#008B5E]/85';
    titleColorClass = 'text-emerald-300';
    tagClass = 'border-[#008B5E]/60 bg-[#008B5E]/15 text-emerald-300';
  } else if (isVictory) {
    statusTag = hud.mode === 'time_attack' ? 'TIME ATTACK' : 'CAMPEÃO';
    if (hud.mode === 'time_attack') {
      title = hud.timeAttackBeatGhost
        ? 'FANTASMA BATIDO!'
        : hud.timeAttackNewRecord
        ? 'NOVO RECORDE!'
        : 'VOLTA CONCLUÍDA';
      subtitle = hud.timeAttackNewRecord
        ? `${hud.stageName} · Fantasma holográfico gravado`
        : `${hud.stageName} · Tente superar seu fantasma`;
    } else if (hud.bonusTrackId) {
      title = 'VITÓRIA ESPECIAL!';
      subtitle = `${hud.stageName} concluída com sucesso`;
    } else {
      title = 'CAMPEÃO DA RODOVIA!';
      subtitle = `Todas as ${STAGE_ORDER.length} fases da campanha vencidas`;
    }
    cardBorderClass = 'border-[#008B5E]/85';
    titleColorClass = 'text-emerald-300';
    tagClass = 'border-[#008B5E]/60 bg-[#008B5E]/15 text-emerald-300';
  } else if (isGameOver) {
    statusTag = 'DERROTA';
    if (hud.endReason === 'timeout') {
      title = 'TEMPO ESGOTADO';
      subtitle = 'Você não cruzou o pórtico de checkpoint a tempo';
    } else if (hud.endReason === 'player_destroyed' || hud.endReason === 'wrecked') {
      title = 'CARRO DESTRUÍDO';
      subtitle = 'A integridade do veículo chegou a 0 HP';
    } else {
      title = 'FIM DE CORRIDA';
      subtitle = 'Veículo fora de combate na rodovia';
    }
    cardBorderClass = 'border-[#8A1538]';
    titleColorClass = 'text-rose-300';
    tagClass = 'border-[#8A1538]/75 bg-[#8A1538]/20 text-rose-200';
  }

  const ledClass = (active: boolean) =>
    active
      ? 'h-2 w-2 shrink-0 rounded-full bg-[#008B5E] shadow-[0_0_6px_rgba(0,139,94,0.9)]'
      : 'h-2 w-2 shrink-0 rounded-full bg-slate-600/75';

  return (
    <div
      data-testid="status-modal-backdrop"
      onClick={isPaused ? onResume : undefined}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#06090e]/85 backdrop-blur-[4px] p-2 sm:p-3"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="status-modal-title"
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-[520px] max-h-[90dvh] overflow-y-auto rounded-lg border bg-[#0B0F14] text-center shadow-[0_24px_60px_rgba(0,0,0,0.88)] ${cardBorderClass}`}
      >
        {/* Top Accent Bar: Full Tricolor on Pause, Emerald-accented Tricolor on Victory, Grená on Defeat */}
        <div
          data-testid="tricolor-identity-stripe"
          aria-hidden="true"
          className="flex h-1.5 w-full"
        >
          {isGameOver ? (
            <>
              <span className="flex-[2] bg-[#8A1538]" />
              <span className="flex-1 bg-[#F5F7FA]/85" />
              <span className="flex-[2] bg-[#8A1538]" />
            </>
          ) : isPositiveOutcome ? (
            <>
              <span className="w-8 bg-[#8A1538]" />
              <span className="w-8 bg-[#F5F7FA]" />
              <span className="flex-1 bg-[#008B5E]" />
            </>
          ) : (
            <>
              <span className="flex-1 bg-[#8A1538]" />
              <span className="flex-1 bg-[#F5F7FA]" />
              <span className="flex-1 bg-[#008B5E]" />
            </>
          )}
        </div>

        <div className="p-3 sm:p-4">
          {/* Header Badge & Title */}
          <div className="flex items-center justify-center">
            <span
              className={`rounded border px-2 py-0.5 font-motorsport-title text-[9.5px] tracking-[0.18em] ${tagClass}`}
            >
              {statusTag}
            </span>
          </div>
          <h2
            id="status-modal-title"
            className={`mt-1 font-motorsport-title leading-tight ${
              isPaused ? 'text-xl sm:text-2xl' : 'text-lg sm:text-xl'
            } ${titleColorClass}`}
          >
            {title}
          </h2>
          <p className="mt-0.5 font-arcade text-[11px] font-medium text-slate-400 leading-snug">
            {subtitle}
          </p>

          {/* Telemetry Grid: Clean Tabular Cockpit Readout */}
          {isPostRace && hud.mode === 'time_attack' ? (
            <div
              data-testid="results-card"
              className="mt-3.5 grid grid-cols-2 gap-2 border-y border-slate-800/90 py-3"
            >
              <div className="rounded border border-slate-800/90 bg-[#11171F] px-2.5 py-2">
                <div className="font-arcade text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  TEMPO FINAL
                </div>
                <div className="mt-0.5 font-arcade text-sm font-bold text-[#F5F7FA] tabular-nums">
                  {formatTimeAttackClock(hud.stageTimeSec)}
                </div>
              </div>
              <div className="rounded border border-slate-800/90 bg-[#11171F] px-2.5 py-2">
                <div className="font-arcade text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  MELHOR TEMPO
                </div>
                <div className="mt-0.5 font-arcade text-sm font-bold text-emerald-300 tabular-nums">
                  {formatTimeAttackClock(hud.timeAttackBestSec ?? hud.stageTimeSec)}
                </div>
              </div>
              <div className="rounded border border-slate-800/90 bg-[#11171F] px-2.5 py-2">
                <div className="font-arcade text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  VS FANTASMA
                </div>
                <div
                  className={`mt-0.5 font-arcade text-sm font-bold tabular-nums ${
                    hud.timeAttackDeltaSec !== null && hud.timeAttackDeltaSec !== undefined
                      ? hud.timeAttackDeltaSec <= 0
                        ? 'text-emerald-300'
                        : 'text-rose-300'
                      : 'text-emerald-300'
                  }`}
                >
                  {hud.timeAttackHasGhost
                    ? formatGhostDelta(hud.timeAttackDeltaSec)
                    : 'SALVO!'}
                </div>
              </div>
              <div className="rounded border border-slate-800/90 bg-[#11171F] px-2.5 py-2">
                <div className="font-arcade text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  DISTÂNCIA
                </div>
                <div className="mt-0.5 font-arcade text-sm font-bold text-[#F5F7FA] tabular-nums">
                  {hud.totalDistanceKm.toFixed(1)} km
                </div>
              </div>
            </div>
          ) : isPostRace ? (
            <div
              data-testid="results-card"
              className="mt-3 border-y border-slate-800/90 py-2.5"
            >
              {(() => {
                const rt = hud.raceTelemetry;
                const posLabel = `${rt?.position ?? 1}º`;
                const cleanJumps = rt?.cleanJumps ?? 0;
                return (
                  <>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                      <div className="rounded border border-slate-800/90 bg-[#11171F] px-2 py-1.5">
                        <div className="font-arcade text-[9px] font-bold uppercase tracking-wider text-slate-400">
                          POSIÇÃO
                        </div>
                        <div
                          className={`mt-0.5 font-arcade text-xs font-bold tabular-nums ${
                            (rt?.position ?? 1) === 1 ? 'text-emerald-300' : 'text-[#F5F7FA]'
                          }`}
                        >
                          {posLabel}
                        </div>
                      </div>
                      <div className="rounded border border-slate-800/90 bg-[#11171F] px-2 py-1.5">
                        <div className="font-arcade text-[9px] font-bold uppercase tracking-wider text-slate-400">
                          TEMPO
                        </div>
                        <div className="mt-0.5 font-arcade text-xs font-bold text-[#F5F7FA] tabular-nums">
                          {formatCareerTime(rt ? rt.raceTimeMs / 1000 : hud.stageTimeSec)}
                        </div>
                      </div>
                      <div className="rounded border border-slate-800/90 bg-[#11171F] px-2 py-1.5">
                        <div className="font-arcade text-[9px] font-bold uppercase tracking-wider text-slate-400">
                          DISTÂNCIA
                        </div>
                        <div className="mt-0.5 font-arcade text-xs font-bold text-[#F5F7FA] tabular-nums">
                          {hud.totalDistanceKm.toFixed(1)} km
                        </div>
                      </div>
                      <div className="rounded border border-slate-800/90 bg-[#11171F] px-2 py-1.5">
                        <div className="font-arcade text-[9px] font-bold uppercase tracking-wider text-slate-400">
                          SALTOS
                        </div>
                        <div className="mt-0.5 font-arcade text-xs font-bold text-[#F5F7FA] tabular-nums">
                          {cleanJumps}
                        </div>
                      </div>
                    </div>

                    <div className="mt-1.5 flex items-center justify-between rounded border border-slate-800/80 bg-[#11171F] px-2.5 py-1.5 font-arcade text-[10px] font-bold tabular-nums">
                      <span className="text-slate-400">
                        PONTOS <span className="text-[#F5F7FA]">{formatPtNumber(hud.score)}</span>
                      </span>
                      <span className="text-emerald-300">
                        REC {formatPtNumber(hud.highScore)}
                      </span>
                    </div>
                  </>
                );
              })()}
            </div>
          ) : (
            <div
              data-testid="pause-telemetry-grid"
              className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-1.5 border-y border-slate-800/90 py-2"
            >
              <div className="rounded border border-slate-800/90 bg-[#11171F] px-2 py-1.5">
                <div className="font-arcade text-[9px] font-bold uppercase tracking-wider text-slate-400">
                  PONTUAÇÃO
                </div>
                <div className="mt-0.5 font-arcade text-xs sm:text-sm font-bold text-[#F5F7FA] tabular-nums">
                  {hud.score.toString().padStart(6, '0')}
                </div>
              </div>
              <div className="rounded border border-slate-800/90 bg-[#11171F] px-2 py-1.5">
                <div className="font-arcade text-[9px] font-bold uppercase tracking-wider text-slate-400">
                  RECORDE
                </div>
                <div className="mt-0.5 font-arcade text-xs sm:text-sm font-bold text-emerald-300 tabular-nums">
                  {hud.highScore.toString().padStart(6, '0')}
                </div>
              </div>
              <div className="rounded border border-slate-800/90 bg-[#11171F] px-2 py-1.5">
                <div className="font-arcade text-[9px] font-bold uppercase tracking-wider text-slate-400">
                  {hud.mode === 'endless' ? 'DISTÂNCIA' : 'PROGRESSO'}
                </div>
                <div className="mt-0.5 font-arcade text-xs sm:text-sm font-bold text-[#F5F7FA] tabular-nums">
                  {hud.mode === 'endless'
                    ? `${hud.totalDistanceKm.toFixed(1)} km`
                    : `${Math.round(hud.progress * 100)}%`}
                </div>
              </div>
              <div className="rounded border border-slate-800/90 bg-[#11171F] px-2 py-1.5">
                <div className="font-arcade text-[9px] font-bold uppercase tracking-wider text-slate-400">
                  TEMPO
                </div>
                <div className="mt-0.5 font-arcade text-xs sm:text-sm font-bold text-[#F5F7FA] tabular-nums">
                  {`${Math.round(hud.stageTimeSec)}s`}
                </div>
              </div>
            </div>
          )}

          {/* Uniform Cockpit Panel Switches (Pause Only) */}
          {isPaused && (
            <div
              data-testid="pause-settings-panel"
              className="mt-2 flex flex-col gap-1.5"
            >
              <div className="flex items-center justify-between gap-2 px-0.5">
                <span className="font-arcade text-[9.5px] font-bold uppercase tracking-[0.14em] text-slate-400">
                  PAINEL DO COCKPIT
                </span>
                <div className="flex items-center gap-1.5">
                  {onToggleTutorial && (
                    <button
                      type="button"
                      data-testid="pause-tutorial-toggle"
                      onClick={() => {
                        onUiToggleSound?.();
                        onToggleTutorial();
                      }}
                      aria-pressed={tutorialEnabled}
                      className="cursor-pointer inline-flex items-center gap-1 rounded border border-slate-700/80 bg-[#11171F] px-2 py-0.5 font-arcade text-[9.5px] font-bold uppercase tracking-wider text-slate-200 transition-colors hover:border-[#008B5E]/70 hover:bg-[#17202b] active:scale-[0.98]"
                    >
                      <Lightbulb
                        className={`h-3 w-3 shrink-0 ${
                          tutorialEnabled ? 'text-emerald-300' : 'text-slate-500'
                        }`}
                        aria-hidden="true"
                      />
                      <span>DICAS {tutorialEnabled ? 'ON' : 'OFF'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="pause-manual-btn"
                    onClick={() => {
                      onUiToggleSound?.();
                      setShowManual(true);
                    }}
                    aria-label="Abrir Manual Tático"
                    className="cursor-pointer inline-flex items-center gap-1 rounded border border-slate-700/80 bg-[#11171F] px-2 py-0.5 font-arcade text-[9.5px] font-bold uppercase tracking-wider text-emerald-300 transition-colors hover:border-[#008B5E] hover:bg-[#17202b] hover:text-white active:scale-[0.98]"
                  >
                    <span aria-hidden="true">?</span>
                    <span>MANUAL</span>
                  </button>
                </div>
              </div>

              {/* Rádio Player & Carregar MP3 do Celular */}
              <div
                data-testid="pause-radio-panel"
                className="rounded border border-slate-700/80 bg-[#0D131A] p-1.5 flex flex-col gap-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Music className="h-3 w-3 shrink-0 text-amber-400" aria-hidden="true" />
                    <span className="font-arcade text-[9.5px] font-bold uppercase tracking-wider text-amber-300 truncate">
                      {radioState?.currentTitle ?? "APEX '96 // SYNTH"}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      data-testid="pause-radio-prev"
                      disabled={!radioState?.hasTracks}
                      onClick={onPrevTrack}
                      aria-label="Faixa anterior"
                      title="Faixa anterior"
                      className="cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed flex h-6 w-6 items-center justify-center rounded border border-slate-700 bg-[#151D27] text-slate-200 hover:border-amber-400/70 hover:text-white active:scale-95 transition-colors"
                    >
                      <SkipBack className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      data-testid="pause-radio-next"
                      disabled={!radioState?.hasTracks}
                      onClick={onNextTrack}
                      aria-label="Próxima faixa"
                      title="Próxima faixa"
                      className="cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed flex h-6 w-6 items-center justify-center rounded border border-slate-700 bg-[#151D27] text-slate-200 hover:border-amber-400/70 hover:text-white active:scale-95 transition-colors"
                    >
                      <SkipForward className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      data-testid="pause-load-mp3-btn"
                      onClick={() => onRequestLoadMp3?.()}
                      className="cursor-pointer inline-flex h-6 items-center gap-1 rounded border border-amber-400/60 bg-amber-500/15 px-2 font-arcade text-[9px] font-bold uppercase tracking-wider text-amber-200 hover:bg-amber-500/25 hover:text-white active:scale-[0.98] transition-colors"
                    >
                      <Upload className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>MP3</span>
                    </button>
                    {radioState?.hasLocalTracks && (
                      <button
                        type="button"
                        data-testid="pause-clear-radio-btn"
                        onClick={() => onClearRadioList?.()}
                        aria-label="Limpar lista MP3"
                        title="Limpar lista MP3"
                        className="cursor-pointer flex h-6 w-6 items-center justify-center rounded border border-red-500/35 bg-red-950/30 text-red-200/85 hover:bg-red-900/45 hover:text-white active:scale-[0.98] transition-colors"
                      >
                        <Trash2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                <button
                  type="button"
                  data-testid="pause-music-toggle"
                  onClick={onToggleBgm}
                  aria-label={bgmMuted ? 'Desmutar música' : 'Mutar música'}
                  aria-pressed={!bgmMuted}
                  className="cursor-pointer flex items-center justify-between gap-1 rounded border border-slate-700/75 bg-[#11171F] px-2 py-1.5 font-arcade text-[9.5px] font-bold text-slate-200 transition-colors hover:bg-[#17202b] active:scale-[0.98]"
                >
                  <span className="flex items-center gap-1 min-w-0">
                    <Music className="h-3 w-3 shrink-0 text-slate-400" />
                    <span className="truncate">MÚSICA</span>
                  </span>
                  <span className={ledClass(!bgmMuted)} aria-hidden="true" />
                </button>

                <button
                  type="button"
                  data-testid="pause-engine-toggle"
                  onClick={onToggleEngineMute}
                  aria-label={engineMuted ? 'Desmutar motor' : 'Mutar motor'}
                  aria-pressed={!engineMuted}
                  className="cursor-pointer flex items-center justify-between gap-1 rounded border border-slate-700/75 bg-[#11171F] px-2 py-1.5 font-arcade text-[9.5px] font-bold text-slate-200 transition-colors hover:bg-[#17202b] active:scale-[0.98]"
                >
                  <span className="flex items-center gap-1 min-w-0">
                    <Gauge className="h-3 w-3 shrink-0 text-slate-400" />
                    <span className="truncate">MOTOR</span>
                  </span>
                  <span className={ledClass(!engineMuted)} aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={onToggleSfx}
                  aria-label={sfxMuted ? 'Ativar efeitos sonoros' : 'Mutar efeitos sonoros'}
                  aria-pressed={!sfxMuted}
                  className="cursor-pointer flex items-center justify-between gap-1 rounded border border-slate-700/75 bg-[#11171F] px-2 py-1.5 font-arcade text-[9.5px] font-bold text-slate-200 transition-colors hover:bg-[#17202b] active:scale-[0.98]"
                >
                  <span className="flex items-center gap-1 min-w-0">
                    {sfxMuted ? (
                      <VolumeX className="h-3 w-3 shrink-0 text-slate-500" />
                    ) : (
                      <Volume2 className="h-3 w-3 shrink-0 text-slate-400" />
                    )}
                    <span className="truncate">SFX</span>
                  </span>
                  <span className={ledClass(!sfxMuted)} aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={onToggleCrt}
                  aria-label={crtEnabled ? 'Desativar filtro CRT' : 'Ativar filtro CRT'}
                  aria-pressed={crtEnabled}
                  className="cursor-pointer flex items-center justify-between gap-1 rounded border border-slate-700/75 bg-[#11171F] px-2 py-1.5 font-arcade text-[9.5px] font-bold text-slate-200 transition-colors hover:bg-[#17202b] active:scale-[0.98]"
                >
                  <span className="flex items-center gap-1 min-w-0">
                    <Monitor className="h-3 w-3 shrink-0 text-slate-400" />
                    <span className="truncate">CRT</span>
                  </span>
                  <span className={ledClass(crtEnabled)} aria-hidden="true" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={onToggleTransmission}
                  aria-label={`Alternar câmbio (atual: ${hud.transmission})`}
                  className="cursor-pointer flex items-center justify-between gap-1.5 rounded border border-slate-700/75 bg-[#11171F] px-2 py-1.5 font-arcade text-[9.5px] font-bold text-slate-200 transition-colors hover:bg-[#17202b] active:scale-[0.98]"
                >
                  <span className="flex items-center gap-1.5 min-w-0">
                    <span className={ledClass(hud.transmission === 'MANUAL')} aria-hidden="true" />
                    <span className="text-slate-400">CÂMBIO</span>
                  </span>
                  <span className="text-[#F5F7FA] tracking-wide">{hud.transmission}</span>
                </button>

                <button
                  type="button"
                  onClick={onToggleAutoGas}
                  aria-pressed={autoGas}
                  className="cursor-pointer flex items-center justify-between gap-1.5 rounded border border-slate-700/75 bg-[#11171F] px-2 py-1.5 font-arcade text-[9.5px] font-bold text-slate-200 transition-colors hover:bg-[#17202b] active:scale-[0.98]"
                >
                  <span className="flex items-center gap-1.5 min-w-0">
                    <span className={ledClass(autoGas)} aria-hidden="true" />
                    <span className="text-slate-400">AUTO-GÁS</span>
                  </span>
                  <span className="text-[#F5F7FA] tracking-wide">
                    {autoGas ? 'ON' : 'OFF'}
                  </span>
                </button>
              </div>

              {(onCycleSteerSensitivity || onCycleWeatherOverride) && (
                <div className="grid grid-cols-2 gap-1.5">
                  {onCycleSteerSensitivity && (
                    <button
                      type="button"
                      data-testid="pause-steer-sensitivity-toggle"
                      onClick={onCycleSteerSensitivity}
                      aria-label={`Alternar sensibilidade da direção (atual: ${getSteerSensitivityLabel(steerSensitivity)})`}
                      className="cursor-pointer flex w-full items-center justify-between rounded border border-slate-700/75 bg-[#11171F] px-2 py-1.5 font-arcade text-[9.5px] font-bold text-slate-200 transition-colors hover:bg-[#17202b] active:scale-[0.98]"
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span className={ledClass(true)} aria-hidden="true" />
                        <span className="text-slate-400 truncate">DIREÇÃO</span>
                      </span>
                      <span className="text-[#F5F7FA] tracking-wider shrink-0">
                        {getSteerSensitivityLabel(steerSensitivity)}
                      </span>
                    </button>
                  )}

                  {onCycleWeatherOverride && (
                    <button
                      type="button"
                      data-testid="pause-weather-toggle"
                      onClick={onCycleWeatherOverride}
                      aria-label={`Alternar clima 3D (atual: ${getWeatherOverrideLabel(weatherOverride)})`}
                      className="cursor-pointer flex w-full items-center justify-between rounded border border-slate-700/75 bg-[#11171F] px-2 py-1.5 font-arcade text-[9.5px] font-bold text-slate-200 transition-colors hover:bg-[#17202b] active:scale-[0.98]"
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span className={ledClass(weatherOverride !== 'auto')} aria-hidden="true" />
                        <span className="text-slate-400 truncate">CLIMA</span>
                      </span>
                      <span className="text-[#F5F7FA] tracking-wider shrink-0">
                        {getWeatherOverrideLabel(weatherOverride)}
                      </span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Action Button Hierarchy */}
          <div className="mt-3 flex flex-col gap-1.5">
            {isPaused ? (
              <>
                <button
                  type="button"
                  onClick={onResume}
                  className="cursor-pointer w-full rounded border border-emerald-400/35 bg-[#008B5E] py-2 font-motorsport-title text-sm tracking-[0.14em] text-white shadow-[0_4px_14px_rgba(0,139,94,0.35)] transition-colors hover:bg-[#00a36f] active:scale-[0.99]"
                >
                  CONTINUAR
                </button>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={onRestart}
                    className="cursor-pointer rounded border border-[#b82853]/40 bg-[#8A1538] py-1.5 font-arcade text-xs font-bold uppercase tracking-wider text-[#F5F7FA] transition-colors hover:bg-[#a11b44] active:scale-[0.99]"
                  >
                    REINICIAR
                  </button>
                  <button
                    type="button"
                    onClick={onTitle}
                    className="cursor-pointer rounded border border-slate-700/85 bg-[#161e29] py-1.5 font-arcade text-xs font-bold uppercase tracking-wider text-slate-200 transition-colors hover:bg-[#1f2a38] active:scale-[0.99]"
                  >
                    TELA INICIAL
                  </button>
                </div>
              </>
            ) : (
              <>
                {isStageClear && (
                  <button
                    type="button"
                    data-start="true"
                    onClick={onNextStage}
                    className="cursor-pointer w-full rounded border border-emerald-400/35 bg-[#008B5E] py-2 font-motorsport-title text-sm tracking-[0.12em] text-white shadow-[0_4px_14px_rgba(0,139,94,0.35)] transition-colors hover:bg-[#00a36f] active:scale-[0.99]"
                  >
                    PRÓXIMA FASE
                  </button>
                )}

                {isFinished && (
                  <button
                    type="button"
                    data-start="true"
                    onClick={onRestart}
                    className="cursor-pointer w-full rounded border border-emerald-400/35 bg-[#008B5E] py-2 font-motorsport-title text-sm tracking-[0.12em] text-white shadow-[0_4px_14px_rgba(0,139,94,0.35)] transition-colors hover:bg-[#00a36f] active:scale-[0.99]"
                  >
                    {isGameOver ? 'TENTAR NOVAMENTE' : 'CORRER NOVAMENTE'}
                  </button>
                )}

                <button
                  type="button"
                  onClick={onTitle}
                  className="cursor-pointer w-full rounded border border-slate-700/85 bg-[#161e29] py-2 font-arcade text-xs font-bold uppercase tracking-wider text-slate-200 transition-colors hover:bg-[#1f2a38] active:scale-[0.99]"
                >
                  TELA INICIAL
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {isPaused && (
        <TacticalManualModal
          open={showManual}
          tutorialEnabled={tutorialEnabled}
          onToggleTutorial={() => {
            onUiToggleSound?.();
            onToggleTutorial?.();
          }}
          onClose={() => setShowManual(false)}
          onUiToggleSound={onUiToggleSound}
        />
      )}
    </div>
  );
};
