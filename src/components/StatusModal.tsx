import React, { useEffect, useState } from 'react';
import {
  Award,
  Check,
  Volume2,
  VolumeX,
  Music,
  Monitor,
  Lightbulb,
  Wrench,
  X,
  SkipBack,
  SkipForward,
  Upload,
  Gauge,
  Trash2,
} from 'lucide-react';
import { RadioStateSnapshot } from '../game/audio';
import { CAR_SPECS, getTrackConfig, STAGE_ORDER } from '../game/stages';
import { formatCareerTime, formatPtNumber } from '../game/stats';
import { formatSplitDeltaSec } from '../game/theRunRanking';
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
  onOpenWorkshop?: () => void;
  onTrackSelect?: () => void;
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
  onOpenWorkshop,
  onTrackSelect,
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
    ? `ESPECIAL · ${hud.stageName}`
    : hud.mode === 'takedown'
    ? `PERSEGUIÇÃO ${hud.stageId} · ${hud.rival?.name ?? hud.stageName}`
    : hud.mode === 'endless'
    ? `FUGA SETOR ${hud.sectorCount} · PROCURADO ★${hud.wantedLevel}`
    : `FASE ${hud.stageId} · ${hud.stageName}`;
  let cardBorderClass = 'border-slate-700/80';
  let titleColorClass = 'text-[#F5F7FA]';
  let tagClass = 'border-slate-700/80 bg-[#11171F] text-slate-300';

  if (isStageClear) {
    statusTag = 'VITÓRIA';
    if (hud.mode === 'takedown') {
      if (hud.takedownVictoryKind === 'finish') {
        title = 'VITÓRIA NA CHEGADA!';
        subtitle = 'Você cruzou na frente (+3.000 PTS) · Próximo rival liberado';
      } else {
        title = 'RIVAL DESTRUÍDO! K.O.';
        subtitle = 'Nocaute completo (+5.000 PTS) · Próximo rival liberado';
      }
    } else {
      title = 'FASE CONCLUÍDA!';
      subtitle = 'Bônus de integridade e progresso registrados';
    }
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
    } else if (hud.mode === 'takedown') {
      title =
        hud.takedownVictoryKind === 'finish'
          ? 'REI DA PERSEGUIÇÃO!'
          : 'TAKEDOWN K.O. FINAL!';
      subtitle = `Todos os ${STAGE_ORDER.length} rivais derrotados`;
    } else {
      title = 'CAMPEÃO DA RODOVIA!';
      subtitle = `Todas as ${STAGE_ORDER.length} fases da campanha vencidas`;
    }
    cardBorderClass = 'border-[#008B5E]/85';
    titleColorClass = 'text-emerald-300';
    tagClass = 'border-[#008B5E]/60 bg-[#008B5E]/15 text-emerald-300';
  } else if (isGameOver) {
    statusTag = 'DERROTA';
    if (hud.endReason === 'rival_escaped') {
      title = 'RIVAL CHEGOU NA FRENTE';
      subtitle = `${hud.rival?.name ?? 'O rival'} cruzou a linha de chegada antes`;
    } else if (hud.endReason === 'position_missed') {
      if (hud.liveRank !== undefined && hud.rankTarget !== undefined) {
        title = 'META DE RANKING NÃO BATIDA';
        subtitle = `Você terminou em #${hud.liveRank} · Ultrapasse até #${hud.rankTarget} para avançar`;
      } else {
        const pos = hud.raceTelemetry?.position ?? 2;
        title = 'FORA DO 1º LUGAR';
        subtitle = `Você cruzou em ${pos}º/6 · Vença em 1º LUGAR para avançar`;
      }
    } else if (hud.endReason === 'time_missed') {
      const targetSec =
        hud.theRunTargetTimeMs !== undefined
          ? hud.theRunTargetTimeMs / 1000
          : hud.campaignObjective?.targetTimeSec ?? 0;
      title = 'TEMPO ALVO NÃO BATIDO';
      subtitle = `Tempo ${formatCareerTime(hud.stageTimeSec)} · Alvo ${formatCareerTime(targetSec)}`;
    } else if (hud.endReason === 'target_missed') {
      title = 'OBJETIVO NÃO CONCLUÍDO';
      subtitle = 'Complete o objetivo principal da pista para avançar';
    } else if (hud.endReason === 'timeout') {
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
                const posLabel =
                  hud.mode === 'takedown'
                    ? `${rt?.position ?? 1}º/2`
                    : `${rt?.position ?? 1}º/6`;
                const nearMissesTotal =
                  (rt?.cleanNearMisses ?? 0) + (rt?.extremeNearMisses ?? 0);
                const slipSec = rt ? Math.round(rt.slipstreamSeconds * 10) / 10 : 0;
                const slingshots = rt?.slingshots ?? 0;
                const takedowns = rt?.policeTakedowns ?? hud.policeNeutralizedCount;
                const cleanJumps = rt?.cleanJumps ?? 0;
                return (
                  <>
                    <div className="grid grid-cols-3 gap-1.5">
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
                          FINAS
                        </div>
                        <div className="mt-0.5 font-arcade text-xs font-bold text-[#F5F7FA] tabular-nums">
                          {nearMissesTotal}
                        </div>
                      </div>
                      <div className="rounded border border-slate-800/90 bg-[#11171F] px-2 py-1.5">
                        <div className="font-arcade text-[9px] font-bold uppercase tracking-wider text-slate-400">
                          VÁCUO / ESTIL.
                        </div>
                        <div className="mt-0.5 font-arcade text-xs font-bold text-[#F5F7FA] tabular-nums">
                          {slipSec}s · {slingshots}
                        </div>
                      </div>
                      <div className="rounded border border-slate-800/90 bg-[#11171F] px-2 py-1.5">
                        <div className="font-arcade text-[9px] font-bold uppercase tracking-wider text-slate-400">
                          TAKEDOWNS
                        </div>
                        <div className="mt-0.5 font-arcade text-xs font-bold text-[#F5F7FA] tabular-nums">
                          {takedowns}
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

                    {hud.mode === 'arcade' &&
                      !hud.bonusTrackId &&
                      hud.rankStart !== undefined &&
                      hud.rankTarget !== undefined &&
                      hud.liveRank !== undefined && (() => {
                        const cp1 = hud.checkpointSplits?.find((s) => s.cp === 1) ?? null;
                        const cp2 = hud.checkpointSplits?.find((s) => s.cp === 2) ?? null;
                        const rankMet = isPositiveOutcome && hud.liveRank <= hud.rankTarget;
                        const targetSec =
                          hud.theRunTargetTimeMs !== undefined
                            ? hud.theRunTargetTimeMs / 1000
                            : hud.campaignObjective?.targetTimeSec ?? 0;

                        return (
                          <div
                            data-testid="the-run-postrace-card"
                            className={`mt-2 rounded border p-2 text-left ${
                              rankMet
                                ? 'border-[#008B5E]/70 bg-[#0d1917]'
                                : 'border-[#8A1538]/65 bg-[#170e14]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-motorsport-title text-[10px] uppercase tracking-wider text-slate-300">
                                RANKING DA CAMPANHA
                              </span>
                              <span className="font-arcade text-[9.5px] font-bold uppercase tracking-wider text-emerald-300 tabular-nums">
                                GERAL #{hud.campaignRank ?? hud.liveRank}/100
                              </span>
                            </div>

                            <div className="mt-1 flex items-center justify-between gap-2 font-arcade text-xs font-bold tabular-nums">
                              <span className={rankMet ? 'text-emerald-300' : 'text-rose-200'}>
                                RANK #{hud.rankStart} → #{hud.liveRank}
                                {rankMet && hud.rankTarget === 1
                                  ? ' APEX'
                                  : !rankMet
                                  ? ` (ALVO #${hud.rankTarget})`
                                  : ''}
                              </span>
                              <span
                                className={`rounded border px-1.5 py-0.5 text-[9px] uppercase tracking-wider ${
                                  rankMet
                                    ? 'border-[#008B5E]/65 bg-[#008B5E]/20 text-emerald-300'
                                    : 'border-[#8A1538]/70 bg-[#8A1538]/20 text-rose-200'
                                }`}
                              >
                                {rankMet ? 'CONQUISTADO' : 'PENDENTE'}
                              </span>
                            </div>

                            <div className="mt-1.5 grid grid-cols-3 gap-1 border-t border-slate-800/80 pt-1.5 font-arcade text-[9.5px] font-semibold tabular-nums">
                              <div className="flex flex-col rounded border border-slate-800/80 bg-[#0B0F14]/80 px-1.5 py-1">
                                <span className="text-[8px] uppercase text-slate-400">CP1 · 33%</span>
                                <span
                                  className={
                                    cp1
                                      ? cp1.deltaMs <= 0
                                        ? 'text-emerald-300 font-bold'
                                        : 'text-rose-300 font-bold'
                                      : 'text-slate-500'
                                  }
                                >
                                  {cp1 ? formatSplitDeltaSec(cp1.deltaMs) : '--'}
                                </span>
                              </div>
                              <div className="flex flex-col rounded border border-slate-800/80 bg-[#0B0F14]/80 px-1.5 py-1">
                                <span className="text-[8px] uppercase text-slate-400">CP2 · 66%</span>
                                <span
                                  className={
                                    cp2
                                      ? cp2.deltaMs <= 0
                                        ? 'text-emerald-300 font-bold'
                                        : 'text-rose-300 font-bold'
                                      : 'text-slate-500'
                                  }
                                >
                                  {cp2 ? formatSplitDeltaSec(cp2.deltaMs) : '--'}
                                </span>
                              </div>
                              <div className="flex flex-col rounded border border-slate-800/80 bg-[#0B0F14]/80 px-1.5 py-1">
                                <span className="text-[8px] uppercase text-slate-400">ALVO</span>
                                <span className="text-[#F5F7FA] font-bold">
                                  {targetSec > 0 ? formatCareerTime(targetSec) : '--'}
                                </span>
                              </div>
                            </div>
                          </div>
                        );
                      })()}

                    {hud.mode === 'arcade' &&
                      !hud.bonusTrackId &&
                      hud.campaignObjective &&
                      hud.campaignGoalResults && (
                        <div
                          data-testid="tactical-checklist"
                          className="mt-2 rounded border border-slate-800/90 bg-[#0d1218] p-2 text-left"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-motorsport-title text-[10px] uppercase tracking-wider text-slate-300">
                              OBJETIVO & METAS TÁTICAS
                            </span>
                            {hud.campaignActChampionshipComplete && (
                              <span className="inline-flex items-center gap-1 rounded border border-[#008B5E]/60 bg-[#008B5E]/15 px-1.5 py-0.5 font-arcade text-[9px] font-bold text-emerald-300">
                                <Award className="h-2.5 w-2.5" aria-hidden="true" />
                                ATO CAMPEÃO
                              </span>
                            )}
                          </div>

                          <div className="mt-1.5 flex flex-col gap-1">
                            <div
                              className={`flex items-center justify-between gap-2 rounded border px-2 py-1 font-arcade text-[10px] font-bold ${
                                hud.campaignObjective.met
                                  ? 'border-[#008B5E]/65 bg-[#0e1a18] text-emerald-300'
                                  : 'border-[#8A1538]/60 bg-[#190e14] text-rose-200'
                              }`}
                            >
                              <span className="flex items-center gap-1.5 min-w-0 truncate">
                                {hud.campaignObjective.met ? (
                                  <Check className="h-3 w-3 shrink-0 text-emerald-400" aria-hidden="true" />
                                ) : (
                                  <X className="h-3 w-3 shrink-0 text-rose-400" aria-hidden="true" />
                                )}
                                <span className="truncate">
                                  {hud.rankStart !== undefined &&
                                  hud.rankTarget !== undefined &&
                                  hud.theRunTargetTimeMs !== undefined
                                    ? `RANK #${hud.rankStart} → #${hud.rankTarget} · ALVO ${formatCareerTime(
                                        hud.theRunTargetTimeMs / 1000
                                      )}`
                                    : hud.campaignObjective.label}
                                </span>
                              </span>
                              <span className="shrink-0 text-[9px] uppercase tracking-wider">
                                {hud.campaignObjective.met ? 'BATIDO' : 'PENDENTE'}
                              </span>
                            </div>

                            {hud.campaignGoalResults.map((goal) => (
                              <div
                                key={goal.id}
                                className={`flex items-center justify-between gap-2 rounded border px-2 py-1 font-arcade text-[10px] font-semibold tabular-nums ${
                                  goal.completed
                                    ? 'border-[#008B5E]/55 bg-[#0e1a18] text-emerald-300'
                                    : 'border-slate-800/80 bg-[#11171F] text-slate-400'
                                }`}
                              >
                                <span className="flex items-center gap-1.5 min-w-0 truncate">
                                  {goal.completed ? (
                                    <Check className="h-3 w-3 shrink-0 text-emerald-400" aria-hidden="true" />
                                  ) : (
                                    <span className="shrink-0 w-3 text-center text-[9px] text-slate-500" aria-hidden="true">
                                      ○
                                    </span>
                                  )}
                                  <span className="truncate">{goal.label}</span>
                                </span>
                                <span className="shrink-0 font-bold">
                                  {goal.currentValue}/{goal.targetValue}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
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
                  {hud.mode === 'endless'
                    ? 'DISTÂNCIA'
                    : hud.mode === 'takedown'
                    ? 'HP RIVAL'
                    : 'PROGRESSO'}
                </div>
                <div className="mt-0.5 font-arcade text-xs sm:text-sm font-bold text-[#F5F7FA] tabular-nums">
                  {hud.mode === 'endless'
                    ? `${hud.totalDistanceKm.toFixed(1)} km`
                    : hud.mode === 'takedown' && hud.rival
                    ? `${hud.rival.hp}/${hud.rival.maxHp}`
                    : `${Math.round(hud.progress * 100)}%`}
                </div>
              </div>
              <div className="rounded border border-slate-800/90 bg-[#11171F] px-2 py-1.5">
                <div className="font-arcade text-[9px] font-bold uppercase tracking-wider text-slate-400">
                  {hud.mode === 'endless' ? 'PROCURADO' : 'TEMPO'}
                </div>
                <div className="mt-0.5 font-arcade text-xs sm:text-sm font-bold text-[#F5F7FA] tabular-nums">
                  {hud.mode === 'endless'
                    ? `${'★'.repeat(hud.wantedLevel)}`
                    : `${Math.round(hud.stageTimeSec)}s`}
                </div>
              </div>
            </div>
          )}

          {/* Post-Race Economy Reward Breakdown (CR$ & Sucata) */}
          {isPostRace && hud.lastRewardBreakdown && (() => {
            const rb = hud.lastRewardBreakdown;
            const rows: Array<{ label: string; cr?: number; scrap?: number }> = [];
            if (rb.credits.baseCompletion > 0) {
              rows.push({ label: 'Conclusão da Pista', cr: rb.credits.baseCompletion });
            }
            if (rb.credits.victoryBonus > 0) {
              rows.push({
                label: hud.mode === 'time_attack' ? 'Bônus Recorde / Fantasma' : 'Bônus de Vitória',
                cr: rb.credits.victoryBonus,
              });
            }
            if (rb.credits.tacticalGoalsFirstTime > 0) {
              rows.push({
                label: `Metas Táticas (1ª vez ×${rb.details.newlyCompletedGoalsCount})`,
                cr: rb.credits.tacticalGoalsFirstTime,
              });
            }
            if (rb.credits.tacticalGoalsRepeat > 0) {
              rows.push({
                label: `Metas Repetidas (×${rb.details.repeatedGoalsCount})`,
                cr: rb.credits.tacticalGoalsRepeat,
              });
            }
            if (rb.credits.actChampionship > 0 || rb.scrap.actChampionship > 0) {
              rows.push({
                label: 'Campeonato do Ato (5/5)',
                cr: rb.credits.actChampionship || undefined,
                scrap: rb.scrap.actChampionship || undefined,
              });
            }
            if (rb.credits.drivingSkill > 0) {
              rows.push({ label: 'Manobras (Finas · Vácuo · Saltos)', cr: rb.credits.drivingSkill });
            }
            if (rb.scrap.policeTakedowns > 0) {
              rows.push({
                label: `Takedowns Policiais (×${rb.details.policeTakedowns})`,
                scrap: rb.scrap.policeTakedowns,
              });
            }
            if (rb.scrap.highStarsSurvival > 0) {
              rows.push({
                label: `Sobrevivência ★${rb.details.maxStarsSurvived}`,
                scrap: rb.scrap.highStarsSurvival,
              });
            }
            if (rb.scrap.cleanJumps > 0) {
              rows.push({
                label: `Saltos Limpos (×${rb.details.cleanJumps})`,
                scrap: rb.scrap.cleanJumps,
              });
            }
            if (rb.scrap.specialBonus > 0) {
              rows.push({ label: 'Bônus Especial / Duplicata', scrap: rb.scrap.specialBonus });
            }

            if (rows.length === 0 && rb.credits.total === 0 && rb.scrap.total === 0) {
              return null;
            }

            return (
              <div
                data-testid="reward-breakdown-card"
                className="mt-2.5 rounded-lg border border-slate-800/90 bg-[#0d1218] p-2.5 text-left"
              >
                <div className="flex items-center justify-between gap-2 border-b border-slate-800/90 pb-1.5">
                  <span className="font-motorsport-title text-[10px] uppercase tracking-wider text-slate-300">
                    RECOMPENSAS
                  </span>
                  <div className="flex items-center gap-2 font-arcade text-xs font-bold tabular-nums">
                    <span className="text-emerald-300">
                      +{formatPtNumber(rb.credits.total)} CR$
                    </span>
                    <span aria-hidden="true" className="text-slate-600">·</span>
                    <span className="text-rose-200">
                      +{formatPtNumber(rb.scrap.total)} SUC
                    </span>
                  </div>
                </div>

                {rows.length > 0 && (
                  <div className="mt-1.5 flex flex-col gap-1">
                    {rows.map((row) => (
                      <div
                        key={row.label}
                        className="flex items-center justify-between gap-2 font-arcade text-[10px] tabular-nums"
                      >
                        <span className="text-slate-400 truncate">{row.label}</span>
                        <span className="shrink-0 font-bold whitespace-nowrap">
                          {row.cr ? (
                            <span className="text-emerald-300">+{formatPtNumber(row.cr)} CR$</span>
                          ) : null}
                          {row.cr && row.scrap ? (
                            <span className="mx-1 text-slate-600">·</span>
                          ) : null}
                          {row.scrap ? (
                            <span className="text-rose-200">+{formatPtNumber(row.scrap)} SUC</span>
                          ) : null}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="mt-1.5 flex items-center justify-between border-t border-slate-800/80 pt-1.5 font-arcade text-[9.5px] font-bold uppercase tracking-wider text-slate-400 tabular-nums">
                  <span>SALDO ATUAL</span>
                  <span className="text-[#F5F7FA]">
                    {formatPtNumber(hud.credits ?? 0)} CR$ · {formatPtNumber(hud.scrap ?? 0)} SUC
                  </span>
                </div>
              </div>
            );
          })()}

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

          {/* Cockpit Tricolor Unlock Banner for Newly Unlocked Legendary Cars & Bonus Tracks */}
          {!isPaused &&
            ((hud.newlyUnlockedCars && hud.newlyUnlockedCars.length > 0) ||
              (hud.newlyUnlockedBonusTracks && hud.newlyUnlockedBonusTracks.length > 0)) && (
              <div
                data-testid="unlock-popup"
                className="mt-3 rounded border border-[#008B5E]/60 bg-[#0e1a18] px-2.5 py-2 text-left"
              >
                <div className="font-motorsport-title text-[10px] text-emerald-300 tracking-wider">
                  ★ NOVO DESBLOQUEIO
                </div>
                <div className="mt-1.5 flex flex-col gap-1">
                  {(hud.newlyUnlockedCars ?? []).map((carId) => {
                    const spec = CAR_SPECS[carId];
                    return (
                      <div
                        key={carId}
                        className="flex items-center justify-between gap-2 rounded border border-slate-800 bg-[#11171F] px-2 py-1"
                      >
                        <span className="font-arcade text-[10px] font-bold text-[#F5F7FA] truncate">
                          CARRO: {spec?.name ?? carId}
                        </span>
                        <span className="font-arcade text-[9px] font-bold text-emerald-300 shrink-0">
                          GARAGEM
                        </span>
                      </div>
                    );
                  })}
                  {(hud.newlyUnlockedBonusTracks ?? []).map((bonusId) => {
                    const track = getTrackConfig(bonusId);
                    return (
                      <div
                        key={bonusId}
                        className="flex items-center justify-between gap-2 rounded border border-[#8A1538]/55 bg-[#11171F] px-2 py-1"
                      >
                        <span className="font-arcade text-[10px] font-bold text-[#F5F7FA] truncate">
                          PISTA: {track.name}
                        </span>
                        <span className="font-arcade text-[9px] font-bold text-rose-200 shrink-0">
                          ESPECIAL
                        </span>
                      </div>
                    );
                  })}
                </div>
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

                {onOpenWorkshop && onTrackSelect ? (
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      data-testid="status-modal-workshop-btn"
                      onClick={onOpenWorkshop}
                      className="cursor-pointer inline-flex items-center justify-center gap-1 rounded border border-[#008B5E]/70 bg-[#0e1b17] py-2 px-1.5 font-arcade text-[11px] font-bold uppercase tracking-wider text-emerald-300 whitespace-nowrap transition-colors hover:bg-[#008B5E] hover:text-white active:scale-[0.99]"
                    >
                      <Wrench className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>OFICINA</span>
                    </button>
                    <button
                      type="button"
                      onClick={onTrackSelect}
                      className="cursor-pointer rounded border border-slate-700/85 bg-[#161e29] py-2 px-1.5 font-arcade text-[11px] font-bold uppercase tracking-wider text-[#F5F7FA] whitespace-nowrap transition-colors hover:border-[#8A1538]/75 hover:bg-[#1f2a38] active:scale-[0.99]"
                    >
                      PISTAS
                    </button>
                    <button
                      type="button"
                      onClick={onTitle}
                      className="cursor-pointer rounded border border-slate-700/85 bg-[#161e29] py-2 px-1.5 font-arcade text-[11px] font-bold uppercase tracking-wider text-slate-200 whitespace-nowrap transition-colors hover:bg-[#1f2a38] active:scale-[0.99]"
                    >
                      INÍCIO
                    </button>
                  </div>
                ) : onTrackSelect ? (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={onTrackSelect}
                      className="cursor-pointer rounded border border-slate-700/85 bg-[#161e29] py-2 font-arcade text-xs font-bold uppercase tracking-wider text-[#F5F7FA] transition-colors hover:border-[#8A1538]/75 hover:bg-[#1f2a38] active:scale-[0.99]"
                    >
                      PISTAS
                    </button>
                    <button
                      type="button"
                      onClick={onTitle}
                      className="cursor-pointer rounded border border-slate-700/85 bg-[#161e29] py-2 font-arcade text-xs font-bold uppercase tracking-wider text-slate-200 transition-colors hover:bg-[#1f2a38] active:scale-[0.99]"
                    >
                      TELA INICIAL
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={onTitle}
                    className="cursor-pointer w-full rounded border border-slate-700/85 bg-[#161e29] py-2 font-arcade text-xs font-bold uppercase tracking-wider text-slate-200 transition-colors hover:bg-[#1f2a38] active:scale-[0.99]"
                  >
                    TELA INICIAL
                  </button>
                )}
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
