import { CAR_COLORS } from '../shared/types.ts';
import type { BiomeType, BubbleKind, GameMap, PlayerInfo, RoadEdge } from '../shared/types.ts';

const BIOME_STYLES: Record<
  BiomeType,
  {
    ground: string;
    groundWarm: string;
    groundHill: string;
    roadShadow: string;
    roadBorder: string;
    roadAsphaltEdge: string;
    roadFill: string;
    roadLine: string;
    shortcutBorder: string;
    shortcutFill: string;
    water: string;
    waterDeep: string;
    waterShore: string;
    bridge: string;
    treeLight: string;
    treeDark: string;
    pineColor: string;
    pineLight: string;
  }
> = {
  green_valley: {
    ground: '#A3DC59',
    groundWarm: '#B8E973',
    groundHill: '#91CE47',
    roadShadow: 'rgba(15, 23, 42, 0.18)',
    roadBorder: '#FFFFFF',
    roadAsphaltEdge: '#475569',
    roadFill: '#64748B',
    roadLine: '#F8FAFC',
    shortcutBorder: '#92400E',
    shortcutFill: '#DDA86E',
    water: '#38BDF8',
    waterDeep: '#0EA5E9',
    waterShore: '#FDE68A',
    bridge: '#D97706',
    treeLight: '#7CE05F',
    treeDark: '#47AC39',
    pineColor: '#258548',
    pineLight: '#36A85E',
  },
  small_city: {
    ground: '#DCE5EF',
    groundWarm: '#EDF2F7',
    groundHill: '#CBD5E1',
    roadShadow: 'rgba(15, 23, 42, 0.20)',
    roadBorder: '#FFFFFF',
    roadAsphaltEdge: '#334155',
    roadFill: '#475569',
    roadLine: '#F8FAFC',
    shortcutBorder: '#64748B',
    shortcutFill: '#94A3B8',
    water: '#38BDF8',
    waterDeep: '#0284C7',
    waterShore: '#FDE68A',
    bridge: '#94A3B8',
    treeLight: '#6EE7B7',
    treeDark: '#10B981',
    pineColor: '#047857',
    pineLight: '#10B981',
  },
  desert_town: {
    ground: '#F7D894',
    groundWarm: '#FDE9B6',
    groundHill: '#EBC26B',
    roadShadow: 'rgba(120, 53, 15, 0.20)',
    roadBorder: '#FFFBEB',
    roadAsphaltEdge: '#5D4037',
    roadFill: '#8D6E63',
    roadLine: '#FEF3C7',
    shortcutBorder: '#78350F',
    shortcutFill: '#C79B59',
    water: '#38BDF8',
    waterDeep: '#0EA5E9',
    waterShore: '#FEF08A',
    bridge: '#B45309',
    treeLight: '#84CC16',
    treeDark: '#4D7C0F',
    pineColor: '#15803D',
    pineLight: '#22C55E',
  },
};

function makeSeedRand(seed: number) {
  let s = (seed || 12345) >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function traceRoad(ctx: CanvasRenderingContext2D, r: RoadEdge) {
  ctx.beginPath();
  ctx.moveTo(r.ax, r.ay);
  if (r.cx !== undefined && r.cy !== undefined) {
    ctx.quadraticCurveTo(r.cx, r.cy, r.bx, r.by);
  } else {
    ctx.lineTo(r.bx, r.by);
  }
}

export const PREVIEW_SCALE = 0.55;

export function renderMapToOffscreen(map: GameMap): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(map.width * PREVIEW_SCALE);
  canvas.height = Math.round(map.height * PREVIEW_SCALE);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(PREVIEW_SCALE, PREVIEW_SCALE);
  const style = BIOME_STYLES[map.biome];
  const rand = makeSeedRand(map.seed);

  // 1. Rich Sunlit Terrain + Soft Organic Rolling Meadow / Dune Patches
  const bgGrad = ctx.createLinearGradient(0, 0, map.width, map.height);
  bgGrad.addColorStop(0, style.groundWarm);
  bgGrad.addColorStop(0.5, style.ground);
  bgGrad.addColorStop(1, style.groundHill);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, map.width, map.height);

  // Organic rolling hills / terrain swells (non-grid)
  for (let i = 0; i < 42; i++) {
    const hx = rand() * map.width;
    const hy = rand() * map.height;
    const rx = 180 + rand() * 260;
    const ry = 100 + rand() * 150;
    const rot = (rand() - 0.5) * 0.5;
    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate(rot);
    ctx.fillStyle = i % 2 === 0 ? style.groundWarm : style.groundHill;
    ctx.globalAlpha = 0.32;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Subtle biome surface details (meadow wildflowers, city blocks, or sand ripples)
  ctx.save();
  if (map.biome === 'green_valley') {
    const flowerColors = ['#FFFFFF', '#FEF08A', '#FDA4AF', '#BAE6FD'];
    for (let i = 0; i < 240; i++) {
      const fx = rand() * map.width;
      const fy = rand() * map.height;
      ctx.fillStyle = flowerColors[i % flowerColors.length];
      ctx.globalAlpha = 0.72;
      ctx.beginPath();
      ctx.arc(fx, fy, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (map.biome === 'small_city') {
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.lineWidth = 2;
    for (let x = 0; x < map.width; x += 150) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, map.height);
      ctx.stroke();
    }
    for (let y = 0; y < map.height; y += 150) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(map.width, y);
      ctx.stroke();
    }
  } else {
    ctx.strokeStyle = 'rgba(217, 119, 6, 0.20)';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    for (let i = 0; i < 70; i++) {
      const sx = rand() * map.width;
      const sy = rand() * map.height;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(sx + 40, sy - 10, sx + 80, sy);
      ctx.stroke();
    }
  }
  ctx.restore();

  // Subtle atlas sector reference lines & coordinate tags (A-E, 1-3) for easy callouts
  ctx.save();
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.08)';
  ctx.lineWidth = 2;
  ctx.setLineDash([12, 12]);
  const gridCols = 5;
  const gridRows = 3;
  const colW = map.width / gridCols;
  const rowH = map.height / gridRows;
  for (let c = 1; c < gridCols; c++) {
    ctx.beginPath();
    ctx.moveTo(c * colW, 0);
    ctx.lineTo(c * colW, map.height);
    ctx.stroke();
  }
  for (let r = 1; r < gridRows; r++) {
    ctx.beginPath();
    ctx.moveTo(0, r * rowH);
    ctx.lineTo(map.width, r * rowH);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.font = '800 22px "Outfit", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let c = 0; c < gridCols; c++) {
    for (let r = 0; r < gridRows; r++) {
      const sector = `${String.fromCharCode(65 + c)}${r + 1}`;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.14)';
      ctx.fillText(sector, c * colW + 46, r * rowH + 34);
    }
  }
  ctx.restore();

  // 1b. Lush Manicured City Parks & Ponds
  for (const pk of map.parks) {
    ctx.save();
    // Walking path outer rim
    ctx.fillStyle = '#F5EBE0';
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.16)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(pk.x - 10, pk.y - 10, pk.w + 20, pk.h + 20, 22);
    ctx.fill();
    ctx.stroke();

    // Lush emerald park grass
    ctx.fillStyle = '#4ADE80';
    ctx.beginPath();
    ctx.roundRect(pk.x, pk.y, pk.w, pk.h, 16);
    ctx.fill();

    // Inner walking loop
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.roundRect(pk.x + 12, pk.y + 12, pk.w - 24, pk.h - 24, 12);
    ctx.stroke();
    ctx.setLineDash([]);

    if (pk.hasPond) {
      const px = pk.x + pk.w * 0.5;
      const py = pk.y + pk.h * 0.5;
      ctx.fillStyle = '#FEF08A';
      ctx.beginPath();
      ctx.ellipse(px, py, pk.w * 0.30, pk.h * 0.28, 0.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#38BDF8';
      ctx.beginPath();
      ctx.ellipse(px, py, pk.w * 0.25, pk.h * 0.23, 0.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px - 8, py - 4, 8, 0.2, Math.PI * 0.9);
      ctx.stroke();
    } else {
      ctx.fillStyle = '#15803D';
      ctx.font = '800 18px "Outfit", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('PARK', pk.x + pk.w * 0.5, pk.y + pk.h * 0.5);
    }

    // Little corner bushes
    ctx.fillStyle = '#16A34A';
    for (const [bx, by] of [
      [pk.x + 16, pk.y + 16],
      [pk.x + pk.w - 16, pk.y + 16],
      [pk.x + 16, pk.y + pk.h - 16],
      [pk.x + pk.w - 16, pk.y + pk.h - 16],
    ]) {
      ctx.beginPath();
      ctx.arc(bx, by, 9, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 2. Scenic Winding River with Sandy Banks, Foam, Ripples & Sailboat
  if (map.river) {
    const rv = map.river;
    const isVert = rv.orientation === 'vertical';
    const length = isVert ? map.height : map.width;
    const step = 45;
    const wave = (t: number) => Math.sin(t * 0.0038) * 24 + Math.cos(t * 0.0019) * 14;

    const buildRiverBand = (halfWidth: number) => {
      ctx.beginPath();
      for (let t = 0; t <= length + step; t += step) {
        const c = rv.pos + wave(t) - halfWidth;
        if (t === 0) {
          if (isVert) ctx.moveTo(c, t);
          else ctx.moveTo(t, c);
        } else {
          if (isVert) ctx.lineTo(c, t);
          else ctx.lineTo(t, c);
        }
      }
      for (let t = length; t >= -step; t -= step) {
        const c = rv.pos + wave(t) + halfWidth;
        if (isVert) ctx.lineTo(c, Math.max(0, t));
        else ctx.lineTo(Math.max(0, t), c);
      }
      ctx.closePath();
    };

    // Sandy shore
    ctx.fillStyle = style.waterShore;
    buildRiverBand(rv.width / 2 + 18);
    ctx.fill();

    // Main bright turquoise water
    ctx.fillStyle = style.water;
    buildRiverBand(rv.width / 2);
    ctx.fill();

    // Deeper current channel down the center
    ctx.fillStyle = style.waterDeep;
    ctx.globalAlpha = 0.42;
    buildRiverBand(rv.width * 0.26);
    ctx.fill();
    ctx.globalAlpha = 1;

    // Soft white shoreline foam strokes
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 3;
    ctx.setLineDash([28, 20]);
    for (const side of [-1, 1]) {
      ctx.beginPath();
      for (let t = 0; t <= length; t += step) {
        const c = rv.pos + wave(t) + side * (rv.width / 2 - 6);
        if (t === 0) {
          if (isVert) ctx.moveTo(c, t);
          else ctx.moveTo(t, c);
        } else {
          if (isVert) ctx.lineTo(c, t);
          else ctx.lineTo(t, c);
        }
      }
      ctx.stroke();
    }
    ctx.restore();

    // Water shimmer lines
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    for (let t = 110; t < length - 80; t += 190) {
      const mid = rv.pos + wave(t);
      if (isVert) {
        ctx.beginPath();
        ctx.moveTo(mid - 14, t);
        ctx.lineTo(mid - 14, t + 28);
        ctx.moveTo(mid + 12, t + 36);
        ctx.lineTo(mid + 12, t + 60);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(t, mid - 14);
        ctx.lineTo(t + 28, mid - 14);
        ctx.moveTo(t + 36, mid + 12);
        ctx.lineTo(t + 60, mid + 12);
        ctx.stroke();
      }
    }
    ctx.restore();

    // Detailed Illustrated Sailboat on water
    const boatT = length * 0.24;
    const boatWave = wave(boatT);
    const boatX = isVert ? rv.pos + boatWave : boatT;
    const boatY = isVert ? boatT : rv.pos + boatWave;

    ctx.save();
    ctx.translate(boatX, boatY);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(0, 14, 28, 8, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#78350F';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(0, 8);
    ctx.lineTo(0, -34);
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.moveTo(2, -32);
    ctx.quadraticCurveTo(25, -15, 21, 4);
    ctx.lineTo(2, 4);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#FEF3C7';
    ctx.beginPath();
    ctx.moveTo(-2, -26);
    ctx.lineTo(-16, 4);
    ctx.lineTo(-2, 4);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#E11D48';
    ctx.beginPath();
    ctx.moveTo(0, -34);
    ctx.lineTo(12, -30);
    ctx.lineTo(0, -26);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#EA580C';
    ctx.strokeStyle = '#7C2D12';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-22, 6);
    ctx.lineTo(24, 6);
    ctx.lineTo(15, 18);
    ctx.lineTo(-13, 18);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // 3. Depth-Layered 2D Roads, Shortcuts, Cul-de-sacs & Dashed Markings
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const r of map.roads) {
    if (!r.isShortcut) continue;
    traceRoad(ctx, r);
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.16)';
    ctx.lineWidth = r.width + 14;
    ctx.stroke();

    traceRoad(ctx, r);
    ctx.strokeStyle = style.shortcutBorder;
    ctx.lineWidth = r.width + 8;
    ctx.stroke();

    traceRoad(ctx, r);
    ctx.strokeStyle = style.shortcutFill;
    ctx.lineWidth = r.width;
    ctx.stroke();
  }
  ctx.save();
  ctx.setLineDash([12, 12]);
  ctx.strokeStyle = '#FEF3C7';
  ctx.lineWidth = 3.5;
  for (const r of map.roads) {
    if (!r.isShortcut) continue;
    traceRoad(ctx, r);
    ctx.stroke();
  }
  ctx.restore();

  for (const r of map.roads) {
    if (r.isShortcut) continue;
    ctx.save();
    ctx.translate(4, 6);
    traceRoad(ctx, r);
    ctx.strokeStyle = style.roadShadow;
    ctx.lineWidth = r.width + 12;
    ctx.stroke();
    ctx.restore();
  }

  for (const r of map.roads) {
    if (r.isShortcut) continue;
    traceRoad(ctx, r);
    ctx.strokeStyle = style.roadAsphaltEdge;
    ctx.lineWidth = r.width + 13;
    ctx.stroke();
  }
  for (const r of map.roads) {
    if (r.isShortcut) continue;
    traceRoad(ctx, r);
    ctx.strokeStyle = style.roadBorder;
    ctx.lineWidth = r.width + 7;
    ctx.stroke();
  }
  for (const cds of map.culDeSacs) {
    ctx.fillStyle = '#EF4444';
    ctx.beginPath();
    ctx.arc(cds.x, cds.y, cds.r + 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(cds.x, cds.y, cds.r + 3.5, 0, Math.PI * 2);
    ctx.fill();
  }

  for (const r of map.roads) {
    if (r.isShortcut) continue;
    traceRoad(ctx, r);
    ctx.strokeStyle = style.roadFill;
    ctx.lineWidth = r.width;
    ctx.stroke();
  }
  for (const cds of map.culDeSacs) {
    ctx.fillStyle = style.roadFill;
    ctx.beginPath();
    ctx.arc(cds.x, cds.y, cds.r, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.save();
  ctx.setLineDash([18, 16]);
  ctx.strokeStyle = style.roadLine;
  ctx.lineWidth = 3.5;
  ctx.globalAlpha = 0.94;
  for (const r of map.roads) {
    if (r.isShortcut) continue;
    traceRoad(ctx, r);
    ctx.stroke();
  }
  ctx.restore();

  // Crisp, unmistakably clear red-bordered DEAD END diamonds on cul-de-sacs
  for (const cds of map.culDeSacs) {
    ctx.save();
    ctx.translate(cds.x, cds.y);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.40)';
    ctx.beginPath();
    ctx.arc(2, 4, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = '#FACC15';
    ctx.strokeStyle = '#DC2626';
    ctx.lineWidth = 4;
    ctx.fillRect(-19, -19, 38, 38);
    ctx.strokeRect(-19, -19, 38, 38);
    ctx.restore();
    ctx.fillStyle = '#0F172A';
    ctx.font = '900 12px "Outfit", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('DEAD', cds.x, cds.y - 6);
    ctx.fillText('END', cds.x, cds.y + 7);
  }

  // 4. Bridges with Plank Details, Zebra Approaches, Guardrails & Pier Shadows
  if (map.river) {
    for (const br of map.river.bridges) {
      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
      ctx.fillRect(br.x + 5, br.y + 7, br.w, br.h);

      ctx.fillStyle = style.bridge;
      ctx.fillRect(br.x, br.y, br.w, br.h);
      ctx.fillStyle = style.roadFill;
      if (br.orientation === 'horizontal') {
        ctx.fillRect(br.x, br.y + 7, br.w, br.h - 14);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
        ctx.lineWidth = 2;
        for (let px = br.x + 14; px < br.x + br.w - 10; px += 18) {
          ctx.beginPath();
          ctx.moveTo(px, br.y + 8);
          ctx.lineTo(px, br.y + br.h - 8);
          ctx.stroke();
        }
        ctx.fillStyle = '#F8FAFC';
        ctx.fillRect(br.x, br.y, br.w, 7);
        ctx.fillRect(br.x, br.y + br.h - 7, br.w, 7);
      } else {
        ctx.fillRect(br.x + 7, br.y, br.w - 14, br.h);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
        ctx.lineWidth = 2;
        for (let py = br.y + 14; py < br.y + br.h - 10; py += 18) {
          ctx.beginPath();
          ctx.moveTo(br.x + 8, py);
          ctx.lineTo(br.x + br.w - 8, py);
          ctx.stroke();
        }
        ctx.fillStyle = '#F8FAFC';
        ctx.fillRect(br.x, br.y, 7, br.h);
        ctx.fillRect(br.x + br.w - 7, br.y, 7, br.h);
      }
      ctx.fillStyle = '#0F172A';
      ctx.strokeStyle = '#FACC15';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(br.x + br.w * 0.5 - 42, br.y + br.h * 0.5 - 14, 84, 28, 7);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FDE047';
      ctx.font = '800 15px "Outfit", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('BRIDGE', br.x + br.w * 0.5, br.y + br.h * 0.5 + 0.5);
      ctx.restore();
    }
  }

  // 5. Destination Checkered Pad
  const dest = map.destination;
  ctx.fillStyle = '#1E293B';
  ctx.beginPath();
  ctx.arc(dest.x, dest.y, dest.r + 10, 0, Math.PI * 2);
  ctx.fill();

  const tile = 16;
  ctx.save();
  ctx.beginPath();
  ctx.arc(dest.x, dest.y, dest.r, 0, Math.PI * 2);
  ctx.clip();
  for (let gx = dest.x - dest.r; gx < dest.x + dest.r; gx += tile) {
    for (let gy = dest.y - dest.r; gy < dest.y + dest.r; gy += tile) {
      const ix = Math.floor((gx - (dest.x - dest.r)) / tile);
      const iy = Math.floor((gy - (dest.y - dest.r)) / tile);
      ctx.fillStyle = (ix + iy) % 2 === 0 ? '#FFFFFF' : '#0F172A';
      ctx.fillRect(gx, gy, tile, tile);
    }
  }
  ctx.restore();

  // 6. Charming 2D Illustrated Houses, Hotels, Banks, Clubs, Diners & Fuel Stations
  for (const b of map.buildings) {
    if (b.kind === 'parking') continue;
    ctx.save();

    ctx.fillStyle = 'rgba(15, 23, 42, 0.16)';
    ctx.beginPath();
    ctx.roundRect(b.x + 7, b.y + 8, b.w, b.h, 8);
    ctx.fill();

    ctx.fillStyle = b.color;
    ctx.beginPath();
    ctx.roundRect(b.x, b.y, b.w, b.h, 7);
    ctx.fill();
    ctx.strokeStyle = b.label ? '#0F172A' : 'rgba(15, 23, 42, 0.28)';
    ctx.lineWidth = b.label ? 3 : 2;
    ctx.stroke();

    if (b.kind === 'hotel') {
      const roofH = b.h * 0.34;
      ctx.fillStyle = b.roofColor;
      ctx.beginPath();
      ctx.roundRect(b.x - 2, b.y - 2, b.w + 4, roofH, 6);
      ctx.fill();

      for (let row = 0; row < 2; row++) {
        const wy = b.y + roofH + 6 + row * (b.h * 0.19);
        for (let col = 0; col < 3; col++) {
          const wx = b.x + 9 + col * ((b.w - 18) / 3);
          ctx.fillStyle = '#38BDF8';
          ctx.fillRect(wx, wy, (b.w - 28) / 3, b.h * 0.12);
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 1.2;
          ctx.strokeRect(wx, wy, (b.w - 28) / 3, b.h * 0.12);
        }
      }

      const awnY = b.y + b.h - 16;
      const stripeW = (b.w - 18) / 5;
      for (let s = 0; s < 5; s++) {
        ctx.fillStyle = s % 2 === 0 ? '#E11D48' : '#FFFFFF';
        ctx.fillRect(b.x + 9 + s * stripeW, awnY, stripeW, 10);
      }
    } else if (b.kind === 'bank') {
      const roofH = b.h * 0.34;
      ctx.fillStyle = b.roofColor;
      ctx.beginPath();
      ctx.roundRect(b.x - 2, b.y - 2, b.w + 4, roofH, 5);
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      const cols = 4;
      for (let c = 0; c < cols; c++) {
        const cx = b.x + 8 + c * ((b.w - 22) / (cols - 1));
        ctx.fillRect(cx, b.y + roofH + 4, 6, b.h - roofH - 8);
      }
      ctx.fillStyle = '#1E293B';
      ctx.fillRect(b.x + b.w * 0.4, b.y + b.h * 0.64, b.w * 0.2, b.h * 0.34);
    } else if (b.kind === 'restaurant' || b.kind === 'shop') {
      const roofH = b.h * 0.38;
      ctx.fillStyle = b.roofColor;
      ctx.beginPath();
      ctx.roundRect(b.x - 2, b.y - 2, b.w + 4, roofH, 6);
      ctx.fill();

      const awnY = b.y + roofH + 2;
      const stripes = 5;
      const sw = (b.w - 8) / stripes;
      for (let s = 0; s < stripes; s++) {
        ctx.fillStyle = s % 2 === 0 ? b.roofColor : '#FFFFFF';
        ctx.fillRect(b.x + 4 + s * sw, awnY, sw, 9);
      }

      ctx.fillStyle = '#7DD3FC';
      ctx.fillRect(b.x + 10, b.y + b.h * 0.64, b.w * 0.28, b.h * 0.22);
      ctx.fillStyle = '#451A03';
      ctx.fillRect(b.x + b.w * 0.56, b.y + b.h * 0.64, b.w * 0.24, b.h * 0.34);
    } else if (b.kind === 'gas') {
      ctx.fillStyle = '#15803D';
      ctx.beginPath();
      ctx.roundRect(b.x, b.y, b.w, b.h * 0.48, 6);
      ctx.fill();
      ctx.fillStyle = '#FACC15';
      ctx.fillRect(b.x, b.y + b.h * 0.40, b.w, 6);
      ctx.fillStyle = '#EF4444';
      ctx.fillRect(b.x + b.w * 0.22, b.y + b.h * 0.62, 10, 14);
      ctx.fillRect(b.x + b.w * 0.64, b.y + b.h * 0.62, 10, 14);
    } else if (b.kind === 'club') {
      ctx.fillStyle = b.roofColor;
      ctx.beginPath();
      ctx.roundRect(b.x - 1, b.y - 1, b.w + 2, b.h * 0.44, 6);
      ctx.fill();
      ctx.fillStyle = '#F472B6';
      ctx.fillRect(b.x + 4, b.y + b.h * 0.44, b.w - 8, 4);
      ctx.fillStyle = '#38BDF8';
      ctx.fillRect(b.x + b.w * 0.38, b.y + b.h * 0.62, b.w * 0.24, b.h * 0.36);
    } else {
      ctx.fillStyle = '#92400E';
      ctx.fillRect(b.x + b.w * 0.72, b.y - 6, 9, 12);

      ctx.fillStyle = b.roofColor;
      ctx.beginPath();
      ctx.moveTo(b.x - 3, b.y + b.h * 0.48);
      ctx.lineTo(b.x + b.w * 0.14, b.y - 3);
      ctx.lineTo(b.x + b.w * 0.86, b.y - 3);
      ctx.lineTo(b.x + b.w + 3, b.y + b.h * 0.48);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.25)';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(b.x + b.w * 0.18, b.y + 4);
      ctx.lineTo(b.x + b.w * 0.82, b.y + 4);
      ctx.stroke();

      const winY = b.y + b.h * 0.60;
      const winW = b.w * 0.18;
      const winH = b.h * 0.20;
      ctx.fillStyle = '#7DD3FC';
      ctx.fillRect(b.x + b.w * 0.15, winY, winW, winH);
      ctx.fillRect(b.x + b.w * 0.67, winY, winW, winH);
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(b.x + b.w * 0.15, winY, winW, winH);
      ctx.strokeRect(b.x + b.w * 0.67, winY, winW, winH);

      ctx.fillStyle = '#78350F';
      ctx.fillRect(b.x + b.w * 0.42, winY, b.w * 0.16, b.h * 0.38);
      ctx.fillStyle = '#FACC15';
      ctx.beginPath();
      ctx.arc(b.x + b.w * 0.54, winY + b.h * 0.20, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 7. Lush Layered Trees, Pines, Cacti & Warm Streetlights
  for (let i = 0; i < map.trees.length; i++) {
    const t = map.trees[i];
    if (t.kind === 'barrier') {
      ctx.fillStyle = '#EA580C';
      ctx.fillRect(t.x - 12, t.y - 5, 24, 10);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(t.x - 5, t.y - 5, 10, 10);
    } else if (t.kind === 'streetlight') {
      ctx.fillStyle = 'rgba(254, 240, 138, 0.35)';
      ctx.beginPath();
      ctx.arc(t.x, t.y, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FEF08A';
      ctx.beginPath();
      ctx.arc(t.x, t.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (t.kind === 'rock') {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.16)';
      ctx.beginPath();
      ctx.arc(t.x + 2, t.y + 3, t.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#94A3B8';
      ctx.beginPath();
      ctx.arc(t.x, t.y, t.r, 0, Math.PI * 2);
      ctx.fill();
    } else if (t.kind === 'cactus') {
      ctx.fillStyle = '#15803D';
      ctx.beginPath();
      ctx.roundRect(t.x - 4, t.y - t.r * 1.1, 8, t.r * 2.0, 4);
      ctx.roundRect(t.x - 11, t.y - 4, 7, 9, 3);
      ctx.roundRect(t.x + 4, t.y - 7, 7, 9, 3);
      ctx.fill();
    } else if (i % 3 === 0) {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.16)';
      ctx.beginPath();
      ctx.ellipse(t.x + 3, t.y + t.r * 0.9, t.r * 0.8, t.r * 0.35, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#78350F';
      ctx.fillRect(t.x - 2.5, t.y + t.r * 0.45, 5, t.r * 0.5);

      ctx.fillStyle = style.pineColor;
      ctx.beginPath();
      ctx.moveTo(t.x, t.y - t.r * 1.1);
      ctx.lineTo(t.x + t.r * 0.95, t.y + t.r * 0.65);
      ctx.lineTo(t.x - t.r * 0.95, t.y + t.r * 0.65);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = style.pineLight;
      ctx.beginPath();
      ctx.moveTo(t.x, t.y - t.r * 1.55);
      ctx.lineTo(t.x + t.r * 0.72, t.y - t.r * 0.1);
      ctx.lineTo(t.x - t.r * 0.72, t.y - t.r * 0.1);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.16)';
      ctx.beginPath();
      ctx.ellipse(t.x + 3, t.y + t.r * 0.85, t.r * 0.9, t.r * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#78350F';
      ctx.fillRect(t.x - 2.5, t.y + t.r * 0.2, 5, t.r * 0.7);

      ctx.fillStyle = style.treeDark;
      ctx.beginPath();
      ctx.arc(t.x, t.y, t.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = style.treeLight;
      ctx.beginPath();
      ctx.arc(t.x - t.r * 0.22, t.y - t.r * 0.24, t.r * 0.68, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 8. Bright Curated Landmark Badges (unique per district, ultra crisp & legible)
  for (const b of map.buildings) {
    if (!b.label) continue;
    const cx = b.x + b.w * 0.5;
    const cy = b.y - 8;
    ctx.save();
    ctx.font = '800 21px "Outfit", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const textW = ctx.measureText(b.label).width + 24;
    const badgeColor =
      b.kind === 'restaurant'
        ? '#EA580C'
        : b.kind === 'hotel'
        ? '#E11D48'
        : b.kind === 'bank'
        ? '#1D4ED8'
        : b.kind === 'club'
        ? '#7C3AED'
        : b.kind === 'gas'
        ? '#16A34A'
        : '#0284C7';
    ctx.fillStyle = 'rgba(15, 23, 42, 0.35)';
    ctx.beginPath();
    ctx.roundRect(cx - textW * 0.5 - 1, cy - 14, textW + 4, 34, 8);
    ctx.fill();
    ctx.fillStyle = badgeColor;
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.roundRect(cx - textW * 0.5, cy - 16, textW, 32, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(b.label, cx, cy);
    ctx.restore();
  }

  // 8b. 3 Prominent Cyan Road Hint beacons along closer-to-finish roads
  for (const h of map.hints ?? []) {
    ctx.save();
    ctx.translate(h.x, h.y);
    ctx.fillStyle = 'rgba(6, 182, 212, 0.28)';
    ctx.beginPath();
    ctx.arc(0, 0, 58, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#06B6D4';
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(0, 0, 38, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '900 36px "Outfit", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', 0, 2);

    ctx.fillStyle = '#0F172A';
    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-36, 40, 72, 24, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#38BDF8';
    ctx.font = '800 16px "Outfit", sans-serif';
    ctx.fillText('HINT', 0, 52.5);
    ctx.restore();
  }

  // 8c. 5 Speed Drink Boosters on roads (collect up to 3 bottles, 10s boost each)
  for (const b of map.boosters ?? []) {
    ctx.save();
    ctx.translate(b.x, b.y);

    ctx.fillStyle = 'rgba(132, 204, 22, 0.30)';
    ctx.beginPath();
    ctx.arc(0, 0, 56, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#16A34A';
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, 0, 36, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#84CC16';
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(-12, -19, 24, 38, 5);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#E2E8F0';
    ctx.fillRect(-10, -18, 20, 5);
    ctx.fillRect(-10, 13, 20, 4);

    ctx.fillStyle = '#0F172A';
    ctx.fillRect(-11, -9, 22, 18);
    ctx.fillStyle = '#FACC15';
    ctx.beginPath();
    ctx.moveTo(2, -7);
    ctx.lineTo(-5, 1);
    ctx.lineTo(0, 1);
    ctx.lineTo(-2, 7);
    ctx.lineTo(5, -1);
    ctx.lineTo(0, -1);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#0F172A';
    ctx.strokeStyle = '#84CC16';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-40, 38, 80, 23, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#BEF264';
    ctx.font = '800 15px "Outfit", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('BOOST', 0, 50);
    ctx.restore();
  }

  // 9. Red Location Pin over destination
  ctx.save();
  ctx.translate(dest.x, dest.y - 46);
  ctx.fillStyle = '#E11D48';
  ctx.beginPath();
  ctx.arc(0, -26, 40, Math.PI * 0.82, Math.PI * 0.18, false);
  ctx.lineTo(0, 44);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.fillStyle = '#FACC15';
  ctx.beginPath();
  ctx.arc(0, -26, 18, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 10. Crisp Compass Rose in Top-Left Map Corner
  ctx.save();
  ctx.translate(92, 92);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, 42, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // North red needle
  ctx.fillStyle = '#EF4444';
  ctx.beginPath();
  ctx.moveTo(0, -26);
  ctx.lineTo(8, 0);
  ctx.lineTo(-8, 0);
  ctx.closePath();
  ctx.fill();
  // South white needle
  ctx.fillStyle = '#E2E8F0';
  ctx.beginPath();
  ctx.moveTo(0, 26);
  ctx.lineTo(8, 0);
  ctx.lineTo(-8, 0);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 13px "Outfit", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('N', 0, -33);
  ctx.fillText('S', 0, 33);
  ctx.fillText('W', -31, 0);
  ctx.fillText('E', 31, 0);
  ctx.restore();

  // Crisp Map Border Frame
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, map.width - 14, map.height - 14);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.lineWidth = 3;
  ctx.strokeRect(16, 16, map.width - 32, map.height - 32);

  return canvas;
}

export function drawCheckpointMarker(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  collected: boolean,
  pulsePhase: number
) {
  ctx.save();
  if (!collected) {
    ctx.strokeStyle = '#F59E0B';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y, r * (0.75 + Math.sin(pulsePhase) * 0.1), 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = collected ? '#94A3B8' : '#F59E0B';
  ctx.beginPath();
  ctx.arc(x, y, 16, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 12px "Outfit", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(collected ? 'OK' : 'CP', x, y + 0.5);
  ctx.restore();
}

export function drawDestinationOverlay(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  pulsePhase: number,
  showLabel: boolean
) {
  const ringR = Math.max(125, r + 58) + Math.sin(pulsePhase) * 10;
  ctx.save();
  ctx.fillStyle = 'rgba(225, 29, 72, 0.22)';
  ctx.beginPath();
  ctx.arc(x, y, ringR, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 11;
  ctx.beginPath();
  ctx.arc(x, y, ringR, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = '#E11D48';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(x, y, ringR, 0, Math.PI * 2);
  ctx.stroke();

  if (showLabel) {
    ctx.fillStyle = '#E11D48';
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(x - 76, y - ringR - 46, 152, 42, 10);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 24px "Outfit", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('FINISH', x, y - ringR - 25);
  }
  ctx.restore();
}

export function drawPreviewStartMarkers(ctx: CanvasRenderingContext2D, players: PlayerInfo[]) {
  if (players.length === 0) return;

  const sx = players.reduce((sum, p) => sum + p.x, 0) / players.length;
  const sy = players.reduce((sum, p) => sum + p.y, 0) / players.length;
  const pulse = Math.sin(performance.now() / 180);

  ctx.save();
  ctx.fillStyle = 'rgba(16, 185, 129, 0.22)';
  ctx.beginPath();
  ctx.arc(sx, sy, 125 + pulse * 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#10B981';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(sx, sy, 125 + pulse * 10, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#0F172A';
  ctx.strokeStyle = '#10B981';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(sx - 68, sy - 165, 136, 40, 10);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#34D399';
  ctx.font = '800 22px "Outfit", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('START', sx, sy - 145);

  // Prominent forward launch direction arrow along starting road heading
  const launchAngle = players[0].angle;
  ctx.translate(sx, sy);
  ctx.rotate(launchAngle);
  ctx.beginPath();
  ctx.moveTo(132, -10);
  ctx.lineTo(186, -10);
  ctx.lineTo(186, -24);
  ctx.lineTo(222, 0);
  ctx.lineTo(186, 24);
  ctx.lineTo(186, 10);
  ctx.lineTo(132, 10);
  ctx.closePath();
  ctx.fillStyle = '#10B981';
  ctx.fill();
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.restore();

  for (let i = 0; i < players.length; i++) {
    const p = players[i];
    const ox = (i % 2 === 0 ? -1 : 1) * (players.length > 1 ? 26 : 0);
    const oy = Math.floor(i / 2) * 34;
    drawIllustratedMapCar(ctx, p, p.x + ox, p.y + oy, p.name);
  }
}

export function drawIllustratedMapCar(
  ctx: CanvasRenderingContext2D,
  p: PlayerInfo,
  cx: number,
  cy: number,
  badgeLabel: string
) {
  const palette = CAR_COLORS.find((c) => c.id === p.colorId) ?? CAR_COLORS[0];
  const cType = p.carType ?? 'sport';

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(p.angle);

  ctx.fillStyle = 'rgba(15, 23, 42, 0.35)';
  ctx.beginPath();
  ctx.roundRect(-52, -30, 112, 64, 16);
  ctx.fill();

  const tireH = cType === 'buggy' ? 16 : 12;
  const tireY = cType === 'buggy' ? 38 : 35;
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(-42, -tireY, 26, tireH);
  ctx.fillRect(16, -tireY, 26, tireH);
  ctx.fillRect(-42, tireY - tireH, 26, tireH);
  ctx.fillRect(16, tireY - tireH, 26, tireH);

  ctx.fillStyle = palette.hex;
  ctx.beginPath();
  if (cType === 'buggy') {
    ctx.roundRect(-46, -24, 94, 48, 16);
  } else if (cType === 'muscle') {
    ctx.roundRect(-56, -30, 112, 60, 8);
  } else {
    ctx.roundRect(-54, -29, 108, 58, 14);
  }
  ctx.fill();
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 4;
  ctx.stroke();

  if (cType === 'open') {
    ctx.fillStyle = '#1E293B';
    ctx.beginPath();
    ctx.roundRect(-28, -20, 50, 40, 9);
    ctx.fill();
    ctx.fillStyle = '#475569';
    ctx.fillRect(-20, -16, 20, 13);
    ctx.fillRect(-20, 3, 20, 13);
    ctx.fillStyle = '#F8FAFC';
    ctx.beginPath();
    ctx.arc(-8, -9, 8.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.fillStyle = '#E2E8F0';
    ctx.fillRect(-26, -16, 4, 13);
    ctx.fillRect(-26, 3, 4, 13);
    ctx.fillStyle = '#BAE6FD';
    ctx.fillRect(14, -18, 9, 36);
  } else if (cType === 'buggy') {
    ctx.fillStyle = '#1E293B';
    ctx.beginPath();
    ctx.roundRect(-22, -19, 44, 38, 8);
    ctx.fill();
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 4;
    ctx.strokeRect(-22, -19, 44, 38);
    ctx.beginPath();
    ctx.moveTo(-22, 0);
    ctx.lineTo(22, 0);
    ctx.stroke();
    ctx.fillStyle = '#FDE047';
    ctx.fillRect(16, -16, 7, 32);
  } else if (cType === 'muscle') {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.fillRect(-52, -11, 104, 7);
    ctx.fillRect(-52, 4, 104, 7);
    ctx.fillStyle = palette.darkHex;
    ctx.beginPath();
    ctx.roundRect(-26, -21, 44, 42, 7);
    ctx.fill();
    ctx.fillStyle = '#BAE6FD';
    ctx.fillRect(8, -18, 13, 36);
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(-55, -24, 7, 48);
  } else {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.fillRect(-52, -6, 104, 12);
    ctx.fillStyle = palette.darkHex;
    ctx.beginPath();
    ctx.roundRect(-24, -21, 46, 42, 9);
    ctx.fill();
    ctx.fillStyle = '#BAE6FD';
    ctx.beginPath();
    ctx.roundRect(10, -18, 18, 36, 5);
    ctx.fill();
  }

  ctx.fillStyle = '#FEF08A';
  ctx.fillRect(46, -22, 8, 13);
  ctx.fillRect(46, 9, 8, 13);
  ctx.restore();

  ctx.save();
  ctx.font = '800 24px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  const w = ctx.measureText(badgeLabel).width + 24;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
  ctx.beginPath();
  ctx.roundRect(cx - w / 2, cy + 40, w, 34, 8);
  ctx.fill();
  ctx.strokeStyle = palette.hex;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = '#FFFFFF';
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeLabel, cx, cy + 57);
  ctx.restore();
}

export function drawResultsPositionsOverlay(
  ctx: CanvasRenderingContext2D,
  rankedPlayers: Array<{ player: PlayerInfo; placement: number; distToFinishPx: number }>,
  dest: { x: number; y: number; r: number }
) {
  for (const item of rankedPlayers) {
    const p = item.player;
    if (p.finishedAt !== null) continue;
    const palette = CAR_COLORS.find((c) => c.id === p.colorId) ?? CAR_COLORS[0];

    ctx.save();
    ctx.setLineDash([18, 14]);
    ctx.strokeStyle = palette.hex;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(dest.x, dest.y);
    ctx.stroke();
    ctx.restore();

    const mx = (p.x + dest.x) * 0.5;
    const my = (p.y + dest.y) * 0.5;
    const label =
      item.distToFinishPx >= 1000
        ? `${(item.distToFinishPx / 1000).toFixed(2)} km`
        : `${Math.round(item.distToFinishPx)} m`;
    ctx.save();
    ctx.font = '800 22px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(label).width + 22;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
    ctx.beginPath();
    ctx.roundRect(mx - tw * 0.5, my - 17, tw, 34, 8);
    ctx.fill();
    ctx.strokeStyle = palette.hex;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#F8FAFC';
    ctx.fillText(label, mx, my);
    ctx.restore();
  }

  for (let i = 0; i < rankedPlayers.length; i++) {
    const item = rankedPlayers[i];
    const p = item.player;
    const spread = p.finishedAt !== null ? 32 : 0;
    const ox = spread > 0 ? Math.cos(i * 1.4) * spread : 0;
    const oy = spread > 0 ? Math.sin(i * 1.4) * spread : 0;
    const distTag =
      p.finishedAt !== null
        ? `#${item.placement} ${p.name}`
        : `#${item.placement} ${p.name} (${
            item.distToFinishPx >= 1000
              ? `${(item.distToFinishPx / 1000).toFixed(1)}km`
              : `${Math.round(item.distToFinishPx)}m`
          })`;
    drawIllustratedMapCar(ctx, p, p.x + ox, p.y + oy, distTag);
  }
}

export function drawMapBubble(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  text: string,
  kind: BubbleKind
) {
  ctx.save();
  if (kind === 'emote') {
    const bw = 68;
    const bh = 56;
    const top = cy - 96;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
    ctx.strokeStyle = '#FACC15';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(cx - bw * 0.5, top, bw, bh, 18);
    ctx.fill();
    ctx.stroke();

    ctx.font = '34px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cx, top + bh * 0.5 + 2);
  } else {
    ctx.font = '800 24px "Plus Jakarta Sans", sans-serif';
    const tw = Math.max(110, ctx.measureText(text).width + 32);
    const bh = 44;
    const top = cy - 90;
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(cx - tw * 0.5, top, tw, bh, 14);
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cx - 10, top + bh - 2);
    ctx.lineTo(cx + 10, top + bh - 2);
    ctx.lineTo(cx, top + bh + 12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#0F172A';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cx, top + bh * 0.5 + 1);
  }
  ctx.restore();
}
