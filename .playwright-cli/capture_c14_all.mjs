import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

function cli(...args) {
  return execFileSync('playwright-cli', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

function saveCanvas(outPath) {
  const out = cli('eval', '() => { const c = document.querySelector("canvas"); return c ? c.toDataURL("image/png") : ""; }');
  const m = out.match(/data:image\/png;base64,([A-Za-z0-9+/=]+)/);
  if (!m) throw new Error('No canvas data URL for ' + outPath);
  fs.writeFileSync(outPath, Buffer.from(m[1], 'base64'));
  console.log('SAVED', outPath, fs.statSync(outPath).size, 'bytes');
}

function dragCanvas(dx, steps = 14) {
  cli('eval', `async () => {
    const el = document.querySelector('[aria-label*="girar"]') || document.querySelector('canvas');
    if (!el) return false;
    const r = el.getBoundingClientRect();
    const x0 = r.left + r.width * 0.5;
    const y0 = r.top + r.height * 0.5;
    el.dispatchEvent(new PointerEvent('pointerdown', { clientX: x0, clientY: y0, button: 0, buttons: 1, bubbles: true, pointerId: 1 }));
    for (let i = 1; i <= ${steps}; i++) {
      const x = x0 + (${dx}) * (i / ${steps});
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y0, button: 0, buttons: 1, bubbles: true, pointerId: 1 }));
      el.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y0, button: 0, buttons: 1, bubbles: true, pointerId: 1 }));
      await new Promise(res => setTimeout(res, 25));
    }
    window.dispatchEvent(new PointerEvent('pointerup', { clientX: x0 + (${dx}), clientY: y0, button: 0, buttons: 0, bubbles: true, pointerId: 1 }));
    el.dispatchEvent(new PointerEvent('pointerup', { clientX: x0 + (${dx}), clientY: y0, button: 0, buttons: 0, bubbles: true, pointerId: 1 }));
    return true;
  }`);
}

try {
  cli('open', 'http://localhost:3000');
  cli('resize', '1280', '720');
  cli('eval', '() => new Promise(r => setTimeout(r, 2600))');

  // Snapshot 1: rear-left (default showroom entry)
  saveCanvas('.playwright-cli/c14-rear-left.png');

  // Drag right (~+320 px) -> rotate toward front-left/dead-front
  dragCanvas(320);
  cli('eval', '() => new Promise(r => setTimeout(r, 900))');
  saveCanvas('.playwright-cli/c14-front.png');

  // Drag another +240 px -> right side profile (fuel cap + spoiler profile check)
  dragCanvas(240);
  cli('eval', '() => new Promise(r => setTimeout(r, 900))');
  saveCanvas('.playwright-cli/c14-side-right.png');

  // Click CORRER button to enter night track
  const snap = cli('snapshot');
  const m = snap.match(/button "CORRER" \[ref=([^\]]+)\]/);
  if (m) {
    console.log('Clicking CORRER', m[1]);
    cli('click', m[1]);
    cli('eval', '() => new Promise(r => setTimeout(r, 3000))');
    saveCanvas('.playwright-cli/c14-track.png');
  } else {
    console.log('CORRER button not found');
  }
  console.log('CONSOLE:\n', cli('console'));
} finally {
  try { cli('close'); } catch {}
}
