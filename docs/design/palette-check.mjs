#!/usr/bin/env node
// Checks the NeuralFeed colour tokens: WCAG contrast for text and controls, and
// minimum pairwise CIEDE2000 for the categorical palettes under simulated colour-vision
// deficiencies (Machado, Oliveira and Fernandes 2009, severity 1.0).
//
// Usage: node docs/design/palette-check.mjs [path/to/tokens.css]
// Exits 1 if any check fails, so it can run in CI.

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const tokensPath = resolve(process.argv[2] ?? resolve(here, '../../design/prototype/src/tokens.css'));


// Colour maths: sRGB <-> linear, OKLCH, CIELAB, CIEDE2000, WCAG contrast, CVD simulation.
const hexToRgb = (hex) => { const h = hex.replace('#',''); return [0,2,4].map(i => parseInt(h.slice(i,i+2),16)/255); };
const toLin = (c) => (c <= 0.04045 ? c/12.92 : ((c+0.055)/1.055)**2.4);
const fromLin = (c) => (c <= 0.0031308 ? 12.92*c : 1.055*c**(1/2.4)-0.055);
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const mul = (m, v) => m.map(r => r[0]*v[0]+r[1]*v[1]+r[2]*v[2]);
const rgbToHex = (rgb) => '#'+rgb.map(c => Math.round(clamp01(c)*255).toString(16).padStart(2,'0')).join('');
const luminance = (hex) => { const [r,g,b] = hexToRgb(hex).map(toLin); return 0.2126*r+0.7152*g+0.0722*b; };
const contrast = (a, b) => { const [x,y] = [luminance(a), luminance(b)].sort((p,q)=>q-p); return (x+0.05)/(y+0.05); };
// Machado, Oliveira and Fernandes (2009), severity 1.0, applied in linear RGB.
const CVD = {
  deuteranopia: [[0.367322,0.860646,-0.227968],[0.280085,0.672501,0.047413],[-0.01182,0.04294,0.968881]],
  protanopia: [[0.152286,1.052583,-0.204868],[0.114503,0.786281,0.099216],[-0.003882,-0.048116,1.051998]],
  tritanopia: [[1.255528,-0.076749,-0.178779],[-0.078411,0.930809,0.147602],[0.004733,0.691367,0.3039]],
};
const simulate = (hex, kind) => rgbToHex(mul(CVD[kind], hexToRgb(hex).map(toLin)).map(c => fromLin(clamp01(c))));
const lab = (hex) => {
  const [r,g,b] = hexToRgb(hex).map(toLin);
  const xyz = [0.4124564*r+0.3575761*g+0.1804375*b, 0.2126729*r+0.7151522*g+0.072175*b, 0.0193339*r+0.119192*g+0.9503041*b];
  const w = [0.95047, 1, 1.08883];
  const f = (t) => (t > 216/24389 ? Math.cbrt(t) : (24389/27*t+16)/116);
  const [fx,fy,fz] = xyz.map((v,i) => f(v/w[i]));
  return [116*fy-16, 500*(fx-fy), 200*(fy-fz)];
};
const deltaE2000 = (h1, h2) => deltaE2000Lab(lab(h1), lab(h2));
const deltaE2000Lab = ([L1,a1,b1], [L2,a2,b2]) => {
  const rad = Math.PI/180;
  const C1 = Math.hypot(a1,b1), C2 = Math.hypot(a2,b2), Cb = (C1+C2)/2;
  const G = 0.5*(1-Math.sqrt(Cb**7/(Cb**7+25**7)));
  const a1p = a1*(1+G), a2p = a2*(1+G);
  const C1p = Math.hypot(a1p,b1), C2p = Math.hypot(a2p,b2);
  const hp = (a,b) => (a===0&&b===0 ? 0 : (Math.atan2(b,a)/rad+360)%360);
  const h1p = hp(a1p,b1), h2p = hp(a2p,b2);
  const dLp = L2-L1, dCp = C2p-C1p;
  let dhp = 0;
  if (C1p*C2p !== 0) { dhp = h2p-h1p; if (dhp > 180) dhp -= 360; else if (dhp < -180) dhp += 360; }
  const dHp = 2*Math.sqrt(C1p*C2p)*Math.sin(dhp*rad/2);
  const Lbp = (L1+L2)/2, Cbp = (C1p+C2p)/2;
  let hbp = h1p+h2p;
  if (C1p*C2p !== 0) { hbp = Math.abs(h1p-h2p) > 180 ? (h1p+h2p+(h1p+h2p < 360 ? 360 : -360))/2 : (h1p+h2p)/2; }
  const T = 1-0.17*Math.cos((hbp-30)*rad)+0.24*Math.cos(2*hbp*rad)+0.32*Math.cos((3*hbp+6)*rad)-0.2*Math.cos((4*hbp-63)*rad);
  const dTheta = 30*Math.exp(-(((hbp-275)/25)**2));
  const Rc = 2*Math.sqrt(Cbp**7/(Cbp**7+25**7));
  const Sl = 1+(0.015*(Lbp-50)**2)/Math.sqrt(20+(Lbp-50)**2), Sc = 1+0.045*Cbp, Sh = 1+0.015*Cbp*T;
  const Rt = -Math.sin(2*dTheta*rad)*Rc;
  return Math.sqrt((dLp/Sl)**2+(dCp/Sc)**2+(dHp/Sh)**2+Rt*(dCp/Sc)*(dHp/Sh));
};
const minPairwise = (hexes, kind) => {
  const xs = kind === 'normal' ? hexes : hexes.map(h => simulate(h, kind));
  let min = Infinity, pair = null;
  for (let i = 0; i < xs.length; i++) for (let j = i+1; j < xs.length; j++) { const d = deltaE2000(xs[i], xs[j]); if (d < min) { min = d; pair = [i,j]; } }
  return { min, pair };
};
const hexToOklch = (hex) => {
  const [r, g, b] = hexToRgb(hex).map(toLin);
  const l = Math.cbrt(0.4122214708*r+0.5363325363*g+0.0514459929*b), m = Math.cbrt(0.2119034982*r+0.6806995451*g+0.1073969566*b), s = Math.cbrt(0.0883024619*r+0.2817188376*g+0.6299787005*b);
  const L = 0.2104542553*l+0.793617785*m-0.0040720468*s, A = 1.9779984951*l-2.428592205*m+0.4505937099*s, B = 0.0259040371*l+0.7827717662*m-0.808675766*s;
  return [L, Math.hypot(A, B)];
};
const oklchToHex = (L, C, H) => {
  const a = C*Math.cos(H*Math.PI/180), b = C*Math.sin(H*Math.PI/180);
  const l = (L+0.3963377774*a+0.2158037573*b)**3, m = (L-0.1055613458*a-0.0638541728*b)**3, s = (L-0.0894841775*a-1.291485548*b)**3;
  const rgb = [4.0767416621*l-3.3077115913*m+0.2309699292*s, -1.2684380046*l+2.6097574011*m-0.3413193965*s, -0.0041960863*l-0.7034186147*m+1.707614701*s];
  return { hex: rgbToHex(rgb.map(c => fromLin(clamp01(c)))), inGamut: rgb.every(c => c >= -0.001 && c <= 1.001) };
};


// Self-test against Sharma, Wu and Dalal (2005) reference pairs before trusting any result.
for (const [p, q, want] of [
  [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
  [[50, -1.3802, -84.2814], [50, 0, -82.7485], 1.0],
  [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
  [[22.7233, 20.0904, -46.694], [23.0331, 14.973, -42.5619], 2.0373],
]) {
  const got = deltaE2000Lab(p, q);
  if (Math.abs(got - want) > 1e-3) throw new Error('CIEDE2000 self-test failed: ' + got + ' != ' + want);
}

// Read every "--name: light-dark(#light, #dark);" pair from the tokens file.
function readTokens(css) {
  const out = { light: {}, dark: {} };
  for (const m of css.matchAll(/--([\w-]+):\s*light-dark\(\s*(#[0-9a-f]{6})\s*,\s*(#[0-9a-f]{6})\s*\)/gi)) {
    out.light[m[1]] = m[2].toLowerCase();
    out.dark[m[1]] = m[3].toLowerCase();
  }
  return out;
}

const TEXT = 4.5;
const LARGE_OR_UI = 3;
const MIN_DE = 12; // a pair below this is easy to confuse at chart sizes

const contrastPairs = [
  ['text', 'bg', TEXT], ['text', 'surface', TEXT],
  ['text-2', 'bg', TEXT], ['text-2', 'surface', TEXT], ['text-2', 'surface-sunken', TEXT],
  ['text-3', 'bg', TEXT], ['text-3', 'surface', TEXT],
  ['accent-text', 'bg', TEXT], ['accent-text', 'surface', TEXT], ['accent-text', 'accent-tint', TEXT],
  ['on-accent', 'accent', TEXT],
  ['danger', 'surface', TEXT],
  ['notice-text', 'notice-bg', TEXT],
  ['text-on-ink', 'data-ink', TEXT],
  ['border-strong', 'bg', LARGE_OR_UI], ['border-strong', 'surface', LARGE_OR_UI],
  ['accent', 'bg', LARGE_OR_UI], ['accent', 'surface', LARGE_OR_UI],
  ['data-ink', 'surface', LARGE_OR_UI], ['data-ink', 'data-paper', LARGE_OR_UI],
  ['data-ink-2', 'surface', LARGE_OR_UI],
];

const palettes = {
  modes: ['mode-create', 'mode-deep-read', 'mode-learn', 'mode-scroll', 'mode-watch', 'mode-communicate', 'mode-other'],
  topics: ['topic-1', 'topic-2', 'topic-3', 'topic-4', 'topic-5', 'topic-other'],
  platforms: ['platform-youtube', 'platform-tiktok', 'platform-instagram', 'platform-linkedin', 'platform-x', 'platform-reddit'],
};
const visions = ['normal', 'deuteranopia', 'protanopia', 'tritanopia'];

const tokens = readTokens(readFileSync(tokensPath, 'utf8'));
let failed = 0;
const pad = (s, n) => String(s).padEnd(n);

for (const mode of ['light', 'dark']) {
  const t = tokens[mode];
  console.log('\n' + mode.toUpperCase() + ': contrast');
  for (const [fg, bg, min] of contrastPairs) {
    if (!t[fg] || !t[bg]) throw new Error('missing token ' + (t[fg] ? bg : fg));
    const r = contrast(t[fg], t[bg]);
    const ok = r >= min;
    if (!ok) failed++;
    console.log('  ' + pad(fg + ' on ' + bg, 34) + pad(r.toFixed(2) + ':1', 9) + (ok ? 'pass' : 'FAIL') + ' (min ' + min + ')');
  }
  for (const [name, keys] of Object.entries(palettes)) {
    const hexes = keys.map((k) => t[k]);
    console.log('\n' + mode.toUpperCase() + ': ' + name + ' ' + hexes.join(' '));
    for (const v of visions) {
      const { min, pair } = minPairwise(hexes, v);
      const ok = min >= MIN_DE;
      if (!ok) failed++;
      console.log('  ' + pad(v, 14) + 'min dE2000 ' + pad(min.toFixed(1), 6) + '(' + keys[pair[0]] + ' / ' + keys[pair[1]] + ') ' + (ok ? 'pass' : 'FAIL'));
    }
    if (mode === 'dark') {
      // Dark categorical fills stay in one lightness band so no colour shouts or sinks (OKLCH L 0.62-0.79, C <= 0.14).
      for (const [i, h] of hexes.entries()) {
        const [L, C] = hexToOklch(h);
        if (L < 0.615 || L > 0.795 || C > 0.145) { failed++; console.log('  FAIL ' + keys[i] + ' ' + h + ' is outside the dark band: L ' + L.toFixed(3) + ', C ' + C.toFixed(3)); }
      }
      console.log('  band          every colour within OKLCH L 0.62-0.79, C <= 0.14');
    }
    // WCAG 1.4.11: a data fill is a graphical object, so it needs 3:1 against what it sits on: the surface and the paper fill.
    for (const bg of ['surface', 'data-paper']) {
      const rs = hexes.map((h) => contrast(h, t[bg]));
      const bad = rs.map((r, i) => (r < 3 ? keys[i] : null)).filter(Boolean);
      if (bad.length) failed++;
      console.log('  ' + pad('vs ' + bg, 15) + rs.map((r) => r.toFixed(2)).join('  ') + (bad.length ? '  FAIL < 3:1: ' + bad.join(', ') : '  pass (min 3:1)'));
    }
  }
}

console.log(failed ? '\n' + failed + ' check(s) failed' : '\nAll checks pass');
process.exit(failed ? 1 : 0);
