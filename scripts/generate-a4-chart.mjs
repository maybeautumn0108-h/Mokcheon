/**
 * Generates the printable A4 Cape of Good Hope event navigation chart
 * (`A4_행사용_희망봉_항해도.html`) by extracting exact continent polygons
 * from `B4_대항해시대_항해도.html`.
 *
 * Usage: node scripts/generate-a4-chart.mjs
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const SOURCE_B4_PATH = fileURLToPath(new URL('../B4_대항해시대_항해도.html', import.meta.url));
const OUTPUT_A4_PATH = fileURLToPath(new URL('../A4_행사용_희망봉_항해도.html', import.meta.url));

const b4Html = fs.readFileSync(SOURCE_B4_PATH, 'utf8');
const allPaths = b4Html.match(/<path[^>]*d="[^"]+"[^>]*>/g) || [];
const landPaths = allPaths.slice(1, 27).map((tag) =>
  tag.replace('stroke-width="0.38"', 'stroke-width="0.24"'),
);

const LON_MIN = -85;
const LON_MAX = 30;
const LAT_MAX = 50;
const LAT_MIN = -40;
const X_MIN = LON_MIN + 170; // 85
const Y_MIN = 75 - LAT_MAX;  // 25
const W = LON_MAX - LON_MIN; // 115 -> 230mm (2.0mm per deg, 1cm = 5deg)
const H = LAT_MAX - LAT_MIN; // 90  -> 180mm (2.0mm per deg, 1cm = 5deg)

const gridLines = [];
const axisLabels = [];

for (let lon = -80; lon <= 25; lon += 5) {
  const x = lon + 170;
  const isPrime = lon === 0;
  const isMajor = lon % 10 === 0;
  const stroke = isPrime ? '#a16207' : isMajor ? '#cbb896' : '#e5d8bd';
  const sw = isPrime ? '0.26' : isMajor ? '0.18' : '0.11';
  gridLines.push(`<line x1="${x}" y1="${Y_MIN}" x2="${x}" y2="${Y_MIN + H}" stroke="${stroke}" stroke-width="${sw}" />`);
  if (isMajor && lon >= -80 && lon <= 20) {
    const label = lon === 0 ? '0°' : lon < 0 ? `${Math.abs(lon)}°W` : `${lon}°E`;
    axisLabels.push(
      `<g transform="translate(${x}, ${Y_MIN + 1.5})">` +
        `<rect x="-3.1" y="-1.0" width="6.2" height="1.95" rx="0.4" fill="#fdf6e7" fill-opacity="0.92" stroke="#d6c29f" stroke-width="0.1" />` +
        `<text y="0.42" text-anchor="middle" font-size="1.38" font-weight="${isPrime ? '800' : '700'}" fill="${isPrime ? '#92400e' : '#573b18'}">${label}</text>` +
      `</g>`,
      `<g transform="translate(${x}, ${Y_MIN + H - 1.5})">` +
        `<rect x="-3.1" y="-1.0" width="6.2" height="1.95" rx="0.4" fill="#fdf6e7" fill-opacity="0.92" stroke="#d6c29f" stroke-width="0.1" />` +
        `<text y="0.42" text-anchor="middle" font-size="1.38" font-weight="${isPrime ? '800' : '700'}" fill="${isPrime ? '#92400e' : '#573b18'}">${label}</text>` +
      `</g>`,
    );
  }
}

for (let lat = -35; lat <= 45; lat += 5) {
  const y = 75 - lat;
  const isEq = lat === 0;
  const isMajor = lat % 10 === 0;
  const stroke = isEq ? '#b91c1c' : isMajor ? '#cbb896' : '#e5d8bd';
  const sw = isEq ? '0.32' : isMajor ? '0.18' : '0.11';
  gridLines.push(`<line x1="${X_MIN}" y1="${y}" x2="${X_MIN + W}" y2="${y}" stroke="${stroke}" stroke-width="${sw}" />`);
  if (isMajor && lat >= -30 && lat <= 40) {
    const label = isEq ? '0°(적도)' : lat > 0 ? `${lat}°N` : `${Math.abs(lat)}°S`;
    const pillW = isEq ? 7.6 : 5.6;
    axisLabels.push(
      `<g transform="translate(${X_MIN + pillW / 2 + 0.7}, ${y})">` +
        `<rect x="${-pillW / 2}" y="-1.0" width="${pillW}" height="1.95" rx="0.4" fill="#fdf6e7" fill-opacity="0.92" stroke="${isEq ? '#fca5a5' : '#d6c29f'}" stroke-width="0.1" />` +
        `<text y="0.42" text-anchor="middle" font-size="1.34" font-weight="${isEq ? '800' : '700'}" fill="${isEq ? '#991b1b' : '#573b18'}">${label}</text>` +
      `</g>`,
      `<g transform="translate(${X_MIN + W - pillW / 2 - 0.7}, ${y})">` +
        `<rect x="${-pillW / 2}" y="-1.0" width="${pillW}" height="1.95" rx="0.4" fill="#fdf6e7" fill-opacity="0.92" stroke="${isEq ? '#fca5a5' : '#d6c29f'}" stroke-width="0.1" />` +
        `<text y="0.42" text-anchor="middle" font-size="1.34" font-weight="${isEq ? '800' : '700'}" fill="${isEq ? '#991b1b' : '#573b18'}">${label}</text>` +
      `</g>`,
    );
  }
}

const PORTS_A4 = [
  { name: '리스본 [출발]', sub: '38.7°N · 9.1°W', x: 160.9, y: 36.3, lx: 159.3, ly: 35.1, anchor: 'end', kind: 'start' },
  { name: '세비야', x: 163.5, y: 38.8, lx: 164.8, ly: 39.4, anchor: 'start', kind: 'port' },
  { name: '아조레스', x: 142.8, y: 36.4, lx: 142.8, ly: 34.7, anchor: 'middle', kind: 'island' },
  { name: '카나리아', x: 154.6, y: 46.9, lx: 153.2, ly: 47.4, anchor: 'end', kind: 'island' },
  { name: '카보베르데', x: 146.4, y: 60.0, lx: 144.9, ly: 60.5, anchor: 'end', kind: 'island' },
  { name: '세인트존스', x: 117.8, y: 28.0, lx: 119.3, ly: 29.4, anchor: 'start', kind: 'port' },
  { name: '제임스타운', x: 96.2, y: 38.2, lx: 97.7, ly: 38.7, anchor: 'start', kind: 'port' },
  { name: '아바나', x: 87.6, y: 51.7, lx: 89.2, ly: 51.4, anchor: 'start', kind: 'port' },
  { name: '바이아', x: 132.0, y: 88.0, lx: 133.5, ly: 88.5, anchor: 'start', kind: 'port' },
  { name: '라플라타', x: 116.2, y: 110.2, lx: 117.7, ly: 110.7, anchor: 'start', kind: 'port' },
  { name: '엘미나', x: 168.7, y: 70.0, lx: 167.2, ly: 72.1, anchor: 'end', kind: 'port' },
  { name: '루안다', x: 182.6, y: 83.8, lx: 181.2, ly: 84.3, anchor: 'end', kind: 'port' },
  { name: '희망봉 [목표]', sub: '34.5°S · 18.5°E', x: 188.5, y: 109.5, lx: 186.4, ly: 109.1, anchor: 'end', kind: 'goal' },
];

const portSvgs = PORTS_A4.map((p) => {
  if (p.kind === 'start') {
    return (
      `<g>` +
        `<circle cx="${p.x}" cy="${p.y}" r="1.45" fill="#1d4ed8" fill-opacity="0.16" stroke="#1d4ed8" stroke-width="0.25" />` +
        `<circle cx="${p.x}" cy="${p.y}" r="0.72" fill="#1d4ed8" stroke="#fff" stroke-width="0.22" />` +
        `<text x="${p.lx}" y="${p.ly}" text-anchor="${p.anchor}" font-size="1.75" font-weight="800" fill="#1e3a8a" stroke="#fdf6e7" stroke-width="0.4" paint-order="stroke">${p.name}</text>` +
        `<text x="${p.lx}" y="${p.ly + 1.85}" text-anchor="${p.anchor}" font-size="1.25" font-weight="700" fill="#1d4ed8" stroke="#fdf6e7" stroke-width="0.35" paint-order="stroke">${p.sub}</text>` +
      `</g>`
    );
  }
  if (p.kind === 'goal') {
    return (
      `<g>` +
        `<circle cx="${p.x}" cy="${p.y}" r="1.85" fill="#b91c1c" fill-opacity="0.15" stroke="#b91c1c" stroke-width="0.28" stroke-dasharray="0.6 0.4" />` +
        `<circle cx="${p.x}" cy="${p.y}" r="0.82" fill="#dc2626" stroke="#fff" stroke-width="0.24" />` +
        `<text x="${p.lx}" y="${p.ly}" text-anchor="${p.anchor}" font-size="1.8" font-weight="800" fill="#991b1b" stroke="#fdf6e7" stroke-width="0.42" paint-order="stroke">${p.name}</text>` +
        `<text x="${p.lx}" y="${p.ly + 1.85}" text-anchor="${p.anchor}" font-size="1.25" font-weight="700" fill="#b91c1c" stroke="#fdf6e7" stroke-width="0.35" paint-order="stroke">${p.sub}</text>` +
      `</g>`
    );
  }
  const r = p.kind === 'island' ? 0.56 : 0.62;
  const fill = p.kind === 'island' ? '#b45309' : '#334155';
  const fs = p.kind === 'island' ? '1.45' : '1.5';
  return (
    `<g>` +
      `<circle cx="${p.x}" cy="${p.y}" r="${r}" fill="${fill}" stroke="#fff" stroke-width="0.2" />` +
      `<text x="${p.lx}" y="${p.ly}" text-anchor="${p.anchor}" font-size="${fs}" font-weight="700" fill="#1e293b" stroke="#fdf6e7" stroke-width="0.36" paint-order="stroke">${p.name}</text>` +
    `</g>`
  );
}).join('\n            ');

// Build high-precision 15° Azimuth Compass SVG for the Sidebar (viewBox -56 -56 112 112)
const compassTicks = [];
const compassRays = [];
const compassLabels = [];
const CARDINALS = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };
const INTERCARDINALS = { 45: 'NE', 135: 'SE', 225: 'SW', 315: 'NW' };

for (let deg = 0; deg < 360; deg += 5) {
  const rad = ((deg - 90) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const is30 = deg % 30 === 0;
  const is15 = deg % 15 === 0;
  const is90 = deg % 90 === 0;

  if (is15) {
    const rStart = is90 ? 15 : 19;
    const stroke = is90 ? '#94a3b8' : is30 ? '#cbd5e1' : '#e2e8f0';
    const sw = is90 ? '0.45' : is30 ? '0.32' : '0.2';
    compassRays.push(
      `<line x1="${(cos * rStart).toFixed(2)}" y1="${(sin * rStart).toFixed(2)}" x2="${(cos * 34.5).toFixed(2)}" y2="${(sin * 34.5).toFixed(2)}" stroke="${stroke}" stroke-width="${sw}" />`,
    );
  }

  const rInner = is90 ? 33.2 : is30 ? 34.0 : is15 ? 34.8 : 35.8;
  const rOuter = 38.2;
  const tickColor = is90 ? '#991b1b' : is30 ? '#451a03' : is15 ? '#78350f' : '#b45309';
  const tickSw = is90 ? '0.95' : is30 ? '0.72' : is15 ? '0.48' : '0.28';
  compassTicks.push(
    `<line x1="${(cos * rInner).toFixed(2)}" y1="${(sin * rInner).toFixed(2)}" x2="${(cos * rOuter).toFixed(2)}" y2="${(sin * rOuter).toFixed(2)}" stroke="${tickColor}" stroke-width="${tickSw}" />`,
  );

  if (is15) {
    const rText = is90 ? 46.2 : is30 ? 45.8 : 45.5;
    const tx = (cos * rText).toFixed(2);
    const ty = (sin * rText).toFixed(2);
    const fs = is90 ? '6.0' : is30 ? '4.9' : '4.1';
    const fw = is90 ? '900' : is30 ? '800' : '700';
    const fill = deg === 0 ? '#b91c1c' : is90 ? '#0f172a' : is30 ? '#451a03' : '#475569';
    compassLabels.push(
      `<text x="${tx}" y="${ty}" text-anchor="middle" dominant-baseline="central" font-size="${fs}" font-weight="${fw}" fill="${fill}">${deg}°</text>`,
    );
  }

  if (CARDINALS[deg]) {
    const rCard = 27.6;
    const color = deg === 0 ? '#b91c1c' : '#1e293b';
    compassLabels.push(
      `<text x="${(cos * rCard).toFixed(2)}" y="${(sin * rCard).toFixed(2)}" text-anchor="middle" dominant-baseline="central" font-size="6.4" font-weight="900" fill="${color}">${CARDINALS[deg]}</text>`,
    );
  } else if (INTERCARDINALS[deg]) {
    const rInter = 27.8;
    compassLabels.push(
      `<text x="${(cos * rInter).toFixed(2)}" y="${(sin * rInter).toFixed(2)}" text-anchor="middle" dominant-baseline="central" font-size="3.7" font-weight="800" fill="#475569">${INTERCARDINALS[deg]}</text>`,
    );
  }
}

const html = `<!doctype html>
<html lang="ko">
<head>
  <meta charset="UTF-8" />
  <title>A4 행사용 희망봉 항해도 (1cm = 5°)</title>
  <style>
    @page {
      size: 297mm 210mm;
      margin: 0;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #1e293b;
      font-family: "Pretendard", "Malgun Gothic", "Noto Sans KR", system-ui, sans-serif;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .page {
      width: 297mm;
      height: 210mm;
      margin: 0 auto;
      padding: 5.5mm 6mm;
      background: #f5ebd6;
      color: #2c1d0c;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      position: relative;
    }
    .top-bar {
      height: 11.5mm;
      margin-bottom: 2.2mm;
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 0.45mm solid #854d0e;
      padding-bottom: 1.5mm;
      gap: 4mm;
    }
    .title-group h1 {
      margin: 0;
      font-size: 13pt;
      font-weight: 900;
      color: #451a03;
      letter-spacing: -0.02em;
      line-height: 1.15;
    }
    .title-group .sub {
      font-size: 7.4pt;
      font-weight: 700;
      color: #78350f;
      margin-top: 0.4mm;
    }
    .meta-badges {
      display: flex;
      align-items: center;
      gap: 2.2mm;
      flex-shrink: 0;
    }
    .badge {
      border: 0.35mm solid #92400e;
      background: #fffbeb;
      border-radius: 1.4mm;
      padding: 0.9mm 2.2mm;
      font-size: 7.5pt;
      font-weight: 800;
      color: #78350f;
      white-space: nowrap;
    }
    .badge strong {
      color: #b91c1c;
    }
    .main-grid {
      display: flex;
      gap: 3.5mm;
      align-items: flex-start;
      flex: 1;
    }
    .map-frame {
      width: 230.8mm;
      height: 180.8mm;
      border: 0.4mm solid #78350f;
      background: #fdf8ec;
      box-shadow: 0 0.6mm 2mm rgba(69, 26, 3, 0.12);
      flex-shrink: 0;
      overflow: hidden;
    }
    .map-svg {
      width: 230mm;
      height: 180mm;
      display: block;
    }
    .sidebar {
      width: 50.7mm;
      height: 180.8mm;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 1.8mm;
    }
    .card {
      background: rgba(255, 251, 235, 0.9);
      border: 0.32mm solid #b45309;
      border-radius: 1.5mm;
      padding: 1.8mm 2.2mm;
    }
    .card h2 {
      margin: 0 0 1.2mm 0;
      font-size: 7.8pt;
      font-weight: 900;
      color: #78350f;
      border-bottom: 0.25mm solid #fde68a;
      padding-bottom: 0.6mm;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .card h2 span {
      font-size: 6.4pt;
      font-weight: 700;
      color: #b45309;
    }
    .speed-list {
      margin: 0;
      padding: 0;
      list-style: none;
      font-size: 6.8pt;
      line-height: 1.4;
    }
    .speed-list li {
      display: flex;
      justify-content: space-between;
      border-bottom: 0.15mm dashed #ebd6a7;
      padding: 0.5mm 0;
    }
    .speed-list li:last-child { border-bottom: none; }
    .speed-list .k { font-weight: 700; color: #451a03; }
    .speed-list .v { font-weight: 800; color: #0369a1; }
    .speed-list .v.warn { color: #b91c1c; }

    .legend-row {
      display: flex;
      align-items: center;
      gap: 2mm;
      font-size: 6.7pt;
      font-weight: 700;
      color: #334155;
      padding: 0.45mm 0;
    }
    .legend-swatch {
      width: 9mm;
      height: 3mm;
      flex-shrink: 0;
    }
    .compass-card {
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: 1.8mm 1.8mm 2mm 1.8mm;
      flex: 1;
      justify-content: space-around;
    }
    .compass-card h2 {
      width: 100%;
    }
    .compass-svg {
      width: 47.5mm;
      height: 47.5mm;
      display: block;
    }
    .compass-sub {
      width: 100%;
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 0.6mm 1.5mm;
      font-size: 6.3pt;
      font-weight: 700;
      color: #451a03;
      background: #fef3c7;
      border-radius: 1mm;
      padding: 1mm 1.6mm;
      text-align: center;
    }
    .scale-box {
      font-size: 6.6pt;
      line-height: 1.42;
      color: #451a03;
    }
    .print-note {
      font-size: 6.1pt;
      color: #78350f;
      text-align: center;
      font-weight: 700;
      padding: 0.9mm 1mm;
      background: #fef3c7;
      border: 0.25mm solid #d97706;
      border-radius: 1.2mm;
    }
    @media print {
      body { background: #fff; }
      .page { box-shadow: none; margin: 0; }
    }
  </style>
</head>
<body>
  <div class="page">
    <header class="top-bar">
      <div class="title-group">
        <h1>대항해시대 행사 항해도 : 대서양 · 희망봉 항로 (A4 전용)</h1>
        <div class="sub">리스본(38.7°N, 9.1°W) 출발 → 15턴 내 희망봉(34.5°S, 18.5°E) 돌파 · 미주~아프리카 해역 (85°W~30°E / 50°N~40°S)</div>
      </div>
      <div class="meta-badges">
        <div class="badge">축척: <strong>1.0 cm = 5°</strong> (2 mm = 1°)</div>
        <div class="badge">규격: <strong>A4 가로 (100% 실제크기)</strong></div>
      </div>
    </header>

    <main class="main-grid">
      <div class="map-frame">
        <svg class="map-svg" viewBox="${X_MIN} ${Y_MIN} ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <!-- Red Arrow: Prevailing Winds -->
            <marker id="windArrow" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="3.6" markerHeight="3.6" orient="auto-start-reverse">
              <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#dc2626" />
            </marker>
            <!-- Blue Arrow: Ocean Currents / Gyres -->
            <marker id="currentArrow" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="3.6" markerHeight="3.6" orient="auto-start-reverse">
              <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#2563eb" />
            </marker>
          </defs>

          <!-- Ocean Parchment Background -->
          <rect x="${X_MIN}" y="${Y_MIN}" width="${W}" height="${H}" fill="#f7eed9" />

          <!-- Equatorial Doldrums Band: 4°S (y=79) to 5°N (y=70) -->
          <rect x="${X_MIN}" y="70" width="${W}" height="9" fill="#fde68a" fill-opacity="0.42" />
          <line x1="${X_MIN}" y1="70" x2="${X_MIN + W}" y2="70" stroke="#d97706" stroke-width="0.22" stroke-dasharray="1.2 0.8" />
          <line x1="${X_MIN}" y1="79" x2="${X_MIN + W}" y2="79" stroke="#d97706" stroke-width="0.22" stroke-dasharray="1.2 0.8" />

          <!-- Latitude / Longitude Grid Lines -->
          ${gridLines.join('\n          ')}

          <!-- Tropic Guides (23.5°N / 23.5°S) -->
          <line x1="${X_MIN}" y1="51.5" x2="${X_MIN + W}" y2="51.5" stroke="#b45309" stroke-width="0.14" stroke-dasharray="0.9 0.9" opacity="0.55" />
          <line x1="${X_MIN}" y1="98.5" x2="${X_MIN + W}" y2="98.5" stroke="#b45309" stroke-width="0.14" stroke-dasharray="0.9 0.9" opacity="0.55" />

          <!-- Continents (Exact Coordinates from World Chart) -->
          <g>
            ${landPaths.join('\n            ')}
          </g>

          <!-- Degree Axis Pill Labels -->
          <g>
            ${axisLabels.join('\n            ')}
          </g>

          <!-- BLUE ARROWS: Ocean Currents & Gyres (해류 · 환류) -->
          <g fill="none" stroke="#2563eb" stroke-width="0.48" marker-end="url(#currentArrow)" opacity="0.88">
            <!-- Canary Current -->
            <path d="M 159.4 39.5 L 155.8 48.0 L 151.0 56.5" />
            <!-- Brazil Current & South Atlantic Gyre -->
            <path d="M 136.5 80.5 L 131.5 92.5 L 140.5 103.5 L 160.5 108.5" />
            <!-- Benguela Current (SW Africa Coastal Flow) -->
            <path d="M 185.2 104.5 L 181.6 94.5 L 179.2 85.0" />
          </g>

          <!-- RED ARROWS: Prevailing Winds (바람) -->
          <g fill="none" stroke="#dc2626" stroke-width="0.48" marker-end="url(#windArrow)" opacity="0.9">
            <!-- North Atlantic Westerlies -->
            <path d="M 118 32 L 141 29.5" />
            <!-- NE Trade Winds -->
            <path d="M 153.2 48.2 L 145.2 55.8" />
            <path d="M 140 54 L 122 60" />
            <!-- SE Trade Winds -->
            <path d="M 176.5 95.8 L 160.5 88.2" />
            <path d="M 164 86 L 146 80" />
            <!-- Roaring Forties Westerlies -->
            <path d="M 125 111.5 L 152 111.5" />
            <path d="M 159 111.5 L 175.5 111.4" />
          </g>

          <!-- Neutral Geographic Wind & Current Labels -->
          <text x="129.5" y="33.5" text-anchor="middle" font-size="1.45" font-weight="800" fill="#b91c1c" stroke="#f7eed9" stroke-width="0.34" paint-order="stroke">북대서양 편서풍</text>
          <text x="155.0" y="42.6" text-anchor="end" font-size="1.28" font-weight="800" fill="#1d4ed8" stroke="#f7eed9" stroke-width="0.32" paint-order="stroke">카나리아 해류</text>
          <text x="131" y="54.2" text-anchor="middle" font-size="1.45" font-weight="800" fill="#b91c1c" stroke="#f7eed9" stroke-width="0.34" paint-order="stroke">북동 무역풍</text>
          <text x="148" y="73.2" text-anchor="middle" font-size="1.65" font-weight="800" fill="#92400e" stroke="#fef3c7" stroke-width="0.4" paint-order="stroke">적도 무풍지대 (4°S ~ 5°N)</text>
          <text x="167.5" y="88.5" text-anchor="middle" font-size="1.4" font-weight="800" fill="#b91c1c" stroke="#f7eed9" stroke-width="0.34" paint-order="stroke">남동 무역풍</text>
          <text x="180.5" y="95.5" text-anchor="end" font-size="1.22" font-weight="800" fill="#1d4ed8" stroke="#f7eed9" stroke-width="0.3" paint-order="stroke">벵겔라 해류</text>
          <text x="148" y="101.2" text-anchor="middle" font-size="1.45" font-weight="800" fill="#1d4ed8" stroke="#f7eed9" stroke-width="0.34" paint-order="stroke">브라질 해류 · 남대서양 환류</text>
          <text x="142" y="109.8" text-anchor="middle" font-size="1.45" font-weight="800" fill="#b91c1c" stroke="#f7eed9" stroke-width="0.34" paint-order="stroke">포효하는 40도선 편서풍</text>

          <!-- Ocean & Continent Watermarks -->
          <text x="135" y="42" text-anchor="middle" font-size="2.6" font-weight="800" fill="#0c4a6e" opacity="0.20" letter-spacing="0.4">북 대 서 양</text>
          <text x="157" y="96" text-anchor="middle" font-size="2.6" font-weight="800" fill="#0c4a6e" opacity="0.20" letter-spacing="0.4">남 대 서 양</text>
          <text x="112" y="83" text-anchor="middle" font-size="2.4" font-weight="800" fill="#78350f" opacity="0.28">남아메리카</text>
          <text x="171" y="53" text-anchor="middle" font-size="2.5" font-weight="800" fill="#78350f" opacity="0.28">아프리카</text>

          <!-- Ports -->
          <g>
            ${portSvgs}
          </g>

          <!-- Exact Physical Ruler Verification Scale Bar in Open Sargasso Sea -->
          <g transform="translate(101.5, 47.0)">
            <rect x="-2.2" y="-3.0" width="24.8" height="5.8" rx="0.6" fill="#fffbeb" fill-opacity="0.94" stroke="#78350f" stroke-width="0.22" />
            <text x="10.0" y="-1.3" text-anchor="middle" font-size="1.26" font-weight="800" fill="#78350f">눈금 검정자 (실제 자 4.0 cm = 20°)</text>
            <rect x="0" y="-0.3" width="5" height="1.1" fill="#1e293b" />
            <rect x="5" y="-0.3" width="5" height="1.1" fill="#fffbeb" stroke="#1e293b" stroke-width="0.14" />
            <rect x="10" y="-0.3" width="5" height="1.1" fill="#1e293b" />
            <rect x="15" y="-0.3" width="5" height="1.1" fill="#fffbeb" stroke="#1e293b" stroke-width="0.14" />
            <text x="0" y="2.1" text-anchor="middle" font-size="1.15" font-weight="700" fill="#1e293b">0</text>
            <text x="5" y="2.1" text-anchor="middle" font-size="1.15" font-weight="700" fill="#1e293b">1cm(5°)</text>
            <text x="10" y="2.1" text-anchor="middle" font-size="1.15" font-weight="700" fill="#1e293b">2cm(10°)</text>
            <text x="15" y="2.1" text-anchor="middle" font-size="1.15" font-weight="700" fill="#1e293b">3cm</text>
            <text x="20" y="2.1" text-anchor="middle" font-size="1.15" font-weight="700" fill="#1e293b">4cm(20°)</text>
          </g>
        </svg>
      </div>

      <aside class="sidebar">
        <div class="card">
          <h2>바람별 1턴 이동 <span>(A4 자 측정)</span></h2>
          <ul class="speed-list">
            <li><span class="k">순풍 (바람과 같은 방향)</span><span class="v">3.4 cm (16.8°)</span></li>
            <li><span class="k">측풍 (비교적 순조로운 바람)</span><span class="v">2.5 cm (12.6°)</span></li>
            <li><span class="k">약풍 (고위도 등 약한 바람)</span><span class="v">1.7 cm (8.4°)</span></li>
            <li><span class="k">역풍 (맞바람)</span><span class="v warn">0.8 cm (4.2°)</span></li>
            <li><span class="k">적도 무풍대 (4°S~5°N)</span><span class="v warn">0.6 cm (3.0°)</span></li>
          </ul>
        </div>

        <div class="card">
          <h2>해류 · 바람 범례</h2>
          <div class="legend-row">
            <svg class="legend-swatch" viewBox="0 0 36 12">
              <line x1="2" y1="6" x2="29" y2="6" stroke="#dc2626" stroke-width="2.2" />
              <polygon points="27,2.2 35,6 27,9.8" fill="#dc2626" />
            </svg>
            <span style="color:#b91c1c;">빨간 화살표 : 바람</span>
          </div>
          <div class="legend-row">
            <svg class="legend-swatch" viewBox="0 0 36 12">
              <line x1="2" y1="6" x2="29" y2="6" stroke="#2563eb" stroke-width="2.2" />
              <polygon points="27,2.2 35,6 27,9.8" fill="#2563eb" />
            </svg>
            <span style="color:#1d4ed8;">파란 화살표 : 해류 · 환류</span>
          </div>
        </div>

        <div class="card compass-card">
          <h2>항해 방위각 나침반 <span>(15° 단위)</span></h2>
          <svg class="compass-svg" viewBox="-53 -53 106 106" xmlns="http://www.w3.org/2000/svg">
            <circle cx="0" cy="0" r="50.5" fill="#fffbeb" stroke="#d97706" stroke-width="0.45" />
            <circle cx="0" cy="0" r="38.2" fill="#fdf6e7" stroke="#78350f" stroke-width="0.6" />
            <circle cx="0" cy="0" r="34.5" fill="none" stroke="#b45309" stroke-width="0.3" />
            ${compassRays.join('\n            ')}
            ${compassTicks.join('\n            ')}
            <!-- Classic 8-point Compass Star -->
            <g>
              <!-- Diagonal NE/SE/SW/NW secondary points -->
              <polygon points="0,-16 3.5,-3.5 16,0 3.5,3.5 0,16 -3.5,3.5 -16,0 -3.5,-3.5" transform="rotate(45)" fill="#cbd5e1" stroke="#475569" stroke-width="0.4" />
              <!-- Primary N/E/S/W star -->
              <polygon points="0,-22 4.2,-4.2 0,0" fill="#dc2626" stroke="#7f1d1d" stroke-width="0.35" />
              <polygon points="0,-22 -4.2,-4.2 0,0" fill="#991b1b" stroke="#7f1d1d" stroke-width="0.35" />
              <polygon points="22,0 4.2,4.2 0,0" fill="#1e293b" stroke="#0f172a" stroke-width="0.3" />
              <polygon points="22,0 4.2,-4.2 0,0" fill="#64748b" stroke="#0f172a" stroke-width="0.3" />
              <polygon points="0,22 -4.2,4.2 0,0" fill="#1e293b" stroke="#0f172a" stroke-width="0.3" />
              <polygon points="0,22 4.2,4.2 0,0" fill="#64748b" stroke="#0f172a" stroke-width="0.3" />
              <polygon points="-22,0 -4.2,-4.2 0,0" fill="#1e293b" stroke="#0f172a" stroke-width="0.3" />
              <polygon points="-22,0 -4.2,4.2 0,0" fill="#64748b" stroke="#0f172a" stroke-width="0.3" />
              <circle cx="0" cy="0" r="2.3" fill="#fef3c7" stroke="#78350f" stroke-width="0.5" />
            </g>
            ${compassLabels.join('\n            ')}
          </svg>
          <div class="compass-sub">
            <span>0° = 북 (N)</span>
            <span>90° = 동 (E)</span>
            <span>180° = 남 (S)</span>
            <span>270° = 서 (W)</span>
          </div>
        </div>

        <div class="card scale-box">
          <h2>작도 · 항해 기준</h2>
          <div>• <strong>축척</strong>: <strong>1.0 cm = 5°</strong> (2 mm = 1°)</div>
          <div>• <strong>위도</strong>: 선단 정기 위치 확인은 2턴마다 제공</div>
        </div>

        <div class="print-note">인쇄 시 반드시 「실제 크기 / 배율 100%」 설정</div>
      </aside>
    </main>
  </div>
</body>
</html>
`;

fs.writeFileSync(OUTPUT_A4_PATH, html, 'utf8');
console.log(`Generated ${OUTPUT_A4_PATH}`);
