import React, { useEffect, useRef, useState } from 'react';
import {
  Music,
  SkipBack,
  SkipForward,
  Upload,
  Gauge,
  Trash2,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import { RadioStateSnapshot } from '../game/audio';
import {
  HudBannerTone,
  subscribeHudBannerClear,
  subscribeHudBannerEvents,
} from '../game/engine';
import { formatCareerTime } from '../game/stats';
import {
  buildRaceBriefing,
  RACE_BRIEFING_DURATION_SEC,
} from '../game/tacticalGuide';
import { formatSplitDeltaSec } from '../game/theRunRanking';
import { formatGhostDelta, formatTimeAttackClock } from '../game/timeAttack';
import { HudSnapshot } from '../game/types';

interface RadioOnAirToastProps {
  trackTitle: string | null;
  trackChangeSeq: number;
  bgmMuted: boolean;
  hidden?: boolean;
}

export const RadioOnAirToast: React.FC<RadioOnAirToastProps> = ({
  trackTitle,
  trackChangeSeq,
  bgmMuted,
  hidden = false,
}) => {
  const [visible, setVisible] = useState(false);
  const [displayTitle, setDisplayTitle] = useState<string | null>(null);
  const lastSeqRef = useRef(0);
  const hideTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (bgmMuted) {
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
      setVisible(false);
    }
  }, [bgmMuted]);

  useEffect(() => {
    if (trackChangeSeq <= 0 || trackChangeSeq === lastSeqRef.current) return;
    lastSeqRef.current = trackChangeSeq;
    if (!trackTitle || bgmMuted) return;

    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
    }
    setDisplayTitle(trackTitle);
    setVisible(true);
    hideTimerRef.current = window.setTimeout(() => {
      hideTimerRef.current = null;
      setVisible(false);
    }, 3000);
  }, [trackChangeSeq, trackTitle, bgmMuted]);

  useEffect(() => {
    return () => {
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
      }
    };
  }, []);

  if (hidden || !visible || !displayTitle) return null;

  return (
    <div
      data-testid="radio-on-air-toast"
      role="status"
      aria-live="polite"
      className="pointer-events-none absolute top-14 left-3 z-40 max-w-[min(240px,88vw)] animate-in fade-in slide-in-from-left-2 duration-200"
    >
      <div className="relative overflow-hidden border-[3px] border-black bg-[#FFFDF7] text-black shadow-[4px_4px_0_#000]">
        <div className="flex items-center justify-between gap-2 bg-black px-2 py-0.5 text-white">
          <div className="flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rounded-full bg-red-500 animate-pulse" />
            <span className="font-arcade text-[8.5px] font-black uppercase tracking-[0.14em] text-amber-300">
              BGM // ON AIR
            </span>
          </div>
          <Music className="h-2.5 w-2.5 text-white shrink-0" aria-hidden="true" />
        </div>
        <div className="flex items-center gap-2 px-2.5 py-1.5">
          <div className="h-5 w-1.5 shrink-0 bg-red-600 border border-black" aria-hidden="true" />
          <span className="font-arcade text-[10px] font-black uppercase tracking-wide text-black truncate">
            {displayTitle}
          </span>
        </div>
      </div>
    </div>
  );
};

const HUD_BANNER_DURATION_MS = 1050;
const HUD_BANNER_FADEOUT_MS = 250;
const HUD_BANNER_MAX_QUEUE = 1;

interface QueuedHudBanner {
  id: number;
  key: string;
  text: string;
  tone: HudBannerTone;
  priority: number;
  startedAtMs?: number;
}

interface HudBannerQueueState {
  active: QueuedHudBanner | null;
  queue: QueuedHudBanner[];
}

function getHudBannerPriority(key: string, tone: HudBannerTone): number {
  if (
    tone === 'danger' ||
    key.includes('CARRO REPARADO') ||
    key.includes('NITRO CHAIN') ||
    key.includes('VÁCUO +VEL') ||
    key.includes('VACUO +VEL') ||
    key.includes('CHECKPOINT') ||
    key.includes('TAKEDOWN')
  ) {
    return 3;
  }
  if (
    tone === 'gain' ||
    key.includes('FINA') ||
    key.includes('NOS') ||
    key.includes('VÁCUO') ||
    key.includes('VACUO')
  ) {
    return 2;
  }
  return 1;
}

function enqueueBannerToQueueState(
  prev: HudBannerQueueState,
  text: string,
  tone: HudBannerTone,
  id: number,
  nowMs: number
): HudBannerQueueState {
  const cleaned = text.trim();
  if (!cleaned) return prev;
  const key = cleaned.toUpperCase();
  const priority = getHudBannerPriority(key, tone);

  // Deduplication: refresh active banner timer if identical event repeats
  if (prev.active && prev.active.key === key) {
    return {
      active: { ...prev.active, id, text: cleaned, tone, priority, startedAtMs: nowMs },
      queue: prev.queue,
    };
  }

  // Empty slot: display immediately
  if (!prev.active) {
    return {
      active: { id, key, text: cleaned, tone, priority, startedAtMs: nowMs },
      queue: [],
    };
  }

  // Higher or equal priority immediately replaces the single active slot (no stacking/backlog lag)
  if (priority >= prev.active.priority) {
    return {
      active: { id, key, text: cleaned, tone, priority, startedAtMs: nowMs },
      queue: prev.queue.filter((item) => item.priority > priority).slice(-HUD_BANNER_MAX_QUEUE),
    };
  }

  // Lower priority alternates once the current high-priority badge finishes (keep at most 1 queued)
  if (prev.queue.length > 0 && prev.queue[prev.queue.length - 1].key === key) {
    return prev;
  }
  const nextQueue = [{ id, key, text: cleaned, tone, priority }];
  return {
    active: prev.active,
    queue: nextQueue.slice(-HUD_BANNER_MAX_QUEUE),
  };
}

function useHudBannerQueue(hud: HudSnapshot): {
  active: QueuedHudBanner | null;
  opacity: number;
} {
  const [state, setState] = useState<HudBannerQueueState>({ active: null, queue: [] });
  const [opacity, setOpacity] = useState<number>(0);
  const localIdRef = useRef<number>(100000);
  const lastSplitSigRef = useRef<string>('');
  const isPlayingRef = useRef<boolean>(hud.phase === 'playing');
  isPlayingRef.current = hud.phase === 'playing';

  // Clear queue whenever leaving active gameplay
  useEffect(() => {
    if (hud.phase !== 'playing') {
      lastSplitSigRef.current = '';
      setState({ active: null, queue: [] });
      setOpacity(0);
    }
  }, [hud.phase]);

  // Subscribe to gameplay temporary alerts (CONE!, CHECKPOINT!, bonuses, etc.)
  useEffect(() => {
    const unsubEvents = subscribeHudBannerEvents((ev) => {
      if (!isPlayingRef.current) return;
      const now = performance.now();
      setState((prev) => enqueueBannerToQueueState(prev, ev.text, ev.tone, ev.id, now));
    });
    const unsubClear = subscribeHudBannerClear(() => {
      lastSplitSigRef.current = '';
      setState({ active: null, queue: [] });
      setOpacity(0);
    });
    return () => {
      unsubEvents();
      unsubClear();
    };
  }, []);

  // Route Checkpoint split flash into the exact same 1-at-a-time HUD queue
  useEffect(() => {
    if (
      hud.phase !== 'playing' ||
      hud.mode !== 'arcade' ||
      Boolean(hud.bonusTrackId) ||
      !hud.splitFlashActive ||
      !hud.lastSplit
    ) {
      return;
    }
    const sig = `${hud.stageId}:${hud.lastSplit.cp}:${hud.lastSplit.deltaMs}`;
    if (sig === lastSplitSigRef.current) return;
    lastSplitSigRef.current = sig;

    const ahead = hud.lastSplit.deltaMs <= 0;
    const text = `CHECKPOINT ${hud.lastSplit.cp}/2 · ${formatSplitDeltaSec(hud.lastSplit.deltaMs)}`;
    const now = performance.now();
    const id = localIdRef.current++;
    setState((prev) =>
      enqueueBannerToQueueState(prev, text, ahead ? 'gain' : 'danger', id, now)
    );
  }, [hud.phase, hud.mode, hud.bonusTrackId, hud.splitFlashActive, hud.lastSplit, hud.stageId]);

  // Drive smooth 1200ms timer with 300ms fade-out and automatic pop of next queued item
  useEffect(() => {
    if (!state.active) {
      setOpacity(0);
      return;
    }
    const startedAt = state.active.startedAtMs ?? performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const elapsed = now - startedAt;
      if (elapsed >= HUD_BANNER_DURATION_MS) {
        setState((prev) => {
          if (prev.queue.length === 0) {
            return { active: null, queue: [] };
          }
          const [next, ...rest] = prev.queue;
          return {
            active: { ...next, startedAtMs: now },
            queue: rest,
          };
        });
        return;
      }

      const fadeStart = HUD_BANNER_DURATION_MS - HUD_BANNER_FADEOUT_MS;
      if (elapsed > fadeStart) {
        const remaining = HUD_BANNER_DURATION_MS - elapsed;
        setOpacity(Math.max(0, Math.min(1, remaining / HUD_BANNER_FADEOUT_MS)));
      } else {
        setOpacity(1);
      }
      rafId = requestAnimationFrame(tick);
    };

    setOpacity(1);
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [state.active]);

  return { active: state.active, opacity };
}

const HudBannerQueueBar: React.FC<{
  active: QueuedHudBanner | null;
  opacity: number;
  slipstreamActive?: boolean;
}> = ({ active, opacity, slipstreamActive = false }) => {
  const showBanner = Boolean(active && opacity > 0.01);
  const showSlipstream = !showBanner && slipstreamActive;

  if (!showBanner && !showSlipstream) {
    return null;
  }

  if (showSlipstream) {
    return (
      <div
        data-testid="hud-banner-queue-slot"
        aria-live="polite"
        className="pointer-events-none flex w-full items-center justify-center px-2 mt-0.5"
      >
        <div
          data-testid="hud-slipstream-badge"
          className="inline-flex h-[18px] max-w-[240px] items-center gap-1.5 overflow-hidden rounded-full border border-sky-400/80 bg-slate-950/85 pr-2.5 pl-0 shadow-sm"
        >
          <span className="h-full w-1 shrink-0 bg-sky-400" aria-hidden="true" />
          <span className="truncate font-arcade text-[9px] font-bold uppercase tracking-[0.06em] leading-none text-sky-200 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
            VÁCUO +NOS
          </span>
        </div>
      </div>
    );
  }

  const toneClasses =
    active?.tone === 'danger'
      ? {
          border: 'border-rose-500/80',
          accent: 'bg-rose-500',
          text: 'text-rose-200',
        }
      : active?.tone === 'gain'
      ? {
          border: 'border-emerald-500/80',
          accent: 'bg-emerald-400',
          text: 'text-emerald-200',
        }
      : {
          border: 'border-amber-400/75',
          accent: 'bg-amber-400',
          text: 'text-slate-100',
        };

  return (
    <div
      data-testid="hud-banner-queue-slot"
      aria-live="polite"
      className="pointer-events-none flex w-full items-center justify-center px-2 mt-0.5"
    >
      <div
        key={active!.id}
        data-testid="hud-banner-active"
        style={{ opacity }}
        className={`inline-flex h-[18px] max-w-[240px] items-center gap-1.5 overflow-hidden rounded-full border bg-slate-950/85 pr-2.5 pl-0 shadow-sm ${toneClasses.border}`}
      >
        <span className={`h-full w-1 shrink-0 ${toneClasses.accent}`} aria-hidden="true" />
        <span
          className={`truncate font-arcade text-[9px] font-bold uppercase tracking-[0.06em] leading-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] ${toneClasses.text}`}
        >
          {active!.text}
        </span>
      </div>
    </div>
  );
};

const RaceStartBriefingCard: React.FC<{ hud: HudSnapshot }> = ({ hud }) => {
  if (hud.phase !== 'playing' || hud.stageTimeSec > RACE_BRIEFING_DURATION_SEC) {
    return null;
  }
  const briefing = buildRaceBriefing(hud, hud.tutorialEnabled ?? true);
  const badgeCls =
    briefing.primaryTone === 'grena'
      ? 'border-rose-400/50 bg-rose-950/60 text-rose-200'
      : briefing.primaryTone === 'emerald'
      ? 'border-emerald-400/50 bg-emerald-950/60 text-emerald-300'
      : 'border-white/15 bg-slate-900/80 text-slate-100';

  return (
    <div
      data-testid="race-briefing-card"
      className="pointer-events-none mx-auto mt-1.5 flex flex-col items-center gap-1.5 w-full max-w-[276px]"
    >
      {/* Banner principal de título da pista */}
      <div className="w-full overflow-hidden rounded-lg bg-slate-950/85 border border-white/15 px-3 py-1.5 shadow-sm text-center">
        <div className="font-motorsport-title text-[10.5px] uppercase tracking-wider text-white/95 truncate drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
          {briefing.code} · {briefing.trackName}
        </div>

        {briefing.contextualTip && (
          <div
            data-testid="race-briefing-tip"
            className="mt-0.5 font-arcade text-[8.5px] font-semibold leading-tight text-emerald-300/90 truncate drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]"
          >
            DICA: {briefing.contextualTip}
          </div>
        )}
      </div>

      {/* Caixa ALVO #XX posicionada abaixo do banner com espaçamento limpo para nunca sobrepor */}
      {briefing.primaryLabel && (
        <div
          className={`inline-flex items-center rounded-md border px-2.5 py-0.5 font-motorsport-title text-[9px] uppercase tracking-wider leading-none shadow-sm ${badgeCls}`}
        >
          {briefing.primaryLabel}
        </div>
      )}
    </div>
  );
};

const ThinRpmMicroBar: React.FC<{ rpm: number }> = ({ rpm }) => {
  const pct = Math.max(4, Math.min(100, Math.round(rpm * 100)));
  const isRedline = rpm >= 0.88;
  return (
    <div
      aria-label={`RPM ${pct}%`}
      className="mt-1 h-[2.5px] w-14 overflow-hidden rounded-full bg-white/10"
    >
      <div
        className={`h-full transition-all duration-75 ${
          isRedline
            ? 'bg-red-400'
            : rpm >= 0.65
            ? 'bg-amber-300/90'
            : 'bg-slate-200/85'
        }`}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
};

function useBlockTouchMenus(ref: React.RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const onContext = (e: Event) => {
      e.preventDefault();
    };
    const onTouchStart = (e: TouchEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-touch-control="true"]')) {
        e.preventDefault();
      }
    };
    const onTouchMove = (e: TouchEvent) => {
      e.preventDefault();
    };

    el.addEventListener('contextmenu', onContext);
    el.addEventListener('touchstart', onTouchStart, { passive: false });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    return () => {
      el.removeEventListener('contextmenu', onContext);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
    };
  }, [ref]);
}

function formatCompactRaceTimer(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

export function getHpIndicatorStyle(
  hp: number,
  maxHp: number
): { isCritical: boolean; pct: number; barClass: string; textClass: string } {
  const safeMax = Math.max(1, maxHp);
  const ratio = Math.max(0, hp) / safeMax;
  const pct = Math.max(0, Math.min(100, Math.round(ratio * 100)));
  if (ratio < 0.25) {
    return {
      isCritical: true,
      pct,
      barClass: 'bg-red-500',
      textClass: 'text-red-400',
    };
  }
  if (ratio <= 0.5) {
    return {
      isCritical: false,
      pct,
      barClass: 'bg-amber-400',
      textClass: 'text-amber-300',
    };
  }
  return {
    isCritical: false,
    pct,
    barClass: 'bg-emerald-400',
    textClass: 'text-emerald-300',
  };
}

interface GameHudProps {
  hud: HudSnapshot;
  bgmMuted?: boolean;
  sfxMuted?: boolean;
  engineMuted?: boolean;
  crtEnabled?: boolean;
  isFullscreen?: boolean;
  gamepadActive?: boolean;
  centerWarningsOnly?: boolean;
  radioState?: RadioStateSnapshot;
  radioPanelOpen?: boolean;
  onTopHudHeightChange?: (heightPx: number) => void;
  onRadioPanelOpenChange?: (open: boolean) => void;
  onToggleBgm?: () => void;
  onToggleSfx?: () => void;
  onToggleEngineMute?: () => void;
  onToggleFullscreen?: () => void;
  onPrevTrack?: () => void;
  onNextTrack?: () => void;
  onRequestLoadMp3?: () => void;
  onClearRadioList?: () => void;
  onToggleCrt?: () => void;
  onToggleTransmission?: () => void;
  onPause: () => void;
}

export const GameHud: React.FC<GameHudProps> = ({
  hud,
  bgmMuted = false,
  engineMuted = false,
  isFullscreen = false,
  gamepadActive = false,
  centerWarningsOnly = false,
  radioState,
  radioPanelOpen: controlledRadioPanelOpen,
  onTopHudHeightChange,
  onRadioPanelOpenChange,
  onToggleBgm,
  onToggleEngineMute,
  onToggleFullscreen,
  onPrevTrack,
  onNextTrack,
  onRequestLoadMp3,
  onClearRadioList,
  onPause,
}) => {
  const topBarClusterRef = useRef<HTMLDivElement | null>(null);
  const [internalRadioPanelOpen, setInternalRadioPanelOpen] = useState(false);
  const isRadioPanelControlled = controlledRadioPanelOpen !== undefined;
  const radioPanelOpen = isRadioPanelControlled ? controlledRadioPanelOpen : internalRadioPanelOpen;
  const setRadioPanelOpen = (next: boolean | ((prev: boolean) => boolean)) => {
    const resolved = typeof next === 'function' ? next(radioPanelOpen) : next;
    if (!isRadioPanelControlled) {
      setInternalRadioPanelOpen(resolved);
    }
    onRadioPanelOpenChange?.(resolved);
  };
  const bannerQueue = useHudBannerQueue(hud);

  useEffect(() => {
    if (hud.phase !== 'playing' && radioPanelOpen) {
      if (!isRadioPanelControlled) {
        setInternalRadioPanelOpen(false);
      }
      onRadioPanelOpenChange?.(false);
    }
  }, [hud.phase, radioPanelOpen, isRadioPanelControlled, onRadioPanelOpenChange]);

  useEffect(() => {
    return () => {
      onRadioPanelOpenChange?.(false);
    };
  }, [onRadioPanelOpenChange]);
  const isBriefingVisible =
    hud.phase === 'playing' && hud.stageTimeSec <= RACE_BRIEFING_DURATION_SEC;
  const hasRivalBar = hud.mode === 'takedown' && Boolean(hud.rival);
  const hasNemesisBar = Boolean(hud.nemesisHud?.isBonusBoss);

  const hasEvadeBar = Boolean(hud.evadingActive);

  useEffect(() => {
    if (!onTopHudHeightChange) return;
    if (centerWarningsOnly) {
      onTopHudHeightChange(isBriefingVisible ? 116 : 44);
      return;
    }
    const el = topBarClusterRef.current;
    if (!el) {
      onTopHudHeightChange(isBriefingVisible ? 132 : 58);
      return;
    }
    const measuredH = Math.ceil(el.getBoundingClientRect().height) + 12;
    onTopHudHeightChange(Math.max(isBriefingVisible ? 132 : 58, measuredH));
  }, [
    centerWarningsOnly,
    onTopHudHeightChange,
    isBriefingVisible,
    hasRivalBar,
    hasNemesisBar,
    hasEvadeBar,
    Boolean(bannerQueue.active),
    Boolean(hud.slipstreamActive),
  ]);

  const progressPct = Math.round(hud.progress * 100);
  const activeStars =
    hud.mode === 'time_attack'
      ? 0
      : Math.max(hud.wantedLevel, hud.policePursuitActive ? 1 : 0);

  if (centerWarningsOnly) {
    return (
      <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-start pt-1.5 px-3">
        {hud.hudStaticActive && (
          <div
            data-testid="hud-static-glitch"
            aria-label="Interferência eletromagnética no HUD"
            className="sr-only"
          />
        )}
        {hud.policePursuitActive && (
          <div
            data-testid="giroflex-indicator"
            aria-label="Perseguição policial ativa"
            className="sr-only"
          />
        )}
        <RaceStartBriefingCard hud={hud} />
        {!isBriefingVisible && (
          <HudBannerQueueBar
            active={bannerQueue.active}
            opacity={bannerQueue.opacity}
            slipstreamActive={Boolean(hud.slipstreamActive)}
          />
        )}
      </div>
    );
  }

  const pHp = hud.playerHp ?? 200;
  const pMax = hud.playerMaxHp ?? 200;
  const hpStyle = getHpIndicatorStyle(pHp, pMax);
  const damageRatio = Math.max(0, Math.min(1, (pMax - Math.max(0, pHp)) / Math.max(1, pMax)));
  const damagePct = Math.max(0, Math.min(100, Math.round(damageRatio * 100)));
  const damageBarClass =
    damagePct >= 75
      ? 'bg-gradient-to-r from-amber-400 via-orange-500 to-red-600'
      : damagePct >= 35
      ? 'bg-gradient-to-r from-amber-400 to-orange-500'
      : 'bg-amber-400';
  const damageTextClass =
    damagePct >= 75
      ? 'text-red-400'
      : damagePct >= 35
      ? 'text-orange-300'
      : 'text-amber-300/95';

  const hasCheckpointCountdown =
    hud.checkpointTimeSec !== null && hud.checkpointTimeSec !== undefined;
  const cpSecs = hasCheckpointCountdown ? Math.max(0, hud.checkpointTimeSec ?? 0) : 0;
  const cpLow = cpSecs <= 8;

  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-between">
      {hud.hudStaticActive && (
        <div
          data-testid="hud-static-glitch"
          aria-label="Interferência eletromagnética no HUD"
          className="sr-only"
        />
      )}
      {hud.policePursuitActive && (
        <div
          data-testid="giroflex-indicator"
          aria-label="Perseguição policial ativa"
          className="sr-only"
        />
      )}

      {/* 1. FAIXA SUPERIOR COMPACTA HORIZONTAL (Rank/KM à esquerda | Cronômetro + Dano/HP no centro | Música, Tela Cheia e Pause à direita) */}
      <div
        ref={topBarClusterRef}
        className="pointer-events-none absolute top-2 inset-x-2.5 sm:inset-x-4 z-20 flex flex-col"
      >
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          {/* TOPO ESQUERDA: Rank + KM em faixa horizontal compacta */}
          <div className="flex items-center justify-start min-w-0">
            <div className="inline-flex items-center gap-2 rounded-lg bg-[#0B0F14]/88 border border-white/15 px-2.5 py-1.5 shadow-sm max-w-full">
              {hud.mode === 'arcade' && !hud.bonusTrackId && hud.liveRank !== undefined ? (
                <span
                  data-testid="hud-the-run-rank"
                  className={`inline-flex items-center gap-1 whitespace-nowrap rounded px-1 py-0.5 font-arcade text-[10.5px] font-bold leading-none tabular-nums transition-colors ${
                    hud.rankPassEvent
                      ? 'bg-emerald-500/35 text-emerald-200 animate-pulse'
                      : hud.rankTarget !== undefined && hud.liveRank <= hud.rankTarget
                      ? 'text-emerald-300'
                      : 'text-amber-300'
                  }`}
                >
                  <span>RANK #{hud.liveRank}</span>
                  {hud.rankPassEvent && (
                    <span
                      data-testid="hud-rank-pass-delta"
                      className="text-[8.5px] text-emerald-300"
                    >
                      #{hud.rankPassEvent.fromRank}→#{hud.rankPassEvent.toRank}
                    </span>
                  )}
                </span>
              ) : hud.mode === 'arcade' && !hud.bonusTrackId && hud.campaignObjective ? (
                <span
                  data-testid="campaign-objective-hud"
                  className={`whitespace-nowrap font-arcade text-[10.5px] font-bold leading-none tabular-nums ${
                    hud.campaignObjective.met
                      ? 'text-emerald-300'
                      : hud.campaignObjective.kind === 'target_time'
                      ? 'text-rose-200'
                      : 'text-amber-300'
                  }`}
                >
                  {hud.campaignObjective.kind === 'finish_1st'
                    ? `POS ${hud.raceTelemetry?.position ?? 1}º/6`
                    : `ALVO ${formatCareerTime(hud.campaignObjective.targetTimeSec ?? 150)}`}
                </span>
              ) : (
                <span className="font-arcade text-[11px] font-bold leading-none tracking-wider text-amber-300 tabular-nums">
                  {hud.score.toString().padStart(6, '0')}
                </span>
              )}

              <span aria-hidden="true" className="h-3 w-px bg-white/15 shrink-0" />

              <span className="whitespace-nowrap font-arcade text-[10.5px] font-bold leading-none text-slate-100 tabular-nums">
                {hud.mode === 'endless'
                  ? `${hud.totalDistanceKm.toFixed(1)} KM`
                  : `${hud.totalDistanceKm.toFixed(1)} KM · ${progressPct}%`}
              </span>
            </div>
          </div>

          {/* TOPO CENTRO: Cronômetro + Barra de Dano / HP juntos numa única faixa limpa */}
          <div className="flex flex-col items-center justify-center">
            <div className="inline-flex items-center gap-2.5 rounded-lg bg-[#0B0F14]/88 border border-white/15 px-3 py-1.5 shadow-sm">
              {/* Cronômetro */}
              <div className="flex items-center gap-1.5">
                {hud.mode === 'time_attack' ? (
                  <div data-testid="time-attack-hud-inline" className="flex items-baseline gap-1.5">
                    <span className="font-arcade text-[13px] font-bold leading-none tracking-wider text-white tabular-nums">
                      {formatTimeAttackClock(hud.stageTimeSec)}
                    </span>
                    {hud.timeAttackHasGhost &&
                      hud.timeAttackDeltaSec !== null &&
                      hud.timeAttackDeltaSec !== undefined && (
                        <span
                          data-testid="time-attack-delta"
                          className={`font-arcade text-[9.5px] font-semibold leading-none tabular-nums ${
                            hud.timeAttackDeltaSec <= 0 ? 'text-emerald-300' : 'text-red-300'
                          }`}
                        >
                          {formatGhostDelta(hud.timeAttackDeltaSec)}
                        </span>
                      )}
                  </div>
                ) : hasCheckpointCountdown ? (
                  <div className="flex items-center gap-1.5">
                    <span className="font-arcade text-[12.5px] font-bold leading-none tracking-wider text-white tabular-nums">
                      {formatCompactRaceTimer(hud.stageTimeSec)}
                    </span>
                    <span
                      data-testid="checkpoint-remaining-hud"
                      className={`font-arcade text-[11px] font-bold leading-none tabular-nums ${
                        cpLow
                          ? 'text-red-400 [animation:pulse_0.5s_ease-in-out_infinite]'
                          : 'text-cyan-200'
                      }`}
                    >
                      {cpSecs.toString().padStart(2, '0')}s
                    </span>
                  </div>
                ) : (
                  <span className="font-arcade text-[13px] font-bold leading-none tracking-wider text-white tabular-nums">
                    {formatCompactRaceTimer(hud.stageTimeSec)}
                  </span>
                )}

                {/* Estrelas de perseguição compactas quando ativas */}
                {activeStars > 0 && (
                  <div
                    data-testid="wanted-hud-bar"
                    aria-label={`Nível de procurado ${activeStars} de 5`}
                    className="hidden sm:flex items-center gap-0.5"
                  >
                    {[1, 2, 3, 4, 5].map((star) => {
                      const active = star <= activeStars;
                      return (
                        <span
                          key={star}
                          className={`text-[8.5px] leading-none ${
                            active
                              ? activeStars >= 4
                                ? 'text-red-400 animate-pulse'
                                : 'text-amber-300'
                              : 'text-white/15'
                          }`}
                        >
                          ★
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>

              <span aria-hidden="true" className="h-3.5 w-px bg-white/15 shrink-0" />

              {/* Barra de Dano / HP */}
              <div
                data-testid="player-hp-bar"
                className={`flex items-center gap-1.5 ${
                  hpStyle.isCritical || damagePct >= 75
                    ? '[animation:pulse_0.5s_ease-in-out_infinite]'
                    : ''
                }`}
              >
                <span
                  data-testid="player-hp-value"
                  className={`whitespace-nowrap font-arcade text-[9.5px] font-bold uppercase tracking-wide leading-none tabular-nums ${damageTextClass}`}
                >
                  DANO {damagePct}%
                </span>
                <div className="h-[5px] w-14 sm:w-20 overflow-hidden rounded-full bg-white/15">
                  <div
                    data-testid="player-hp-fill"
                    className={`h-full transition-all duration-100 ${damageBarClass}`}
                    style={{ width: `${damagePct}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Indicadores finos opcionais (DESPISTANDO / RIVAL / NEMESIS) */}
            {!isBriefingVisible && hud.evadingActive && (
              <div
                data-testid="evading-hud-bar"
                aria-label="Despistando a polícia"
                className="mt-1 flex items-center gap-1 rounded-full bg-[#0B0F14]/88 border border-white/15 px-2 py-0.5"
              >
                <span className="font-arcade text-[7.5px] font-bold uppercase tracking-wider text-sky-300">
                  DESPISTANDO
                </span>
                <div className="h-[2.5px] w-12 overflow-hidden rounded-full bg-white/15">
                  <div
                    data-testid="evading-hud-fill"
                    className="h-full bg-sky-400 transition-all duration-75"
                    style={{
                      width: `${Math.max(
                        4,
                        Math.min(100, Math.round((hud.evadeProgress ?? 0) * 100))
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {!isBriefingVisible && hud.mode === 'takedown' && hud.rival && (
              <div
                data-testid="rival-hud-bar"
                className="mt-1 flex items-center gap-1.5 rounded-full bg-[#0B0F14]/88 border border-white/15 px-2 py-0.5"
              >
                <span className="font-arcade text-[8.5px] font-semibold uppercase tracking-wide text-slate-200/90 truncate max-w-[74px]">
                  {hud.rival.name.split(' (')[0]}
                </span>
                <div className="h-[2.5px] w-12 overflow-hidden rounded-full bg-white/15">
                  <div
                    className="h-full bg-red-400 transition-all duration-100"
                    style={{
                      width: `${Math.max(
                        0,
                        Math.min(100, Math.round((hud.rival.hp / Math.max(1, hud.rival.maxHp)) * 100))
                      )}%`,
                    }}
                  />
                </div>
                <span
                  data-testid="duel-gap-indicator"
                  className={`font-arcade text-[8.5px] font-semibold tabular-nums ${
                    hud.rival.gapMeters <= 0 ? 'text-emerald-300' : 'text-red-300'
                  }`}
                >
                  {hud.rival.gapMeters <= 0
                    ? `+${Math.abs(hud.rival.gapMeters)}m`
                    : `-${hud.rival.gapMeters}m`}
                </span>
              </div>
            )}

            {!isBriefingVisible && hud.nemesisHud?.isBonusBoss && (
              <div
                data-testid="bonus-boss-hud-bar"
                className="mt-1 flex items-center gap-1.5 rounded-full bg-[#0B0F14]/88 border border-white/15 px-2 py-0.5"
              >
                <span className="font-arcade text-[8.5px] font-semibold uppercase tracking-wide text-fuchsia-200/90 truncate max-w-[74px]">
                  {hud.nemesisHud.name}
                </span>
                <div className="h-[2.5px] w-12 overflow-hidden rounded-full bg-white/15">
                  <div
                    className="h-full bg-fuchsia-400 transition-all duration-100"
                    style={{
                      width: `${Math.max(
                        0,
                        Math.min(
                          100,
                          Math.round((hud.nemesisHud.hp / Math.max(1, hud.nemesisHud.maxHp)) * 100)
                        )
                      )}%`,
                    }}
                  />
                </div>
                <span className="font-arcade text-[8.5px] font-semibold text-amber-200/90 tabular-nums">
                  {hud.nemesisHud.hp}
                </span>
              </div>
            )}
          </div>

          {/* TOPO DIREITA: Botões de Música, Tela Cheia e Pause */}
          <div className="flex items-center justify-end gap-1.5">
            {/* Botão Música / Rádio */}
            <button
              type="button"
              tabIndex={-1}
              data-testid="hud-radio-button"
              onClick={(e) => {
                e.currentTarget.blur();
                setRadioPanelOpen((prev) => !prev);
              }}
              aria-label="Abrir rádio e controles de música"
              aria-expanded={radioPanelOpen}
              title="Música / Rádio"
              className={`pointer-events-auto cursor-pointer flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors active:scale-95 shadow-sm ${
                radioPanelOpen
                  ? 'bg-amber-400 border-black text-black'
                  : bgmMuted
                    ? 'bg-[#0B0F14]/86 border-white/15 text-slate-400 hover:text-white'
                    : radioState?.hasTracks
                      ? 'bg-[#0B0F14]/88 border-amber-400/70 text-amber-300 hover:bg-slate-900'
                      : 'bg-[#0B0F14]/88 border-white/15 text-emerald-300 hover:bg-slate-900 hover:text-white'
              }`}
            >
              <Music className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            {/* Botão Tela Cheia (Fullscreen) */}
            <button
              type="button"
              tabIndex={-1}
              data-testid="hud-fullscreen-button"
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleFullscreen?.();
              }}
              aria-pressed={isFullscreen}
              aria-label={isFullscreen ? 'Sair da tela cheia' : 'Ativar tela cheia'}
              title="Tela Cheia"
              className={`pointer-events-auto cursor-pointer flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors active:scale-95 shadow-sm ${
                isFullscreen
                  ? 'bg-sky-950/90 border-sky-400/60 text-sky-200 hover:bg-sky-900'
                  : 'bg-[#0B0F14]/88 border-white/15 text-white/90 hover:bg-slate-900 hover:text-white'
              }`}
            >
              {isFullscreen ? (
                <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>

            {/* Botão Pause */}
            <button
              type="button"
              tabIndex={-1}
              data-testid="hud-pause-button"
              onClick={(e) => {
                e.currentTarget.blur();
                setRadioPanelOpen(false);
                onPause();
              }}
              aria-label="Pausar jogo"
              title="Pausar (P)"
              className="pointer-events-auto cursor-pointer flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0B0F14]/88 border border-white/15 text-white/90 hover:bg-slate-900 hover:text-white active:scale-95 transition-colors shadow-sm"
            >
              <span className="font-arcade text-[11px] font-bold tracking-tighter">
                ||
              </span>
            </button>
          </div>
        </div>

        {/* Briefing da pista no início da corrida + slot único compacto de eventos dinâmicos logo abaixo do cronômetro */}
        <div className="flex flex-col items-center pt-0.5">
          <RaceStartBriefingCard hud={hud} />
          {!isBriefingVisible && (
            <HudBannerQueueBar
              active={bannerQueue.active}
              opacity={bannerQueue.opacity}
              slipstreamActive={Boolean(hud.slipstreamActive)}
            />
          )}
          {hud.phase === 'playing' &&
            !isBriefingVisible &&
            hud.repairBayAheadMeters != null &&
            hud.repairBayAheadMeters > 0 && (
              <div
                data-testid="repair-bay-approach-banner"
                className={`mt-1 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 shadow-sm backdrop-blur-xs ${
                  hud.repairBayUrgent
                    ? 'bg-red-950/85 border-orange-400/80 text-orange-200 [animation:pulse_0.65s_ease-in-out_infinite]'
                    : 'bg-slate-950/75 border-emerald-400/35 text-emerald-200/95'
                }`}
              >
                <span className="font-arcade text-[8.5px] font-bold uppercase tracking-wider tabular-nums">
                  REPARO À FRENTE → DIREITA · {hud.repairBayAheadMeters}m
                </span>
              </div>
            )}
        </div>
      </div>

      {/* Painel suspenso da Rádio centralizado na tela mobile (9:16) sem cortes nas bordas */}
      {radioPanelOpen && (
        <div
          data-testid="hud-radio-popover"
          className="pointer-events-auto absolute left-1/2 -translate-x-1/2 top-14 z-50 w-[92vw] max-w-[min(380px,calc(100%-16px))] border-[3px] border-black bg-[#10161F]/95 p-3 text-white shadow-[4px_4px_0_#000] flex flex-col gap-2.5"
        >
          <div className="flex items-center justify-between gap-2 border-b border-white/15 pb-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <Music className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
              <span className="font-arcade text-[10px] font-bold uppercase tracking-wider text-amber-300 truncate">
                {radioState?.currentTitle ?? "APEX '96 // SYNTH"}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={!radioState?.hasTracks}
                onClick={onPrevTrack}
                aria-label="Faixa anterior"
                className="cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed flex h-7 w-7 items-center justify-center rounded border border-white/20 bg-slate-900 text-white hover:border-amber-400 active:scale-95"
              >
                <SkipBack className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={!radioState?.hasTracks}
                onClick={onNextTrack}
                aria-label="Próxima faixa"
                className="cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed flex h-7 w-7 items-center justify-center rounded border border-white/20 bg-slate-900 text-white hover:border-amber-400 active:scale-95"
              >
                <SkipForward className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <button
            type="button"
            data-testid="hud-load-mp3-btn"
            onClick={() => onRequestLoadMp3?.()}
            className="cursor-pointer flex w-full items-center justify-center gap-2 rounded border border-amber-400/70 bg-amber-500/20 px-3 py-2 font-arcade text-[10px] font-bold uppercase tracking-wide text-amber-200 hover:bg-amber-500/30 hover:text-white active:scale-95 text-center"
          >
            <Upload className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>CARREGAR MP3 DO CELULAR</span>
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onToggleBgm}
              aria-pressed={!bgmMuted}
              className={`cursor-pointer flex items-center justify-center gap-1.5 rounded border px-2.5 py-2 font-arcade text-[9.5px] font-bold uppercase active:scale-95 ${
                bgmMuted
                  ? 'border-slate-700 bg-slate-900/90 text-slate-400'
                  : 'border-emerald-400/60 bg-emerald-500/15 text-emerald-200'
              }`}
            >
              <Music className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{bgmMuted ? 'MÚSICA OFF' : 'MÚSICA ON'}</span>
            </button>
            <button
              type="button"
              onClick={onToggleEngineMute}
              aria-pressed={!engineMuted}
              className={`cursor-pointer flex items-center justify-center gap-1.5 rounded border px-2.5 py-2 font-arcade text-[9.5px] font-bold uppercase active:scale-95 ${
                engineMuted
                  ? 'border-slate-700 bg-slate-900/90 text-slate-400'
                  : 'border-emerald-400/60 bg-emerald-500/15 text-emerald-200'
              }`}
            >
              <Gauge className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{engineMuted ? 'MOTOR OFF' : 'MOTOR ON'}</span>
            </button>
          </div>

          {radioState?.hasLocalTracks && (
            <button
              type="button"
              data-testid="hud-clear-radio-btn"
              onClick={() => onClearRadioList?.()}
              className="cursor-pointer flex w-full items-center justify-center gap-1.5 rounded border border-red-500/35 bg-red-950/35 px-2.5 py-1.5 font-arcade text-[9px] font-bold uppercase tracking-wider text-red-200/90 hover:bg-red-900/45 hover:text-white active:scale-95 transition-colors"
            >
              <Trash2 className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>LIMPAR LISTA</span>
            </button>
          )}
        </div>
      )}
      <div />

      {/* When Gamepad is active (TouchControlsDeck hidden), keep compact bottom-center horizontal telemetry bar */}
      {gamepadActive ? (
        <div className="flex items-end justify-center pb-2">
          <div className="inline-flex items-center gap-3 rounded-lg bg-[#0B0F14]/88 border border-white/15 px-3 py-1.5 shadow-md">
            <div className="flex items-baseline gap-1">
              <span className="font-arcade text-base font-bold text-white tabular-nums leading-none">
                {hud.speedKmh.toString().padStart(3, '0')}
              </span>
              <span className="font-arcade text-[8.5px] font-bold text-cyan-300">KM/H</span>
              <span
                data-testid="speedometer-gear-badge"
                className="ml-1 font-arcade text-[9px] font-bold text-amber-300"
              >
                {hud.gear}
              </span>
            </div>
            <div className="flex flex-col gap-0.5">
              <span className="font-arcade text-[7px] font-bold uppercase tracking-wider text-slate-400 leading-none">
                RPM
              </span>
              <ThinRpmMicroBar rpm={hud.rpm} />
            </div>
            <div className="flex flex-col gap-0.5">
              <div className="flex items-center justify-between gap-2 font-arcade text-[7px] font-bold uppercase leading-none">
                <span className="text-cyan-300">NITRO</span>
                <span className="text-cyan-200 tabular-nums">{Math.round(hud.nos)}%</span>
              </div>
              <div className="h-[4px] w-16 overflow-hidden rounded-full bg-white/15">
                <div
                  className="h-full bg-cyan-400 transition-all duration-75"
                  style={{ width: `${Math.max(0, Math.min(100, Math.round(hud.nos)))}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div />
      )}
    </div>
  );
};

interface LandscapeSidePanelProps {
  hud: HudSnapshot;
  bgmMuted?: boolean;
  sfxMuted?: boolean;
  crtEnabled?: boolean;
  autoGas: boolean;
  gamepadActive: boolean;
  onToggleBgm?: () => void;
  onToggleSfx?: () => void;
  onToggleCrt?: () => void;
  onToggleTransmission?: () => void;
  onToggleAutoGas?: () => void;
  onPause: () => void;
  onControlPress: (key: 'left' | 'right' | 'accelerate' | 'brake', down: boolean) => void;
  onShiftTap: () => void;
  onNitroTap: () => void;
  onJammerTap?: () => void;
}

export const LandscapeLeftHud: React.FC<
  Pick<
    LandscapeSidePanelProps,
    'hud' | 'autoGas' | 'gamepadActive' | 'onToggleTransmission' | 'onToggleAutoGas' | 'onControlPress'
  >
> = ({ hud, gamepadActive, onControlPress }) => {
  const asideRef = useRef<HTMLElement | null>(null);
  useBlockTouchMenus(asideRef);
  const progressPct = Math.round(hud.progress * 100);
  const activeStars =
    hud.mode === 'time_attack'
      ? 0
      : Math.max(hud.wantedLevel, hud.policePursuitActive ? 1 : 0);

  return (
    <aside
      ref={asideRef}
      data-testid="landscape-left-hud"
      onContextMenu={(e) => e.preventDefault()}
      className="flex h-full flex-1 min-w-[140px] max-w-[260px] flex-col justify-between border-r border-white/[0.06] bg-[#0a0d14] px-3.5 py-2.5 touch-none select-none"
    >
      {/* Top Left Minimalist Telemetry */}
      <div className="flex flex-col gap-2.5">
        <div className="flex flex-col">
          <span className="font-arcade text-base font-bold leading-none tracking-wider text-amber-300/95 tabular-nums">
            {hud.score.toString().padStart(6, '0')}
          </span>
          <span className="mt-1 font-arcade text-[10px] font-medium text-slate-400 tabular-nums">
            {hud.mode === 'endless'
              ? `${hud.totalDistanceKm.toFixed(1)} KM`
              : `${hud.totalDistanceKm.toFixed(1)} KM · ${progressPct}%`}
          </span>
          {hud.mode === 'arcade' && !hud.bonusTrackId && hud.liveRank !== undefined ? (
            <div
              data-testid="hud-the-run-rank"
              className={`mt-1.5 inline-flex w-fit items-center gap-1.5 rounded border px-1.5 py-0.5 font-arcade text-[10px] font-bold tabular-nums transition-colors ${
                hud.rankPassEvent
                  ? 'border-[#008B5E] bg-[#008B5E]/30 text-emerald-200 shadow-[0_0_10px_rgba(0,139,94,0.65)] animate-pulse'
                  : hud.rankTarget !== undefined && hud.liveRank <= hud.rankTarget
                  ? 'border-[#008B5E]/75 bg-[#0e1d18] text-emerald-300'
                  : 'border-slate-700/80 bg-[#11171F] text-[#F5F7FA]'
              }`}
            >
              <span>RANK #{hud.liveRank}/100</span>
              {hud.rankPassEvent && (
                <span data-testid="hud-rank-pass-delta" className="text-[9px] text-emerald-300">
                  #{hud.rankPassEvent.fromRank}→#{hud.rankPassEvent.toRank}
                </span>
              )}
            </div>
          ) : hud.mode === 'arcade' && !hud.bonusTrackId && hud.campaignObjective ? (
            <span
              data-testid="campaign-objective-hud"
              className={`mt-1 font-arcade text-[10px] font-bold tabular-nums ${
                hud.campaignObjective.met
                  ? 'text-emerald-300/95'
                  : hud.campaignObjective.kind === 'target_time'
                  ? 'text-rose-300/95'
                  : 'text-slate-200'
              }`}
            >
              {hud.campaignObjective.kind === 'finish_1st'
                ? `POS ${hud.raceTelemetry?.position ?? 1}º/6`
                : `ALVO ${formatCareerTime(hud.campaignObjective.targetTimeSec ?? 150)}`}
            </span>
          ) : null}
        </div>

        <div className="flex flex-col gap-1">
          {hud.mode === 'time_attack' ? (
            <div data-testid="time-attack-hud-inline" className="flex items-baseline gap-2">
              <span className="font-arcade text-sm font-bold leading-none text-white tabular-nums">
                {formatTimeAttackClock(hud.stageTimeSec)}
              </span>
              {hud.timeAttackHasGhost &&
                hud.timeAttackDeltaSec !== null &&
                hud.timeAttackDeltaSec !== undefined && (
                  <span
                    data-testid="time-attack-delta"
                    className={`font-arcade text-[10px] font-semibold leading-none tabular-nums ${
                      hud.timeAttackDeltaSec <= 0 ? 'text-emerald-300' : 'text-red-300'
                    }`}
                  >
                    {formatGhostDelta(hud.timeAttackDeltaSec)}
                  </span>
                )}
            </div>
          ) : hud.checkpointTimeSec !== null && hud.checkpointTimeSec !== undefined ? (
            <div className="flex items-center gap-3">
              <div className="flex flex-col">
                <span className="font-arcade text-[8px] font-semibold uppercase tracking-wider text-slate-400">
                  TEMPO
                </span>
                <span className="font-arcade text-sm font-bold leading-none text-white tabular-nums">
                  {formatCompactRaceTimer(hud.stageTimeSec)}
                </span>
              </div>
              <div data-testid="checkpoint-remaining-hud" className="flex flex-col">
                <span className="font-arcade text-[8px] font-semibold uppercase tracking-wider text-cyan-300/85">
                  RESTANTE
                </span>
                <span
                  className={`font-arcade text-sm font-bold leading-none tabular-nums ${
                    Math.max(0, hud.checkpointTimeSec) <= 8
                      ? 'text-red-400 [animation:pulse_0.5s_ease-in-out_infinite]'
                      : 'text-cyan-200'
                  }`}
                >
                  {Math.max(0, hud.checkpointTimeSec).toString().padStart(2, '0')}s
                </span>
              </div>
            </div>
          ) : (
            <span className="font-arcade text-sm font-bold leading-none text-white tabular-nums">
              {formatCompactRaceTimer(hud.stageTimeSec)}
            </span>
          )}

          <div data-testid="wanted-hud-bar" className="flex items-center gap-1">
            {[1, 2, 3, 4, 5].map((star) => (
              <span
                key={star}
                className={`text-[10px] leading-none ${
                  star <= activeStars
                    ? activeStars >= 4
                      ? 'text-red-400 animate-pulse'
                      : 'text-amber-300'
                    : 'text-white/15'
                }`}
              >
                ★
              </span>
            ))}
          </div>
          {hud.evadingActive && (
            <div
              data-testid="evading-hud-bar"
              aria-label="Despistando a polícia"
              className="mt-1 flex flex-col gap-1"
            >
              <span className="font-arcade text-[9px] font-bold uppercase tracking-wider text-sky-300">
                DESPISTANDO
              </span>
              <div className="h-[3px] w-full overflow-hidden rounded-full bg-white/15">
                <div
                  data-testid="evading-hud-fill"
                  className="h-full bg-sky-400 transition-all duration-75"
                  style={{
                    width: `${Math.max(
                      4,
                      Math.min(100, Math.round((hud.evadeProgress ?? 0) * 100))
                    )}%`,
                  }}
                />
              </div>
            </div>
          )}
        </div>

        {hud.mode === 'takedown' && hud.rival && (
          <div data-testid="rival-hud-bar" className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-1">
              <span className="font-arcade text-[10px] font-semibold uppercase text-slate-300 truncate">
                {hud.rival.name.split(' (')[0]}
              </span>
              <span
                data-testid="duel-gap-indicator"
                className={`font-arcade text-[10px] font-semibold tabular-nums ${
                  hud.rival.gapMeters <= 0 ? 'text-emerald-300' : 'text-red-300'
                }`}
              >
                {hud.rival.gapMeters <= 0
                  ? `+${Math.abs(hud.rival.gapMeters)}m`
                  : `-${hud.rival.gapMeters}m`}
              </span>
            </div>
            <div className="h-[3px] w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full bg-red-400"
                style={{ width: `${Math.round((hud.rival.hp / hud.rival.maxHp) * 100)}%` }}
              />
            </div>
          </div>
        )}

        {hud.nemesisHud?.isBonusBoss && (
          <div data-testid="bonus-boss-hud-bar" className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-1">
              <span className="font-arcade text-[10px] font-semibold uppercase text-fuchsia-300 truncate">
                {hud.nemesisHud.name}
              </span>
              <span className="font-arcade text-[10px] text-amber-300 tabular-nums">
                {hud.nemesisHud.hp}
              </span>
            </div>
            <div className="h-[3px] w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full bg-fuchsia-400 transition-all duration-100"
                style={{
                  width: `${Math.max(
                    0,
                    Math.min(100, Math.round((hud.nemesisHud.hp / Math.max(1, hud.nemesisHud.maxHp)) * 100))
                  )}%`,
                }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Bottom Left Matte Touch Steering */}
      {!gamepadActive ? (
        <div data-testid="landscape-touch-left" className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            tabIndex={-1}
            data-touch-control="true"
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={(e) => {
              e.preventDefault();
              onControlPress('left', true);
            }}
            onPointerUp={() => onControlPress('left', false)}
            onPointerLeave={() => onControlPress('left', false)}
            onPointerCancel={() => onControlPress('left', false)}
            aria-label="Virar à esquerda"
            className="flex h-12 items-center justify-center rounded bg-[#121722] border border-white/[0.07] font-arcade text-base text-slate-200/85 active:bg-[#1a2232] touch-none select-none"
          >
            &lt;
          </button>
          <button
            type="button"
            tabIndex={-1}
            data-touch-control="true"
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={(e) => {
              e.preventDefault();
              onControlPress('right', true);
            }}
            onPointerUp={() => onControlPress('right', false)}
            onPointerLeave={() => onControlPress('right', false)}
            onPointerCancel={() => onControlPress('right', false)}
            aria-label="Virar à direita"
            className="flex h-12 items-center justify-center rounded bg-[#121722] border border-white/[0.07] font-arcade text-base text-slate-200/85 active:bg-[#1a2232] touch-none select-none"
          >
            &gt;
          </button>
        </div>
      ) : (
        <div
          data-testid="gamepad-active-badge"
          className="text-center font-arcade text-[10px] font-medium text-slate-400"
        >
          CONTROLE ATIVO
        </div>
      )}
    </aside>
  );
};

export const LandscapeRightHud: React.FC<
  Pick<
    LandscapeSidePanelProps,
    | 'hud'
    | 'bgmMuted'
    | 'sfxMuted'
    | 'crtEnabled'
    | 'autoGas'
    | 'gamepadActive'
    | 'onToggleBgm'
    | 'onToggleSfx'
    | 'onToggleCrt'
    | 'onPause'
    | 'onControlPress'
    | 'onShiftTap'
    | 'onNitroTap'
    | 'onJammerTap'
  >
> = ({
  hud,
  autoGas,
  gamepadActive,
  onPause,
  onControlPress,
  onShiftTap,
  onNitroTap,
  onJammerTap,
}) => {
  const asideRef = useRef<HTMLElement | null>(null);
  useBlockTouchMenus(asideRef);
  const nitroReady = hud.nos >= 25 || hud.nosActive;
  const fillPct = Math.max(0, Math.min(100, Math.round(hud.nos)));

  const pHp = hud.playerHp ?? 200;
  const pMax = hud.playerMaxHp ?? 200;
  const hpStyle = getHpIndicatorStyle(pHp, pMax);
  const damageRatio = Math.max(0, Math.min(1, (pMax - Math.max(0, pHp)) / Math.max(1, pMax)));
  const damagePct = Math.max(0, Math.min(100, Math.round(damageRatio * 100)));
  const damageBarClass =
    damagePct >= 75
      ? 'bg-gradient-to-r from-amber-400 via-orange-500 to-red-600'
      : damagePct >= 35
      ? 'bg-gradient-to-r from-amber-400 to-orange-500'
      : 'bg-amber-400';
  const damageTextClass =
    damagePct >= 75
      ? 'text-red-400'
      : damagePct >= 35
      ? 'text-orange-300'
      : 'text-amber-300/95';
  const isSportMode = hud.gear === 'HI';

  return (
    <aside
      ref={asideRef}
      data-testid="landscape-right-hud"
      onContextMenu={(e) => e.preventDefault()}
      className="flex h-full flex-1 min-w-[140px] max-w-[260px] flex-col justify-between border-l border-white/[0.06] bg-[#0B0F17] px-3.5 py-2.5 touch-none select-none"
    >
      {/* Top Right: DAMAGE (0% to 100%) bar + Minimalist || Pause + Compact Digital Speed */}
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-1 flex-col gap-1.5">
            <div
              data-testid="player-hp-bar"
              className={`flex items-center gap-2 ${
                hpStyle.isCritical || damagePct >= 75
                  ? '[animation:pulse_0.5s_ease-in-out_infinite]'
                  : ''
              }`}
            >
              <span
                data-testid="player-hp-value"
                className={`shrink-0 font-arcade text-[9.5px] font-bold uppercase tabular-nums ${damageTextClass}`}
              >
                DAMAGE {damagePct}%
              </span>
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/15 ring-1 ring-black/45">
                <div
                  data-testid="player-hp-fill"
                  className={`h-full transition-all duration-100 ${damageBarClass}`}
                  style={{ width: `${damagePct}%` }}
                />
              </div>
            </div>

            {hud.phase === 'playing' &&
              hud.repairBayAheadMeters != null &&
              hud.repairBayAheadMeters > 0 && (
                <div
                  className={`inline-flex items-center rounded border px-1.5 py-0.5 font-arcade text-[8px] font-bold uppercase tracking-wide tabular-nums ${
                    hud.repairBayUrgent
                      ? 'bg-red-950/85 border-orange-400/75 text-orange-200 [animation:pulse_0.65s_ease-in-out_infinite]'
                      : 'bg-slate-900/80 border-emerald-400/35 text-emerald-200/90'
                  }`}
                >
                  REPARO → DIR · {hud.repairBayAheadMeters}m
                </div>
              )}
          </div>

          <button
            type="button"
            tabIndex={-1}
            data-testid="hud-pause-button-landscape"
            onClick={(e) => {
              e.currentTarget.blur();
              onPause();
            }}
            aria-label="Pausar jogo"
            className="cursor-pointer -my-2 -mr-1.5 flex h-10 w-10 min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-md text-white/85 hover:bg-white/10 hover:text-white active:scale-95 transition-colors"
          >
            <span className="font-arcade text-xs font-bold tracking-tighter">||</span>
          </button>
        </div>

        {/* Compact Digital Speed Readout + Single Thin Straight RPM Micro-Bar */}
        <div className="flex flex-col items-start">
          <div className="flex items-baseline gap-1">
            <span className="font-arcade text-lg font-bold text-white tabular-nums leading-none">
              {hud.speedKmh}
            </span>
            <span className="font-arcade text-[10px] font-medium text-slate-400">KM/H</span>
          </div>
          <ThinRpmMicroBar rpm={hud.rpm} />
        </div>
      </div>

      {/* Bottom Right Compact Matte 2x2 Action Grid + Tactical PULSO button */}
      {!gamepadActive ? (
        <div data-testid="landscape-touch-right" className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            tabIndex={-1}
            data-touch-control="true"
            data-testid="jammer-pulse-button"
            data-jammer-ready={(hud.jammerReady ?? true) ? 'true' : 'false'}
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={(e) => {
              e.preventDefault();
              onJammerTap?.();
            }}
            disabled={!(hud.jammerReady ?? true)}
            aria-label="Ativar Pulso Tático Anti-Cerco e Anti-EMP"
            className={`col-span-2 relative overflow-hidden flex h-8 items-center justify-between rounded px-2 font-arcade text-[9px] font-semibold transition-colors touch-none select-none ${
              hud.jammerReady ?? true
                ? 'bg-[#0d1f1d] border border-emerald-400/35 text-emerald-200 shadow-[0_0_8px_rgba(16,185,129,0.22)] animate-pulse active:bg-[#132d2a]'
                : 'bg-[#10151f] border border-white/[0.07] text-slate-400'
            }`}
          >
            <span className="flex items-center gap-1">
              <span className="text-emerald-300">⚡</span>
              <span>PULSO</span>
            </span>
            <span className="text-[8px] tabular-nums text-emerald-300/90">
              {hud.jammerReady ?? true
                ? '100%'
                : `${hud.jammerCooldownSec ?? 0}s`}
            </span>
            <div className="absolute bottom-0 left-0 right-0 h-[2px] bg-white/5">
              <div
                className="h-full bg-gradient-to-r from-emerald-400 to-cyan-300 transition-all duration-100"
                style={{ width: `${Math.max(0, Math.min(100, hud.jammerCharge ?? 100))}%` }}
              />
            </div>
          </button>

          <button
            type="button"
            tabIndex={-1}
            data-touch-control="true"
            data-testid="nitro-cylinder"
            data-nos-full={fillPct >= 100 ? 'true' : 'false'}
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={(e) => {
              e.preventDefault();
              onNitroTap();
            }}
            disabled={!nitroReady}
            aria-label="Ativar Nitro NOS"
            className={`relative overflow-hidden flex h-11 flex-col items-center justify-center rounded bg-[#111722] border border-white/[0.07] px-2 font-arcade text-[10px] font-semibold active:bg-[#192233] touch-none select-none ${
              hud.nosActive
                ? 'text-cyan-200'
                : nitroReady
                ? 'text-slate-200'
                : 'text-slate-500'
            }`}
          >
            <div className="flex items-center justify-between w-full">
              <span>NITRO</span>
              <span className="text-[9px] text-cyan-300/90 tabular-nums">{fillPct}%</span>
            </div>
            <div className="absolute bottom-0 left-0 right-0 h-[2px] bg-white/5">
              <div
                className="h-full bg-cyan-400 transition-all duration-75"
                style={{ width: `${fillPct}%` }}
              />
            </div>
          </button>

          <button
            type="button"
            tabIndex={-1}
            data-touch-control="true"
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={(e) => {
              e.preventDefault();
              onShiftTap();
            }}
            aria-label="Alternar modo de condução DRIVE ou SPORT"
            className={`flex h-11 items-center justify-between rounded border px-2 font-arcade text-[10px] font-bold active:scale-[0.98] touch-none select-none ${
              isSportMode
                ? 'bg-[#211015] border-red-500/45 text-red-200'
                : 'bg-[#0e1c16] border-emerald-500/40 text-emerald-200'
            }`}
          >
            <span className="flex items-center gap-1.5">
              <span
                className={`h-2 w-2 rounded-full ${
                  isSportMode
                    ? 'bg-red-500 shadow-[0_0_6px_rgba(239,68,68,0.95)]'
                    : 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.95)]'
                }`}
              />
              <span>{isSportMode ? 'SPORT' : 'DRIVE'}</span>
            </span>
            <span className="text-[8px] opacity-75">{hud.gear}</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            data-touch-control="true"
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={(e) => {
              e.preventDefault();
              onControlPress('brake', true);
            }}
            onPointerUp={() => onControlPress('brake', false)}
            onPointerLeave={() => onControlPress('brake', false)}
            onPointerCancel={() => onControlPress('brake', false)}
            aria-label="Freio e Drift"
            className={`flex h-11 items-center justify-center rounded bg-[#1c1014] border border-red-400/25 font-arcade text-[10.5px] font-bold text-red-200/90 active:bg-[#28151b] touch-none select-none ${
              autoGas ? 'col-span-2' : ''
            }`}
          >
            FREIO / DRIFT
          </button>

          {!autoGas && (
            <button
              type="button"
              tabIndex={-1}
              data-touch-control="true"
              onContextMenu={(e) => e.preventDefault()}
              onPointerDown={(e) => {
                e.preventDefault();
                onControlPress('accelerate', true);
              }}
              onPointerUp={() => onControlPress('accelerate', false)}
              onPointerLeave={() => onControlPress('accelerate', false)}
              onPointerCancel={() => onControlPress('accelerate', false)}
              aria-label="Acelerar"
              className="flex h-11 items-center justify-center rounded bg-[#0f1c16] border border-emerald-400/15 font-arcade text-[11px] font-semibold text-emerald-200/85 active:bg-[#152820] touch-none select-none"
            >
              GÁS
            </button>
          )}
        </div>
      ) : (
        <div className="text-center font-arcade text-[10px] font-medium text-slate-400">
          R2 GÁS · L2 FREIO · X MARCHA · Y NOS
        </div>
      )}
    </aside>
  );
};

export { TouchControlsDeck } from './TouchControls';
export type { TouchControlsDeckProps } from './TouchControls';

