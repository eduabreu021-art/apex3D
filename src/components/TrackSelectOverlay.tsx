import React, { useEffect, useState } from 'react';
import { Award, Check, Lock } from 'lucide-react';
import { getHorizonSkyPalette } from '../game/artDirection';
import { isStageUnlockedForMode } from '../game/menuState';
import { getEffectiveStageDistanceMeters, getPoliceCap } from '../game/physics';
import {
  BONUS_TRACK_ORDER,
  BONUS_TRACKS,
  CAMPAIGN_ACTS,
  CAR_SPECS,
  getActForStage,
  getCampaignActMeta,
  getCampaignOrder,
  getStageIdAtCampaignOrder,
  getTrackConfig,
  isBonusTrackId,
  RIVAL_BOSSES,
  STAGE_ORDER,
  STAGES,
  TOTAL_CAMPAIGN_TRACKS,
  TOTAL_TRACK_COUNT,
} from '../game/stages';
import { formatCareerTime, formatPtNumber, loadCareerStats } from '../game/stats';
import { getActChampionshipStatus, getTrackTacticalSpec } from '../game/tacticalCampaign';
import { getCampaignTrackRankSpec } from '../game/theRunRanking';
import { formatTimeAttackClock, loadAllTrackGhosts } from '../game/timeAttack';
import {
  AnyTrackId,
  BonusTrackId,
  CampaignActId,
  GameSettings,
  StageId,
} from '../game/types';
import { ArcadeHeader, TricolorIdentityStripe } from './ArcadeHeader';
import { TacticalManualModal } from './TacticalManualModal';

interface TrackSelectOverlayProps {
  settings: GameSettings;
  unlockedCampaignStage: StageId;
  unlockedTakedownStage: StageId;
  unlockedBonusTracks: BonusTrackId[];
  stageRecords: Record<StageId, number>;
  tutorialEnabled?: boolean;
  isLandscape?: boolean;
  onSelectStage: (stageId: StageId) => void;
  onSelectBonusTrack: (bonusId: BonusTrackId) => void;
  onToggleTutorial?: () => void;
  onUiToggleSound?: () => void;
  onBack: () => void;
  onStartRace: () => void;
}

const TrackMiniPreview: React.FC<{ trackId: AnyTrackId; locked: boolean }> = ({
  trackId,
  locked,
}) => {
  const stage = getTrackConfig(trackId);
  const sky = getHorizonSkyPalette(trackId);
  const pal = stage.palette;

  return (
    <svg
      viewBox="0 0 120 48"
      className={`w-full h-10 shrink-0 rounded-[3px] border border-slate-800 block ${
        locked ? 'grayscale opacity-55' : ''
      }`}
      aria-hidden="true"
    >
      <rect x="0" y="0" width="120" height="8" fill={sky.top} />
      <rect x="0" y="8" width="120" height="8" fill={sky.mid} />
      <rect x="0" y="16" width="120" height="6" fill={sky.bottom} />
      <rect x="0" y="21" width="120" height="2" fill={sky.haze} opacity="0.65" />

      {stage.isTunnel ? (
        <g>
          <rect x="0" y="0" width="120" height="22" fill="#18181b" />
          <rect x="20" y="6" width="14" height="3" fill="#fb923c" />
          <rect x="53" y="6" width="14" height="3" fill="#fb923c" />
          <rect x="86" y="6" width="14" height="3" fill="#fb923c" />
        </g>
      ) : stage.theme === 'coast' ? (
        <g>
          <circle cx="96" cy="11" r="5" fill="#fef08a" />
          <rect x="0" y="19" width="120" height="3" fill={pal.waterBase ?? '#0ea5b8'} />
          <rect x="14" y="10" width="2" height="12" fill="#451a03" />
          <polygon points="8,11 22,11 15,7" fill="#15803d" />
        </g>
      ) : stage.theme === 'desert' ? (
        <g>
          <polygon points="0,22 18,11 34,22" fill="#7c2d12" />
          <polygon points="78,22 96,9 116,22" fill="#9a3412" />
          {stage.hasLavaCanyon && (
            <>
              <rect x="0" y="22" width="14" height="26" fill="#f97316" opacity="0.85" />
              <rect x="106" y="22" width="14" height="26" fill="#f97316" opacity="0.85" />
            </>
          )}
        </g>
      ) : stage.theme === 'rain_mountain' || stage.theme === 'ice_aurora' ? (
        <g>
          <polygon points="0,22 26,9 54,22" fill="#0f172a" />
          <polygon points="56,22 86,8 120,22" fill="#1e293b" />
          {stage.hasAurora && (
            <path d="M8,6 Q45,1 78,7 T114,5" fill="none" stroke="#34d399" strokeWidth="2.5" opacity="0.8" />
          )}
          {stage.hasRain && (
            <>
              <line x1="20" y1="3" x2="17" y2="9" stroke="#bae6fd" strokeWidth="1" opacity="0.7" />
              <line x1="65" y1="4" x2="62" y2="10" stroke="#bae6fd" strokeWidth="1" opacity="0.7" />
              <line x1="100" y1="2" x2="97" y2="8" stroke="#bae6fd" strokeWidth="1" opacity="0.7" />
            </>
          )}
          {stage.hasLightning && (
            <polyline points="62,1 58,9 63,9 59,18" fill="none" stroke="#e0f2fe" strokeWidth="1.6" />
          )}
        </g>
      ) : stage.theme === 'port' ? (
        <g fill="#1e293b">
          <rect x="10" y="7" width="3" height="15" />
          <rect x="10" y="7" width="16" height="2" />
          <rect x="92" y="8" width="3" height="14" />
          <rect x="82" y="8" width="13" height="2" />
          <rect x="44" y="16" width="26" height="6" fill="#0f172a" />
        </g>
      ) : stage.theme === 'neon_city' || stage.theme === 'final_highway' || stage.theme === 'cyber_overdrive' ? (
        <g>
          <rect x="8" y="8" width="12" height="14" fill="#090b16" />
          <rect x="26" y="5" width="14" height="17" fill="#0f172a" />
          <rect x="82" y="6" width="13" height="16" fill="#0f172a" />
          <rect x="100" y="10" width="11" height="12" fill="#090b16" />
          <rect x="29" y="8" width="8" height="2" fill={stage.hasNeonUnderglow ? '#22d3ee' : '#ef4444'} />
          <rect x="85" y="10" width="7" height="2" fill={stage.hasNeonUnderglow ? '#ec4899' : '#38bdf8'} />
        </g>
      ) : (
        <g fill="#0f172a">
          <rect x="6" y="12" width="10" height="10" />
          <rect x="20" y="8" width="12" height="14" />
          <rect x="74" y="10" width="14" height="12" />
          <rect x="94" y="13" width="10" height="9" />
          <rect x="24" y="11" width="2" height="2" fill="#fde047" />
          <rect x="79" y="13" width="2" height="2" fill="#fde047" />
        </g>
      )}

      <rect x="0" y="22" width="120" height="26" fill={pal.groundBase} />
      {stage.hasLavaCanyon && (
        <>
          <rect x="0" y="22" width="12" height="26" fill="#ea580c" />
          <rect x="108" y="22" width="12" height="26" fill="#ea580c" />
        </>
      )}
      <polygon points="36,22 84,22 104,48 16,48" fill={pal.asphaltBase} />
      <polygon points="33,22 37,22 18,48 13,48" fill={pal.shoulderA} />
      <polygon points="83,22 87,22 107,48 102,48" fill={pal.shoulderB} />
      <line
        x1="60"
        y1="24"
        x2="60"
        y2="46"
        stroke={pal.asphaltCenter}
        strokeWidth="2"
        strokeDasharray="4 3"
      />
    </svg>
  );
};

const WantedStarsStrip: React.FC<{ maxStars: number; muted?: boolean }> = ({
  maxStars,
  muted = false,
}) => {
  if (maxStars <= 0) {
    return (
      <span className="font-arcade text-[9px] font-bold uppercase tracking-wider text-slate-500">
        LIVRE
      </span>
    );
  }
  return (
    <span
      aria-label={`Nível policial até ${maxStars} estrelas`}
      className="inline-flex items-center gap-[1px] leading-none"
    >
      {Array.from({ length: 5 }).map((_, i) => {
        const filled = i < maxStars;
        return (
          <span
            key={i}
            className={`text-[9.5px] leading-none ${
              filled
                ? muted
                  ? 'text-slate-500'
                  : maxStars >= 4
                  ? 'text-rose-300'
                  : 'text-[#F5F7FA]'
                : 'text-slate-700/70'
            }`}
          >
            ★
          </span>
        );
      })}
    </span>
  );
};

export const TrackSelectOverlay: React.FC<TrackSelectOverlayProps> = ({
  settings,
  unlockedCampaignStage,
  unlockedTakedownStage,
  unlockedBonusTracks,
  stageRecords,
  tutorialEnabled = true,
  isLandscape = false,
  onSelectStage,
  onSelectBonusTrack,
  onToggleTutorial,
  onUiToggleSound,
  onBack,
  onStartRace,
}) => {
  const [tab, setTab] = useState<'campaign' | 'bonus'>(
    settings.bonusTrackId ? 'bonus' : 'campaign'
  );
  const [selectedAct, setSelectedAct] = useState<CampaignActId>(
    () => getActForStage(settings.selectedStage).id
  );
  const [previewBonusId, setPreviewBonusId] = useState<BonusTrackId>(
    settings.bonusTrackId ?? 'b1'
  );
  const [showManual, setShowManual] = useState(false);

  useEffect(() => {
    setSelectedAct(getActForStage(settings.selectedStage).id);
  }, [settings.selectedStage]);

  const isTimeAttack = settings.mode === 'time_attack';
  const careerStats = React.useMemo(() => loadCareerStats(), []);
  const trackGhosts = React.useMemo(() => loadAllTrackGhosts(), []);
  const unlockedBonusSet = new Set<BonusTrackId>(unlockedBonusTracks);
  const activeBonusSelected = tab === 'bonus';
  const activeTrackId: AnyTrackId = activeBonusSelected ? previewBonusId : settings.selectedStage;
  const activeTrack = getTrackConfig(activeTrackId);
  const activeBonusUnlocked = isTimeAttack || unlockedBonusSet.has(previewBonusId);
  const canStartSelected = activeBonusSelected
    ? activeBonusUnlocked && settings.bonusTrackId === previewBonusId
    : settings.bonusTrackId === null;

  const activeActMeta = getCampaignActMeta(selectedAct);
  const currentHighlightStageId =
    settings.mode === 'takedown'
      ? getStageIdAtCampaignOrder(unlockedTakedownStage)
      : getStageIdAtCampaignOrder(unlockedCampaignStage);

  const selectedDistanceKm = (
    getEffectiveStageDistanceMeters(activeTrackId, settings.mode) / 1000
  ).toFixed(1);
  const selectedRival = !isBonusTrackId(activeTrackId) ? RIVAL_BOSSES[activeTrackId] : null;
  const selectedRecord = !isBonusTrackId(activeTrackId) ? stageRecords[activeTrackId] ?? 0 : 0;
  const selectedTacticalSpec = !isBonusTrackId(activeTrackId)
    ? getTrackTacticalSpec(activeTrackId)
    : null;
  const selectedRankSpec = !isBonusTrackId(activeTrackId)
    ? getCampaignTrackRankSpec(activeTrackId)
    : null;
  const selectedMastery = !isBonusTrackId(activeTrackId)
    ? careerStats.campaignMastery?.[activeTrackId]
    : undefined;
  const selectedGoalsDone = selectedMastery?.completedGoalIds?.length ?? 0;
  const selectedTaBest =
    careerStats.timeAttackBestTimes?.[activeTrackId] ??
    trackGhosts[String(activeTrackId)]?.bestTimeSec ??
    null;
  const equippedCar = CAR_SPECS[settings.carId] ?? CAR_SPECS.apex_gt96;

  const modeBadge =
    settings.mode === 'takedown'
      ? 'PERSEGUIÇÃO RIVAL'
      : settings.mode === 'endless'
      ? 'FUGA INFINITA'
      : settings.mode === 'time_attack'
      ? `TIME ATTACK · ${TOTAL_TRACK_COUNT} PISTAS`
      : `${CAMPAIGN_ACTS.length} ATOS`;

  const handleTabSwitch = (nextTab: 'campaign' | 'bonus') => {
    setTab(nextTab);
    if (nextTab === 'campaign') {
      onSelectStage(settings.selectedStage);
    } else if (isTimeAttack || unlockedBonusSet.has(previewBonusId)) {
      onSelectBonusTrack(previewBonusId);
    }
  };

  const handleBonusCardClick = (bid: BonusTrackId) => {
    setPreviewBonusId(bid);
    if (isTimeAttack || unlockedBonusSet.has(bid)) {
      onSelectBonusTrack(bid);
    }
  };

  const handleActClick = (actId: CampaignActId) => {
    setSelectedAct(actId);
    const meta = getCampaignActMeta(actId);
    if (!meta.stageIds.includes(settings.selectedStage)) {
      const firstUnlocked = meta.stageIds.find((sid) =>
        isStageUnlockedForMode(sid, settings.mode, unlockedCampaignStage, unlockedTakedownStage)
      );
      if (firstUnlocked !== undefined) {
        onSelectStage(firstUnlocked);
      }
    }
  };

  const activeActUnlockedCount = activeActMeta.stageIds.filter((sid) =>
    isStageUnlockedForMode(sid, settings.mode, unlockedCampaignStage, unlockedTakedownStage)
  ).length;
  const activeActCompletedCount = activeActMeta.stageIds.filter(
    (sid) => (stageRecords[sid] ?? 0) > 0
  ).length;
  const activeActChampionship = getActChampionshipStatus(selectedAct, careerStats.campaignMastery);

  const tabsBar = (
    <div
      data-testid="track-category-tabs"
      className="grid grid-cols-2 gap-1.5"
    >
      <button
        type="button"
        data-testid="track-tab-campaign"
        onClick={() => handleTabSwitch('campaign')}
        aria-pressed={tab === 'campaign'}
        className={`cursor-pointer relative overflow-hidden rounded-lg border px-2.5 py-2 font-motorsport-title text-xs uppercase tracking-wider transition-colors whitespace-nowrap ${
          tab === 'campaign'
            ? 'border-[#008B5E]/80 bg-[#11171F] text-[#F5F7FA]'
            : 'border-slate-800 bg-[#0d1219] text-slate-400 hover:border-slate-700 hover:text-slate-200'
        }`}
      >
        <span className="tabular-nums">CAMPANHA ({TOTAL_CAMPAIGN_TRACKS})</span>
        {tab === 'campaign' && (
          <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#008B5E]" />
        )}
      </button>

      <button
        type="button"
        data-testid="track-tab-bonus"
        onClick={() => handleTabSwitch('bonus')}
        aria-pressed={tab === 'bonus'}
        className={`cursor-pointer relative overflow-hidden rounded-lg border px-2.5 py-2 font-motorsport-title text-xs uppercase tracking-wider transition-colors whitespace-nowrap ${
          tab === 'bonus'
            ? 'border-[#8A1538] bg-[#161016] text-[#F5F7FA]'
            : 'border-slate-800 bg-[#0d1219] text-slate-400 hover:border-slate-700 hover:text-slate-200'
        }`}
      >
        <span className="tabular-nums">
          ESPECIAIS ({BONUS_TRACK_ORDER.length})
        </span>
        {tab === 'bonus' && (
          <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#8A1538]" />
        )}
      </button>
    </div>
  );

  // Compact horizontal 5-Act Selector Bar (ATO I .. ATO V) + Act Briefing Strip
  const actNavigator = (
    <div className="flex flex-col gap-1.5 shrink-0">
      <div
        data-testid="campaign-act-tabs"
        role="tablist"
        aria-label="Atos da Campanha"
        className="grid grid-cols-5 gap-1"
      >
        {CAMPAIGN_ACTS.map((act) => {
          const isActive = selectedAct === act.id;
          const unlockedInAct = act.stageIds.filter((sid) =>
            isStageUnlockedForMode(sid, settings.mode, unlockedCampaignStage, unlockedTakedownStage)
          ).length;
          const actLocked = unlockedInAct === 0;
          const actChamp = getActChampionshipStatus(act.id, careerStats.campaignMastery);

          return (
            <button
              key={act.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              data-act-tab={act.id}
              onClick={() => handleActClick(act.id)}
              className={`cursor-pointer relative overflow-hidden flex flex-col items-center justify-center rounded-md border px-1 py-1.5 transition-colors ${
                isActive
                  ? 'border-[#008B5E] bg-[#101c1a] text-[#F5F7FA]'
                  : actChamp.completed
                  ? 'border-[#008B5E]/55 bg-[#0e1816] text-emerald-100 hover:border-[#008B5E]'
                  : actLocked
                  ? 'border-slate-800/75 bg-[#0d1117] text-slate-500 hover:border-slate-700'
                  : 'border-slate-800 bg-[#11171F] text-slate-300 hover:border-slate-600 hover:text-white'
              }`}
            >
              <span className="font-motorsport-title text-[10.5px] leading-none tracking-wider whitespace-nowrap">
                {act.label}
              </span>
              <span
                className={`mt-0.5 inline-flex items-center justify-center gap-0.5 h-[11px] font-arcade text-[9px] font-bold leading-none tabular-nums ${
                  actChamp.completed || isActive
                    ? 'text-emerald-300'
                    : actLocked
                    ? 'text-slate-500'
                    : 'text-slate-400'
                }`}
              >
                {actLocked ? (
                  <Lock className="w-2.5 h-2.5" aria-hidden="true" />
                ) : actChamp.completed ? (
                  <>
                    <Award className="w-2.5 h-2.5 text-emerald-300" aria-hidden="true" />
                    <span>5/5</span>
                  </>
                ) : (
                  `${unlockedInAct}/5`
                )}
              </span>
              {isActive && (
                <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#008B5E]" />
              )}
            </button>
          );
        })}
      </div>

      <div
        data-testid="active-act-header"
        className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-md border border-slate-800/90 bg-[#11171F] px-2.5 py-1.5"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="shrink-0 font-motorsport-title text-[10.5px] uppercase tracking-wider text-emerald-300">
            {activeActMeta.label}
          </span>
          <span className="text-slate-600 text-[10px]" aria-hidden="true">·</span>
          <span className="font-motorsport-title text-[11px] uppercase tracking-wide text-[#F5F7FA]">
            {activeActMeta.title}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0 font-arcade text-[10px] font-bold tabular-nums">
          {settings.mode === 'arcade' && (
            <>
              <span
                data-testid="campaign-current-rank"
                className={`rounded border px-1.5 py-0.5 text-[9.5px] leading-none tracking-wide ${
                  careerStats.campaignRank <= 1
                    ? 'border-[#008B5E] bg-[#008B5E]/25 text-emerald-200'
                    : 'border-[#008B5E]/65 bg-[#0e1a18] text-emerald-300'
                }`}
              >
                RANK ATUAL #{careerStats.campaignRank}
              </span>
              <span className="h-2.5 w-[1px] bg-slate-700" aria-hidden="true" />
            </>
          )}
          <span
            className={
              activeActMeta.maxStars >= 4 ? 'text-rose-300' : 'text-slate-200'
            }
          >
            {activeActMeta.wantedRange}
          </span>
          <span className="h-2.5 w-[1px] bg-slate-700" aria-hidden="true" />
          {settings.mode === 'arcade' && activeActChampionship.completed ? (
            <span
              data-testid="act-championship-seal"
              className="inline-flex items-center gap-1 rounded border border-[#008B5E]/60 bg-[#008B5E]/15 px-1.5 py-0.5 text-[9.5px] text-emerald-300"
            >
              <Award className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
              CAMPEONATO CONCLUÍDO
            </span>
          ) : (
            <span className="text-emerald-300">
              {isTimeAttack || settings.mode === 'endless'
                ? `${activeActCompletedCount}/5 REC`
                : settings.mode === 'arcade'
                ? `${activeActChampionship.wonCount}/5 VENCIDAS`
                : `${activeActUnlockedCount}/5 LIB`}
            </span>
          )}
        </div>
      </div>
    </div>
  );

  const footerActions = (
    <div className="flex items-center gap-2">
      <button
        type="button"
        data-start="true"
        disabled={!canStartSelected}
        onClick={onStartRace}
        className={`w-full rounded-lg border px-5 py-3 font-motorsport-title text-sm sm:text-base uppercase tracking-[0.14em] whitespace-nowrap transition-colors ${
          canStartSelected
            ? 'cursor-pointer border-emerald-400/35 bg-[#008B5E] text-white shadow-[0_6px_18px_rgba(0,139,94,0.35)] hover:bg-[#00a36f] active:scale-[0.99]'
            : 'cursor-not-allowed border-slate-800 bg-[#11171F] text-slate-500'
        }`}
      >
        {canStartSelected ? 'INICIAR CORRIDA ►' : 'PISTA ESPECIAL BLOQUEADA'}
      </button>
    </div>
  );

  const campaignCards = (
    <div className="flex-1 min-h-0 flex flex-col gap-2 overflow-hidden">
      {actNavigator}

      <div className="flex-1 min-h-0 overflow-y-auto pr-0.5">
        <div
          data-testid="act-tracks-grid"
          className={
            isLandscape
              ? 'grid grid-cols-5 auto-rows-max gap-2'
              : 'grid grid-cols-2 auto-rows-max gap-1.5'
          }
        >
          {activeActMeta.stageIds.map((sid, slotIdx) => {
            const st = STAGES[sid];
            const sectorOrder = getCampaignOrder(sid);
            const unlocked = isStageUnlockedForMode(
              sid,
              settings.mode,
              unlockedCampaignStage,
              unlockedTakedownStage
            );
            const active = settings.bonusTrackId === null && settings.selectedStage === sid;
            const isCurrentHighlight =
              (settings.mode === 'arcade' || settings.mode === 'takedown') &&
              sid === currentHighlightStageId;
            const rec = stageRecords[sid] ?? 0;
            const tacticalSpec = getTrackTacticalSpec(sid);
            const trackMastery = careerStats.campaignMastery?.[sid];
            const trackWon = Boolean(trackMastery?.won);
            const completedGoalSet = new Set(trackMastery?.completedGoalIds ?? []);
            const policeCap = getPoliceCap(settings.mode, sid);
            const taBest =
              careerStats.timeAttackBestTimes?.[sid] ?? trackGhosts[String(sid)]?.bestTimeSec;
            const hasGhost = Boolean(trackGhosts[String(sid)]);
            const rival = RIVAL_BOSSES[sid];
            const stageKm = (getEffectiveStageDistanceMeters(sid, settings.mode) / 1000).toFixed(1);
            const isFifthCardMobile = !isLandscape && slotIdx === 4;

            return (
              <button
                key={sid}
                type="button"
                disabled={!unlocked}
                data-stage-card={sid}
                aria-pressed={active}
                aria-label={`Setor ${sectorOrder} ${st.name}${unlocked ? '' : ' bloqueado'}`}
                onClick={() => onSelectStage(sid)}
                className={`relative overflow-hidden flex flex-col rounded-lg border p-2 text-left transition-colors ${
                  isFifthCardMobile ? 'col-span-2' : ''
                } ${
                  !unlocked
                    ? 'border-slate-800/75 bg-[#0d1117] text-slate-500 cursor-not-allowed'
                    : active
                    ? 'border-[#008B5E] bg-[#101c1a] text-[#F5F7FA] cursor-pointer shadow-[0_4px_14px_rgba(0,139,94,0.2)]'
                    : 'border-slate-800 bg-[#11171F] text-slate-200 hover:border-slate-600 hover:bg-[#161e29] cursor-pointer'
                }`}
              >
                {active && (
                  <TricolorIdentityStripe className="absolute inset-x-0 top-0 h-[3px]" />
                )}

                <TrackMiniPreview trackId={sid} locked={!unlocked} />

                {/* Row 1: Sequential Sector + Region Badge & Wanted Stars / Lock */}
                <div className="mt-1.5 flex items-center justify-between gap-1">
                  <span className="flex items-center gap-1 min-w-0">
                    <span
                      className={`font-arcade text-[10px] font-bold tabular-nums shrink-0 ${
                        active ? 'text-emerald-300' : unlocked ? 'text-[#F5F7FA]' : 'text-slate-500'
                      }`}
                    >
                      S{String(sectorOrder).padStart(2, '0')}
                    </span>
                    <span
                      className={`font-arcade text-[9px] font-semibold uppercase tracking-wide truncate ${
                        st.isRioTrack && unlocked ? 'text-emerald-300/90' : 'text-slate-400'
                      }`}
                    >
                      {st.regionLabel}
                    </span>
                  </span>

                  {!unlocked ? (
                    <Lock className="h-3 w-3 shrink-0 text-slate-500" aria-hidden="true" />
                  ) : (
                    <WantedStarsStrip maxStars={policeCap.maxStars} muted={!unlocked} />
                  )}
                </div>

                {/* Row 2: Track Title & Completion/Status Badge */}
                <div className="mt-0.5 flex items-center justify-between gap-1 min-w-0">
                  <span className="min-w-0 flex-1 truncate font-motorsport-title text-xs leading-tight text-[#F5F7FA]">
                    {st.name}
                  </span>
                  {unlocked && settings.mode === 'arcade' && trackWon ? (
                    <span className="shrink-0 inline-flex items-center gap-0.5 font-arcade text-[8.5px] font-bold uppercase tracking-wider text-emerald-300">
                      <Check className="h-2.5 w-2.5" aria-hidden="true" />
                      VENCIDA
                    </span>
                  ) : unlocked && isCurrentHighlight && !isTimeAttack ? (
                    <span className="shrink-0 font-arcade text-[9px] font-bold uppercase tracking-wider text-emerald-300">
                      ATUAL
                    </span>
                  ) : unlocked && isTimeAttack && hasGhost ? (
                    <span className="shrink-0 font-arcade text-[9px] font-bold uppercase tracking-wider text-emerald-300">
                      GHOST
                    </span>
                  ) : null}
                </div>

                {/* Row 3: Primary Objective / Ranking Range + Target Time / Rival / TA Best + Distance */}
                <div className="mt-1 flex items-center justify-between gap-1 border-t border-slate-800/80 pt-1 font-arcade text-[9.5px] font-semibold tabular-nums">
                  {isTimeAttack ? (
                    <span className="text-emerald-300 truncate">
                      {taBest ? formatTimeAttackClock(taBest) : 'SEM TEMPO'}
                    </span>
                  ) : settings.mode === 'takedown' ? (
                    <span className={`${unlocked ? 'text-rose-200' : 'text-slate-500'} truncate`}>
                      {rival.name}
                    </span>
                  ) : settings.mode === 'arcade' ? (
                    (() => {
                      const rankSpec = getCampaignTrackRankSpec(sid);
                      return (
                        <span
                          data-testid={`track-rank-range-${sid}`}
                          className={`truncate ${
                            !unlocked
                              ? 'text-slate-500'
                              : trackWon
                              ? 'text-emerald-300'
                              : 'text-slate-200'
                          }`}
                        >
                          #{rankSpec.rankStart}→#{rankSpec.rankTarget} · ALVO{' '}
                          {formatCareerTime(rankSpec.targetTimeMs / 1000)}
                        </span>
                      );
                    })()
                  ) : (
                    <span
                      className={`truncate ${
                        !unlocked
                          ? 'text-slate-500'
                          : trackWon
                          ? 'text-emerald-300'
                          : 'text-slate-200'
                      }`}
                    >
                      {tacticalSpec.primary.shortLabel}
                    </span>
                  )}
                  <span className="shrink-0 text-slate-400">{stageKm} km</span>
                </div>

                {/* Row 4: 2 Tactical Goals Summary with Seals */}
                {settings.mode === 'arcade' && (
                  <div
                    data-testid={`track-tactical-goals-${sid}`}
                    className="mt-1 grid grid-cols-2 gap-1 border-t border-slate-800/55 pt-1 font-arcade text-[9px] leading-tight tabular-nums"
                  >
                    {tacticalSpec.goals.map((g) => {
                      const done = completedGoalSet.has(g.id);
                      return (
                        <span
                          key={g.id}
                          className={`inline-flex items-center gap-0.5 truncate ${
                            done
                              ? 'font-bold text-emerald-300'
                              : unlocked
                              ? 'text-slate-400'
                              : 'text-slate-600'
                          }`}
                        >
                          {done ? (
                            <Check className="h-2.5 w-2.5 shrink-0 text-emerald-400" aria-hidden="true" />
                          ) : (
                            <span className="shrink-0 text-[8px] opacity-60" aria-hidden="true">
                              ○
                            </span>
                          )}
                          <span className="truncate">{g.shortLabel}</span>
                        </span>
                      );
                    })}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );

  const bonusCards = (
    <div className="flex-1 min-h-0 overflow-y-auto pr-0.5">
      <div
        data-testid="special-tracks-grid"
        className={
          isLandscape
            ? 'grid grid-cols-3 auto-rows-max gap-2'
            : 'grid grid-cols-1 auto-rows-max gap-2'
        }
      >
      {BONUS_TRACK_ORDER.map((bid, idx) => {
        const bt = BONUS_TRACKS[bid];
        const specialNumber = TOTAL_CAMPAIGN_TRACKS + idx + 1;
        const unlocked = isTimeAttack || unlockedBonusSet.has(bid);
        const active = previewBonusId === bid;
        const distKm = (getEffectiveStageDistanceMeters(bid, settings.mode) / 1000).toFixed(1);
        const policeCap = getPoliceCap(settings.mode, bid);
        const taBest = careerStats.timeAttackBestTimes?.[bid] ?? trackGhosts[String(bid)]?.bestTimeSec;
        const hasGhost = Boolean(trackGhosts[String(bid)]);

        return (
          <button
            key={bid}
            type="button"
            data-bonus-card={bid}
            aria-pressed={active}
            aria-label={`Pista Especial ${specialNumber} ${bt.name}${unlocked ? '' : ' bloqueada'}`}
            onClick={() => handleBonusCardClick(bid)}
            className={`relative overflow-hidden flex flex-col rounded-lg border p-2.5 text-left transition-colors cursor-pointer ${
              active
                ? unlocked
                  ? 'border-[#008B5E] bg-[#101c1a] text-[#F5F7FA]'
                  : 'border-[#8A1538] bg-[#161015] text-slate-300'
                : unlocked
                ? 'border-slate-800 bg-[#11171F] text-slate-200 hover:border-slate-600'
                : 'border-slate-800/75 bg-[#0d1117] text-slate-400 hover:border-slate-700'
            }`}
          >
            {active && (
              <TricolorIdentityStripe className="absolute inset-x-0 top-0 h-[3px]" />
            )}

            <TrackMiniPreview trackId={bid} locked={!unlocked} />

            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 min-w-0">
                <span className="font-motorsport-title text-[11px] uppercase tracking-wider text-rose-200 tabular-nums shrink-0">
                  ESPECIAL {specialNumber}
                </span>
                <span
                  className={`font-arcade text-[9.5px] font-semibold uppercase tracking-wide truncate ${
                    bt.isRioTrack && unlocked ? 'text-emerald-300/90' : 'text-slate-400'
                  }`}
                >
                  {bt.regionLabel}
                </span>
              </span>
              <span className="flex items-center gap-2 shrink-0">
                <WantedStarsStrip maxStars={policeCap.maxStars} muted={!unlocked} />
                <span
                  className={`font-arcade text-[10px] font-bold uppercase tracking-wider ${
                    isTimeAttack && hasGhost
                      ? 'text-emerald-300'
                      : unlocked
                      ? 'text-emerald-300'
                      : 'text-rose-300'
                  }`}
                >
                  {isTimeAttack ? (hasGhost ? 'GHOST' : 'LIBERADA') : unlocked ? 'LIBERADA' : 'BLOQUEADA'}
                </span>
              </span>
            </div>

            <div className="mt-0.5 font-motorsport-title text-sm text-[#F5F7FA] leading-snug">
              {bt.name}
            </div>
            <div className="mt-0.5 font-arcade text-[11px] font-medium text-slate-400 tabular-nums">
              {bt.subtitle} · {distKm} km
            </div>

            {isTimeAttack ? (
              <div className="mt-2 rounded border border-slate-800 bg-[#0B0F14] px-2 py-1 font-arcade text-[11px] font-bold text-emerald-300 tabular-nums">
                MELHOR TEMPO: {taBest ? formatTimeAttackClock(taBest) : '--:--.--'}
              </div>
            ) : (
              bt.boss && (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 rounded border border-[#8A1538]/55 bg-[#8A1538]/15 px-2 py-1 font-arcade text-[10.5px] font-bold text-rose-200 tabular-nums">
                  <span>
                    NÊMESIS: {bt.boss.name} · {bt.boss.maxHp} HP
                  </span>
                  <span className="text-[10px] text-emerald-300">
                    PRÊMIO: {CAR_SPECS[bt.boss.carId]?.name ?? bt.boss.name}
                  </span>
                </div>
              )
            )}

            {!unlocked && bt.unlockRequirement && (
              <div className="mt-1.5 flex items-center gap-1.5 font-arcade text-[10.5px] font-semibold text-slate-300">
                <Lock className="h-3 w-3 shrink-0 text-rose-300" />
                <span>{bt.unlockRequirement}</span>
              </div>
            )}
          </button>
        );
      })}
      </div>
    </div>
  );

  const selectedStageAct = !isBonusTrackId(activeTrackId) ? getActForStage(activeTrackId) : null;
  const selectedStageOrder = !isBonusTrackId(activeTrackId) ? getCampaignOrder(activeTrackId) : null;

  const selectedSummaryBar = (
    <div className="relative overflow-hidden rounded-lg border border-slate-800/90 bg-[#11171F] px-3 py-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <div className="min-w-0">
        <div className="font-motorsport-title text-xs text-[#F5F7FA] truncate tabular-nums">
          {isBonusTrackId(activeTrackId)
            ? `ESPECIAL ${TOTAL_CAMPAIGN_TRACKS + BONUS_TRACK_ORDER.indexOf(activeTrackId) + 1}: ${activeTrack.name.toUpperCase()}`
            : `${selectedStageAct?.label ?? 'ATO I'} · SETOR ${String(selectedStageOrder ?? activeTrackId).padStart(2, '0')}/${STAGE_ORDER.length} · ${activeTrack.name.toUpperCase()}`}
        </div>
        <div className="font-arcade text-[11px] font-medium text-slate-400 truncate tabular-nums">
          {isTimeAttack
            ? `Contrarrelógio · Fantasma 60 FPS · ${selectedDistanceKm} km`
            : isBonusTrackId(activeTrackId)
            ? activeBonusUnlocked
              ? `Chefe ${activeTrack.boss?.name ?? 'Lendário'} (${activeTrack.boss?.maxHp ?? 500} HP) · ${selectedDistanceKm} km`
              : `Requisito: ${activeTrack.unlockRequirement}`
            : settings.mode === 'takedown' && selectedRival
            ? `Rival: ${selectedRival.name} (${selectedRival.maxHp} HP) · ${selectedDistanceKm} km`
            : `${activeTrack.regionLabel} · ${selectedDistanceKm} km${
                selectedRankSpec && selectedTacticalSpec && settings.mode === 'arcade'
                  ? ` · #${selectedRankSpec.rankStart}→#${selectedRankSpec.rankTarget} · ALVO ${formatCareerTime(
                      selectedRankSpec.targetTimeMs / 1000
                    )} · METAS ${selectedGoalsDone}/2`
                  : ''
              }`}
        </div>
      </div>

      <div className="flex items-center gap-2.5 shrink-0 font-arcade text-[11px] font-bold tabular-nums">
        <span className="text-slate-300">{equippedCar.name}</span>
        {isTimeAttack ? (
          <span className="text-emerald-300">
            {selectedTaBest ? formatTimeAttackClock(selectedTaBest) : '--:--.--'}
          </span>
        ) : (
          !isBonusTrackId(activeTrackId) && (
            <span className="text-emerald-300">
              REC {formatPtNumber(selectedRecord)}
            </span>
          )
        )}
      </div>
    </div>
  );

  const manualButton = (
    <button
      type="button"
      data-testid="manual-btn-tracks"
      aria-label="Abrir Manual Tático"
      title="Manual Tático"
      onClick={() => {
        onUiToggleSound?.();
        setShowManual(true);
      }}
      className="cursor-pointer flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-700/80 bg-[#11171F] font-motorsport-title text-sm text-emerald-300 transition-colors hover:border-[#008B5E] hover:bg-[#161e29] hover:text-white active:scale-[0.97]"
    >
      ?
    </button>
  );

  const manualModal = (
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
  );

  if (isLandscape) {
    return (
      <div
        data-testid="track-select-overlay"
        className="pointer-events-auto absolute inset-0 z-20 flex flex-col justify-between bg-[#0B0F14]"
      >
        <ArcadeHeader
          title="SELEÇÃO DE PISTA"
          subtitle={`${TOTAL_TRACK_COUNT} CIRCUITOS · ${modeBadge}`}
          onBack={onBack}
          rightSlot={
            <div className="flex items-center gap-1.5">
              <div className="w-[248px]">{tabsBar}</div>
              {manualButton}
            </div>
          }
          compact
        />

        <div className="mx-auto flex w-full max-w-[920px] flex-1 min-h-0 flex-col justify-between gap-2 px-4 py-2.5 overflow-hidden">
          <div className="flex-1 min-h-0 flex flex-col justify-start overflow-hidden">
            {tab === 'campaign' ? campaignCards : bonusCards}
          </div>
          {selectedSummaryBar}
          {footerActions}
        </div>
        {manualModal}
      </div>
    );
  }

  return (
    <div
      data-testid="track-select-overlay"
      className="pointer-events-auto absolute inset-0 z-20 flex flex-col justify-between bg-[#0B0F14]"
    >
      <div className="flex flex-col shrink-0">
        <ArcadeHeader
          title="SELEÇÃO DE PISTA"
          subtitle={`${TOTAL_TRACK_COUNT} CIRCUITOS · ${modeBadge}`}
          onBack={onBack}
          rightSlot={manualButton}
          compact
        />
        <div className="px-3 pt-2 pb-1">{tabsBar}</div>
      </div>

      <div className="flex-1 min-h-0 flex flex-col justify-start gap-2 px-3 py-1.5 overflow-hidden">
        {tab === 'campaign' ? campaignCards : bonusCards}
      </div>

      <div className="flex flex-col gap-2 border-t border-slate-800/90 bg-[#0B0F14] px-3 py-2.5 shrink-0">
        {selectedSummaryBar}
        {footerActions}
      </div>
      {manualModal}
    </div>
  );
};
