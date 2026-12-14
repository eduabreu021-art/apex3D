import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Car,
  Trophy,
  MapPin,
  Lock,
  CheckCircle2,
  Star,
  AlertTriangle,
  RotateCcw,
  Sparkles,
  Timer,
  HelpCircle,
} from 'lucide-react';
import { TacticalManualContent } from './TacticalManualModal';
import { drawCarExclusiveOverlay, DROP_SHADOW_OFFSET_X, DROP_SHADOW_OFFSET_Y } from '../game/artDirection';
import {
  ALL_30_TRACK_IDS,
  CAR_DOSSIER_CATALOG,
  computeCareerRank,
  computeOverallCompletionPct,
  getCarMastery,
  getFavoriteCar,
} from '../game/carDossier';
import { loadStageRecords } from '../game/menuState';
import { getSpriteBank } from '../game/sprites';
import {
  ALL_CARS,
  CAR_SPECS,
  getActForStage,
  getTrackConfig,
  isBonusTrackId,
} from '../game/stages';
import {
  CareerStats,
  formatPtNumber,
  LEGENDARY_CAR_TOTAL,
  loadCareerStats,
  resetCareerStats,
} from '../game/stats';
import {
  clearAllTrackGhosts,
  formatTimeAttackClock,
  loadAllTrackGhosts,
  TrackGhostMap,
} from '../game/timeAttack';
import { CarId } from '../game/types';
import {
  isCarUnlocked,
  loadUnlockState,
  resetUnlockState,
  UnlockState,
} from '../game/unlocks';

type DossierTab = 'cars' | 'career' | 'tracks' | 'manual';

interface DossierModalProps {
  open: boolean;
  tutorialEnabled?: boolean;
  onToggleTutorial?: () => void;
  onClose: () => void;
  onUiToggleSound?: () => void;
  onResetAllData?: () => void;
}

const MiniSegmentedMeter: React.FC<{ filled: number; total?: number; accent?: 'amber' | 'cyan' | 'emerald' }> = ({
  filled,
  total = 8,
  accent = 'amber',
}) => {
  const clamped = Math.max(1, Math.min(total, Math.round(filled)));
  const activeColor =
    accent === 'cyan'
      ? 'bg-cyan-400 shadow-[0_0_5px_rgba(34,211,238,0.45)]'
      : accent === 'emerald'
      ? 'bg-emerald-400 shadow-[0_0_5px_rgba(52,211,153,0.45)]'
      : 'bg-amber-400 shadow-[0_0_5px_rgba(251,191,36,0.45)]';

  return (
    <div className="flex items-center gap-1" aria-hidden="true">
      {Array.from({ length: total }).map((_, i) => (
        <span
          key={i}
          className={`h-2 w-2 rounded-[2px] transition-colors ${
            i < clamped ? activeColor : 'bg-white/[0.1]'
          }`}
        />
      ))}
    </div>
  );
};

const CarTopDownBlueprint: React.FC<{ carId: CarId; locked: boolean; size?: 'lg' | 'sm' }> = ({
  carId,
  locked,
  size = 'lg',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [boxSize, setBoxSize] = useState<{ w: number; h: number }>({
    w: size === 'lg' ? 380 : 48,
    h: size === 'lg' ? 148 : 64,
  });

  useEffect(() => {
    if (size === 'sm') {
      setBoxSize({ w: 48, h: 64 });
      return;
    }
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      const nextW = Math.max(200, Math.round(rect.width));
      const nextH = Math.max(132, Math.round(rect.height));
      setBoxSize((prev) => (prev.w === nextW && prev.h === nextH ? prev : { w: nextW, h: nextH }));
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [size]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const bank = getSpriteBank();
    const sprite = bank.playerCars[carId]?.normal ?? bank.playerCars.apex_gt96.normal;

    let rafId = 0;
    const startMs = performance.now();

    const renderFrame = (nowMs: number) => {
      const t = (nowMs - startMs) / 1000;
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);
      ctx.imageSmoothingEnabled = false;

      // Clean Dark Blueprint Surface
      ctx.fillStyle = locked ? '#080d1a' : '#071526';
      ctx.fillRect(0, 0, w, h);

      ctx.strokeStyle = locked ? 'rgba(248, 113, 113, 0.1)' : 'rgba(56, 189, 248, 0.1)';
      ctx.lineWidth = 1;
      const gridStep = size === 'lg' ? 18 : 10;
      for (let gx = gridStep; gx < w; gx += gridStep) {
        ctx.beginPath();
        ctx.moveTo(gx + 0.5, 0);
        ctx.lineTo(gx + 0.5, h);
        ctx.stroke();
      }
      for (let gy = gridStep; gy < h; gy += gridStep) {
        ctx.beginPath();
        ctx.moveTo(0, gy + 0.5);
        ctx.lineTo(w, gy + 0.5);
        ctx.stroke();
      }

      const cx = Math.round(w / 2);
      const cy = Math.round(h / 2);

      if (size === 'lg') {
        const haloR = Math.min(w, h) * 0.48;
        const halo = ctx.createRadialGradient(cx, cy, 8, cx, cy, haloR);
        halo.addColorStop(
          0,
          locked ? 'rgba(239, 68, 68, 0.16)' : 'rgba(56, 189, 248, 0.22)'
        );
        halo.addColorStop(
          0.6,
          locked ? 'rgba(239, 68, 68, 0.05)' : 'rgba(14, 165, 233, 0.08)'
        );
        halo.addColorStop(1, 'rgba(7, 21, 38, 0)');
        ctx.fillStyle = halo;
        ctx.fillRect(0, 0, w, h);

        // Clean circular telemetry rings
        ctx.strokeStyle = locked ? 'rgba(248, 113, 113, 0.25)' : 'rgba(56, 189, 248, 0.26)';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.arc(cx, cy, Math.round(h * 0.42), 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx, cy, Math.round(h * 0.28), 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = locked ? 'rgba(248, 113, 113, 0.14)' : 'rgba(56, 189, 248, 0.16)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(cx - Math.round(h * 0.48), cy + 0.5);
        ctx.lineTo(cx + Math.round(h * 0.48), cy + 0.5);
        ctx.moveTo(cx + 0.5, cy - Math.round(h * 0.48));
        ctx.lineTo(cx + 0.5, cy + Math.round(h * 0.48));
        ctx.stroke();
      }

      // Strict 1:2 elongated top-down automotive proportion
      const dw = size === 'lg' ? (h >= 150 ? 54 : 48) : 24;
      const dh = dw * 2;
      const dx = Math.round(cx - dw / 2);
      const dy = Math.round(cy - dh / 2);

      if (!locked) {
        const shX = size === 'lg' ? DROP_SHADOW_OFFSET_X : 2;
        const shY = size === 'lg' ? DROP_SHADOW_OFFSET_Y : 3;
        ctx.fillStyle = 'rgba(2, 6, 23, 0.45)';
        ctx.fillRect(dx + shX - 1, dy + shY - 1, dw + 2, dh + 2);

        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(sprite, dx, dy, dw, dh);

        if (size === 'lg') {
          ctx.save();
          ctx.translate(cx, cy);
          ctx.scale(dw / sprite.width, dh / sprite.height);
          drawCarExclusiveOverlay(ctx, carId, t, sprite.width, sprite.height, 0.65);
          ctx.restore();
        }
      } else {
        const scratch = document.createElement('canvas');
        scratch.width = dw;
        scratch.height = dh;
        const sctx = scratch.getContext('2d');
        if (sctx) {
          sctx.imageSmoothingEnabled = false;
          sctx.drawImage(sprite, 0, 0, dw, dh);
          sctx.globalCompositeOperation = 'source-in';
          sctx.fillStyle = '#0f172a';
          sctx.fillRect(0, 0, dw, dh);
          ctx.shadowColor = 'rgba(239, 68, 68, 0.55)';
          ctx.shadowBlur = 6;
          ctx.drawImage(scratch, dx, dy);
          ctx.shadowBlur = 0;
        }
      }

      if (size === 'lg' && !locked) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    renderFrame(performance.now());
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [carId, locked, boxSize, size]);

  if (size === 'sm') {
    return (
      <canvas
        ref={canvasRef}
        width={48}
        height={64}
        aria-hidden="true"
        className={`pixel-canvas block rounded-xl border h-[64px] w-[48px] shrink-0 ${
          locked ? 'border-red-400/40' : 'border-cyan-400/40'
        }`}
      />
    );
  }

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-[138px] sm:h-[148px] overflow-hidden rounded-xl border ${
        locked
          ? 'border-red-400/35 bg-[#080d1a]'
          : 'border-cyan-400/30 bg-[#071526]'
      }`}
    >
      <canvas
        ref={canvasRef}
        width={boxSize.w}
        height={boxSize.h}
        data-testid="dossier-blueprint-canvas"
        aria-hidden="true"
        className="pixel-canvas block h-full w-full"
      />
    </div>
  );
};

export const DossierModal: React.FC<DossierModalProps> = ({
  open,
  tutorialEnabled = true,
  onToggleTutorial,
  onClose,
  onUiToggleSound,
  onResetAllData,
}) => {
  const [activeTab, setActiveTab] = useState<DossierTab>('cars');
  const [selectedCarId, setSelectedCarId] = useState<CarId>('apex_gt96');
  const [careerStats, setCareerStats] = useState<CareerStats>(() => loadCareerStats());
  const [unlocks, setUnlocks] = useState<UnlockState>(() => loadUnlockState());
  const [ghosts, setGhosts] = useState<TrackGhostMap>(() => loadAllTrackGhosts());
  const [stageRecords, setStageRecords] = useState(() => loadStageRecords());
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCareerStats(loadCareerStats());
    setUnlocks(loadUnlockState());
    setGhosts(loadAllTrackGhosts());
    setStageRecords(loadStageRecords());
    setConfirmReset(false);
  }, [open]);

  useEffect(() => {
    if (!confirmReset) return;
    const timer = window.setTimeout(() => setConfirmReset(false), 5000);
    return () => window.clearTimeout(timer);
  }, [confirmReset]);

  const rankProgress = useMemo(
    () => computeCareerRank(careerStats, unlocks),
    [careerStats, unlocks]
  );
  const completionPct = useMemo(
    () => computeOverallCompletionPct(careerStats, unlocks),
    [careerStats, unlocks]
  );
  const favoriteCar = useMemo(() => getFavoriteCar(careerStats), [careerStats]);

  if (!open) return null;

  const selectedCar = CAR_SPECS[selectedCarId] ?? ALL_CARS[0];
  const selectedCarIndex = ALL_CARS.findIndex((c) => c.id === selectedCar.id) + 1;
  const selectedCarUnlocked = isCarUnlocked(selectedCar.id, unlocks);
  const techSheet = CAR_DOSSIER_CATALOG[selectedCar.id];
  const carMastery = getCarMastery(careerStats, selectedCar.id);
  const masteryStars = Math.min(
    10,
    Math.floor(carMastery.distanceKm / 15) + carMastery.wins * 2 + Math.floor(carMastery.takedowns / 5)
  );

  const clearedStageSet = new Set(unlocks.clearedStages);
  const clearedBonusSet = new Set(unlocks.clearedBonusTracks);
  const totalClearedTracks = unlocks.clearedStages.length + unlocks.clearedBonusTracks.length;
  const totalTaRecords = Object.keys(careerStats.timeAttackBestTimes).length;

  const handleResetClick = () => {
    onUiToggleSound?.();
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }
    const emptyStats = resetCareerStats();
    const emptyUnlocks = resetUnlockState();
    clearAllTrackGhosts();
    setCareerStats(emptyStats);
    setUnlocks(emptyUnlocks);
    setGhosts({});
    setStageRecords(loadStageRecords());
    setConfirmReset(false);
    onResetAllData?.();
  };

  const handleTabChange = (tab: DossierTab) => {
    onUiToggleSound?.();
    setConfirmReset(false);
    setActiveTab(tab);
  };

  return (
    <div
      data-testid="stats-modal"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
      className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-[#060c1d]/78 backdrop-blur-md p-2.5 sm:p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="dossier-modal-title"
        data-testid="dossier-modal"
        onClick={(e) => e.stopPropagation()}
        className="relative flex w-full max-w-[720px] h-[92dvh] max-h-[760px] flex-col overflow-hidden rounded-2xl border border-white/14 bg-[#0a1328]/92 backdrop-blur-xl text-left shadow-[0_20px_60px_rgba(0,0,0,0.75)]"
      >
        {/* Subtle Ambient Top Radial Glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 h-56 w-[120%] rounded-full bg-gradient-to-b from-cyan-500/20 via-amber-500/10 to-transparent blur-3xl"
        />

        {/* 1. Unified Frosted Header + Single Clean Close Button + Symmetrical 3-Tab Segmented Selector */}
        <div className="relative z-10 shrink-0 border-b border-white/10 bg-[#081024]/75 px-4 pt-3 pb-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2
                id="dossier-modal-title"
                className="font-arcade text-base sm:text-lg font-extrabold italic uppercase tracking-wider text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.7)] truncate"
              >
                DOSSIÊ AUTOMOTIVO
              </h2>
              <p className="mt-0.5 font-arcade text-xs font-bold uppercase tracking-wider text-cyan-300 tabular-nums">
                {rankProgress.rank} <span className="text-slate-500">·</span> {completionPct}%{' '}
                <span className="text-slate-500">·</span>{' '}
                <span className="text-amber-300">{6 + unlocks.unlockedCars.length}/{ALL_CARS.length} CARROS</span>
              </p>
            </div>

            <button
              type="button"
              data-testid="stats-close-btn"
              onClick={onClose}
              aria-label="Fechar dossiê"
              className="cursor-pointer flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.07] border border-white/15 text-slate-200 transition-all hover:border-amber-300/60 hover:bg-white/[0.14] hover:text-white active:scale-95"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Symmetrical 4-Tab Segmented Control: CARROS | CARREIRA | PISTAS | GUIA */}
          <div
            role="tablist"
            aria-label="Abas do Dossiê"
            className="mt-2.5 grid grid-cols-4 gap-1 rounded-xl bg-[#060c1a]/90 p-1 border border-white/[0.08]"
          >
            {(
              [
                { id: 'cars', label: `${ALL_CARS.length} CARROS`, testId: 'dossier-tab-cars', Icon: Car },
                { id: 'career', label: 'CARREIRA', testId: 'dossier-tab-career', Icon: Trophy },
                { id: 'tracks', label: `${ALL_30_TRACK_IDS.length} PISTAS`, testId: 'dossier-tab-tracks', Icon: MapPin },
                { id: 'manual', label: 'GUIA', testId: 'dossier-tab-manual', Icon: HelpCircle },
              ] as const
            ).map(({ id, label, testId, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={testId}
                  onClick={() => handleTabChange(id)}
                  className={`cursor-pointer flex items-center justify-center gap-1 rounded-lg px-1.5 py-2 font-arcade text-[10.5px] sm:text-xs font-extrabold uppercase tracking-wider transition-all duration-150 truncate ${
                    active
                      ? 'bg-gradient-to-r from-amber-500/35 via-orange-500/25 to-amber-500/20 text-white border border-amber-300/70 shadow-[0_0_14px_rgba(245,158,11,0.25)]'
                      : 'border border-transparent text-slate-300 hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  <Icon
                    className={`h-3.5 w-3.5 shrink-0 ${
                      active ? 'text-amber-300' : 'text-slate-400'
                    }`}
                  />
                  <span className="truncate">{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Main Content Area (No duplicate bottom footer blocking vertical space) */}
        <div className="relative z-10 flex-1 min-h-0 flex flex-col overflow-hidden">
          {/* ABA 1: 30 CARROS (Compact Horizontal Selector on Top + Full Unclipped Vehicle Card Below) */}
          {activeTab === 'cars' && (
            <div
              data-testid="dossier-panel-cars"
              className="flex flex-1 min-h-0 flex-col gap-2.5 p-3.5 overflow-hidden"
            >
              {/* Compact Horizontal Car Selector Strip with Smooth Touch Scroll */}
              <div className="shrink-0 flex items-center gap-2 overflow-x-auto rounded-xl bg-[#070f20]/85 border border-white/12 p-2 shadow-[inset_0_2px_8px_rgba(0,0,0,0.45)]">
                {ALL_CARS.map((car, idx) => {
                  const unlocked = isCarUnlocked(car.id, unlocks);
                  const active = car.id === selectedCar.id;
                  return (
                    <button
                      key={car.id}
                      type="button"
                      data-dossier-car={car.id}
                      aria-pressed={active}
                      onClick={() => {
                        onUiToggleSound?.();
                        setSelectedCarId(car.id);
                      }}
                      className={`cursor-pointer shrink-0 flex items-center gap-2 rounded-lg border px-3 py-2 text-left transition-all duration-150 active:scale-95 ${
                        active
                          ? unlocked
                            ? 'border-amber-300/85 bg-gradient-to-r from-amber-500/30 to-orange-500/20 text-white shadow-[0_0_14px_rgba(245,158,11,0.28)]'
                            : 'border-red-400/80 bg-red-950/60 text-red-100 shadow-[0_0_12px_rgba(239,68,68,0.25)]'
                          : unlocked
                          ? 'border-white/10 bg-white/[0.04] text-slate-200 hover:border-cyan-400/50 hover:bg-white/[0.08]'
                          : 'border-white/[0.06] bg-[#060b18]/75 text-slate-400 hover:border-white/20'
                      }`}
                    >
                      <span
                        className={`font-arcade text-xs font-extrabold tabular-nums ${
                          active ? 'text-amber-300' : 'text-cyan-300/85'
                        }`}
                      >
                        #{String(idx + 1).padStart(2, '0')}
                      </span>

                      <span className="font-arcade text-xs font-extrabold uppercase tracking-wide whitespace-nowrap">
                        {car.name}
                      </span>

                      <span className="ml-0.5 shrink-0">
                        {unlocked ? (
                          <span
                            className={`inline-flex items-center rounded px-1.5 py-0.5 font-arcade text-[10px] font-extrabold ${
                              car.isLegendary
                                ? 'bg-amber-400/20 text-amber-300'
                                : 'bg-emerald-400/20 text-emerald-300'
                            }`}
                          >
                            {car.isLegendary ? '★' : 'OK'}
                          </span>
                        ) : (
                          <Lock className="h-3.5 w-3.5 text-amber-400" />
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Scrollable Complete Car Dossier Card (Zero Truncated Specs or Story) */}
              <div
                data-testid="dossier-car-detail"
                className={`flex-1 min-h-0 overflow-y-auto rounded-2xl border p-3.5 flex flex-col gap-3 ${
                  selectedCarUnlocked
                    ? 'border-white/12 bg-[#0d172e]/80'
                    : 'border-red-500/40 bg-[#140d1c]/85'
                }`}
              >
                {/* Top Header: Full Car Name + Category Badge */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-arcade text-base sm:text-lg font-extrabold italic uppercase tracking-wide text-amber-300">
                    {String(selectedCarIndex).padStart(2, '0')}. {selectedCar.name}
                  </h3>
                  <span className="rounded-lg bg-white/[0.07] border border-white/10 px-2.5 py-1 font-arcade text-[11px] font-extrabold uppercase tracking-wider text-cyan-200">
                    {techSheet.category} · {selectedCar.isLegendary ? 'LENDÁRIO' : 'BASE'}
                  </span>
                </div>

                {/* Clean Blueprint Stage with Centered 1:2 Sprite */}
                <div className="relative">
                  <CarTopDownBlueprint
                    carId={selectedCar.id}
                    locked={!selectedCarUnlocked}
                    size="lg"
                  />
                  {!selectedCarUnlocked && (
                    <div
                      data-testid="confidential-stamp"
                      className="pointer-events-none absolute inset-0 flex items-center justify-center"
                    >
                      <span className="-rotate-6 rounded-lg border border-red-400/80 bg-red-950/90 px-4 py-1.5 text-center font-arcade text-xs font-extrabold uppercase tracking-widest text-red-200 shadow-[0_0_20px_rgba(239,68,68,0.45)]">
                        ARQUIVO CONFIDENCIAL
                      </span>
                    </div>
                  )}
                </div>

                {/* Technical Specs (Aligned 2-Column Layout) + Full Unclipped Story */}
                {!selectedCarUnlocked ? (
                  <div className="rounded-xl border border-red-400/40 bg-red-950/40 p-3.5 flex flex-col gap-1.5">
                    <div className="font-arcade text-xs font-extrabold uppercase tracking-wider text-red-300">
                      REGISTRO LACRADO · BLOQUEADO
                    </div>
                    <div className="font-arcade text-sm font-bold text-amber-200 leading-snug">
                      Desbloqueio: {selectedCar.unlockRequirement ?? 'Complete desafios da Campanha'}
                    </div>
                    <p className="font-arcade text-xs text-slate-300 leading-relaxed">
                      Dados de telemetria, preparação de motor e histórico de pista permanecem lacrados até o desbloqueio deste veículo na Garagem.
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col gap-3">
                    {/* ESPECIFICAÇÕES TÉCNICAS — Clean 2-Column Alignment */}
                    <div className="rounded-xl bg-[#081022]/85 border border-white/10 p-3">
                      <div className="mb-2 font-arcade text-xs font-extrabold italic uppercase tracking-wider text-amber-300">
                        ESPECIFICAÇÕES TÉCNICAS
                      </div>

                      <div className="flex flex-col divide-y divide-white/[0.06] font-arcade text-xs">
                        <div className="flex items-center justify-between gap-3 py-1.5">
                          <span className="font-bold uppercase tracking-wider text-slate-400">
                            CATEGORIA
                          </span>
                          <div className="flex items-center gap-3">
                            <strong className="font-bold text-amber-200 text-right">
                              {techSheet.category}
                            </strong>
                            <MiniSegmentedMeter filled={selectedCar.stats.speed * 0.8} accent="amber" />
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-3 py-1.5">
                          <span className="font-bold uppercase tracking-wider text-slate-400">
                            MOTOR
                          </span>
                          <div className="flex items-center gap-3">
                            <strong className="font-bold text-cyan-200 text-right">
                              {techSheet.engine}
                            </strong>
                            <MiniSegmentedMeter filled={selectedCar.stats.accel * 0.8} accent="cyan" />
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-3 py-1.5">
                          <span className="font-bold uppercase tracking-wider text-slate-400">
                            TRAÇÃO
                          </span>
                          <div className="flex items-center gap-3">
                            <strong className="font-bold text-amber-300 text-right">
                              {techSheet.drivetrainCode}
                            </strong>
                            <MiniSegmentedMeter filled={selectedCar.stats.grip * 0.8} accent="amber" />
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-3 py-1.5">
                          <span className="font-bold uppercase tracking-wider text-slate-400">
                            POTÊNCIA
                          </span>
                          <div className="flex items-center gap-3">
                            <strong className="font-bold text-emerald-300 tabular-nums text-right">
                              {techSheet.powerCv} CV
                            </strong>
                            <MiniSegmentedMeter filled={(techSheet.powerCv / 1100) * 8} accent="emerald" />
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-3 py-1.5">
                          <span className="font-bold uppercase tracking-wider text-slate-400">
                            PESO
                          </span>
                          <div className="flex items-center gap-3">
                            <strong className="font-bold text-slate-100 tabular-nums text-right">
                              {formatPtNumber(techSheet.weightKg)} KG
                            </strong>
                            <MiniSegmentedMeter filled={selectedCar.stats.armor * 0.8} accent="cyan" />
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Full Unclipped Story & Specialty Block */}
                    <div className="rounded-xl bg-[#081022]/85 border border-white/10 p-3 flex flex-col gap-2">
                      <div className="font-arcade text-xs font-extrabold italic uppercase tracking-wider text-cyan-300">
                        HISTÓRICO &amp; PREPARAÇÃO
                      </div>
                      <p className="font-arcade text-xs sm:text-[13px] font-medium leading-relaxed text-slate-100">
                        {techSheet.bio90s}
                      </p>
                      <div className="flex items-center gap-2 border-t border-white/10 pt-2 font-arcade text-xs font-bold text-amber-300">
                        <Sparkles className="h-3.5 w-3.5 shrink-0" />
                        <span>ESPECIALIDADE: {techSheet.specialty}</span>
                      </div>
                    </div>
                  </div>
                )}

                {/* Pilot Mastery Card */}
                <div className="rounded-xl bg-[#081022]/85 border border-white/10 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-arcade text-xs font-extrabold italic uppercase tracking-wider text-amber-300">
                      MAESTRIA DO PILOTO
                    </span>
                    <div className="flex items-center gap-2.5 font-arcade text-xs font-bold text-slate-200 tabular-nums">
                      <span>
                        KM: <strong className="text-cyan-300">{carMastery.distanceKm.toFixed(1)}</strong>
                      </span>
                      <span className="text-slate-600">·</span>
                      <span>
                        VITÓRIAS: <strong className="text-amber-300">{carMastery.wins}</strong>
                      </span>
                      <span className="text-slate-600">·</span>
                      <span>
                        TAKEDOWNS: <strong className="text-rose-300">{carMastery.takedowns}</strong>
                      </span>
                    </div>
                  </div>

                  <div className="mt-2 flex items-center justify-between gap-3">
                    <div className="h-2 flex-1 rounded-full bg-white/[0.08] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-amber-500 via-orange-400 to-yellow-300 transition-all"
                        style={{ width: `${Math.min(100, masteryStars * 10)}%` }}
                      />
                    </div>
                    <div className="flex items-center gap-0.5 text-xs leading-none" aria-hidden="true">
                      {Array.from({ length: 10 }).map((_, idx) => (
                        <span
                          key={idx}
                          className={idx < masteryStars ? 'text-amber-400' : 'text-slate-700'}
                        >
                          ★
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ABA 2: CARREIRA (Unified Rank + Progress Card, 2x4 Stats Grid, Favorite Car, Discreet Reset at Bottom) */}
          {activeTab === 'career' && (
            <div
              data-testid="dossier-panel-career"
              className="flex-1 min-h-0 overflow-y-auto p-3.5 flex flex-col gap-3"
            >
              {/* Unified Rank + Overall Completion Card (No Double Borders) */}
              <div className="rounded-2xl bg-[#0d172e]/85 border border-white/12 p-3.5 flex flex-col gap-3 shadow-[0_6px_20px_rgba(0,0,0,0.3)]">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <span className="font-arcade text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      PATENTE DE CARREIRA
                    </span>
                    <div className="mt-0.5 flex items-baseline gap-2">
                      <div
                        data-testid="career-rank-label"
                        className="font-arcade text-lg sm:text-xl font-extrabold italic uppercase tracking-wide text-amber-300"
                      >
                        {rankProgress.rank}
                      </div>
                      <span className="rounded-md bg-white/[0.07] px-2 py-0.5 font-arcade text-xs font-extrabold text-cyan-300 tabular-nums">
                        {rankProgress.points} PTS
                      </span>
                    </div>
                  </div>

                  <div className="text-right">
                    <span className="font-arcade text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      CONCLUSÃO GERAL
                    </span>
                    <div
                      data-testid="career-completion-pct"
                      className="mt-0.5 font-arcade text-lg sm:text-xl font-extrabold text-cyan-300 tabular-nums"
                    >
                      {completionPct}%
                    </div>
                  </div>
                </div>

                {/* Progress Bar + Next Rank Hint */}
                <div className="flex flex-col gap-1.5">
                  <div className="h-2.5 w-full rounded-full bg-[#060c1a] overflow-hidden border border-white/[0.08]">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-amber-500 via-cyan-400 to-emerald-400 transition-all"
                      style={{ width: `${rankProgress.progressToNextPct}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between font-arcade text-xs font-semibold text-slate-300">
                    <span>
                      {rankProgress.nextRank
                        ? `Próxima patente: ${rankProgress.nextRank}`
                        : 'PATENTE MÁXIMA ALCANÇADA'}
                    </span>
                    <span className="tabular-nums font-bold text-amber-200">
                      {rankProgress.progressToNextPct}%
                    </span>
                  </div>
                  <p className="font-arcade text-xs text-slate-400 leading-snug">
                    {rankProgress.nextHint}
                  </p>
                </div>

                {/* Symmetrical 3-Column Summary: Lendários / Pistas / Time Atk */}
                <div className="grid grid-cols-3 gap-2 pt-1">
                  <div className="rounded-xl bg-[#081022]/90 border border-white/[0.08] px-2.5 py-2 text-center">
                    <div className="font-arcade text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      LENDÁRIOS
                    </div>
                    <div className="mt-0.5 font-arcade text-sm sm:text-base font-extrabold text-violet-300 tabular-nums">
                      {unlocks.unlockedCars.length}/{LEGENDARY_CAR_TOTAL}
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#081022]/90 border border-white/[0.08] px-2.5 py-2 text-center">
                    <div className="font-arcade text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      PISTAS
                    </div>
                    <div className="mt-0.5 font-arcade text-sm sm:text-base font-extrabold text-emerald-300 tabular-nums">
                      {totalClearedTracks}/{ALL_30_TRACK_IDS.length}
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#081022]/90 border border-white/[0.08] px-2.5 py-2 text-center">
                    <div className="font-arcade text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      TIME ATK
                    </div>
                    <div className="mt-0.5 font-arcade text-sm sm:text-base font-extrabold text-cyan-300 tabular-nums">
                      {totalTaRecords}/{ALL_30_TRACK_IDS.length}
                    </div>
                  </div>
                </div>
              </div>

              {/* 2x4 Career Telemetry Grid with Large Tabular Numbers */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  {
                    label: 'KM TOTAIS',
                    value: `${careerStats.totalDistanceKm.toFixed(1)} km`,
                    accent: 'text-emerald-300',
                  },
                  {
                    label: 'VEL. MÁXIMA',
                    value: `${careerStats.maxSpeedKmh} km/h`,
                    accent: 'text-cyan-300',
                  },
                  {
                    label: 'TAKEDOWNS',
                    value: formatPtNumber(careerStats.takedownsAndPileups),
                    accent: 'text-amber-300',
                  },
                  {
                    label: 'FINAS (+NOS)',
                    value: formatPtNumber(careerStats.nearMisses),
                    accent: 'text-sky-300',
                  },
                  {
                    label: 'FUGAS 5★',
                    value: `${careerStats.police5StarEscapes}`,
                    accent: 'text-rose-300',
                  },
                  {
                    label: 'STUNT FLIPS 360°',
                    value: `${careerStats.perfectStuntFlips}`,
                    accent: 'text-yellow-300',
                  },
                  {
                    label: 'RIVAIS & NÊMESIS',
                    value: `${careerStats.rivalsDefeated + careerStats.nemesesDefeated}`,
                    accent: 'text-orange-300',
                  },
                  {
                    label: 'RECORDE PTS',
                    value: formatPtNumber(careerStats.highScore),
                    accent: 'text-pink-300',
                  },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="rounded-xl bg-[#0d172e]/75 border border-white/10 px-3 py-2.5 flex flex-col justify-between"
                  >
                    <div className="font-arcade text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      {stat.label}
                    </div>
                    <div
                      className={`mt-1 font-arcade text-sm sm:text-base font-extrabold tabular-nums ${stat.accent}`}
                    >
                      {stat.value}
                    </div>
                  </div>
                ))}
              </div>

              {/* Clean Favorite Car Card */}
              <div className="rounded-2xl bg-[#0d172e]/80 border border-white/12 p-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {favoriteCar && (
                    <CarTopDownBlueprint carId={favoriteCar.carId} locked={false} size="sm" />
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-arcade text-[11px] font-extrabold uppercase tracking-wider text-amber-300">
                      <Star className="h-3.5 w-3.5 shrink-0" />
                      <span>CARRO FAVORITO</span>
                    </div>
                    {favoriteCar ? (
                      <>
                        <div className="mt-0.5 font-arcade text-sm sm:text-base font-extrabold uppercase text-white truncate">
                          {CAR_SPECS[favoriteCar.carId]?.name ?? favoriteCar.carId}
                        </div>
                        <div className="mt-0.5 font-arcade text-xs font-semibold text-slate-300 tabular-nums">
                          {favoriteCar.mastery.distanceKm.toFixed(1)} km · {favoriteCar.mastery.wins}{' '}
                          vitórias · {favoriteCar.mastery.takedowns} Takedowns
                        </div>
                      </>
                    ) : (
                      <div className="mt-0.5 font-arcade text-xs font-medium text-slate-300">
                        Complete corridas para registrar seu veículo favorito na carreira.
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Discreet Safe Reset Action Isolated at the Bottom of Career Scroll */}
              <div className="mt-1 pt-2 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-2">
                <span className="font-arcade text-xs text-slate-400">
                  Zona de manutenção do perfil local
                </span>

                <div className="flex items-center gap-2">
                  {confirmReset && (
                    <button
                      type="button"
                      onClick={() => setConfirmReset(false)}
                      className="cursor-pointer rounded-xl bg-white/[0.07] border border-white/15 px-3 py-1.5 font-arcade text-xs font-bold text-slate-200 hover:bg-white/[0.12]"
                    >
                      Cancelar
                    </button>
                  )}

                  <button
                    type="button"
                    data-testid="stats-reset-btn"
                    onClick={handleResetClick}
                    className={`cursor-pointer flex items-center gap-1.5 rounded-xl border px-3.5 py-1.5 font-arcade text-xs font-extrabold uppercase tracking-wider transition-all ${
                      confirmReset
                        ? 'border-red-400 bg-red-600/90 text-white shadow-[0_0_16px_rgba(239,68,68,0.45)]'
                        : 'border-red-400/35 bg-red-500/12 text-red-300 hover:border-red-400/60 hover:bg-red-500/20'
                    }`}
                  >
                    {confirmReset ? (
                      <>
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        <span>CONFIRMAR?</span>
                      </>
                    ) : (
                      <>
                        <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                        <span>Zerar Dados de Carreira</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ABA 3: 30 PISTAS (25 Campanha em 5 Atos + 5 Especiais) */}
          {activeTab === 'tracks' && (
            <div
              data-testid="dossier-panel-tracks"
              className="flex-1 min-h-0 overflow-y-auto p-3.5 flex flex-col gap-2"
            >
              {ALL_30_TRACK_IDS.map((tid) => {
                const track = getTrackConfig(tid);
                const special = isBonusTrackId(tid);
                const actMeta = !special ? getActForStage(tid) : null;
                const code = special
                  ? `E${String(track.trackNumber).padStart(2, '0')}`
                  : `S${String(track.campaignOrder ?? tid).padStart(2, '0')}`;
                const completed = special
                  ? clearedBonusSet.has(tid)
                  : clearedStageSet.has(tid);
                const bestScore = Math.max(
                  careerStats.trackHighScores?.[tid] ?? 0,
                  !special ? stageRecords[tid] ?? 0 : 0
                );
                const bestTaSec =
                  careerStats.timeAttackBestTimes?.[tid] ?? ghosts[String(tid)]?.bestTimeSec;
                const hasGhost = Boolean(ghosts[String(tid)]);

                return (
                  <div
                    key={String(tid)}
                    data-dossier-track={String(tid)}
                    className="rounded-xl bg-[#0d172e]/80 border border-white/12 px-3.5 py-2.5 flex flex-col gap-1.5 transition-colors hover:border-white/20 hover:bg-[#111e3a]/85"
                  >
                    {/* Line 1: Code + FULL Circuit Name (no truncation) on Left + Status Badge on Right */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-baseline gap-2 min-w-0">
                        <span
                          className={`rounded px-1.5 py-0.5 font-arcade text-[11px] font-extrabold tabular-nums shrink-0 ${
                            special
                              ? 'bg-[#8A1538]/30 text-rose-200 border border-[#8A1538]/60'
                              : 'bg-cyan-500/15 text-cyan-300 border border-cyan-400/25'
                          }`}
                        >
                          {code}
                        </span>
                        <span className="font-arcade text-sm font-extrabold uppercase tracking-wide text-white leading-snug">
                          {track.name}
                        </span>
                      </div>

                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-arcade text-[10px] font-extrabold uppercase tracking-wider shrink-0 ${
                          completed
                            ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/45'
                            : 'bg-slate-800/90 text-slate-400 ring-1 ring-white/10'
                        }`}
                      >
                        {completed && <CheckCircle2 className="h-3 w-3 shrink-0" />}
                        <span>{completed ? 'CONCLUÍDA' : 'PENDENTE'}</span>
                      </span>
                    </div>

                    {/* Line 2: Act/Special + Location on Left + High Score & Time Attack on Right */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 border-t border-white/[0.06]">
                      <span className="font-arcade text-xs font-medium text-slate-300">
                        {special
                          ? `ESPECIAL · ${track.location.toUpperCase()} · ★${track.maxStars}`
                          : `${actMeta?.label ?? 'ATO I'} · ${track.location.toUpperCase()} · ★${track.maxStars}`}
                      </span>

                      <div className="flex items-center gap-3 font-arcade text-xs font-bold tabular-nums">
                        <span className="text-slate-400">
                          PTS:{' '}
                          <strong className="text-amber-300">
                            {bestScore > 0 ? formatPtNumber(bestScore) : '—'}
                          </strong>
                        </span>

                        <span className="text-slate-600">·</span>

                        <span className="flex items-center gap-1 text-slate-400">
                          <Timer className="h-3.5 w-3.5 text-cyan-300 shrink-0" />
                          <strong className={bestTaSec ? 'text-cyan-300' : 'text-slate-500'}>
                            {bestTaSec ? formatTimeAttackClock(bestTaSec) : '--:--.--'}
                          </strong>
                          {hasGhost && (
                            <span
                              title="Fantasma 10 Hz salvo"
                              className="ml-0.5 rounded bg-cyan-500/20 border border-cyan-400/40 px-1 py-0.2 font-arcade text-[10px] font-extrabold text-cyan-200"
                            >
                              G
                            </span>
                          )}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* ABA 4: GUIA / MANUAL TÁTICO */}
          {activeTab === 'manual' && (
            <div
              data-testid="dossier-panel-manual"
              className="flex flex-1 min-h-0 flex-col p-3.5 overflow-hidden"
            >
              <TacticalManualContent
                tutorialEnabled={tutorialEnabled}
                onToggleTutorial={() => {
                  onUiToggleSound?.();
                  onToggleTutorial?.();
                }}
                onUiToggleSound={onUiToggleSound}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
