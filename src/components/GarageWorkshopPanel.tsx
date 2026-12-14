import React, { useMemo, useState } from 'react';
import { ArrowUpCircle, Check, Layers, Recycle, Shield, Wrench, Zap } from 'lucide-react';
import {
  computeEffectiveCarStats,
  dismantlePartForScrap,
  equipPartOnCar,
  getEquippedPartsForCar,
  getOwnedPartLevel,
  getPartDismantleScrap,
  getPartNextUpgradeCost,
  makePartId,
  PART_BY_ID,
  PART_FAMILIES,
  PART_FAMILY_BY_ID,
  PART_SLOTS,
  purchaseOrUpgradePart,
  unequipPartSlotOnCar,
} from '../game/economy';
import { CarMeta } from '../game/stages';
import { formatPtNumber } from '../game/stats';
import { EconomyState, PartFamily, PartSlot } from '../game/types';
import { TricolorIdentityStripe } from './ArcadeHeader';

interface GarageWorkshopPanelProps {
  car: CarMeta;
  carLocked: boolean;
  economy: EconomyState;
  isLandscape?: boolean;
  onUpdateEconomy: (next: EconomyState) => void;
  onUiSound?: (kind: 'toggle' | 'confirm') => void;
}

const FAMILY_TONE: Record<
  PartFamily,
  {
    borderActive: string;
    bgActive: string;
    accentText: string;
    barClass: string;
  }
> = {
  apex: {
    borderActive: 'border-[#008B5E]',
    bgActive: 'bg-[#0e1b17]',
    accentText: 'text-emerald-300',
    barClass: 'bg-[#008B5E]',
  },
  drift: {
    borderActive: 'border-[#F5F7FA]/75',
    bgActive: 'bg-[#151c26]',
    accentText: 'text-[#F5F7FA]',
    barClass: 'bg-[#F5F7FA]',
  },
  interceptor: {
    borderActive: 'border-[#8A1538]',
    bgActive: 'bg-[#191015]',
    accentText: 'text-rose-200',
    barClass: 'bg-[#8A1538]',
  },
};

interface BoostedStatBarProps {
  label: string;
  baseValue: number;
  effectiveValue: number;
}

export const BoostedStatBar: React.FC<BoostedStatBarProps> = ({
  label,
  baseValue,
  effectiveValue,
}) => {
  const delta = Number((effectiveValue - baseValue).toFixed(1));
  const hasBoost = delta > 0.05;
  const baseSegments = Math.min(10, Math.floor(baseValue));
  const totalSegments = Math.min(10, Math.round(effectiveValue));

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-1">
        <span className="font-arcade text-[10px] font-bold uppercase tracking-wider text-slate-400">
          {label}
        </span>
        <span className="flex items-baseline gap-1 font-arcade text-xs font-bold tabular-nums">
          <span className="text-[#F5F7FA]">{effectiveValue.toFixed(hasBoost ? 1 : 0)}/10</span>
          {hasBoost && (
            <span className="text-[10px] text-emerald-300">+{delta.toFixed(1)}</span>
          )}
        </span>
      </div>
      <div className="grid grid-cols-10 gap-1">
        {Array.from({ length: 10 }).map((_, idx) => {
          const isBase = idx < baseSegments;
          const isBonus = !isBase && idx < totalSegments;
          const isPeak = idx >= 8;
          return (
            <div
              key={idx}
              className={`h-2 rounded-[2px] transition-colors ${
                isBonus
                  ? 'bg-emerald-300'
                  : isBase
                  ? isPeak
                    ? 'bg-[#F5F7FA]'
                    : 'bg-[#008B5E]'
                  : 'bg-[#1c2533]'
              }`}
            />
          );
        })}
      </div>
    </div>
  );
};

export const GarageWorkshopPanel: React.FC<GarageWorkshopPanelProps> = ({
  car,
  carLocked,
  economy,
  isLandscape = false,
  onUpdateEconomy,
  onUiSound,
}) => {
  const [selectedSlot, setSelectedSlot] = useState<PartSlot>('engine');
  const [feedback, setFeedback] = useState<{ text: string; tone: 'emerald' | 'rose' } | null>(null);

  const equippedParts = useMemo(
    () => getEquippedPartsForCar(economy, car.id),
    [economy, car.id]
  );

  const effective = useMemo(
    () => computeEffectiveCarStats(car, equippedParts),
    [car, equippedParts]
  );

  const equippedBySlot = useMemo(() => {
    const map: Partial<Record<PartSlot, { family: PartFamily; level: number }>> = {};
    for (const item of equippedParts) {
      map[item.slot] = { family: item.family, level: item.level };
    }
    return map;
  }, [equippedParts]);

  const familyCounts = useMemo(() => {
    const counts: Record<PartFamily, number> = { apex: 0, drift: 0, interceptor: 0 };
    for (const item of equippedParts) {
      counts[item.family] += 1;
    }
    return counts;
  }, [equippedParts]);

  const activeSlotMeta = PART_SLOTS.find((s) => s.slot === selectedSlot) ?? PART_SLOTS[0];

  const handlePurchaseOrUpgrade = (family: PartFamily) => {
    const partId = makePartId(selectedSlot, family);
    const prevLevel = getOwnedPartLevel(economy, partId);
    const res = purchaseOrUpgradePart(economy, partId);
    if (!res.ok) {
      onUiSound?.('toggle');
      setFeedback({
        text:
          res.reason === 'max_level'
            ? 'Peça já está no nível máximo (Lv.3).'
            : 'Saldo insuficiente de CR$ ou Sucata.',
        tone: 'rose',
      });
      return;
    }

    let nextState = res.state;
    // Auto-equip newly acquired Lv.1 part on the active unlocked car if slot is empty
    if (prevLevel === 0 && !carLocked && !equippedBySlot[selectedSlot]) {
      const eq = equipPartOnCar(nextState, car.id, selectedSlot, family);
      if (eq.ok) nextState = eq.state;
    }

    onUiSound?.('confirm');
    onUpdateEconomy(nextState);
    const spec = PART_BY_ID[partId];
    setFeedback({
      text:
        prevLevel === 0
          ? `${spec.name} adquirida (Lv.1)${!carLocked && !equippedBySlot[selectedSlot] ? ' e equipada!' : '!'}`
          : `${spec.name} evoluída para Lv.${res.newLevel}!`,
      tone: 'emerald',
    });
  };

  const handleToggleEquip = (family: PartFamily) => {
    if (carLocked) {
      onUiSound?.('toggle');
      setFeedback({ text: 'Desbloqueie este carro para equipar peças nele.', tone: 'rose' });
      return;
    }
    const isAlreadyEquipped = equippedBySlot[selectedSlot]?.family === family;
    if (isAlreadyEquipped) {
      const nextState = unequipPartSlotOnCar(economy, car.id, selectedSlot);
      onUiSound?.('toggle');
      onUpdateEconomy(nextState);
      setFeedback({
        text: `Slot ${activeSlotMeta.shortLabel} liberado em ${car.name}.`,
        tone: 'emerald',
      });
      return;
    }

    const res = equipPartOnCar(economy, car.id, selectedSlot, family);
    if (!res.ok) {
      onUiSound?.('toggle');
      setFeedback({ text: 'Compre a peça Lv.1 antes de equipar.', tone: 'rose' });
      return;
    }
    onUiSound?.('confirm');
    onUpdateEconomy(res.state);
    const partName = PART_BY_ID[makePartId(selectedSlot, family)].name;
    setFeedback({
      text: `${partName} equipada em ${car.name}.`,
      tone: 'emerald',
    });
  };

  const handleDismantle = (family: PartFamily) => {
    const partId = makePartId(selectedSlot, family);
    const res = dismantlePartForScrap(economy, partId);
    if (!res.ok) return;
    onUiSound?.('toggle');
    onUpdateEconomy(res.state);
    setFeedback({
      text: `Desmanche concluído: +${res.scrapGained} Sucata (${
        res.newLevel === 0 ? 'removida do inventário' : `reduzida p/ Lv.${res.newLevel}`
      }).`,
      tone: 'emerald',
    });
  };

  const slotSelectorGrid = (
    <div
      data-testid="workshop-slot-selector"
      className="grid shrink-0 grid-cols-4 gap-1.5"
    >
      {PART_SLOTS.map((slotMeta) => {
        const active = selectedSlot === slotMeta.slot;
        const eq = equippedBySlot[slotMeta.slot];
        const eqFam = eq ? PART_FAMILY_BY_ID[eq.family] : null;
        return (
          <button
            key={slotMeta.slot}
            type="button"
            data-testid={`workshop-slot-${slotMeta.slot}`}
            aria-pressed={active}
            onClick={() => {
              onUiSound?.('toggle');
              setSelectedSlot(slotMeta.slot);
              setFeedback(null);
            }}
            className={`cursor-pointer relative overflow-hidden flex flex-col items-center justify-center rounded-lg border px-1.5 py-2 min-h-[52px] transition-colors active:scale-[0.98] ${
              active
                ? 'border-[#008B5E] bg-[#101c1a] text-[#F5F7FA]'
                : 'border-slate-800 bg-[#11171F] text-slate-300 hover:border-slate-600'
            }`}
          >
            <span className="font-motorsport-title text-[10px] uppercase tracking-wider whitespace-nowrap">
              {slotMeta.shortLabel}
            </span>
            <span
              className={`mt-1 font-arcade text-[9.5px] font-bold uppercase tracking-wide whitespace-nowrap tabular-nums ${
                eqFam
                  ? eq?.family === 'apex'
                    ? 'text-emerald-300'
                    : eq?.family === 'interceptor'
                    ? 'text-rose-200'
                    : 'text-[#F5F7FA]'
                  : 'text-slate-500'
              }`}
            >
              {eqFam ? `${eqFam.shortName} · L${eq!.level}` : 'VAZIO'}
            </span>
            {active && (
              <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#008B5E]" />
            )}
          </button>
        );
      })}
    </div>
  );

  const loadoutSummaryCard = (
    <div className="relative shrink-0 overflow-hidden flex flex-col gap-2.5 rounded-lg border border-slate-800/90 bg-[#11171F] p-3">
      <TricolorIdentityStripe className="absolute inset-x-0 top-0 h-[3px]" />

      <div className="flex items-center justify-between gap-2 pt-0.5 border-b border-slate-800/90 pb-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <Wrench className="h-3.5 w-3.5 text-emerald-300 shrink-0" aria-hidden="true" />
            <h3 className="font-motorsport-title text-sm uppercase tracking-wide text-[#F5F7FA] truncate">
              {car.name}
            </h3>
          </div>
          <p className="mt-0.5 font-arcade text-[10.5px] font-medium text-slate-400">
            Inventário compartilhado · {equippedParts.length}/4 slots equipados
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 font-arcade text-[10px] font-bold text-slate-300 tabular-nums">
          <span>APEX {familyCounts.apex}/4</span>
          <span aria-hidden="true" className="text-slate-600">·</span>
          <span>DRIFT {familyCounts.drift}/4</span>
          <span aria-hidden="true" className="text-slate-600">·</span>
          <span>BLIND. {familyCounts.interceptor}/4</span>
        </div>
      </div>

      {/* Live Base + Parts + Set Bonus Stat Bars */}
      <div className="grid grid-cols-2 gap-x-3.5 gap-y-2">
        <BoostedStatBar
          label="VELOCIDADE"
          baseValue={car.stats.speed}
          effectiveValue={effective.stats.speed}
        />
        <BoostedStatBar
          label="ACELERAÇÃO"
          baseValue={car.stats.accel}
          effectiveValue={effective.stats.accel}
        />
        <BoostedStatBar
          label="CURVA"
          baseValue={car.stats.grip}
          effectiveValue={effective.stats.grip}
        />
        <BoostedStatBar
          label="BLINDAGEM"
          baseValue={car.stats.armor}
          effectiveValue={effective.stats.armor}
        />
      </div>

      {/* Active Set Bonus Strip */}
      <div
        data-testid="workshop-set-bonus-strip"
        className="border-t border-slate-800/90 pt-2"
      >
        {effective.activeSets.length > 0 ? (
          <div className="flex flex-col gap-1.5">
            {effective.activeSets.map((setBonus) => {
              const tone = FAMILY_TONE[setBonus.family];
              return (
                <div
                  key={setBonus.family}
                  className={`flex items-center justify-between gap-2 rounded border px-2.5 py-1.5 ${tone.borderActive} ${tone.bgActive}`}
                >
                  <div className="min-w-0">
                    <div
                      className={`font-motorsport-title text-[10.5px] uppercase tracking-wider ${tone.accentText}`}
                    >
                      SET BONUS · {setBonus.label}
                    </div>
                    <div className="font-arcade text-[10.5px] font-medium text-slate-200 leading-snug">
                      {setBonus.effectText}
                    </div>
                  </div>
                  <span className="shrink-0 font-motorsport-title text-[10px] uppercase tracking-wider text-emerald-300 tabular-nums">
                    {setBonus.tier === 2 ? 'MÁX 4/4' : 'ATIVO 2/4'}
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2 text-left">
            <span className="font-arcade text-[10.5px] font-medium text-slate-400">
              Combine <span className="text-[#F5F7FA] font-bold">2/4</span> ou{' '}
              <span className="text-emerald-300 font-bold">4/4</span> peças da mesma família para ativar Set Bonus.
            </span>
          </div>
        )}
      </div>

      {/* Technical Modifiers Readout when parts are equipped */}
      {equippedParts.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-t border-slate-800/80 pt-1.5 font-arcade text-[10px] font-bold text-slate-300 tabular-nums">
          <span>
            HP MAX <span className="text-emerald-300">+{Math.round((effective.modifiers.maxHpMult - 1) * 100)}%</span>
          </span>
          <span aria-hidden="true" className="text-slate-600">·</span>
          <span>
            PULSO CD <span className="text-emerald-300">{Math.round((effective.modifiers.jammerCooldownMult - 1) * 100)}%</span>
          </span>
          <span aria-hidden="true" className="text-slate-600">·</span>
          <span>
            NOS VÁCUO <span className="text-emerald-300">+{Math.round((effective.modifiers.slipstreamNosMult - 1) * 100)}%</span>
          </span>
        </div>
      )}
    </div>
  );

  const partFamilyCards = (
    <div className="flex shrink-0 flex-col gap-2 pb-1">
      <div className="flex items-center justify-between gap-2 px-0.5">
        <span className="font-motorsport-title text-[11px] uppercase tracking-wider text-[#F5F7FA]">
          {activeSlotMeta.label}
        </span>
        <span className="font-arcade text-[10.5px] font-medium text-slate-400 truncate">
          {activeSlotMeta.description}
        </span>
      </div>

      {feedback && (
        <div
          data-testid="workshop-feedback"
          className={`rounded border px-2.5 py-1.5 font-arcade text-[11px] font-bold ${
            feedback.tone === 'emerald'
              ? 'border-[#008B5E]/65 bg-[#0e1a18] text-emerald-300'
              : 'border-[#8A1538]/75 bg-[#190e14] text-rose-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="flex flex-col gap-2">
        {PART_FAMILIES.map((familyMeta) => {
          const partId = makePartId(selectedSlot, familyMeta.family);
          const partSpec = PART_BY_ID[partId];
          const ownedLevel = getOwnedPartLevel(economy, partId);
          const nextCost = getPartNextUpgradeCost(partId, ownedLevel);
          const dismantleScrap = getPartDismantleScrap(partId, ownedLevel);
          const isEquippedHere = equippedBySlot[selectedSlot]?.family === familyMeta.family;
          const canAfford =
            nextCost !== null &&
            economy.credits >= nextCost.credits &&
            economy.scrap >= nextCost.scrap;
          const tone = FAMILY_TONE[familyMeta.family];

          return (
            <div
              key={partId}
              data-testid={`workshop-part-${partId}`}
              className={`rounded-lg border p-2.5 transition-colors ${
                isEquippedHere
                  ? `${tone.borderActive} ${tone.bgActive}`
                  : 'border-slate-800/90 bg-[#11171F]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`font-motorsport-title text-[10px] uppercase tracking-widest ${tone.accentText}`}
                    >
                      {familyMeta.badge}
                    </span>
                    <span aria-hidden="true" className="text-slate-600 text-[10px]">
                      ·
                    </span>
                    <span className="font-arcade text-xs font-bold text-[#F5F7FA] truncate">
                      {partSpec.name}
                    </span>
                  </div>
                  <p className="mt-0.5 font-arcade text-[10.5px] font-medium text-slate-400 leading-snug">
                    {partSpec.summary}
                  </p>
                </div>

                {/* Level Stepper 1-2-3 */}
                <div className="flex flex-col items-end shrink-0">
                  <span
                    className={`font-arcade text-[10px] font-bold uppercase tracking-wider tabular-nums ${
                      ownedLevel > 0 ? 'text-emerald-300' : 'text-slate-500'
                    }`}
                  >
                    {ownedLevel === 0 ? 'BLOQ.' : `LV.${ownedLevel}/3`}
                  </span>
                  <div className="mt-1 flex items-center gap-1" aria-hidden="true">
                    {[1, 2, 3].map((lvl) => (
                      <span
                        key={lvl}
                        className={`h-1.5 w-3.5 rounded-[1px] ${
                          ownedLevel >= lvl ? tone.barClass : 'bg-[#1c2533]'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              </div>

              {/* Action Buttons Row */}
              <div className="mt-2.5 flex flex-col gap-1.5">
                {ownedLevel > 0 && (
                  <div className="grid grid-cols-[1fr_auto] gap-1.5">
                    <button
                      type="button"
                      data-testid={`workshop-equip-${partId}`}
                      disabled={carLocked}
                      onClick={() => handleToggleEquip(familyMeta.family)}
                      aria-label={
                        isEquippedHere
                          ? `Desequipar ${partSpec.name}`
                          : `Equipar ${partSpec.name} em ${car.name}`
                      }
                      className={`min-h-[40px] cursor-pointer inline-flex items-center justify-center gap-1.5 rounded border px-2.5 py-1.5 font-arcade text-[10.5px] font-bold uppercase tracking-wider whitespace-nowrap transition-colors active:scale-[0.98] ${
                        carLocked
                          ? 'cursor-not-allowed border-slate-800 bg-[#0d1219] text-slate-500'
                          : isEquippedHere
                          ? 'border-[#008B5E] bg-[#008B5E] text-white hover:bg-[#00a36f]'
                          : 'border-slate-600/80 bg-[#17202b] text-[#F5F7FA] hover:border-[#008B5E] hover:bg-[#1a2634]'
                      }`}
                    >
                      {isEquippedHere ? (
                        <>
                          <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>EQUIPADO</span>
                        </>
                      ) : (
                        <>
                          <Layers className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>EQUIPAR</span>
                        </>
                      )}
                    </button>

                    {dismantleScrap > 0 && (
                      <button
                        type="button"
                        data-testid={`workshop-dismantle-${partId}`}
                        onClick={() => handleDismantle(familyMeta.family)}
                        aria-label={`Desmanchar ${partSpec.name} por ${dismantleScrap} Sucata`}
                        title={`Desmanchar (+${dismantleScrap} Sucata)`}
                        className="min-h-[40px] cursor-pointer inline-flex items-center justify-center gap-1 rounded border border-[#8A1538]/70 bg-[#190e14] px-3 py-1.5 font-arcade text-[10px] font-bold uppercase tracking-wider text-rose-200 whitespace-nowrap tabular-nums transition-colors hover:bg-[#8A1538] hover:text-white active:scale-[0.98]"
                      >
                        <Recycle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>+{dismantleScrap} SUC</span>
                      </button>
                    )}
                  </div>
                )}

                {nextCost ? (
                  <button
                    type="button"
                    data-testid={`workshop-upgrade-${partId}`}
                    disabled={!canAfford}
                    onClick={() => handlePurchaseOrUpgrade(familyMeta.family)}
                    aria-label={`${ownedLevel === 0 ? 'Comprar' : 'Evoluir'} ${partSpec.name} para nível ${ownedLevel + 1}`}
                    className={`w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded border px-2.5 py-1.5 font-arcade text-[10.5px] font-bold uppercase tracking-wider whitespace-nowrap tabular-nums transition-colors ${
                      canAfford
                        ? 'cursor-pointer border-emerald-400/35 bg-[#10261f] text-emerald-200 hover:bg-[#008B5E] hover:text-white active:scale-[0.98]'
                        : 'cursor-not-allowed border-slate-800 bg-[#0d1219] text-slate-500'
                    }`}
                  >
                    <ArrowUpCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      {ownedLevel === 0 ? 'COMPRAR LV.1' : `EVOLUIR LV.${ownedLevel + 1}`} ·{' '}
                      {formatPtNumber(nextCost.credits)} CR$ · {nextCost.scrap} SUC
                    </span>
                  </button>
                ) : (
                  <div className="w-full min-h-[38px] inline-flex items-center justify-center gap-1 rounded border border-slate-700/80 bg-[#0d1219] px-2.5 py-1.5 font-arcade text-[10.5px] font-bold uppercase tracking-wider text-emerald-300 whitespace-nowrap">
                    <Zap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>NÍVEL MÁXIMO (LV.3)</span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Compact Set Bonus Reference */}
      <div className="rounded-lg border border-slate-800/80 bg-[#0d1219] p-2.5">
        <div className="flex items-center gap-1.5 font-motorsport-title text-[10px] uppercase tracking-wider text-slate-300">
          <Shield className="h-3 w-3 text-emerald-300 shrink-0" aria-hidden="true" />
          <span>GUIA DE SET BONUS (2/4 E 4/4)</span>
        </div>
        <div className="mt-1.5 flex flex-col gap-1 font-arcade text-[10px] text-slate-400">
          {PART_FAMILIES.map((f) => (
            <div key={f.family} className="leading-snug">
              <span className={`font-bold ${FAMILY_TONE[f.family].accentText}`}>
                {f.shortName}:
              </span>{' '}
              2/4 {f.setBonus2Desc} · 4/4 {f.setBonus4Desc}
            </div>
          ))}
        </div>
      </div>
    </div>
  );

  if (isLandscape) {
    return (
      <div
        data-testid="garage-workshop-panel"
        className="grid flex-1 min-h-0 grid-cols-[1fr_1.15fr] items-start gap-3 overflow-y-auto"
      >
        <div className="flex flex-col gap-2.5">
          {slotSelectorGrid}
          {loadoutSummaryCard}
        </div>
        {partFamilyCards}
      </div>
    );
  }

  return (
    <div
      data-testid="garage-workshop-panel"
      className="flex flex-1 min-h-0 flex-col gap-2.5 overflow-y-auto"
    >
      {slotSelectorGrid}
      {loadoutSummaryCard}
      {partFamilyCards}
    </div>
  );
};
