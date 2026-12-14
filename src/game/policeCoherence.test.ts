import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyPoliceChaosEvent,
  canTriggerCampaignSpecialAttack,
  computeWantedModifiers,
  createInitialPoliceChaosHeatState,
  createInitialPoliceEvadeState,
  EVADE_CONFIG,
  EVADE_CONTACT_RADIUS,
  getMaxHeatForStarCap,
  getPoliceCap,
  POLICE_CAP_CONFIG,
  stepPoliceBustedState,
  stepPoliceChaosHeatDecay,
  stepPoliceEvadeState,
} from './physics';
import { STAGE_ORDER, STAGES } from './stages';
import { PLAYER_Y } from './types';

test('getPoliceCap returns exact caps for all 4 game modes and all 25 campaign tracks across 5 Acts', () => {
  // Fuga Infinita / Perseguição
  const endlessCap = getPoliceCap('endless', 1);
  assert.deepEqual(endlessCap, {
    maxStars: 5,
    allowHeli: true,
    allowEMP: true,
    allowSpikes: true,
    allowHeavyBlocks: true,
  });

  // Time Attack
  assert.deepEqual(getPoliceCap('time_attack', 17), {
    maxStars: 0,
    allowHeli: false,
    allowEMP: false,
    allowSpikes: false,
    allowHeavyBlocks: false,
  });

  // Modo Rival (Duelo)
  assert.deepEqual(getPoliceCap('takedown', 17), {
    maxStars: 2,
    allowHeli: false,
    allowEMP: false,
    allowSpikes: false,
    allowHeavyBlocks: false,
  });

  // Campanha 5 Atos (25 pistas): progressão coerente ★2 -> ★5 alinhada aos metadados do Ato
  for (const sid of STAGE_ORDER) {
    const expectedStars = STAGES[sid].maxWantedStars ?? 2;
    const cap = getPoliceCap('arcade', sid);
    assert.equal(cap.maxStars, expectedStars, `Track ${sid} should cap at ★${expectedStars}`);
    assert.equal(cap.allowHeavyBlocks, expectedStars >= 2);
    assert.equal(cap.allowSpikes, expectedStars >= 3);
    assert.equal(cap.allowHeli, expectedStars >= 5);
    assert.equal(cap.allowEMP, expectedStars >= 5);
  }
});

test('Campaign Heat ceiling prevents excess Heat from accumulating beyond maxStars band', () => {
  let heatState = createInitialPoliceChaosHeatState(1);
  // Track 3 in Campaign caps at ★2 (maxHeat = 199)
  for (let i = 0; i < 20; i++) {
    const res = applyPoliceChaosEvent(heatState, 'police_takedown', {
      stageId: 3,
      mode: 'arcade',
    });
    heatState = res.state;
  }
  assert.equal(heatState.starLevel, 2);
  assert.equal(heatState.heat, getMaxHeatForStarCap(2));
  assert.ok(heatState.heat < 200);

  // Time Attack never accumulates Heat or stars
  const taRes = applyPoliceChaosEvent(createInitialPoliceChaosHeatState(0), 'police_takedown', {
    stageId: 15,
    mode: 'time_attack',
  });
  assert.equal(taRes.eventTriggered, false);
  assert.equal(taRes.newStarLevel, 0);
  assert.equal(computeWantedModifiers(0).policeChance, 0);
});

test('Campaign special attack limiter enforces max 1 active special and 8s cooldown', () => {
  assert.equal(POLICE_CAP_CONFIG.campaignSpecialAttackIntervalSec, 8.0);
  assert.equal(
    canTriggerCampaignSpecialAttack({
      mode: 'arcade',
      hasActiveSpecial: true,
      cooldownSec: 0,
    }),
    false
  );
  assert.equal(
    canTriggerCampaignSpecialAttack({
      mode: 'arcade',
      hasActiveSpecial: false,
      cooldownSec: 4.5,
    }),
    false
  );
  assert.equal(
    canTriggerCampaignSpecialAttack({
      mode: 'arcade',
      hasActiveSpecial: false,
      cooldownSec: 0,
    }),
    true
  );
  // Endless has no Campaign special limiter
  assert.equal(
    canTriggerCampaignSpecialAttack({
      mode: 'endless',
      hasActiveSpecial: true,
      cooldownSec: 5,
    }),
    true
  );
});

test('Evade starts only after 3s clean outside EVADE_CONTACT_RADIUS (distance-based, never visibility-based)', () => {
  let state = createInitialPoliceEvadeState();

  // Police cruiser off-screen upward (-20px, distance from PLAYER_Y=368 is 388 <= 480 EVADE_CONTACT_RADIUS) blocks evade!
  const offscreenButInsideRadius = [
    { kind: 'police' as const, wrecked: false, y: -20 },
  ];
  const blocked = stepPoliceEvadeState({
    state,
    dt: 3.5,
    mode: 'endless',
    starLevel: 3,
    playerY: PLAYER_Y,
    traffic: offscreenButInsideRadius,
    chaosEventOccurred: false,
  });
  assert.equal(blocked.state.phase, 'idle');
  assert.equal(blocked.state.cleanTimerSec, 0);

  // Police cruiser outside EVADE_CONTACT_RADIUS (> 480px away) allows clean countdown
  const outsideRadius = [
    { kind: 'police' as const, wrecked: false, y: PLAYER_Y - EVADE_CONTACT_RADIUS - 25 },
  ];
  const clean2s = stepPoliceEvadeState({
    state: blocked.state,
    dt: 2.0,
    mode: 'endless',
    starLevel: 3,
    playerY: PLAYER_Y,
    traffic: outsideRadius,
    chaosEventOccurred: false,
  });
  assert.equal(clean2s.state.phase, 'idle');
  assert.equal(clean2s.state.cleanTimerSec, 2.0);

  const started = stepPoliceEvadeState({
    state: clean2s.state,
    dt: 1.0,
    mode: 'endless',
    starLevel: 3,
    playerY: PLAYER_Y,
    traffic: outsideRadius,
    chaosEventOccurred: false,
  });
  assert.equal(started.evadeStarted, true);
  assert.equal(started.state.phase, 'evading');
});

test('Evade bar cancels & zeroes on cruiser re-entry OR chaos event, requiring fresh 3s clean', () => {
  let state = createInitialPoliceEvadeState();
  // Enter evading (3s clean + 3s evading = 50% progress)
  state = stepPoliceEvadeState({
    state,
    dt: 3.0,
    mode: 'arcade',
    starLevel: 2,
    playerY: PLAYER_Y,
    traffic: [],
    chaosEventOccurred: false,
  }).state;
  state = stepPoliceEvadeState({
    state,
    dt: 3.0,
    mode: 'arcade',
    starLevel: 2,
    playerY: PLAYER_Y,
    traffic: [],
    chaosEventOccurred: false,
  }).state;
  assert.equal(state.phase, 'evading');
  assert.ok(state.evadeProgress >= 0.49);

  // Cancel on chaos event
  const cancelledByChaos = stepPoliceEvadeState({
    state,
    dt: 0.1,
    mode: 'arcade',
    starLevel: 2,
    playerY: PLAYER_Y,
    traffic: [],
    chaosEventOccurred: true,
  });
  assert.equal(cancelledByChaos.evadeCancelled, true);
  assert.equal(cancelledByChaos.state.phase, 'idle');
  assert.equal(cancelledByChaos.state.evadeProgress, 0);
  assert.equal(cancelledByChaos.state.cleanTimerSec, 0);

  // Need full 3s clean again
  const after2s = stepPoliceEvadeState({
    state: cancelledByChaos.state,
    dt: 2.0,
    mode: 'arcade',
    starLevel: 2,
    playerY: PLAYER_Y,
    traffic: [],
    chaosEventOccurred: false,
  });
  assert.equal(after2s.state.phase, 'idle');
});

test('Evade completion awards +1500 pts, +25 NOS, drops 2 stars (min 0), and locks Heat during Respiro (10s endless / 15s arcade & rival)', () => {
  // Endless: ★4 -> ★2 + 10s respite
  let endlessEvade = createInitialPoliceEvadeState();
  endlessEvade = stepPoliceEvadeState({
    state: endlessEvade,
    dt: EVADE_CONFIG.cleanStartConditionSec,
    mode: 'endless',
    starLevel: 4,
    playerY: PLAYER_Y,
    traffic: [],
    chaosEventOccurred: false,
  }).state;
  const endlessDone = stepPoliceEvadeState({
    state: endlessEvade,
    dt: EVADE_CONFIG.evadeBarDurationSec,
    mode: 'endless',
    starLevel: 4,
    playerY: PLAYER_Y,
    traffic: [],
    chaosEventOccurred: false,
  });
  assert.equal(endlessDone.evadeCompleted, true);
  assert.equal(endlessDone.nextStarLevel, 2);
  assert.equal(endlessDone.bonusScore, 1500);
  assert.equal(endlessDone.bonusNos, 25);
  assert.equal(endlessDone.state.phase, 'respite');
  assert.equal(endlessDone.state.respiteTimerSec, 10);

  // Campaign & Rival: ★1 -> ★0 + 15s respite
  let rivalEvade = createInitialPoliceEvadeState();
  rivalEvade = stepPoliceEvadeState({
    state: rivalEvade,
    dt: 3.0,
    mode: 'takedown',
    starLevel: 1,
    playerY: PLAYER_Y,
    traffic: [],
    chaosEventOccurred: false,
  }).state;
  const rivalDone = stepPoliceEvadeState({
    state: rivalEvade,
    dt: 6.0,
    mode: 'takedown',
    starLevel: 1,
    playerY: PLAYER_Y,
    traffic: [],
    chaosEventOccurred: false,
  });
  assert.equal(rivalDone.evadeCompleted, true);
  assert.equal(rivalDone.nextStarLevel, 0);
  assert.equal(rivalDone.state.respiteTimerSec, 15);

  // During Respiro, Heat neither rises nor decays
  const heatDuringRespite = {
    ...createInitialPoliceChaosHeatState(2),
    heat: 150,
    cleanTimeSec: 10,
  };
  const decayLocked = stepPoliceChaosHeatDecay(heatDuringRespite, 5.0, {
    maxStars: 5,
    heatLocked: true,
  });
  assert.equal(decayLocked.state.heat, 150);

  const eventLocked = applyPoliceChaosEvent(heatDuringRespite, 'police_takedown', {
    stageId: 1,
    mode: 'endless',
    heatLocked: true,
  });
  assert.equal(eventLocked.state.heat, 150);
  assert.equal(eventLocked.heatDelta, 0);
});

test('PRESO (Busted) never triggers without active police inside EVADE_CONTACT_RADIUS or while evading', () => {
  const noCop = stepPoliceBustedState({
    playerSpeedKmh: 20,
    playerX: 160,
    playerY: PLAYER_Y,
    nosActive: false,
    crashTimer: 0,
    currentBustedTimer: 2.0,
    traffic: [],
    dt: 1.0,
    starLevel: 4,
  });
  assert.equal(noCop.isBusted, false);
  assert.equal(noCop.isBeingBusted, false);
  assert.ok(noCop.bustedTimer < 2.0);

  const duringEvade = stepPoliceBustedState({
    playerSpeedKmh: 20,
    playerX: 160,
    playerY: PLAYER_Y,
    nosActive: false,
    crashTimer: 0,
    currentBustedTimer: 2.0,
    traffic: [{ kind: 'police', wrecked: false, x: 160, y: PLAYER_Y, width: 22, height: 36 }],
    dt: 1.0,
    starLevel: 4,
    isEvading: true,
  });
  assert.equal(duringEvade.isBusted, false);
  assert.equal(duringEvade.bustedTimer, 0);

  // Close contact below 55 km/h still busts cleanly
  const pinned = stepPoliceBustedState({
    playerSpeedKmh: 20,
    playerX: 160,
    playerY: PLAYER_Y,
    nosActive: false,
    crashTimer: 0,
    currentBustedTimer: 2.2,
    traffic: [{ kind: 'police', wrecked: false, x: 160, y: PLAYER_Y + 8, width: 22, height: 36 }],
    dt: 0.5,
    starLevel: 4,
    isEvading: false,
  });
  assert.equal(pinned.isBusted, true);
});
