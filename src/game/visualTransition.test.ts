import test from 'node:test';
import assert from 'node:assert/strict';
import { STAGES } from './stages';
import {
  createPaletteTransition,
  formatSectorBanner,
  lerpHexColor,
  lerpStagePalette,
  stepPaletteTransition,
} from './visualTransition';

test('lerpHexColor interpolates endpoints and midpoint accurately', () => {
  assert.equal(lerpHexColor('#000000', '#ffffff', 0), '#000000');
  assert.equal(lerpHexColor('#000000', '#ffffff', 1), '#ffffff');
  assert.equal(lerpHexColor('#000000', '#ffffff', 0.5), '#808080');
  assert.equal(lerpHexColor('#2d8a3e', '#475569', 0), '#2d8a3e');
  assert.equal(lerpHexColor('#2d8a3e', '#475569', 1), '#475569');
});

test('lerpStagePalette blends ground, asphalt, stripe, shoulder, and rail colors over 2s', () => {
  const pal1 = STAGES[1].palette;
  const pal3 = STAGES[3].palette;
  const mid = lerpStagePalette(pal1, pal3, 0.5);
  assert.notEqual(mid.groundBase, pal1.groundBase);
  assert.notEqual(mid.groundBase, pal3.groundBase);
  assert.notEqual(mid.asphaltBase, pal1.asphaltBase);

  let tr = createPaletteTransition(pal1, pal3, 2.0);
  // Step 1.0s (halfway)
  let res = stepPaletteTransition(tr, 1.0);
  assert.ok(res.next !== null, 'Transition should still be active at 1.0s');
  assert.ok(res.palette !== null);
  assert.equal(res.nightAlpha, 0);

  // Step remaining 1.0s (complete at 2.0s)
  res = stepPaletteTransition(res.next, 1.0);
  assert.equal(res.next, null, 'Transition should complete after 2.0s');
  assert.equal(res.palette?.groundBase, pal3.groundBase);
});

test('stepPaletteTransition smoothly interpolates nightAlpha across day-to-night stage boundary', () => {
  const dayPal = STAGES[1].palette;
  const nightPal = STAGES[4].palette;
  const tr = createPaletteTransition(dayPal, nightPal, 2.0);
  const mid = stepPaletteTransition(tr, 1.0);
  assert.ok((mid.nightAlpha ?? 0) > 0.4 && (mid.nightAlpha ?? 0) < 0.6);
  const done = stepPaletteTransition(mid.next, 1.0);
  assert.equal(done.nightAlpha, 1);
});

test('formatSectorBanner formats Endless Wanted banner and Campaign stage banner without clutter', () => {
  assert.equal(
    formatSectorBanner('endless', 2, 2, 2, 'Zona Portuária'),
    'SETOR 2 — NÍVEL DE PROCURADO ★★'
  );
  assert.equal(
    formatSectorBanner('endless', 5, 5, 5, 'Serra com Chuva'),
    'SETOR 5 — NÍVEL DE PROCURADO ★★★★★'
  );
  assert.equal(
    formatSectorBanner('arcade', 2, 1, 2, 'Zona Portuária'),
    'FASE 2 — ZONA PORTUÁRIA'
  );
});
