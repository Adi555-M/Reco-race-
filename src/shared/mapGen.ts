import { CAR_COLORS } from './types.ts';
import type {
  BiomeType,
  BuildingKind,
  BuildingObstacle,
  CellRouteStep,
  DistanceSign,
  GameMap,
  ParkArea,
  RiverData,
  RoadEdge,
  RoadHint,
  SpeedBooster,
  StartSlot,
  TrafficCar,
  TreeObstacle,
} from './types.ts';

export const WORLD_WIDTH = 4500;
export const WORLD_HEIGHT = 3300;

const COLS = 15;
const ROWS = 11;
const CELL = 300;

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function cellCenter(c: number, r: number) {
  return { x: c * CELL + CELL / 2, y: r * CELL + CELL / 2 };
}

function keyOf(c: number, r: number) {
  return `${c},${r}`;
}

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - ax, py - ay);
  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  if (t < 0) t = 0;
  if (t > 1) t = 1;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function distToRoad(px: number, py: number, road: RoadEdge): number {
  if (road.cx !== undefined && road.cy !== undefined) {
    let minD = Infinity;
    let prevX = road.ax;
    let prevY = road.ay;
    for (let i = 1; i <= 8; i++) {
      const t = i / 8;
      const u = 1 - t;
      const nx = u * u * road.ax + 2 * u * t * road.cx + t * t * road.bx;
      const ny = u * u * road.ay + 2 * u * t * road.cy + t * t * road.by;
      const d = distToSegment(px, py, prevX, prevY, nx, ny);
      if (d < minD) minD = d;
      prevX = nx;
      prevY = ny;
    }
    return minD;
  }
  return distToSegment(px, py, road.ax, road.ay, road.bx, road.by);
}

export function generateMap(seedInput?: number): GameMap {
  const seed = seedInput ?? Math.floor(Math.random() * 2147483647);
  const rand = mulberry32(seed);

  const biomes: BiomeType[] = ['green_valley', 'small_city', 'desert_town'];
  const biome = biomes[Math.floor(rand() * biomes.length)];

  // River (~85% of maps) separating city districts with 1-2 bridges
  const hasRiver = rand() < 0.85;
  let river: RiverData | null = null;
  let riverSplitCol = -1;
  let riverSplitRow = -1;
  const bridgeCells = new Set<string>();

  const edgeKey = (c1: number, r1: number, c2: number, r2: number) => {
    const a = keyOf(c1, r1);
    const b = keyOf(c2, r2);
    return a < b ? `${a}|${b}` : `${b}|${a}`;
  };

  if (hasRiver) {
    const vertical = rand() < 0.6;
    if (vertical) {
      riverSplitCol = 6 + Math.floor(rand() * 2); // col 6 or 7
      const pos = (riverSplitCol + 1) * CELL;
      const b1 = 2 + Math.floor(rand() * 2);
      let b2 = 7 + Math.floor(rand() * 2);
      if (rand() < 0.35) b2 = b1;
      const bridges: RiverData['bridges'] = [];
      const rows = b1 === b2 ? [b1] : [b1, b2];
      for (const r of rows) {
        bridgeCells.add(edgeKey(riverSplitCol, r, riverSplitCol + 1, r));
        bridges.push({
          x: pos - 44,
          y: r * CELL + CELL / 2 - 40,
          w: 88,
          h: 80,
          orientation: 'horizontal',
        });
      }
      river = { orientation: 'vertical', pos, width: 62, bridges };
    } else {
      riverSplitRow = 4 + Math.floor(rand() * 2); // row 4 or 5
      const pos = (riverSplitRow + 1) * CELL;
      const b1 = 2 + Math.floor(rand() * 3);
      let b2 = 10 + Math.floor(rand() * 3);
      if (rand() < 0.35) b2 = b1;
      const bridges: RiverData['bridges'] = [];
      const cols = b1 === b2 ? [b1] : [b1, b2];
      for (const c of cols) {
        bridgeCells.add(edgeKey(c, riverSplitRow, c, riverSplitRow + 1));
        bridges.push({
          x: c * CELL + CELL / 2 - 40,
          y: pos - 44,
          w: 80,
          h: 88,
          orientation: 'vertical',
        });
      }
      river = { orientation: 'horizontal', pos, width: 62, bridges };
    }
  }

  const canCross = (c1: number, r1: number, c2: number, r2: number) => {
    if (riverSplitCol >= 0) {
      if ((c1 === riverSplitCol && c2 === riverSplitCol + 1) || (c2 === riverSplitCol && c1 === riverSplitCol + 1)) {
        return bridgeCells.has(edgeKey(c1, r1, c2, r2));
      }
    }
    if (riverSplitRow >= 0) {
      if ((r1 === riverSplitRow && r2 === riverSplitRow + 1) || (r2 === riverSplitRow && r1 === riverSplitRow + 1)) {
        return bridgeCells.has(edgeKey(c1, r1, c2, r2));
      }
    }
    return true;
  };

  const flipX = rand() < 0.5;
  const flipY = rand() < 0.5;
  const startCell = {
    c: flipX ? COLS - 1 - Math.floor(rand() * 2) : Math.floor(rand() * 2),
    r: flipY ? ROWS - 1 - Math.floor(rand() * 2) : Math.floor(rand() * 2),
  };
  const destCell = {
    c: flipX ? Math.floor(rand() * 2) : COLS - 1 - Math.floor(rand() * 2),
    r: flipY ? Math.floor(rand() * 2) : ROWS - 1 - Math.floor(rand() * 2),
  };

  const activeCells = new Set<string>();
  const roadEdges = new Set<string>();
  const adj = new Map<string, Set<string>>();

  const addEdge = (c1: number, r1: number, c2: number, r2: number) => {
    const k1 = keyOf(c1, r1);
    const k2 = keyOf(c2, r2);
    activeCells.add(k1);
    activeCells.add(k2);
    roadEdges.add(edgeKey(c1, r1, c2, r2));
    if (!adj.has(k1)) adj.set(k1, new Set());
    if (!adj.has(k2)) adj.set(k2, new Set());
    adj.get(k1)!.add(k2);
    adj.get(k2)!.add(k1);
  };

  const carvePath = (
    from: { c: number; r: number },
    to: { c: number; r: number },
    wanderBias: number,
    avoidExisting = false
  ): boolean => {
    let cur = { ...from };
    const visited = new Set<string>([keyOf(cur.c, cur.r)]);
    const stack: Array<{ c: number; r: number }> = [cur];

    for (let iter = 0; iter < 360; iter++) {
      if (cur.c === to.c && cur.r === to.r) {
        for (let i = 0; i < stack.length - 1; i++) {
          addEdge(stack[i].c, stack[i].r, stack[i + 1].c, stack[i + 1].r);
        }
        return true;
      }

      const dirs = [
        { dc: 1, dr: 0 },
        { dc: -1, dr: 0 },
        { dc: 0, dr: 1 },
        { dc: 0, dr: -1 },
      ];
      const candidates = dirs
        .map((d) => ({ c: cur.c + d.dc, r: cur.r + d.dr }))
        .filter(
          (n) =>
            n.c >= 0 &&
            n.c < COLS &&
            n.r >= 0 &&
            n.r < ROWS &&
            !visited.has(keyOf(n.c, n.r)) &&
            canCross(cur.c, cur.r, n.c, n.r)
        );

      if (candidates.length === 0) {
        stack.pop();
        if (stack.length === 0) return false;
        cur = stack[stack.length - 1];
        continue;
      }

      candidates.sort((a, b) => {
        const aPen = avoidExisting && activeCells.has(keyOf(a.c, a.r)) ? 12 : 0;
        const bPen = avoidExisting && activeCells.has(keyOf(b.c, b.r)) ? 12 : 0;
        const da = Math.abs(a.c - to.c) + Math.abs(a.r - to.r) + aPen + (rand() - 0.5) * wanderBias;
        const db = Math.abs(b.c - to.c) + Math.abs(b.r - to.r) + bPen + (rand() - 0.5) * wanderBias;
        return da - db;
      });

      const chosen = candidates[0];
      visited.add(keyOf(chosen.c, chosen.r));
      stack.push(chosen);
      cur = chosen;
    }
    return false;
  };

  // Snake path through 3 far-apart waypoints so the shortest route takes ~65-120 seconds!
  const wp1 = {
    c: flipX ? COLS - 3 : 2,
    r: flipY ? 1 + Math.floor(rand() * 2) : ROWS - 2 - Math.floor(rand() * 2),
  };
  const wp2 = {
    c: Math.floor(COLS * 0.5) + (rand() < 0.5 ? -1 : 1),
    r: flipY ? ROWS - 2 : 1,
  };
  const wp3 = {
    c: flipX ? 3 : COLS - 4,
    r: flipY ? 2 : ROWS - 3,
  };

  const ok1 = carvePath(startCell, wp1, 4.5, true);
  const ok2 = carvePath(wp1, wp2, 4.5, true);
  const ok3 = carvePath(wp2, wp3, 4.5, true);
  const ok4 = carvePath(wp3, destCell, 4.5, true);
  if (!ok1 || !ok2 || !ok3 || !ok4) {
    carvePath(startCell, destCell, 3.0);
  }

  const activeList = () =>
    Array.from(activeCells).map((k) => {
      const [c, r] = k.split(',').map(Number);
      return { c, r };
    });

  // Add 2-3 small local loops (only 2-3 cells apart so they don't collapse the long route)
  for (let loopTry = 0; loopTry < 6; loopTry++) {
    const list = activeList();
    if (list.length < 5) break;
    const a = list[Math.floor(rand() * list.length)];
    const b = list[Math.floor(rand() * list.length)];
    const dist = Math.abs(a.c - b.c) + Math.abs(a.r - b.r);
    if (dist >= 2 && dist <= 3) {
      carvePath(a, b, 2.5, true);
    }
  }

  for (const bk of bridgeCells) {
    const [pA, pB] = bk.split('|');
    const [c1, r1] = pA.split(',').map(Number);
    const [c2, r2] = pB.split(',').map(Number);
    const k1 = keyOf(c1, r1);
    const k2 = keyOf(c2, r2);
    if (!activeCells.has(k1)) {
      const list = activeList();
      const target = list[Math.floor(rand() * list.length)];
      carvePath({ c: c1, r: r1 }, target, 2.0);
    }
    if (!activeCells.has(k2)) {
      const list = activeList();
      const target = list[Math.floor(rand() * list.length)];
      carvePath({ c: c2, r: r2 }, target, 2.0);
    }
    addEdge(c1, r1, c2, r2);
  }

  // Add 8-10 deceptive Dead Ends (1-3 cells long!) so wrong turns cost real exploration time
  const deadEndCenters: Array<{ x: number; y: number }> = [];
  let deadEndsCreated = 0;
  for (let attempt = 0; attempt < 70 && deadEndsCreated < 10; attempt++) {
    const list = activeList();
    const base = list[Math.floor(rand() * list.length)];
    if (base.c === destCell.c && base.r === destCell.r) continue;
    const dirs = [
      { dc: 1, dr: 0 },
      { dc: -1, dr: 0 },
      { dc: 0, dr: 1 },
      { dc: 0, dr: -1 },
    ];
    const d = dirs[Math.floor(rand() * dirs.length)];
    const nc = base.c + d.dc;
    const nr = base.r + d.dr;
    if (
      nc >= 0 &&
      nc < COLS &&
      nr >= 0 &&
      nr < ROWS &&
      !activeCells.has(keyOf(nc, nr)) &&
      canCross(base.c, base.r, nc, nr)
    ) {
      addEdge(base.c, base.r, nc, nr);
      deadEndsCreated++;
      let endC = nc;
      let endR = nr;
      for (let seg = 0; seg < 2; seg++) {
        if (rand() < 0.65) {
          const d2 = dirs[Math.floor(rand() * dirs.length)];
          const nc2 = endC + d2.dc;
          const nr2 = endR + d2.dr;
          if (
            nc2 >= 0 &&
            nc2 < COLS &&
            nr2 >= 0 &&
            nr2 < ROWS &&
            !activeCells.has(keyOf(nc2, nr2)) &&
            canCross(endC, endR, nc2, nr2)
          ) {
            addEdge(endC, endR, nc2, nr2);
            endC = nc2;
            endR = nr2;
          }
        }
      }
      deadEndCenters.push(cellCenter(endC, endR));
    }
  }

  const isReachable = (): boolean => {
    const startK = keyOf(startCell.c, startCell.r);
    const destK = keyOf(destCell.c, destCell.r);
    const q = [startK];
    const seen = new Set<string>([startK]);
    while (q.length > 0) {
      const cur = q.shift()!;
      if (cur === destK) return true;
      for (const nxt of adj.get(cur) ?? []) {
        if (!seen.has(nxt)) {
          seen.add(nxt);
          q.push(nxt);
        }
      }
    }
    return false;
  };

  if (!isReachable()) {
    let c = startCell.c;
    let r = startCell.r;
    if (riverSplitCol >= 0) {
      const bridgeRow = Math.floor(rand() * ROWS);
      bridgeCells.add(edgeKey(riverSplitCol, bridgeRow, riverSplitCol + 1, bridgeRow));
      if (river) {
        river.bridges.push({
          x: river.pos - 44,
          y: bridgeRow * CELL + CELL / 2 - 40,
          w: 88,
          h: 80,
          orientation: 'horizontal',
        });
      }
      while (r !== bridgeRow) {
        const nr = r + (bridgeRow > r ? 1 : -1);
        addEdge(c, r, c, nr);
        r = nr;
      }
    }
    while (c !== destCell.c) {
      const nc = c + (destCell.c > c ? 1 : -1);
      addEdge(c, r, nc, r);
      c = nc;
    }
    while (r !== destCell.r) {
      const nr = r + (destCell.r > r ? 1 : -1);
      addEdge(c, r, c, nr);
      r = nr;
    }
  }

  const roads: RoadEdge[] = [];
  const mainRoadWidth = biome === 'small_city' ? 78 : 74;

  const curvedCornerCells = new Set<string>();
  for (const k of activeCells) {
    if (k === keyOf(startCell.c, startCell.r) || k === keyOf(destCell.c, destCell.r)) continue;
    const neighbors = Array.from(adj.get(k) ?? []);
    if (neighbors.length === 2) {
      const [c, r] = k.split(',').map(Number);
      const [n1c, n1r] = neighbors[0].split(',').map(Number);
      const [n2c, n2r] = neighbors[1].split(',').map(Number);
      if (n1c !== n2c && n1r !== n2r) {
        if (!bridgeCells.has(edgeKey(c, r, n1c, n1r)) && !bridgeCells.has(edgeKey(c, r, n2c, n2r))) {
          curvedCornerCells.add(k);
          const center = cellCenter(c, r);
          const mid1 = { x: (center.x + cellCenter(n1c, n1r).x) / 2, y: (center.y + cellCenter(n1c, n1r).y) / 2 };
          const mid2 = { x: (center.x + cellCenter(n2c, n2r).x) / 2, y: (center.y + cellCenter(n2c, n2r).y) / 2 };
          roads.push({
            ax: mid1.x,
            ay: mid1.y,
            bx: mid2.x,
            by: mid2.y,
            cx: center.x,
            cy: center.y,
            width: mainRoadWidth,
            isShortcut: false,
          });
        }
      }
    }
  }

  for (const ek of roadEdges) {
    const [p1, p2] = ek.split('|');
    const [c1, r1] = p1.split(',').map(Number);
    const [c2, r2] = p2.split(',').map(Number);
    const pt1 = cellCenter(c1, r1);
    const pt2 = cellCenter(c2, r2);
    const mid = { x: (pt1.x + pt2.x) / 2, y: (pt1.y + pt2.y) / 2 };
    const k1Curved = curvedCornerCells.has(p1);
    const k2Curved = curvedCornerCells.has(p2);

    const ax = k1Curved ? mid.x : pt1.x;
    const ay = k1Curved ? mid.y : pt1.y;
    const bx = k2Curved ? mid.x : pt2.x;
    const by = k2Curved ? mid.y : pt2.y;

    if (Math.hypot(bx - ax, by - ay) > 5) {
      roads.push({
        ax,
        ay,
        bx,
        by,
        width: mainRoadWidth,
        isShortcut: false,
      });
    }
  }

  const shortcutCandidates = activeList();
  let shortcutsAdded = 0;
  for (let i = 0; i < 60 && shortcutsAdded < 3; i++) {
    const a = shortcutCandidates[Math.floor(rand() * shortcutCandidates.length)];
    const b = shortcutCandidates[Math.floor(rand() * shortcutCandidates.length)];
    const dc = Math.abs(a.c - b.c);
    const dr = Math.abs(a.r - b.r);
    if (dc === 1 && dr === 1) {
      if (riverSplitCol >= 0 && ((a.c <= riverSplitCol && b.c > riverSplitCol) || (b.c <= riverSplitCol && a.c > riverSplitCol))) {
        continue;
      }
      if (riverSplitRow >= 0 && ((a.r <= riverSplitRow && b.r > riverSplitRow) || (b.r <= riverSplitRow && a.r > riverSplitRow))) {
        continue;
      }
      const ptA = cellCenter(a.c, a.r);
      const ptB = cellCenter(b.c, b.r);
      const ctrl = {
        x: (ptA.x + ptB.x) / 2 + (rand() - 0.5) * 70,
        y: (ptA.y + ptB.y) / 2 + (rand() - 0.5) * 70,
      };
      roads.push({
        ax: ptA.x,
        ay: ptA.y,
        bx: ptB.x,
        by: ptB.y,
        cx: ctrl.x,
        cy: ctrl.y,
        width: 42,
        isShortcut: true,
      });
      shortcutsAdded++;
    }
  }

  const culDeSacs = deadEndCenters.map((pt) => ({ x: pt.x, y: pt.y, r: 42 }));

  const startCenter = cellCenter(startCell.c, startCell.r);
  const startNeighbors = Array.from(adj.get(keyOf(startCell.c, startCell.r)) ?? []);
  let startAngle = 0;
  if (startNeighbors.length > 0) {
    const [nc, nr] = startNeighbors[0].split(',').map(Number);
    const nPt = cellCenter(nc, nr);
    startAngle = Math.atan2(nPt.y - startCenter.y, nPt.x - startCenter.x);
  }
  const cosA = Math.cos(startAngle);
  const sinA = Math.sin(startAngle);
  const perpX = -sinA;
  const perpY = cosA;

  const startSlots: StartSlot[] = [];
  for (let i = 0; i < 8; i++) {
    const row = Math.floor(i / 2);
    const side = i % 2 === 0 ? -1 : 1;
    const backOffset = row * 28 - 20;
    const latOffset = side * 16;
    startSlots.push({
      x: startCenter.x - cosA * backOffset + perpX * latOffset,
      y: startCenter.y - sinA * backOffset + perpY * latOffset,
      angle: startAngle,
    });
  }

  const destCenter = cellCenter(destCell.c, destCell.r);
  const destination = { x: destCenter.x, y: destCenter.y, r: 44 };

  let checkpoint: GameMap['checkpoint'] = null;
  if (rand() < 0.75) {
    const cpCandidates = activeList().filter((cell) => {
      const dStart = Math.hypot(cell.c - startCell.c, cell.r - startCell.r);
      const dDest = Math.hypot(cell.c - destCell.c, cell.r - destCell.r);
      return dStart >= 4 && dDest >= 4;
    });
    if (cpCandidates.length > 0) {
      const cpCell = cpCandidates[Math.floor(rand() * cpCandidates.length)];
      const pt = cellCenter(cpCell.c, cpCell.r);
      checkpoint = { x: pt.x, y: pt.y, r: 34 };
    }
  }

  const isClear = (x: number, y: number, halfW: number, halfH: number, extraPad = 10): boolean => {
    const radius = Math.hypot(halfW, halfH);
    if (x - halfW < 10 || x + halfW > WORLD_WIDTH - 10 || y - halfH < 10 || y + halfH > WORLD_HEIGHT - 10) {
      return false;
    }
    if (Math.hypot(x - startCenter.x, y - startCenter.y) < radius + 76) return false;
    if (Math.hypot(x - destination.x, y - destination.y) < radius + 68) return false;
    if (checkpoint && Math.hypot(x - checkpoint.x, y - checkpoint.y) < radius + 54) return false;

    if (river) {
      if (river.orientation === 'vertical') {
        if (Math.abs(x - river.pos) < river.width / 2 + halfW + extraPad) return false;
      } else {
        if (Math.abs(y - river.pos) < river.width / 2 + halfH + extraPad) return false;
      }
    }

    for (const road of roads) {
      const d = distToRoad(x, y, road);
      if (d < road.width / 2 + radius + extraPad) return false;
    }
    for (const cds of culDeSacs) {
      if (Math.hypot(x - cds.x, y - cds.y) < cds.r + radius + extraPad) return false;
    }
    return true;
  };

  // Clean, spacious city buildings + curated unique landmarks + green parks for clear navigation
  const parks: ParkArea[] = [];
  const buildings: BuildingObstacle[] = [];
  const buildingPalettes: Record<BiomeType, Array<{ wall: string; roof: string }>> = {
    green_valley: [
      { wall: '#FFFBEB', roof: '#F97316' },
      { wall: '#FFFFFF', roof: '#EA580C' },
      { wall: '#F8FAFC', roof: '#E11D48' },
      { wall: '#FEF3C7', roof: '#2563EB' },
    ],
    small_city: [
      { wall: '#F8FAFC', roof: '#3B82F6' },
      { wall: '#F1F5F9', roof: '#0284C7' },
      { wall: '#E2E8F0', roof: '#475569' },
      { wall: '#FFFBEB', roof: '#EA580C' },
      { wall: '#CBD5E1', roof: '#1E3A8A' },
    ],
    desert_town: [
      { wall: '#FFFBEB', roof: '#F59E0B' },
      { wall: '#FEF3C7', roof: '#EA580C' },
      { wall: '#FFFFFF', roof: '#D97706' },
      { wall: '#FED7AA', roof: '#B45309' },
    ],
  };

  const palette = buildingPalettes[biome];

  // Place 4-6 open city parks with ponds away from roads/river/buildings
  for (let attempt = 0; attempt < 90 && parks.length < 6; attempt++) {
    const c = 1 + Math.floor(rand() * (COLS - 2));
    const r = 1 + Math.floor(rand() * (ROWS - 2));
    const pt = cellCenter(c, r);
    const pw = 148 + Math.floor(rand() * 44);
    const ph = 128 + Math.floor(rand() * 44);
    const ox = (rand() < 0.5 ? -1 : 1) * 45;
    const oy = (rand() < 0.5 ? -1 : 1) * 40;
    const cx = pt.x + ox;
    const cy = pt.y + oy;
    if (!isClear(cx, cy, pw * 0.5, ph * 0.5, 20)) continue;
    const overlapsPark = parks.some(
      (pk) =>
        cx + pw * 0.5 + 80 > pk.x &&
        cx - pw * 0.5 - 80 < pk.x + pk.w &&
        cy + ph * 0.5 + 80 > pk.y &&
        cy - ph * 0.5 - 80 < pk.y + pk.h
    );
    if (overlapsPark) continue;
    parks.push({
      x: cx - pw * 0.5,
      y: cy - ph * 0.5,
      w: pw,
      h: ph,
      hasPond: rand() < 0.65,
    });
  }

  const buildingIsRoadside = new Set<number>();

  const tryPlaceBuilding = (cx: number, cy: number, w: number, h: number, preferLandmark = false) => {
    if (!isClear(cx, cy, w * 0.5, h * 0.5, 22)) return false;

    for (const pk of parks) {
      if (cx + w * 0.5 + 18 > pk.x && cx - w * 0.5 - 18 < pk.x + pk.w && cy + h * 0.5 + 18 > pk.y && cy - h * 0.5 - 18 < pk.y + pk.h) {
        return false;
      }
    }

    for (const b of buildings) {
      if (cx + w * 0.5 + 20 > b.x && cx - w * 0.5 - 20 < b.x + b.w && cy + h * 0.5 + 20 > b.y && cy - h * 0.5 - 20 < b.y + b.h) {
        return false;
      }
    }

    const pal = palette[Math.floor(rand() * palette.length)];
    const kind: BuildingKind = biome === 'green_valley' ? 'house' : biome === 'small_city' ? 'city' : 'adobe';
    const height = 54 + Math.floor(rand() * 76);

    const idx = buildings.length;
    buildings.push({
      x: cx - w / 2,
      y: cy - h / 2,
      w,
      h,
      height,
      color: pal.wall,
      roofColor: pal.roof,
      kind,
    });
    if (preferLandmark) buildingIsRoadside.add(idx);
    return true;
  };

  // 1. Streetlights and Roadside Trees along road borders (no wood boundary)
  const trees: TreeObstacle[] = [];

  for (const cds of culDeSacs) {
    trees.push({ x: cds.x, y: cds.y, r: 9, height: 18, kind: 'barrier' });
  }

  for (const road of roads) {
    if (road.isShortcut) continue;
    const dx = road.bx - road.ax;
    const dy = road.by - road.ay;
    const len = Math.hypot(dx, dy);
    if (len < 60) continue;
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy;
    const ny = ux;
    const propDist = road.width * 0.5 + 22;

    const segCount = Math.max(2, Math.floor(len / 56));
    for (let i = 0; i < segCount; i++) {
      const t = (i + 0.5) / segCount;
      const mx = road.ax + dx * t;
      const my = road.ay + dy * t;

      for (const side of [-1, 1]) {
        const px = mx + nx * side * propDist;
        const py = my + ny * side * propDist;
        if (isClear(px, py, 6, 6, 4)) {
          if (i % 3 === 0) {
            trees.push({
              x: px,
              y: py,
              r: 5,
              height: 44,
              kind: 'streetlight',
              angle: Math.atan2(-ny * side, -nx * side),
            });
          } else {
            const tKind: TreeObstacle['kind'] =
              biome === 'desert_town' ? (rand() < 0.55 ? 'cactus' : rand() < 0.78 ? 'tree' : 'rock') : 'tree';
            trees.push({
              x: px,
              y: py,
              r: 12,
              height: 36,
              kind: tKind,
            });
          }
        }
      }
    }

    // Place well-spaced roadside buildings right behind tree border
    const bSteps = Math.max(1, Math.floor(len / 120));
    for (let i = 0; i <= bSteps; i++) {
      const t = (i + 0.4) / (bSteps + 0.8);
      const px = road.ax + dx * t;
      const py = road.ay + dy * t;
      for (const side of [-1, 1]) {
        const bw = 68 + Math.floor(rand() * 28);
        const bh = 68 + Math.floor(rand() * 28);
        const offset = road.width * 0.5 + Math.hypot(bw * 0.5, bh * 0.5) + 32;
        tryPlaceBuilding(px + nx * side * offset, py + ny * side * offset, bw, bh, true);
      }
    }
  }

  // 2. Fill interior grid blocks cleanly without overcrowding
  for (let c = 0; c < COLS; c++) {
    for (let r = 0; r < ROWS; r++) {
      const pt = cellCenter(c, r);
      const offsets = [
        [-68, -56],
        [68, -56],
        [0, 62],
      ];
      for (const [ox, oy] of offsets) {
        if (rand() < 0.25) continue;
        const bw = 68 + Math.floor(rand() * 26);
        const bh = 64 + Math.floor(rand() * 26);
        tryPlaceBuilding(pt.x + ox + (rand() - 0.5) * 14, pt.y + oy + (rand() - 0.5) * 14, bw, bh, false);
      }
    }
  }

  // 2b. Promote up to 9 well-spaced roadside buildings to UNIQUE named landmarks so every badge stands out
  const uniqueLandmarkCatalog: Array<{ kind: BuildingKind; label: string; roof: string; wall: string; accent: string }> = [
    { kind: 'hotel', label: 'GRAND HOTEL', roof: '#B91C1C', wall: '#F8FAFC', accent: '#FBBF24' },
    { kind: 'bank', label: 'CENTRAL BANK', roof: '#1E3A8A', wall: '#E2E8F0', accent: '#38BDF8' },
    { kind: 'restaurant', label: 'SUNSET DINER', roof: '#EA580C', wall: '#FFFBEB', accent: '#FACC15' },
    { kind: 'club', label: 'STAR CLUB', roof: '#6D28D9', wall: '#1E293B', accent: '#F472B6' },
    { kind: 'shop', label: 'CITY MALL', roof: '#0284C7', wall: '#F1F5F9', accent: '#38BDF8' },
    { kind: 'gas', label: 'FUEL STOP', roof: '#15803D', wall: '#FFFFFF', accent: '#FDE047' },
    { kind: 'restaurant', label: 'PLAZA CAFE', roof: '#D97706', wall: '#FFFBEB', accent: '#FDE047' },
    { kind: 'shop', label: 'ARCADE', roof: '#0369A1', wall: '#F8FAFC', accent: '#38BDF8' },
    { kind: 'bank', label: 'TRUST TOWER', roof: '#1D4ED8', wall: '#F1F5F9', accent: '#93C5FD' },
  ];
  const roadsideIndices = Array.from(buildingIsRoadside);
  for (let i = roadsideIndices.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = roadsideIndices[i];
    roadsideIndices[i] = roadsideIndices[j];
    roadsideIndices[j] = tmp;
  }
  const promotedCenters: Array<{ x: number; y: number }> = [];
  let lmCursor = 0;
  for (const bIdx of roadsideIndices) {
    if (lmCursor >= uniqueLandmarkCatalog.length) break;
    const b = buildings[bIdx];
    const cx = b.x + b.w * 0.5;
    const cy = b.y + b.h * 0.5;
    if (promotedCenters.some((pc) => Math.hypot(pc.x - cx, pc.y - cy) < 680)) continue;
    const lm = uniqueLandmarkCatalog[lmCursor++];
    b.kind = lm.kind;
    b.label = lm.label;
    b.color = lm.wall;
    b.roofColor = lm.roof;
    b.accentColor = lm.accent;
    b.height = lm.kind === 'hotel' ? 105 : 70;
    promotedCenters.push({ x: cx, y: cy });
  }

  // 3. Moving Traffic Cars along straight main roads (clear of start & finish pads)
  const trafficCandidates = roads.filter((r) => {
    if (r.isShortcut || r.cx !== undefined || r.cy !== undefined) return false;
    const len = Math.hypot(r.bx - r.ax, r.by - r.ay);
    if (len < 130) return false;
    const mx = (r.ax + r.bx) * 0.5;
    const my = (r.ay + r.by) * 0.5;
    if (Math.hypot(mx - startCenter.x, my - startCenter.y) < 230) return false;
    if (Math.hypot(mx - destination.x, my - destination.y) < 160) return false;
    return true;
  });

  // Deterministic Fisher-Yates shuffle
  for (let i = trafficCandidates.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = trafficCandidates[i];
    trafficCandidates[i] = trafficCandidates[j];
    trafficCandidates[j] = tmp;
  }

  const trafficCars: TrafficCar[] = [];
  const trafficCount = Math.min(9, trafficCandidates.length);
  for (let i = 0; i < trafficCount; i++) {
    const r = trafficCandidates[i];
    const col = CAR_COLORS[Math.floor(rand() * CAR_COLORS.length)].id;
    trafficCars.push({
      id: `tc-${i}`,
      ax: r.ax,
      ay: r.ay,
      bx: r.bx,
      by: r.by,
      speed: 48 + Math.floor(rand() * 20),
      phase: rand(),
      laneOffset: 16,
      colorId: col,
    });
  }

  // 4. Exactly 3 Road Hint Beacons along mid-to-far roads (far enough that direction helps, not too far)
  const destKey = keyOf(destCell.c, destCell.r);
  const startKey = keyOf(startCell.c, startCell.r);
  const nextTowardDest = new Map<string, string>();
  const bfsDist = new Map<string, number>([[destKey, 0]]);
  const bfsQueue: string[] = [destKey];
  while (bfsQueue.length > 0) {
    const cur = bfsQueue.shift()!;
    const curD = bfsDist.get(cur) ?? 0;
    for (const prev of adj.get(cur) ?? []) {
      if (!bfsDist.has(prev)) {
        bfsDist.set(prev, curD + 1);
        nextTowardDest.set(prev, cur);
        bfsQueue.push(prev);
      }
    }
  }

  const cellRoutes: Record<string, CellRouteStep> = {};
  for (const [k, nxtK] of nextTowardDest.entries()) {
    const [nc, nr] = nxtK.split(',').map(Number);
    cellRoutes[k] = {
      nextC: nc,
      nextR: nr,
      steps: bfsDist.get(k) ?? 1,
    };
  }

  const startBfsDist = bfsDist.get(startKey) ?? 12;
  const minBfs = 3;
  const maxBfs = Math.max(6, Math.min(8, Math.round(startBfsDist * 0.55)));

  const shuffle = <T,>(arr: T[]): T[] => {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  };

  const baseHintCells = activeList().filter((cell) => {
    const k = keyOf(cell.c, cell.r);
    if (!nextTowardDest.has(k)) return false;
    if (curvedCornerCells.has(k)) return false;
    const dStart = Math.hypot(cell.c - startCell.c, cell.r - startCell.r);
    const dDest = Math.hypot(cell.c - destCell.c, cell.r - destCell.r);
    return dStart >= 2 && dDest >= 2;
  });

  // 3 random road hint points placed not far from finish every game
  const sweetSpotCells = shuffle(
    baseHintCells.filter((cell) => {
      const k = keyOf(cell.c, cell.r);
      const bDist = bfsDist.get(k) ?? 0;
      const pt = cellCenter(cell.c, cell.r);
      const pxDist = Math.hypot(pt.x - destination.x, pt.y - destination.y);
      return bDist >= minBfs && bDist <= maxBfs && pxDist >= 580 && pxDist <= 2000;
    })
  );

  const closerFallbackCells = shuffle(
    baseHintCells.filter((cell) => {
      const k = keyOf(cell.c, cell.r);
      const bDist = bfsDist.get(k) ?? 0;
      const pt = cellCenter(cell.c, cell.r);
      const pxDist = Math.hypot(pt.x - destination.x, pt.y - destination.y);
      return bDist >= 2 && bDist <= 10 && pxDist <= 2250;
    })
  );

  const anyCloserCells = shuffle(
    activeList().filter((cell) => {
      const k = keyOf(cell.c, cell.r);
      if (!nextTowardDest.has(k)) return false;
      const dStart = Math.hypot(cell.c - startCell.c, cell.r - startCell.r);
      const dDest = Math.hypot(cell.c - destCell.c, cell.r - destCell.r);
      return dStart >= 1.5 && dDest >= 2;
    })
  ).sort((a, b) => {
    const pa = cellCenter(a.c, a.r);
    const pb = cellCenter(b.c, b.r);
    return Math.hypot(pa.x - destination.x, pa.y - destination.y) - Math.hypot(pb.x - destination.x, pb.y - destination.y);
  });

  const hintTiers = [[...sweetSpotCells, ...closerFallbackCells], anyCloserCells];
  const hints: RoadHint[] = [];
  const usedKeys = new Set<string>();

  for (const tier of hintTiers) {
    for (const minSpacing of [420, 240, 0]) {
      for (const cell of tier) {
        if (hints.length >= 3) break;
        const k = keyOf(cell.c, cell.r);
        if (usedKeys.has(k)) continue;
        const pt = cellCenter(cell.c, cell.r);
        if (checkpoint && Math.hypot(pt.x - checkpoint.x, pt.y - checkpoint.y) < 120) continue;
        if (minSpacing > 0 && hints.some((h) => Math.hypot(h.x - pt.x, h.y - pt.y) < minSpacing)) continue;
        const nxtK = nextTowardDest.get(k)!;
        const [nc, nr] = nxtK.split(',').map(Number);
        const nPt = cellCenter(nc, nr);
        usedKeys.add(k);
        hints.push({
          id: `hint-${hints.length}`,
          x: pt.x,
          y: pt.y,
          targetAngle: Math.atan2(nPt.y - pt.y, nPt.x - pt.x),
          r: 26,
        });
      }
      if (hints.length >= 3) break;
    }
    if (hints.length >= 3) break;
  }

  // 5. Exactly 5 Speed Drink Boosters placed along road segments/intersections
  const boosterPool = shuffle(
    activeList().filter((cell) => {
      const dStart = Math.hypot(cell.c - startCell.c, cell.r - startCell.r);
      const dDest = Math.hypot(cell.c - destCell.c, cell.r - destCell.r);
      return dStart >= 1.5 && dDest >= 1.5;
    })
  );

  const boosters: SpeedBooster[] = [];
  const usedBoosterKeys = new Set<string>();
  for (const minSpacing of [520, 260, 0]) {
    for (const cell of boosterPool) {
      if (boosters.length >= 5) break;
      const k = keyOf(cell.c, cell.r);
      if (usedBoosterKeys.has(k)) continue;
      const pt = cellCenter(cell.c, cell.r);
      if (checkpoint && Math.hypot(pt.x - checkpoint.x, pt.y - checkpoint.y) < 120) continue;
      if (hints.some((h) => Math.hypot(h.x - pt.x, h.y - pt.y) < 180)) continue;
      if (minSpacing > 0 && boosters.some((b) => Math.hypot(b.x - pt.x, b.y - pt.y) < minSpacing)) continue;
      usedBoosterKeys.add(k);
      boosters.push({
        id: `boost-${boosters.length}`,
        x: pt.x,
        y: pt.y,
        r: 24,
      });
    }
    if (boosters.length >= 5) break;
  }

  // 6. Organized Full-Span Two-Pole Highway Distance Gantries (straight roads >= 220px, strictly >= 1 km from destination)
  const distanceSigns: DistanceSign[] = [];
  const signRoadPool = shuffle(
    roads.filter((r) => {
      if (r.isShortcut || r.cx !== undefined || r.cy !== undefined) return false;
      const len = Math.hypot(r.bx - r.ax, r.by - r.ay);
      return len >= 220;
    })
  );

  for (const minSignSpacing of [560, 380]) {
    for (const r of signRoadPool) {
      if (distanceSigns.length >= 10) break;
      const dx = r.bx - r.ax;
      const dy = r.by - r.ay;
      const len = Math.hypot(dx, dy);
      const ux = dx / len;
      const uy = dy / len;
      const nx = -uy;
      const ny = ux;
      const mx = (r.ax + r.bx) * 0.5;
      const my = (r.ay + r.by) * 0.5;

      // Never place any green board less than 1 km (1000m) from destination
      const distMeters = Math.hypot(mx - destination.x, my - destination.y);
      if (distMeters < 1080) continue;

      if (Math.hypot(mx - startCenter.x, my - startCenter.y) < 220) continue;
      if (checkpoint && Math.hypot(mx - checkpoint.x, my - checkpoint.y) < 160) continue;
      if (hints.some((h) => Math.hypot(h.x - mx, h.y - my) < 150)) continue;
      if (boosters.some((b) => Math.hypot(b.x - mx, b.y - my) < 150)) continue;
      if (
        river &&
        river.bridges.some(
          (br) => Math.hypot(br.x + br.w * 0.5 - mx, br.y + br.h * 0.5 - my) < 150
        )
      ) {
        continue;
      }
      if (distanceSigns.some((s) => Math.hypot(s.x - mx, s.y - my) < minSignSpacing)) continue;

      const poleOffset = r.width * 0.5 + 16;
      const lx = mx + nx * poleOffset;
      const ly = my + ny * poleOffset;
      const rx = mx - nx * poleOffset;
      const ry = my - ny * poleOffset;

      if (!isClear(lx, ly, 6, 6, 2) || !isClear(rx, ry, 6, 6, 2)) continue;
      const hitsBldg = (px: number, py: number) =>
        buildings.some(
          (b) => px >= b.x - 10 && px <= b.x + b.w + 10 && py >= b.y - 10 && py <= b.y + b.h + 10
        );
      if (hitsBldg(lx, ly) || hitsBldg(rx, ry)) continue;

      distanceSigns.push({
        id: `dsign-${distanceSigns.length}`,
        x: mx,
        y: my,
        lx,
        ly,
        rx,
        ry,
        ux,
        uy,
        distMeters,
      });
    }
    if (distanceSigns.length >= 7) break;
  }

  // Only skip trees right on top of either gantry pole footing
  const cleanTrees = trees.filter(
    (t) =>
      !distanceSigns.some(
        (s) => Math.hypot(t.x - s.lx, t.y - s.ly) < 10 || Math.hypot(t.x - s.rx, t.y - s.ry) < 10
      )
  );

  return {
    seed,
    width: WORLD_WIDTH,
    height: WORLD_HEIGHT,
    biome,
    roads,
    culDeSacs,
    river,
    parks,
    buildings,
    trees: cleanTrees,
    trafficCars,
    hints,
    boosters,
    distanceSigns,
    cellRoutes,
    startSlots,
    destination,
    checkpoint,
  };
}
