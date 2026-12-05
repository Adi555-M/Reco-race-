import { CAR_COLORS } from '../shared/types.ts';
import type {
  BiomeType,
  BubbleKind,
  BuildingObstacle,
  CameraMode,
  CarType,
  FakeFinishSpot,
  GameMap,
  RaceEventType,
  RoadBlockBarrier,
  RoadEdge,
  TreeObstacle,
} from '../shared/types.ts';
import { MAX_ROAD_SPEED } from '../shared/physics.ts';
import type { TrafficCarRenderView } from '../shared/trafficAI.ts';

const CAR_WORLD_WIDTH = 16;

interface WorldQuad {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  cx: number;
  cy: number;
  dx: number;
  dy: number;
  midX: number;
  midY: number;
  fill: string;
}

interface WorldDash {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  midX: number;
  midY: number;
}

export interface SceneGeometry {
  shoulderQuads: WorldQuad[];
  curbQuads: WorldQuad[];
  shortcutQuads: WorldQuad[];
  roadQuads: WorldQuad[];
  dashes: WorldDash[];
  bridgeQuads: WorldQuad[];
  bridgeRails: WorldQuad[];
}

const BIOME_SCENE_PALETTE: Record<
  BiomeType,
  {
    skyTop: string;
    skyBottom: string;
    horizonHillBack: string;
    horizonHillFront: string;
    ground: string;
    shoulder: string;
    curbA: string;
    curbB: string;
    road: string;
    dash: string;
    shortcut: string;
    water: string;
    bridge: string;
  }
> = {
  green_valley: {
    skyTop: '#38BDF8',
    skyBottom: '#E0F2FE',
    horizonHillBack: '#86EFAC',
    horizonHillFront: '#4ADE80',
    ground: '#92D64A',
    shoulder: '#FDE047',
    curbA: '#FFFFFF',
    curbB: '#F43F5E',
    road: '#475569',
    dash: '#FFFFFF',
    shortcut: '#D4A373',
    water: '#42B4E6',
    bridge: '#D97706',
  },
  small_city: {
    skyTop: '#0EA5E9',
    skyBottom: '#E0F2FE',
    horizonHillBack: '#94A3B8',
    horizonHillFront: '#64748B',
    ground: '#CBD5E1',
    shoulder: '#FDE047',
    curbA: '#FFFFFF',
    curbB: '#F43F5E',
    road: '#334155',
    dash: '#FFFFFF',
    shortcut: '#64748B',
    water: '#38BDF8',
    bridge: '#94A3B8',
  },
  desert_town: {
    skyTop: '#0EA5E9',
    skyBottom: '#FEF3C7',
    horizonHillBack: '#FBBF24',
    horizonHillFront: '#F59E0B',
    ground: '#F6D78F',
    shoulder: '#FFFBEB',
    curbA: '#FFFFFF',
    curbB: '#EF4444',
    road: '#6D4C41',
    dash: '#FEF3C7',
    shortcut: '#C29B61',
    water: '#38BDF8',
    bridge: '#B45309',
  },
};

function makeRibbonQuad(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  halfW: number,
  fill: string
): WorldQuad | null {
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy);
  if (len < 0.5) return null;
  const nx = (-dy / len) * halfW;
  const ny = (dx / len) * halfW;
  return {
    ax: ax + nx,
    ay: ay + ny,
    bx: bx + nx,
    by: by + ny,
    cx: bx - nx,
    cy: by - ny,
    dx: ax - nx,
    dy: ay - ny,
    midX: (ax + bx) * 0.5,
    midY: (ay + by) * 0.5,
    fill,
  };
}

function sampleRoadPoints(r: RoadEdge): Array<{ x: number; y: number }> {
  if (r.cx !== undefined && r.cy !== undefined) {
    const pts: Array<{ x: number; y: number }> = [];
    const steps = 8;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const u = 1 - t;
      pts.push({
        x: u * u * r.ax + 2 * u * t * r.cx + t * t * r.bx,
        y: u * u * r.ay + 2 * u * t * r.cy + t * t * r.by,
      });
    }
    return pts;
  }
  const len = Math.hypot(r.bx - r.ax, r.by - r.ay);
  const steps = Math.max(3, Math.ceil(len / 42));
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    pts.push({ x: r.ax + (r.bx - r.ax) * t, y: r.ay + (r.by - r.ay) * t });
  }
  return pts;
}

export function buildSceneGeometry(map: GameMap): SceneGeometry {
  const pal = BIOME_SCENE_PALETTE[map.biome];
  const shoulderQuads: WorldQuad[] = [];
  const curbQuads: WorldQuad[] = [];
  const shortcutQuads: WorldQuad[] = [];
  const roadQuads: WorldQuad[] = [];
  const dashes: WorldDash[] = [];
  const bridgeQuads: WorldQuad[] = [];
  const bridgeRails: WorldQuad[] = [];

  for (const r of map.roads) {
    const pts = sampleRoadPoints(r);
    for (let i = 0; i < pts.length - 1; i++) {
      const p1 = pts[i];
      const p2 = pts[i + 1];
      if (r.isShortcut) {
        const sq = makeRibbonQuad(p1.x, p1.y, p2.x, p2.y, r.width * 0.5, pal.shortcut);
        if (sq) shortcutQuads.push(sq);
      } else {
        const shQ = makeRibbonQuad(p1.x, p1.y, p2.x, p2.y, r.width * 0.5 + 11, pal.shoulder);
        if (shQ) shoulderQuads.push(shQ);

        const curbColor = i % 2 === 0 ? pal.curbA : pal.curbB;
        const cq = makeRibbonQuad(p1.x, p1.y, p2.x, p2.y, r.width * 0.5 + 6, curbColor);
        if (cq) curbQuads.push(cq);

        const rq = makeRibbonQuad(p1.x, p1.y, p2.x, p2.y, r.width * 0.5, pal.road);
        if (rq) roadQuads.push(rq);

        if (i % 2 === 0) {
          const mx = (p1.x + p2.x) * 0.5;
          const my = (p1.y + p2.y) * 0.5;
          dashes.push({
            ax: p1.x + (p2.x - p1.x) * 0.15,
            ay: p1.y + (p2.y - p1.y) * 0.15,
            bx: p1.x + (p2.x - p1.x) * 0.85,
            by: p1.y + (p2.y - p1.y) * 0.85,
            midX: mx,
            midY: my,
          });
        }
      }
    }
  }

  for (const cds of map.culDeSacs) {
    const r = cds.r;
    const q = makeRibbonQuad(cds.x - r, cds.y, cds.x + r, cds.y, r * 0.85, pal.road);
    if (q) roadQuads.push(q);
  }

  if (map.river) {
    for (const br of map.river.bridges) {
      bridgeQuads.push({
        ax: br.x,
        ay: br.y,
        bx: br.x + br.w,
        by: br.y,
        cx: br.x + br.w,
        cy: br.y + br.h,
        dx: br.x,
        dy: br.y + br.h,
        midX: br.x + br.w * 0.5,
        midY: br.y + br.h * 0.5,
        fill: pal.road,
      });
      if (br.orientation === 'horizontal') {
        bridgeRails.push(
          {
            ax: br.x,
            ay: br.y,
            bx: br.x + br.w,
            by: br.y,
            cx: br.x + br.w,
            cy: br.y + 6,
            dx: br.x,
            dy: br.y + 6,
            midX: br.x + br.w * 0.5,
            midY: br.y + 3,
            fill: '#FFFFFF',
          },
          {
            ax: br.x,
            ay: br.y + br.h - 6,
            bx: br.x + br.w,
            by: br.y + br.h - 6,
            cx: br.x + br.w,
            cy: br.y + br.h,
            dx: br.x,
            dy: br.y + br.h,
            midX: br.x + br.w * 0.5,
            midY: br.y + br.h - 3,
            fill: '#FFFFFF',
          }
        );
      } else {
        bridgeRails.push(
          {
            ax: br.x,
            ay: br.y,
            bx: br.x + 6,
            by: br.y,
            cx: br.x + 6,
            cy: br.y + br.h,
            dx: br.x,
            dy: br.y + br.h,
            midX: br.x + 3,
            midY: br.y + br.h * 0.5,
            fill: '#FFFFFF',
          },
          {
            ax: br.x + br.w - 6,
            ay: br.y,
            bx: br.x + br.w,
            by: br.y,
            cx: br.x + br.w,
            cy: br.y + br.h,
            dx: br.x + br.w - 6,
            dy: br.y + br.h,
            midX: br.x + br.w - 3,
            midY: br.y + br.h * 0.5,
            fill: '#FFFFFF',
          }
        );
      }
    }
  }

  return { shoulderQuads, curbQuads, shortcutQuads, roadQuads, dashes, bridgeQuads, bridgeRails };
}

interface CamPoint {
  fwd: number;
  right: number;
  up: number;
}

const NEAR_PLANE = 6;

function clipNear(poly: CamPoint[]): CamPoint[] {
  if (poly.length === 0) return [];
  const out: CamPoint[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const aIn = a.fwd >= NEAR_PLANE;
    const bIn = b.fwd >= NEAR_PLANE;
    if (aIn && bIn) {
      out.push(b);
    } else if (aIn && !bIn) {
      const t = (NEAR_PLANE - a.fwd) / (b.fwd - a.fwd);
      out.push({
        fwd: NEAR_PLANE,
        right: a.right + (b.right - a.right) * t,
        up: a.up + (b.up - a.up) * t,
      });
    } else if (!aIn && bIn) {
      const t = (NEAR_PLANE - a.fwd) / (b.fwd - a.fwd);
      out.push({
        fwd: NEAR_PLANE,
        right: a.right + (b.right - a.right) * t,
        up: a.up + (b.up - a.up) * t,
      });
      out.push(b);
    }
  }
  return out;
}

export interface RemoteCarView {
  id: string;
  name: string;
  colorId: string;
  carType?: CarType;
  x: number;
  y: number;
  angle: number;
  honkUntil: number;
  bubble?: { kind: BubbleKind; text: string } | null;
}

export interface PerspectiveRenderParams {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  map: GameMap;
  geom: SceneGeometry;
  car: { x: number; y: number; angle: number; speed: number };
  carZ?: number;
  carColorId: string;
  carType?: CarType;
  carName: string;
  steerDir: number;
  bankAngle: number;
  isBraking: boolean;
  isHonking: boolean;
  cameraMode: CameraMode;
  remoteCars: RemoteCarView[];
  trafficCars?: TrafficCarRenderView[];
  checkpointCollected: boolean;
  triggeredHintIds?: Set<string>;
  collectedBoosterIds?: Set<string>;
  boostActive?: boolean;
  localBubble?: { kind: BubbleKind; text: string } | null;
  activeEventType?: RaceEventType | null;
  fakeFinishes?: FakeFinishSpot[];
  triggeredFakeFinishIds?: Set<string>;
  roadBlocks?: RoadBlockBarrier[];
}

export function renderPerspectiveScene(params: PerspectiveRenderParams) {
  const {
    ctx,
    width,
    height,
    map,
    geom,
    car,
    carZ = 0,
    carColorId,
    carType = 'sport',
    steerDir,
    bankAngle,
    isBraking,
    isHonking,
    cameraMode,
    remoteCars,
    trafficCars = [],
    checkpointCollected,
    triggeredHintIds,
    collectedBoosterIds,
    boostActive = false,
    localBubble = null,
    activeEventType = null,
    fakeFinishes = [],
    triggeredFakeFinishIds,
    roadBlocks = [],
  } = params;

  const pal = BIOME_SCENE_PALETTE[map.biome];
  const isCockpit = cameraMode === 'cockpit';
  const isHood = cameraMode === 'hood';
  const zLift = Math.max(0, carZ);
  const horizonY = height * (isHood ? 0.365 : 0.39) + Math.min(34, zLift * 0.28);
  const focal = Math.max(255, Math.min(width, height) * 0.95);

  const cosA = Math.cos(car.angle);
  const sinA = Math.sin(car.angle);

  const camBack = isCockpit ? -4 : isHood ? -14 : 58;
  const camHeight = (isCockpit ? 15 : isHood ? 14 : 28) + zLift * 0.95;
  const camX = car.x - cosA * camBack;
  const camY = car.y - sinA * camBack;

  const toCam = (wx: number, wy: number, wz: number): CamPoint => {
    const dx = wx - camX;
    const dy = wy - camY;
    return {
      fwd: dx * cosA + dy * sinA,
      right: -dx * sinA + dy * cosA,
      up: wz - camHeight,
    };
  };

  const projectCam = (pt: CamPoint) => {
    const inv = focal / pt.fwd;
    return {
      x: width * 0.5 + pt.right * inv,
      y: horizonY - pt.up * inv,
    };
  };

  const drawWorldPoly = (pts: Array<{ x: number; y: number; z: number }>, fill: string, stroke?: string) => {
    const clipped = clipNear(pts.map((p) => toCam(p.x, p.y, p.z)));
    if (clipped.length < 3) return;
    ctx.beginPath();
    const p0 = projectCam(clipped[0]);
    ctx.moveTo(p0.x, p0.y);
    for (let i = 1; i < clipped.length; i++) {
      const pi = projectCam(clipped[i]);
      ctx.lineTo(pi.x, pi.y);
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  };

  // World-only subtle turn banking (1.035x zoom so corners never show blank canvas)
  ctx.save();
  if (Math.abs(bankAngle) > 0.0005) {
    ctx.translate(width * 0.5, horizonY);
    ctx.rotate(bankAngle);
    ctx.scale(1.035, 1.035);
    ctx.translate(-width * 0.5, -horizonY);
  }
  if (activeEventType === 'fog') {
    ctx.filter = 'blur(3px)';
  }

  // 1. Bright Sunny Sky + Sun + Soft Clouds + Bright Rolling Hills
  const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
  skyGrad.addColorStop(0, pal.skyTop);
  skyGrad.addColorStop(1, pal.skyBottom);
  ctx.fillStyle = skyGrad;
  ctx.fillRect(-40, -40, width + 80, horizonY + 42);

  // Golden Sun
  const sunPan = ((-car.angle / (Math.PI * 2)) * 900) % width;
  const sunX = ((width * 0.72 + sunPan) % width + width) % width;
  const sunY = horizonY * 0.36;
  ctx.fillStyle = 'rgba(254, 240, 138, 0.42)';
  ctx.beginPath();
  ctx.arc(sunX, sunY, 34, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#FACC15';
  ctx.beginPath();
  ctx.arc(sunX, sunY, 20, 0, Math.PI * 2);
  ctx.fill();

  // Simple bright 2D clouds
  ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
  const cloudPan = ((-car.angle / (Math.PI * 2)) * 650) % (width + 200);
  for (let i = 0; i < 4; i++) {
    const cx = ((i * 220 + cloudPan) % (width + 180) + width + 180) % (width + 180) - 90;
    const cy = horizonY * (0.24 + (i % 2) * 0.16);
    ctx.beginPath();
    ctx.ellipse(cx, cy, 34, 11, 0, 0, Math.PI * 2);
    ctx.ellipse(cx - 16, cy + 3, 20, 8, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + 18, cy + 3, 20, 8, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Back hills
  const panBack = ((-car.angle / (Math.PI * 2)) * 900) % 360;
  ctx.fillStyle = pal.horizonHillBack;
  ctx.beginPath();
  ctx.moveTo(-40, horizonY);
  for (let sx = -360; sx <= width + 360; sx += 90) {
    const px = sx + panBack;
    const peak = 24 + Math.abs(Math.sin(sx * 0.015)) * 20;
    ctx.lineTo(px, horizonY - peak);
    ctx.lineTo(px + 65, horizonY - peak * 0.5);
  }
  ctx.lineTo(width + 400, horizonY);
  ctx.closePath();
  ctx.fill();

  // Front hills
  const panFront = ((-car.angle / (Math.PI * 2)) * 1200) % 320;
  ctx.fillStyle = pal.horizonHillFront;
  ctx.beginPath();
  ctx.moveTo(-40, horizonY);
  for (let sx = -320; sx <= width + 320; sx += 80) {
    const px = sx + panFront;
    const peak = 13 + Math.abs(Math.cos(sx * 0.02)) * 14;
    ctx.lineTo(px, horizonY - peak);
    ctx.lineTo(px + 50, horizonY - peak * 0.45);
  }
  ctx.lineTo(width + 360, horizonY);
  ctx.closePath();
  ctx.fill();

  // 2. Bright Ground Plane
  ctx.fillStyle = pal.ground;
  ctx.fillRect(-40, horizonY, width + 80, height - horizonY + 40);

  const VIEW_DIST = zLift > 14 ? 980 : 640;
  const VIEW_DIST_SQ = VIEW_DIST * VIEW_DIST;

  const drawQuad = (q: WorldQuad, wz = 0) => {
    const dx = q.midX - camX;
    const dy = q.midY - camY;
    if (dx * dx + dy * dy > VIEW_DIST_SQ) return;
    const fwd = dx * cosA + dy * sinA;
    if (fwd < -120) return;
    drawWorldPoly(
      [
        { x: q.ax, y: q.ay, z: wz },
        { x: q.bx, y: q.by, z: wz },
        { x: q.cx, y: q.cy, z: wz },
        { x: q.dx, y: q.dy, z: wz },
      ],
      q.fill
    );
  };

  // 3. River
  if (map.river) {
    if (map.river.orientation === 'vertical') {
      const rx = map.river.pos;
      const hw = map.river.width * 0.5;
      const minY = Math.max(0, camY - VIEW_DIST);
      const maxY = Math.min(map.height, camY + VIEW_DIST);
      if (Math.abs(rx - camX) < VIEW_DIST && maxY > minY) {
        drawWorldPoly(
          [
            { x: rx - hw, y: minY, z: 0 },
            { x: rx + hw, y: minY, z: 0 },
            { x: rx + hw, y: maxY, z: 0 },
            { x: rx - hw, y: maxY, z: 0 },
          ],
          pal.water
        );
      }
    } else {
      const ry = map.river.pos;
      const hw = map.river.width * 0.5;
      const minX = Math.max(0, camX - VIEW_DIST);
      const maxX = Math.min(map.width, camX + VIEW_DIST);
      if (Math.abs(ry - camY) < VIEW_DIST && maxX > minX) {
        drawWorldPoly(
          [
            { x: minX, y: ry - hw, z: 0 },
            { x: maxX, y: ry - hw, z: 0 },
            { x: maxX, y: ry + hw, z: 0 },
            { x: minX, y: ry + hw, z: 0 },
          ],
          pal.water
        );
      }
    }
  }

  // 3b. City Parks & Ponds
  for (const pk of map.parks ?? []) {
    const cx = pk.x + pk.w * 0.5;
    const cy = pk.y + pk.h * 0.5;
    const dx = cx - camX;
    const dy = cy - camY;
    if (dx * dx + dy * dy > VIEW_DIST_SQ) continue;
    const fwd = dx * cosA + dy * sinA;
    if (fwd < -140) continue;

    // Cream walkway outer frame
    drawWorldPoly(
      [
        { x: pk.x - 8, y: pk.y - 8, z: 0.12 },
        { x: pk.x + pk.w + 8, y: pk.y - 8, z: 0.12 },
        { x: pk.x + pk.w + 8, y: pk.y + pk.h + 8, z: 0.12 },
        { x: pk.x - 8, y: pk.y + pk.h + 8, z: 0.12 },
      ],
      '#F5EBE0'
    );
    // Lush park lawn
    drawWorldPoly(
      [
        { x: pk.x, y: pk.y, z: 0.2 },
        { x: pk.x + pk.w, y: pk.y, z: 0.2 },
        { x: pk.x + pk.w, y: pk.y + pk.h, z: 0.2 },
        { x: pk.x, y: pk.y + pk.h, z: 0.2 },
      ],
      '#4ADE80'
    );
    if (pk.hasPond) {
      const pw = pk.w * 0.24;
      const ph = pk.h * 0.22;
      drawWorldPoly(
        [
          { x: cx - pw - 5, y: cy - ph - 5, z: 0.24 },
          { x: cx + pw + 5, y: cy - ph - 5, z: 0.24 },
          { x: cx + pw + 5, y: cy + ph + 5, z: 0.24 },
          { x: cx - pw - 5, y: cy + ph + 5, z: 0.24 },
        ],
        '#FEF08A'
      );
      drawWorldPoly(
        [
          { x: cx - pw, y: cy - ph, z: 0.28 },
          { x: cx + pw, y: cy - ph, z: 0.28 },
          { x: cx + pw, y: cy + ph, z: 0.28 },
          { x: cx - pw, y: cy + ph, z: 0.28 },
        ],
        '#38BDF8'
      );
    }
  }

  // 4. Outer Shoulders + Alternating Rumble Curbs + Road + Shortcuts + Center Dashes
  for (const q of geom.shoulderQuads) drawQuad(q, 0.5);
  for (const q of geom.curbQuads) drawQuad(q, 1.4);
  for (const q of geom.shortcutQuads) drawQuad(q, 0.2);
  for (const q of geom.roadQuads) drawQuad(q, 0.4);

  ctx.strokeStyle = pal.dash;
  ctx.lineWidth = 3;
  for (const d of geom.dashes) {
    const dx = d.midX - camX;
    const dy = d.midY - camY;
    if (dx * dx + dy * dy > VIEW_DIST_SQ) continue;
    const c1 = toCam(d.ax, d.ay, 0.5);
    const c2 = toCam(d.bx, d.by, 0.5);
    const clipped = clipNear([c1, c2]);
    if (clipped.length < 2) continue;
    const p1 = projectCam(clipped[0]);
    const p2 = projectCam(clipped[1]);
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
  }

  for (const q of geom.bridgeQuads) drawQuad(q, 0.6);
  for (const q of geom.bridgeRails) drawQuad(q, 6);

  // Road Hint Pads on asphalt (glowing directional chevron pads)
  if (map.hints && map.hints.length > 0) {
    for (const h of map.hints) {
      const dx = h.x - camX;
      const dy = h.y - camY;
      if (dx * dx + dy * dy > VIEW_DIST_SQ) continue;
      const fwd = dx * cosA + dy * sinA;
      if (fwd < -30) continue;

      const hit = triggeredHintIds?.has(h.id) ?? false;
      const ha = h.targetAngle;
      const hCos = Math.cos(ha);
      const hSin = Math.sin(ha);
      const padR = 16;
      const px = (f: number, r: number) => ({
        x: h.x + hCos * f - hSin * r,
        y: h.y + hSin * f + hCos * r,
        z: 0.7,
      });
      drawWorldPoly(
        [px(-padR, -padR), px(padR, -padR), px(padR, padR), px(-padR, padR)],
        hit ? 'rgba(245, 158, 11, 0.35)' : 'rgba(6, 182, 212, 0.85)',
        '#FFFFFF'
      );
      drawWorldPoly(
        [px(padR * 0.75, 0), px(-padR * 0.45, -padR * 0.58), px(-padR * 0.15, 0), px(-padR * 0.45, padR * 0.58)],
        hit ? '#FDE68A' : '#FFFFFF'
      );
    }
  }

  // Speed Drink Booster Pads on asphalt
  if (map.boosters && map.boosters.length > 0) {
    for (const b of map.boosters) {
      if (collectedBoosterIds?.has(b.id)) continue;
      const dx = b.x - camX;
      const dy = b.y - camY;
      if (dx * dx + dy * dy > VIEW_DIST_SQ) continue;
      const fwd = dx * cosA + dy * sinA;
      if (fwd < -30) continue;

      const padR = 14;
      drawWorldPoly(
        [
          { x: b.x - padR, y: b.y - padR, z: 0.7 },
          { x: b.x + padR, y: b.y - padR, z: 0.7 },
          { x: b.x + padR, y: b.y + padR, z: 0.7 },
          { x: b.x - padR, y: b.y + padR, z: 0.7 },
        ],
        'rgba(132, 204, 22, 0.88)',
        '#FFFFFF'
      );
      drawWorldPoly(
        [
          { x: b.x, y: b.y - padR * 0.65, z: 0.8 },
          { x: b.x + padR * 0.65, y: b.y, z: 0.8 },
          { x: b.x, y: b.y + padR * 0.65, z: 0.8 },
          { x: b.x - padR * 0.65, y: b.y, z: 0.8 },
        ],
        '#FACC15'
      );
    }
  }

  // Destination ground pad
  {
    const d = map.destination;
    const padMaxDist = zLift > 14 ? 2200 : VIEW_DIST;
    if (Math.hypot(d.x - camX, d.y - camY) < padMaxDist) {
      drawWorldPoly(
        [
          { x: d.x - d.r, y: d.y - d.r, z: 0.5 },
          { x: d.x + d.r, y: d.y - d.r, z: 0.5 },
          { x: d.x + d.r, y: d.y + d.r, z: 0.5 },
          { x: d.x - d.r, y: d.y + d.r, z: 0.5 },
        ],
        '#FFFFFF'
      );
      drawWorldPoly(
        [
          { x: d.x - d.r * 0.65, y: d.y - d.r * 0.65, z: 0.6 },
          { x: d.x + d.r * 0.65, y: d.y - d.r * 0.65, z: 0.6 },
          { x: d.x + d.r * 0.65, y: d.y + d.r * 0.65, z: 0.6 },
          { x: d.x - d.r * 0.65, y: d.y + d.r * 0.65, z: 0.6 },
        ],
        '#E11D48'
      );
    }
  }

  // Fake Finish ground pads (looks identical to destination until triggered)
  for (const ff of fakeFinishes) {
    if (Math.hypot(ff.x - camX, ff.y - camY) >= VIEW_DIST) continue;
    const isExposed = triggeredFakeFinishIds?.has(ff.id) ?? false;
    drawWorldPoly(
      [
        { x: ff.x - ff.r, y: ff.y - ff.r, z: 0.5 },
        { x: ff.x + ff.r, y: ff.y - ff.r, z: 0.5 },
        { x: ff.x + ff.r, y: ff.y + ff.r, z: 0.5 },
        { x: ff.x - ff.r, y: ff.y + ff.r, z: 0.5 },
      ],
      '#FFFFFF'
    );
    drawWorldPoly(
      [
        { x: ff.x - ff.r * 0.65, y: ff.y - ff.r * 0.65, z: 0.6 },
        { x: ff.x + ff.r * 0.65, y: ff.y - ff.r * 0.65, z: 0.6 },
        { x: ff.x + ff.r * 0.65, y: ff.y + ff.r * 0.65, z: 0.6 },
        { x: ff.x - ff.r * 0.65, y: ff.y + ff.r * 0.65, z: 0.6 },
      ],
      isExposed ? '#D97706' : '#E11D48'
    );
  }

  // 5. Gather & Depth-Sort 3D Buildings, Trees/Streetlights, Finish Arch, Checkpoint, Remote & Traffic Cars
  type DrawItem = { distSq: number; draw: () => void };
  const items: DrawItem[] = [];

  for (const b of map.buildings) {
    if (b.kind === 'parking') continue;
    const cx = b.x + b.w * 0.5;
    const cy = b.y + b.h * 0.5;
    const dx = cx - camX;
    const dy = cy - camY;
    const distSq = dx * dx + dy * dy;
    if (distSq > VIEW_DIST_SQ) continue;
    const fwd = dx * cosA + dy * sinA;
    if (fwd < -45) continue;

    items.push({
      distSq,
      draw: () => draw3DBuilding(ctx, b, camX, camY, drawWorldPoly, toCam, projectCam),
    });
  }

  for (const t of map.trees) {
    const dx = t.x - camX;
    const dy = t.y - camY;
    const distSq = dx * dx + dy * dy;
    if (distSq > VIEW_DIST_SQ) continue;
    const c = toCam(t.x, t.y, 0);
    if (c.fwd < NEAR_PLANE) continue;
    items.push({
      distSq,
      draw: () => draw3DProp(ctx, t, c, focal, horizonY, width, camHeight, toCam, projectCam),
    });
  }

  if (map.checkpoint) {
    const cp = map.checkpoint;
    const dx = cp.x - camX;
    const dy = cp.y - camY;
    const distSq = dx * dx + dy * dy;
    if (distSq < VIEW_DIST_SQ) {
      const c = toCam(cp.x, cp.y, 0);
      if (c.fwd >= NEAR_PLANE) {
        items.push({
          distSq,
          draw: () => {
            const base = projectCam(c);
            const top = projectCam({ fwd: c.fwd, right: c.right, up: 44 - camHeight });
            const scale = focal / c.fwd;
            ctx.strokeStyle = '#F59E0B';
            ctx.lineWidth = Math.max(2, 4 * scale);
            ctx.beginPath();
            ctx.moveTo(base.x, base.y);
            ctx.lineTo(top.x, top.y);
            ctx.stroke();

            ctx.fillStyle = checkpointCollected ? '#94A3B8' : '#F59E0B';
            ctx.beginPath();
            ctx.arc(top.x, top.y, Math.max(6, 14 * scale), 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#FFFFFF';
            ctx.font = `bold ${Math.max(8, Math.round(10 * scale))}px "Outfit", sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(checkpointCollected ? 'OK' : 'CP', top.x, top.y);
          },
        });
      }
    }
  }

  {
    const dest = map.destination;
    const dx = dest.x - camX;
    const dy = dest.y - camY;
    const distSq = dx * dx + dy * dy;
    const destMaxSq = zLift > 14 ? 2800 * 2800 : VIEW_DIST_SQ;
    if (distSq < destMaxSq) {
      const c = toCam(dest.x, dest.y, 0);
      if (c.fwd >= NEAR_PLANE) {
        items.push({
          distSq,
          draw: () => {
            const scale = focal / c.fwd;
            const centerBase = projectCam(c);
            const span = Math.max(18, 34 * scale);
            const h = Math.max(22, 56 * scale);
            ctx.fillStyle = '#0F172A';
            ctx.fillRect(centerBase.x - span, centerBase.y - h, Math.max(2.5, 6 * scale), h);
            ctx.fillRect(centerBase.x + span - Math.max(2.5, 6 * scale), centerBase.y - h, Math.max(2.5, 6 * scale), h);

            ctx.fillStyle = '#E11D48';
            ctx.fillRect(centerBase.x - span - 2, centerBase.y - h, span * 2 + 4, Math.max(10, 16 * scale));
            ctx.fillStyle = '#FFFFFF';
            ctx.font = `800 ${Math.max(8, Math.round(11 * scale))}px "Outfit", sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('FINISH', centerBase.x, centerBase.y - h + Math.max(5, 8 * scale));

            // Tall aerial sky beacon visible above city rooftops when bouncing sky-high
            if (zLift > 14) {
              const skyTop = projectCam({ fwd: c.fwd, right: c.right, up: 185 - camHeight });
              const beamGrad = ctx.createLinearGradient(centerBase.x, centerBase.y, skyTop.x, skyTop.y);
              beamGrad.addColorStop(0, 'rgba(225, 29, 72, 0.75)');
              beamGrad.addColorStop(1, 'rgba(250, 204, 21, 0.92)');
              ctx.strokeStyle = beamGrad;
              ctx.lineWidth = Math.max(3, Math.min(14, 14 * scale));
              ctx.beginPath();
              ctx.moveTo(centerBase.x, centerBase.y - h);
              ctx.lineTo(skyTop.x, skyTop.y);
              ctx.stroke();

              ctx.save();
              ctx.fillStyle = '#E11D48';
              ctx.strokeStyle = '#FACC15';
              ctx.lineWidth = 2.5;
              ctx.beginPath();
              ctx.roundRect(skyTop.x - 36, skyTop.y - 14, 72, 24, 8);
              ctx.fill();
              ctx.stroke();
              ctx.fillStyle = '#FFFFFF';
              ctx.font = '900 11px "Outfit", sans-serif';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText('FINISH!', skyTop.x, skyTop.y - 1.5);
              ctx.restore();
            }
          },
        });
      }
    }
  }

  // Fake Finish Line arches (disguised as real FINISH until triggered)
  for (const ff of fakeFinishes) {
    const dx = ff.x - camX;
    const dy = ff.y - camY;
    const distSq = dx * dx + dy * dy;
    if (distSq >= VIEW_DIST_SQ) continue;
    const c = toCam(ff.x, ff.y, 0);
    if (c.fwd < NEAR_PLANE) continue;
    const isExposed = triggeredFakeFinishIds?.has(ff.id) ?? false;
    items.push({
      distSq,
      draw: () => {
        const scale = focal / c.fwd;
        const centerBase = projectCam(c);
        const span = Math.max(22, 34 * scale);
        const h = Math.max(26, 54 * scale);
        ctx.fillStyle = '#0F172A';
        ctx.fillRect(centerBase.x - span, centerBase.y - h, Math.max(3, 6 * scale), h);
        ctx.fillRect(centerBase.x + span - Math.max(3, 6 * scale), centerBase.y - h, Math.max(3, 6 * scale), h);

        ctx.fillStyle = isExposed ? '#D97706' : '#E11D48';
        ctx.fillRect(centerBase.x - span - 2, centerBase.y - h, span * 2 + 4, Math.max(10, 16 * scale));
        ctx.fillStyle = '#FFFFFF';
        ctx.font = `800 ${Math.max(9, Math.round(11 * scale))}px "Outfit", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(isExposed ? 'FAKE!' : 'FINISH', centerBase.x, centerBase.y - h + Math.max(5, 8 * scale));
      },
    });
  }

  // Temporary 3s Road Block Barricades
  for (const rb of roadBlocks) {
    const dx = rb.x - camX;
    const dy = rb.y - camY;
    const distSq = dx * dx + dy * dy;
    if (distSq >= VIEW_DIST_SQ) continue;
    const fwd = dx * cosA + dy * sinA;
    if (fwd < -20) continue;
    items.push({
      distSq,
      draw: () => {
        const px = -Math.sin(rb.angle);
        const py = Math.cos(rb.angle);
        const fx = Math.cos(rb.angle);
        const fy = Math.sin(rb.angle);
        const hw = rb.halfWidth;
        const ht = 4.5;
        const ax = rb.x - px * hw;
        const ay = rb.y - py * hw;
        const bx = rb.x + px * hw;
        const by = rb.y + py * hw;

        // Front & back orange barrier body + yellow top rail
        drawWorldPoly(
          [
            { x: ax - fx * ht, y: ay - fy * ht, z: 0 },
            { x: bx - fx * ht, y: by - fy * ht, z: 0 },
            { x: bx - fx * ht, y: by - fy * ht, z: 16 },
            { x: ax - fx * ht, y: ay - fy * ht, z: 16 },
          ],
          '#EA580C',
          '#0F172A'
        );
        drawWorldPoly(
          [
            { x: bx + fx * ht, y: by + fy * ht, z: 0 },
            { x: ax + fx * ht, y: ay + fy * ht, z: 0 },
            { x: ax + fx * ht, y: ay + fy * ht, z: 16 },
            { x: bx + fx * ht, y: by + fy * ht, z: 16 },
          ],
          '#C2410C',
          '#0F172A'
        );
        drawWorldPoly(
          [
            { x: ax - fx * ht, y: ay - fy * ht, z: 16 },
            { x: bx - fx * ht, y: by - fy * ht, z: 16 },
            { x: bx + fx * ht, y: by + fy * ht, z: 16 },
            { x: ax + fx * ht, y: ay + fy * ht, z: 16 },
          ],
          '#FACC15',
          '#0F172A'
        );

        // Flashing red warning beacon bulbs
        const blink = Math.sin(Date.now() * 0.016) > 0;
        for (const frac of [-0.75, 0, 0.75]) {
          const lx = rb.x + px * hw * frac;
          const ly = rb.y + py * hw * frac;
          const cl = toCam(lx, ly, 20);
          if (cl.fwd >= NEAR_PLANE) {
            const p = projectCam(cl);
            const r = Math.max(2.5, Math.min(8, (focal / cl.fwd) * 3.2));
            ctx.fillStyle = blink ? '#FF1E42' : '#FCA5A5';
            ctx.beginPath();
            ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      },
    });
  }

  // Floating diamond Hint Beacon markers above road hint pads
  if (map.hints && map.hints.length > 0) {
    for (const h of map.hints) {
      const dx = h.x - camX;
      const dy = h.y - camY;
      const distSq = dx * dx + dy * dy;
      if (distSq > VIEW_DIST_SQ) continue;
      const c = toCam(h.x, h.y, 0);
      if (c.fwd < NEAR_PLANE) continue;
      const hit = triggeredHintIds?.has(h.id) ?? false;
      items.push({
        distSq,
        draw: () => {
          const scale = focal / c.fwd;
          const hoverZ = 22 + Math.sin(Date.now() * 0.005 + h.x) * 3;
          const top = projectCam({ fwd: c.fwd, right: c.right, up: hoverZ - camHeight });
          const r = Math.max(7, Math.min(26, 11 * scale));
          ctx.save();
          ctx.translate(top.x, top.y);
          ctx.rotate(Math.PI * 0.25);
          ctx.fillStyle = hit ? '#F59E0B' : '#06B6D4';
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = Math.max(1.5, 2.2 * scale);
          ctx.beginPath();
          ctx.roundRect(-r, -r, r * 2, r * 2, r * 0.28);
          ctx.fill();
          ctx.stroke();
          ctx.restore();

          ctx.save();
          ctx.fillStyle = '#FFFFFF';
          ctx.font = `900 ${Math.max(9, Math.min(22, Math.round(12 * scale)))}px "Outfit", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(hit ? '!' : '?', top.x, top.y + 0.5);
          ctx.restore();
        },
      });
    }
  }

  // Floating 3D Speed Drink Cans on road
  if (map.boosters && map.boosters.length > 0) {
    for (const b of map.boosters) {
      if (collectedBoosterIds?.has(b.id)) continue;
      const dx = b.x - camX;
      const dy = b.y - camY;
      const distSq = dx * dx + dy * dy;
      if (distSq > VIEW_DIST_SQ) continue;
      const c = toCam(b.x, b.y, 0);
      if (c.fwd < NEAR_PLANE) continue;
      items.push({
        distSq,
        draw: () => {
          const scale = focal / c.fwd;
          const hoverZ = 18 + Math.sin(Date.now() * 0.006 + b.y) * 3;
          const pt = projectCam({ fwd: c.fwd, right: c.right, up: hoverZ - camHeight });
          const cw = Math.max(10, Math.min(34, 15 * scale));
          const ch = cw * 1.55;

          ctx.save();
          ctx.translate(pt.x, pt.y);

          // Soft lime aura
          ctx.fillStyle = 'rgba(132, 204, 22, 0.32)';
          ctx.beginPath();
          ctx.arc(0, 0, cw * 1.15, 0, Math.PI * 2);
          ctx.fill();

          // Can body
          ctx.fillStyle = '#10B981';
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = Math.max(1.5, 2 * scale);
          ctx.beginPath();
          ctx.roundRect(-cw * 0.5, -ch * 0.5, cw, ch, cw * 0.22);
          ctx.fill();
          ctx.stroke();

          // Metallic top & bottom caps
          ctx.fillStyle = '#E2E8F0';
          ctx.fillRect(-cw * 0.42, -ch * 0.47, cw * 0.84, ch * 0.13);
          ctx.fillRect(-cw * 0.42, ch * 0.34, cw * 0.84, ch * 0.12);

          // Dark energy stripe + bright lightning bolt
          ctx.fillStyle = '#0F172A';
          ctx.fillRect(-cw * 0.46, -ch * 0.24, cw * 0.92, ch * 0.48);

          ctx.fillStyle = '#FACC15';
          ctx.beginPath();
          ctx.moveTo(cw * 0.08, -ch * 0.2);
          ctx.lineTo(-cw * 0.2, ch * 0.02);
          ctx.lineTo(0, ch * 0.02);
          ctx.lineTo(-cw * 0.08, ch * 0.2);
          ctx.lineTo(cw * 0.2, -ch * 0.02);
          ctx.lineTo(0, -ch * 0.02);
          ctx.closePath();
          ctx.fill();

          ctx.restore();
        },
      });
    }
  }

  // Sharp, Long Two-Pole Overhead Highway Distance Gantries (live distance >= 1 km; never shown < 1 km)
  const liveCarDistMeters = Math.hypot(car.x - map.destination.x, car.y - map.destination.y);
  if (liveCarDistMeters >= 1000 && map.distanceSigns && map.distanceSigns.length > 0) {
    for (const s of map.distanceSigns) {
      if (s.distMeters < 1000) continue;
      const dx = s.x - camX;
      const dy = s.y - camY;
      const distSq = dx * dx + dy * dy;
      if (distSq > VIEW_DIST_SQ) continue;
      const cCenter = toCam(s.x, s.y, 0);
      if (cCenter.fwd < 14) continue;
      const cPoleL = toCam(s.lx, s.ly, 0);
      const cPoleR = toCam(s.rx, s.ry, 0);

      items.push({
        distSq,
        draw: () => {
          const pL = projectCam({ fwd: cCenter.fwd, right: cPoleL.right, up: -camHeight });
          const pR = projectCam({ fwd: cCenter.fwd, right: cPoleR.right, up: -camHeight });
          const poleTopY = projectCam({ fwd: cCenter.fwd, right: cCenter.right, up: 45 - camHeight }).y;
          const boardTopY = projectCam({ fwd: cCenter.fwd, right: cCenter.right, up: 51 - camHeight }).y;
          const boardBotY = projectCam({ fwd: cCenter.fwd, right: cCenter.right, up: 23 - camHeight }).y;

          const scale = focal / cCenter.fwd;
          const facing = Math.abs(cosA * s.ux + sinA * s.uy);
          const leftPoleX = Math.min(pL.x, pR.x);
          const rightPoleX = Math.max(pL.x, pR.x);
          const baseY = pL.y;
          const spanW = rightPoleX - leftPoleX;

          const poleW = Math.max(2.6, Math.min(11, 3.8 * scale));
          const boardH = Math.max(11, boardBotY - boardTopY);
          const boardW = Math.max(8, spanW * 0.88);
          const bx = (leftPoleX + rightPoleX - boardW) * 0.5;

          ctx.save();
          if (cCenter.fwd < 34) {
            ctx.globalAlpha = Math.max(0, Math.min(1, (cCenter.fwd - 14) / 20));
          }

          // 1. Symmetrical Horizontal Side Truss Bars connecting each pole to the board
          const trussTopY = boardTopY + boardH * 0.30;
          const trussBotY = boardTopY + boardH * 0.68;
          const trussPairs: Array<[number, number]> = [
            [leftPoleX, bx],
            [bx + boardW, rightPoleX],
          ];
          for (const [tx0, tx1] of trussPairs) {
            if (Math.abs(tx1 - tx0) < 1.5) continue;
            ctx.strokeStyle = '#334155';
            ctx.lineWidth = Math.max(1.5, poleW * 0.48);
            ctx.beginPath();
            ctx.moveTo(tx0, trussTopY);
            ctx.lineTo(tx1, trussTopY);
            ctx.moveTo(tx0, trussBotY);
            ctx.lineTo(tx1, trussBotY);
            ctx.stroke();

            ctx.strokeStyle = '#E2E8F0';
            ctx.lineWidth = Math.max(0.8, poleW * 0.18);
            ctx.beginPath();
            ctx.moveTo(tx0, trussTopY - 0.5);
            ctx.lineTo(tx1, trussTopY - 0.5);
            ctx.moveTo(tx0, trussBotY - 0.5);
            ctx.lineTo(tx1, trussBotY - 0.5);
            ctx.stroke();

            // Crisp diagonal truss brace
            ctx.strokeStyle = '#475569';
            ctx.lineWidth = Math.max(1, poleW * 0.28);
            ctx.beginPath();
            ctx.moveTo(tx0, trussTopY);
            ctx.lineTo(tx1, trussBotY);
            ctx.moveTo(tx0, trussBotY);
            ctx.lineTo(tx1, trussTopY);
            ctx.stroke();
          }

          // 2. Left & Right Cylindrical Metallic Poles + Tapered Steel Base Pedestals
          for (const px of [leftPoleX, rightPoleX]) {
            // Ground shadow under pedestal
            ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
            ctx.beginPath();
            ctx.ellipse(px, baseY + 1, poleW * 1.55, Math.max(1.5, poleW * 0.45), 0, 0, Math.PI * 2);
            ctx.fill();

            // Cylindrical pole shaft with silver metallic gradient
            const poleGrad = ctx.createLinearGradient(px - poleW * 0.5, 0, px + poleW * 0.5, 0);
            poleGrad.addColorStop(0, '#475569');
            poleGrad.addColorStop(0.32, '#F8FAFC');
            poleGrad.addColorStop(0.65, '#94A3B8');
            poleGrad.addColorStop(1, '#334155');
            ctx.fillStyle = poleGrad;
            ctx.fillRect(px - poleW * 0.5, poleTopY, poleW, baseY - poleTopY);
            ctx.strokeStyle = '#1E293B';
            ctx.lineWidth = Math.max(0.7, poleW * 0.14);
            ctx.strokeRect(px - poleW * 0.5, poleTopY, poleW, baseY - poleTopY);

            // Top pole cap
            ctx.fillStyle = '#CBD5E1';
            ctx.fillRect(px - poleW * 0.58, poleTopY - Math.max(1, poleW * 0.22), poleW * 1.16, Math.max(1.5, poleW * 0.28));

            // Tapered base pedestal boot
            const pedH = Math.max(4, poleW * 2.5);
            const pedTopW = poleW * 1.35;
            const pedBotW = poleW * 2.05;
            const pedGrad = ctx.createLinearGradient(px - pedBotW * 0.5, 0, px + pedBotW * 0.5, 0);
            pedGrad.addColorStop(0, '#475569');
            pedGrad.addColorStop(0.34, '#F1F5F9');
            pedGrad.addColorStop(0.7, '#94A3B8');
            pedGrad.addColorStop(1, '#334155');
            ctx.fillStyle = pedGrad;
            ctx.beginPath();
            ctx.moveTo(px - pedTopW * 0.5, baseY - pedH);
            ctx.lineTo(px + pedTopW * 0.5, baseY - pedH);
            ctx.lineTo(px + pedBotW * 0.5, baseY);
            ctx.lineTo(px - pedBotW * 0.5, baseY);
            ctx.closePath();
            ctx.fill();
            ctx.strokeStyle = '#1E293B';
            ctx.lineWidth = Math.max(0.7, poleW * 0.14);
            ctx.stroke();
          }

          // 3. Sharp, Long Rectangular Highway Board with Metallic Silver Bezel Frame
          // Drop shadow behind board
          ctx.fillStyle = 'rgba(15, 23, 42, 0.24)';
          ctx.fillRect(bx + 2, boardTopY + 3, boardW, boardH);

          // Metallic silver outer frame
          const frameGrad = ctx.createLinearGradient(0, boardTopY, 0, boardBotY);
          frameGrad.addColorStop(0, '#F1F5F9');
          frameGrad.addColorStop(0.5, '#CBD5E1');
          frameGrad.addColorStop(1, '#94A3B8');
          ctx.fillStyle = frameGrad;
          ctx.fillRect(bx, boardTopY, boardW, boardH);
          ctx.strokeStyle = '#334155';
          ctx.lineWidth = Math.max(1, boardH * 0.035);
          ctx.strokeRect(bx, boardTopY, boardW, boardH);

          // Highway green inner panel
          const framePad = Math.max(1.8, Math.min(boardW * 0.03, boardH * 0.09));
          const gx = bx + framePad;
          const gy = boardTopY + framePad;
          const gw = Math.max(2, boardW - framePad * 2);
          const gh = Math.max(2, boardH - framePad * 2);

          const greenGrad = ctx.createLinearGradient(0, gy, 0, gy + gh);
          greenGrad.addColorStop(0, '#0B7A3E');
          greenGrad.addColorStop(1, '#065A2C');
          ctx.fillStyle = greenGrad;
          ctx.fillRect(gx, gy, gw, gh);

          // Crisp white inner pinstripe border
          const whiteInset = Math.max(1, gh * 0.055);
          if (gw > whiteInset * 4 && gh > whiteInset * 4) {
            ctx.strokeStyle = '#FFFFFF';
            ctx.lineWidth = Math.max(0.9, gh * 0.042);
            ctx.strokeRect(
              gx + whiteInset,
              gy + whiteInset,
              gw - whiteInset * 2,
              gh - whiteInset * 2
            );
          }

          // 4. Crisp White Upward Arrow + Distance from Finish Line + Path Guidance
          if (facing >= 0.34 && gw > 42 && gh > 12) {
            const cy = gy + gh * 0.5;
            const arrowX = gx + gw * 0.11;
            const arrowTop = cy - gh * 0.28;
            const arrowBot = cy + gh * 0.28;
            const headW = Math.max(2, gh * 0.11);
            const headH = Math.max(3, gh * 0.17);
            const shaftW = Math.max(1.1, gh * 0.048);

            ctx.fillStyle = '#FFFFFF';
            ctx.beginPath();
            ctx.moveTo(arrowX, arrowTop);
            ctx.lineTo(arrowX + headW, arrowTop + headH);
            ctx.lineTo(arrowX + shaftW, arrowTop + headH);
            ctx.lineTo(arrowX + shaftW, arrowBot);
            ctx.lineTo(arrowX - shaftW, arrowBot);
            ctx.lineTo(arrowX - shaftW, arrowTop + headH);
            ctx.lineTo(arrowX - headW, arrowTop + headH);
            ctx.closePath();
            ctx.fill();

            const textX = gx + gw * 0.56;
            const maxTextW = gw * 0.72;
            const line1Size = Math.max(5.5, Math.min(gw * 0.072, gh * 0.22));
            const line2Size = Math.max(4.5, Math.min(gw * 0.050, gh * 0.155));
            const line3Size = Math.max(4.0, Math.min(gw * 0.043, gh * 0.135));
            const kmText = (liveCarDistMeters / 1000).toFixed(1);

            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';

            ctx.fillStyle = '#FDE047';
            ctx.font = `800 ${line1Size.toFixed(1)}px "JetBrains Mono", monospace`;
            ctx.fillText(`YOU ARE ${kmText} KM`, textX, cy - gh * 0.23, maxTextW);

            ctx.fillStyle = '#FFFFFF';
            ctx.font = `700 ${line2Size.toFixed(1)}px "Outfit", sans-serif`;
            ctx.fillText('FROM YOUR FINISH LINE', textX, cy + gh * 0.02, maxTextW);

            ctx.fillStyle = 'rgba(255, 255, 255, 0.90)';
            ctx.font = `600 ${line3Size.toFixed(1)}px "Outfit", sans-serif`;
            ctx.fillText('RECOGNIZE PATH & GO TO FINISH', textX, cy + gh * 0.24, maxTextW);
          }

          ctx.restore();
        },
      });
    }
  }

  const wallNow = Date.now();
  for (const rc of remoteCars) {
    const dx = rc.x - camX;
    const dy = rc.y - camY;
    const distSq = dx * dx + dy * dy;
    if (distSq > VIEW_DIST_SQ) continue;
    const c = toCam(rc.x, rc.y, 0);
    if (c.fwd < NEAR_PLANE) continue;
    const isOncoming = Math.cos(rc.angle) * cosA + Math.sin(rc.angle) * sinA < -0.25;
    items.push({
      distSq,
      draw: () => {
        const pt = projectCam(c);
        const scale = focal / c.fwd;
        drawRearPerspectiveCar(
          ctx,
          pt.x,
          pt.y,
          Math.min(126, scale * CAR_WORLD_WIDTH),
          rc.colorId,
          0,
          false,
          rc.name,
          rc.honkUntil > wallNow,
          isOncoming,
          rc.carType ?? 'sport',
          false,
          rc.bubble ?? null
        );
      },
    });
  }

  for (const tc of trafficCars) {
    const dx = tc.x - camX;
    const dy = tc.y - camY;
    const distSq = dx * dx + dy * dy;
    if (distSq > VIEW_DIST_SQ) continue;
    const c = toCam(tc.x, tc.y, 0);
    if (c.fwd < NEAR_PLANE) continue;
    const isOncoming = Math.cos(tc.angle) * cosA + Math.sin(tc.angle) * sinA < -0.25;
    items.push({
      distSq,
      draw: () => {
        const pt = projectCam(c);
        const scale = focal / c.fwd;
        drawRearPerspectiveCar(
          ctx,
          pt.x,
          pt.y,
          Math.min(126, scale * CAR_WORLD_WIDTH),
          tc.colorId,
          0,
          tc.isBraking,
          '',
          false,
          isOncoming,
          'sport'
        );
      },
    });
  }

  items.sort((a, b) => b.distSq - a.distSq);
  for (const item of items) {
    item.draw();
  }

  // Restore world banking transform & clear blur filter so cockpit/hood/UI overlays stay razor-sharp
  ctx.filter = 'none';
  ctx.restore();

  // Lightweight Random Race Event visual overlays (applied before local car/cockpit so player stays sharp)
  if (activeEventType === 'fog') {
    const skyFog = ctx.createLinearGradient(0, 0, 0, horizonY);
    skyFog.addColorStop(0, 'rgba(203, 213, 225, 0.76)');
    skyFog.addColorStop(1, 'rgba(226, 232, 240, 0.94)');
    ctx.fillStyle = skyFog;
    ctx.fillRect(0, 0, width, horizonY + 2);

    const roadFog = ctx.createLinearGradient(0, horizonY, 0, height);
    roadFog.addColorStop(0, 'rgba(226, 232, 240, 0.94)');
    roadFog.addColorStop(0.45, 'rgba(226, 232, 240, 0.76)');
    roadFog.addColorStop(0.82, 'rgba(226, 232, 240, 0.36)');
    roadFog.addColorStop(1, 'rgba(226, 232, 240, 0.14)');
    ctx.fillStyle = roadFog;
    ctx.fillRect(0, horizonY, width, height - horizonY);
  } else if (activeEventType === 'low_grip') {
    const iceTint = ctx.createLinearGradient(0, height * 0.65, 0, height);
    iceTint.addColorStop(0, 'rgba(56, 189, 248, 0)');
    iceTint.addColorStop(1, 'rgba(125, 211, 252, 0.16)');
    ctx.fillStyle = iceTint;
    ctx.fillRect(0, height * 0.65, width, height * 0.35);
  }

  // Subtle turbo speed streaks along viewport edges when Bottle Boost or Speed Surge event is active
  if (boostActive || activeEventType === 'speed_boost') {
    const t = Date.now() * 0.015;
    ctx.save();
    ctx.strokeStyle = boostActive ? 'rgba(190, 242, 100, 0.45)' : 'rgba(56, 189, 248, 0.36)';
    ctx.lineWidth = 2.5;
    for (let i = 0; i < 12; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const frac = ((i * 0.37 + t * 0.15) % 1);
      const ang = side === -1 ? Math.PI * (0.76 + frac * 0.48) : Math.PI * (-0.24 + frac * 0.48);
      const r1 = Math.min(width, height) * 0.42;
      const r2 = Math.max(width, height) * 0.72;
      ctx.beginPath();
      ctx.moveTo(width * 0.5 + Math.cos(ang) * r1, horizonY + Math.sin(ang) * r1);
      ctx.lineTo(width * 0.5 + Math.cos(ang) * r2, horizonY + Math.sin(ang) * r2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Compute wing mirror dots for cars behind the player (used in Cockpit view)
  const mirrorDots: Array<{ side: -1 | 1; dist: number; color: string }> = [];
  if (isCockpit) {
    for (const rc of remoteCars) {
      const dx = rc.x - car.x;
      const dy = rc.y - car.y;
      const fwd = dx * cosA + dy * sinA;
      if (fwd < -20 && fwd > -280) {
        const right = -dx * sinA + dy * cosA;
        const palCar = CAR_COLORS.find((c) => c.id === rc.colorId) ?? CAR_COLORS[0];
        mirrorDots.push({ side: right < 0 ? -1 : 1, dist: -fwd, color: palCar.hex });
      }
    }
    for (const tc of trafficCars) {
      const dx = tc.x - car.x;
      const dy = tc.y - car.y;
      const fwd = dx * cosA + dy * sinA;
      if (fwd < -20 && fwd > -240) {
        const right = -dx * sinA + dy * cosA;
        mirrorDots.push({ side: right < 0 ? -1 : 1, dist: -fwd, color: '#FEF08A' });
      }
    }
  }

  // 6. Camera Mode Overlay: Cockpit, Hood, or Chase Car
  if (isCockpit) {
    drawDriverCockpit(
      ctx,
      width,
      height,
      steerDir,
      car.speed,
      carColorId,
      isBraking,
      isHonking,
      mirrorDots,
      carType
    );
    if (localBubble) {
      drawCarBubble(ctx, width * 0.5, height * 0.81 - (isHonking ? 64 : 44), localBubble.text, localBubble.kind);
    }
  } else if (isHood) {
    drawHoodCamOverlay(ctx, width, height, carColorId, isHonking);
    if (localBubble) {
      drawCarBubble(ctx, width * 0.5, height * 0.84 - (isHonking ? 42 : 18), localBubble.text, localBubble.kind);
    }
  } else {
    const baseScreenY = height * 0.80;
    const airOffsetPx = Math.min(54, zLift * 0.52);
    const carScreenY = baseScreenY - airOffsetPx;
    const carWidth = Math.min(126, Math.max(76, (focal / camBack) * CAR_WORLD_WIDTH));
    drawRearPerspectiveCar(
      ctx,
      width * 0.5 + steerDir * 8,
      carScreenY,
      carWidth,
      carColorId,
      steerDir,
      isBraking,
      '',
      isHonking,
      false,
      carType,
      boostActive || activeEventType === 'speed_boost',
      localBubble,
      airOffsetPx
    );
  }
}

function draw3DBuilding(
  ctx: CanvasRenderingContext2D,
  b: BuildingObstacle,
  camX: number,
  camY: number,
  drawWorldPoly: (pts: Array<{ x: number; y: number; z: number }>, fill: string, stroke?: string) => void,
  toCam: (wx: number, wy: number, wz: number) => CamPoint,
  projectCam: (pt: CamPoint) => { x: number; y: number }
) {
  const x1 = b.x;
  const y1 = b.y;
  const x2 = b.x + b.w;
  const y2 = b.y + b.h;
  const h = b.height;
  const isSpecial =
    b.kind === 'restaurant' ||
    b.kind === 'shop' ||
    b.kind === 'gas' ||
    b.kind === 'bank' ||
    b.kind === 'hotel' ||
    b.kind === 'club';

  if (camY < y1) {
    drawWorldPoly(
      [
        { x: x1, y: y1, z: 0 },
        { x: x2, y: y1, z: 0 },
        { x: x2, y: y1, z: h },
        { x: x1, y: y1, z: h },
      ],
      b.color,
      'rgba(15,23,42,0.22)'
    );
    if (isSpecial) drawStorefrontTrim(x1, y1, x2, y1, h, b, drawWorldPoly);
  }
  if (camY > y2) {
    drawWorldPoly(
      [
        { x: x2, y: y2, z: 0 },
        { x: x1, y: y2, z: 0 },
        { x: x1, y: y2, z: h },
        { x: x2, y: y2, z: h },
      ],
      b.color,
      'rgba(15,23,42,0.22)'
    );
    if (isSpecial) drawStorefrontTrim(x2, y2, x1, y2, h, b, drawWorldPoly);
  }
  if (camX < x1) {
    drawWorldPoly(
      [
        { x: x1, y: y2, z: 0 },
        { x: x1, y: y1, z: 0 },
        { x: x1, y: y1, z: h },
        { x: x1, y: y2, z: h },
      ],
      shadeHex(b.color, -14),
      'rgba(15,23,42,0.22)'
    );
    if (isSpecial) drawStorefrontTrim(x1, y2, x1, y1, h, b, drawWorldPoly);
  }
  if (camX > x2) {
    drawWorldPoly(
      [
        { x: x2, y: y1, z: 0 },
        { x: x2, y: y2, z: 0 },
        { x: x2, y: y2, z: h },
        { x: x2, y: y1, z: h },
      ],
      shadeHex(b.color, -14),
      'rgba(15,23,42,0.22)'
    );
    if (isSpecial) drawStorefrontTrim(x2, y1, x2, y2, h, b, drawWorldPoly);
  }

  drawWorldPoly(
    [
      { x: x1, y: y1, z: h },
      { x: x2, y: y1, z: h },
      { x: x2, y: y2, z: h },
      { x: x1, y: y2, z: h },
    ],
    b.roofColor,
    'rgba(15,23,42,0.24)'
  );

  if (b.label) {
    const cTop = toCam(b.x + b.w * 0.5, b.y + b.h * 0.5, h + 7);
    if (cTop.fwd > 20 && cTop.fwd < 380) {
      const pt = projectCam(cTop);
      ctx.save();
      ctx.font = '800 11px "Outfit", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const tw = ctx.measureText(b.label).width + 12;
      ctx.fillStyle = b.roofColor;
      ctx.beginPath();
      ctx.roundRect(pt.x - tw * 0.5, pt.y - 9, tw, 18, 4);
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(b.label, pt.x, pt.y + 0.5);
      ctx.restore();
    }
  }
}

function drawStorefrontTrim(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  h: number,
  b: BuildingObstacle,
  drawWorldPoly: (pts: Array<{ x: number; y: number; z: number }>, fill: string) => void
) {
  const bandColor = b.accentColor ?? '#F59E0B';
  drawWorldPoly(
    [
      { x: ax, y: ay, z: h * 0.34 },
      { x: bx, y: by, z: h * 0.34 },
      { x: bx, y: by, z: h * 0.5 },
      { x: ax, y: ay, z: h * 0.5 },
    ],
    bandColor
  );
  drawWorldPoly(
    [
      { x: ax + (bx - ax) * 0.14, y: ay + (by - ay) * 0.14, z: 2 },
      { x: ax + (bx - ax) * 0.86, y: ay + (by - ay) * 0.86, z: 2 },
      { x: ax + (bx - ax) * 0.86, y: ay + (by - ay) * 0.86, z: h * 0.28 },
      { x: ax + (bx - ax) * 0.14, y: ay + (by - ay) * 0.14, z: h * 0.28 },
    ],
    b.kind === 'club' ? '#EC4899' : '#BAE6FD'
  );
}

function shadeHex(hex: string, amt: number): string {
  const num = parseInt(hex.replace('#', ''), 16);
  if (Number.isNaN(num)) return hex;
  const r = Math.max(0, Math.min(255, (num >> 16) + amt));
  const g = Math.max(0, Math.min(255, ((num >> 8) & 0xff) + amt));
  const b = Math.max(0, Math.min(255, (num & 0xff) + amt));
  return `rgb(${r},${g},${b})`;
}

function draw3DProp(
  ctx: CanvasRenderingContext2D,
  t: TreeObstacle,
  c: CamPoint,
  focal: number,
  horizonY: number,
  width: number,
  camHeight: number,
  toCam: (wx: number, wy: number, wz: number) => CamPoint,
  projectCam: (pt: CamPoint) => { x: number; y: number }
) {
  const inv = focal / c.fwd;
  const sx = width * 0.5 + c.right * inv;
  const sy = horizonY - c.up * inv;
  const scale = inv;

  if (t.kind === 'streetlight') {
    const poleW = Math.max(2, 3.2 * scale);
    const poleTopPt = projectCam({ fwd: c.fwd, right: c.right, up: t.height - camHeight });
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = poleW;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(poleTopPt.x, poleTopPt.y);
    ctx.stroke();

    const ang = t.angle ?? 0;
    const armWx = t.x + Math.cos(ang) * 14;
    const armWy = t.y + Math.sin(ang) * 14;
    const armCam = toCam(armWx, armWy, t.height);
    if (armCam.fwd >= NEAR_PLANE) {
      const armPt = projectCam(armCam);
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = Math.max(1.5, 2.4 * scale);
      ctx.beginPath();
      ctx.moveTo(poleTopPt.x, poleTopPt.y);
      ctx.lineTo(armPt.x, armPt.y);
      ctx.stroke();

      const lampR = Math.max(2.5, 4.5 * scale);
      ctx.fillStyle = 'rgba(254, 240, 138, 0.35)';
      ctx.beginPath();
      ctx.arc(armPt.x, armPt.y, lampR * 2.1, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#FDE047';
      ctx.beginPath();
      ctx.arc(armPt.x, armPt.y, lampR, 0, Math.PI * 2);
      ctx.fill();
    }
    return;
  }

  if (t.kind === 'barrier') {
    const bw = Math.max(8, 22 * scale);
    const bh = Math.max(5, 14 * scale);
    ctx.fillStyle = '#FACC15';
    ctx.fillRect(sx - bw * 0.5, sy - bh, bw, bh);
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(sx - bw * 0.25, sy - bh, bw * 0.5, bh * 0.65);
    return;
  }

  if (t.kind === 'rock') {
    const rr = Math.max(4, t.r * scale);
    ctx.fillStyle = '#94A3B8';
    ctx.beginPath();
    ctx.ellipse(sx, sy - rr * 0.45, rr, rr * 0.65, 0, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  if (t.kind === 'cactus') {
    const cw = Math.max(3, 8 * scale);
    const ch = Math.max(10, t.height * scale);
    ctx.fillStyle = '#15803D';
    ctx.beginPath();
    ctx.roundRect(sx - cw * 0.5, sy - ch, cw, ch, cw * 0.45);
    ctx.roundRect(sx - cw * 1.45, sy - ch * 0.68, cw * 1.0, cw * 0.6, cw * 0.25);
    ctx.roundRect(sx - cw * 1.45, sy - ch * 0.85, cw * 0.55, ch * 0.24, cw * 0.25);
    ctx.roundRect(sx + cw * 0.45, sy - ch * 0.55, cw * 1.0, cw * 0.6, cw * 0.25);
    ctx.roundRect(sx + cw * 0.9, sy - ch * 0.78, cw * 0.55, ch * 0.28, cw * 0.25);
    ctx.fill();
    return;
  }

  const trunkW = Math.max(2, 6 * scale);
  const trunkH = Math.max(6, t.height * 0.5 * scale);
  ctx.fillStyle = '#9A3412';
  ctx.fillRect(sx - trunkW * 0.5, sy - trunkH, trunkW, trunkH);

  const crownR = Math.max(5, t.r * 1.15 * scale);
  ctx.fillStyle = '#4EB03E';
  ctx.beginPath();
  ctx.arc(sx, sy - trunkH - crownR * 0.5, crownR, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#72CF56';
  ctx.beginPath();
  ctx.arc(sx - crownR * 0.2, sy - trunkH - crownR * 0.65, crownR * 0.62, 0, Math.PI * 2);
  ctx.fill();
}

function drawCarBubble(
  ctx: CanvasRenderingContext2D,
  x: number,
  bottomY: number,
  text: string,
  kind: BubbleKind
) {
  ctx.save();
  if (kind === 'emote') {
    const bw = 38;
    const bh = 32;
    const top = bottomY - bh;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
    ctx.strokeStyle = '#FACC15';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x - bw * 0.5, top, bw, bh, 12);
    ctx.fill();
    ctx.stroke();

    ctx.font = '20px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, top + bh * 0.5 + 1);
  } else {
    ctx.font = '800 12px "Plus Jakarta Sans", sans-serif';
    const tw = Math.max(54, ctx.measureText(text).width + 18);
    const bh = 24;
    const top = bottomY - bh - 5;
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x - tw * 0.5, top, tw, bh, 8);
    ctx.fill();
    ctx.stroke();

    // Pointer triangle
    ctx.beginPath();
    ctx.moveTo(x - 5, top + bh - 1);
    ctx.lineTo(x + 5, top + bh - 1);
    ctx.lineTo(x, top + bh + 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#0F172A';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, top + bh * 0.5 + 0.5);
  }
  ctx.restore();
}

function drawRearPerspectiveCar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  colorId: string,
  steerDir: number,
  isBraking: boolean,
  label: string,
  isHonking: boolean,
  isOncoming = false,
  carType: CarType = 'sport',
  boostActive = false,
  bubble: { kind: BubbleKind; text: string } | null = null,
  airShadowOffset = 0
) {
  if (w < 8) return;
  const pal = CAR_COLORS.find((c) => c.id === colorId) ?? CAR_COLORS[0];
  const h = w * (carType === 'buggy' ? 0.64 : 0.58);

  if (airShadowOffset > 2) {
    ctx.save();
    const shadowScale = Math.max(0.45, 1 - airShadowOffset * 0.008);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.30)';
    ctx.beginPath();
    ctx.ellipse(x, y + 3 + airShadowOffset, w * 0.56 * shadowScale, h * 0.32 * shadowScale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(steerDir * 0.08);

  // Ground shadow ellipse
  if (airShadowOffset <= 2) {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.38)';
    ctx.beginPath();
    ctx.ellipse(0, 3, w * 0.6, h * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Tires (chunky wide tires on buggy, wide stance on muscle)
  const tireW = carType === 'buggy' ? w * 0.24 : w * 0.2;
  const tireOut = carType === 'buggy' ? w * 0.54 : w * 0.5;
  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.roundRect(-tireOut, -h * 0.34, tireW, h * 0.4, w * 0.04);
  ctx.roundRect(tireOut - tireW, -h * 0.34, tireW, h * 0.4, w * 0.04);
  ctx.fill();

  // Lower bumper & dual exhaust pipes (rear view)
  if (!isOncoming) {
    ctx.fillStyle = '#1E293B';
    ctx.fillRect(-w * 0.42, -h * 0.14, w * 0.84, h * 0.14);
    ctx.fillStyle = '#CBD5E1';
    ctx.beginPath();
    ctx.arc(-w * 0.26, -h * 0.06, w * 0.048, 0, Math.PI * 2);
    ctx.arc(w * 0.26, -h * 0.06, w * 0.048, 0, Math.PI * 2);
    ctx.fill();

    if (boostActive) {
      const flicker = 0.85 + Math.sin(Date.now() * 0.04) * 0.2;
      for (const ex of [-w * 0.26, w * 0.26]) {
        ctx.fillStyle = '#38BDF8';
        ctx.beginPath();
        ctx.ellipse(ex, -h * 0.02 + h * 0.12 * flicker, w * 0.07, h * 0.22 * flicker, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#BEF264';
        ctx.beginPath();
        ctx.ellipse(ex, -h * 0.02 + h * 0.08 * flicker, w * 0.04, h * 0.12 * flicker, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Main sculpted lower chassis
  ctx.fillStyle = pal.hex;
  ctx.beginPath();
  if (carType === 'muscle') {
    ctx.roundRect(-w * 0.49, -h * 0.58, w * 0.98, h * 0.5, w * 0.05);
  } else if (carType === 'buggy') {
    ctx.roundRect(-w * 0.42, -h * 0.54, w * 0.84, h * 0.44, w * 0.12);
  } else {
    ctx.roundRect(-w * 0.46, -h * 0.56, w * 0.92, h * 0.48, w * 0.09);
  }
  ctx.fill();

  if (carType === 'open') {
    // Open Car (Convertible Roadster): open cockpit, seats, driver helmet, chrome roll hoops, low windshield
    ctx.fillStyle = '#1E293B';
    ctx.beginPath();
    ctx.roundRect(-w * 0.34, -h * 0.72, w * 0.68, h * 0.24, w * 0.05);
    ctx.fill();

    // Two bucket seat headrests
    ctx.fillStyle = '#475569';
    ctx.beginPath();
    ctx.roundRect(-w * 0.26, -h * 0.86, w * 0.19, h * 0.28, w * 0.04);
    ctx.roundRect(w * 0.07, -h * 0.86, w * 0.19, h * 0.28, w * 0.04);
    ctx.fill();

    // Chrome twin roll hoops behind seats
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = Math.max(1.5, w * 0.032);
    ctx.beginPath();
    ctx.arc(-w * 0.165, -h * 0.78, w * 0.085, Math.PI, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(w * 0.165, -h * 0.78, w * 0.085, Math.PI, 0);
    ctx.stroke();

    // Visible driver racing helmet in left seat
    ctx.fillStyle = '#F8FAFC';
    ctx.beginPath();
    ctx.arc(-w * 0.165, -h * 0.88, w * 0.095, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(-w * 0.23, -h * 0.91, w * 0.13, h * 0.06);

    // Clear low wrap-around windshield frame
    ctx.strokeStyle = '#BAE6FD';
    ctx.lineWidth = Math.max(1.5, w * 0.035);
    ctx.beginPath();
    ctx.moveTo(-w * 0.31, -h * 0.56);
    ctx.lineTo(-w * 0.27, -h * 0.76);
    ctx.lineTo(w * 0.27, -h * 0.76);
    ctx.lineTo(w * 0.31, -h * 0.56);
    ctx.stroke();
  } else if (carType === 'buggy') {
    // Rally Buggy: dark interior + exposed tubular roll cage + yellow roof light bar
    ctx.fillStyle = '#1E293B';
    ctx.beginPath();
    ctx.moveTo(-w * 0.32, -h * 0.54);
    ctx.lineTo(-w * 0.22, -h * 0.96);
    ctx.lineTo(w * 0.22, -h * 0.96);
    ctx.lineTo(w * 0.32, -h * 0.54);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = Math.max(1.6, w * 0.035);
    ctx.stroke();

    // Roof light bar
    ctx.fillStyle = '#FDE047';
    ctx.beginPath();
    ctx.roundRect(-w * 0.18, -h * 1.03, w * 0.36, h * 0.09, w * 0.02);
    ctx.fill();
  } else {
    // GT Coupe / Muscle V8 closed cabin
    ctx.fillStyle = pal.darkHex;
    ctx.beginPath();
    ctx.moveTo(-w * 0.36, -h * 0.54);
    ctx.lineTo(-w * 0.27, -h * 0.94);
    ctx.lineTo(w * 0.27, -h * 0.94);
    ctx.lineTo(w * 0.36, -h * 0.54);
    ctx.closePath();
    ctx.fill();

    // Tinted windshield
    ctx.fillStyle = isOncoming ? '#7DD3FC' : '#0F172A';
    ctx.beginPath();
    ctx.moveTo(-w * 0.29, -h * 0.58);
    ctx.lineTo(-w * 0.22, -h * 0.86);
    ctx.lineTo(w * 0.22, -h * 0.86);
    ctx.lineTo(w * 0.29, -h * 0.58);
    ctx.closePath();
    ctx.fill();
  }

  if (isOncoming) {
    // Front grille + bright yellow headlights
    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.roundRect(-w * 0.17, -h * 0.39, w * 0.34, h * 0.18, w * 0.03);
    ctx.fill();

    ctx.fillStyle = 'rgba(254, 240, 138, 0.38)';
    ctx.beginPath();
    ctx.arc(-w * 0.33, -h * 0.34, w * 0.12, 0, Math.PI * 2);
    ctx.arc(w * 0.33, -h * 0.34, w * 0.12, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#FEF08A';
    ctx.beginPath();
    ctx.roundRect(-w * 0.41, -h * 0.42, w * 0.17, h * 0.15, w * 0.03);
    ctx.roundRect(w * 0.24, -h * 0.42, w * 0.17, h * 0.15, w * 0.03);
    ctx.fill();
  } else {
    if (carType === 'muscle') {
      // Dual parallel white muscle stripes
      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.fillRect(-w * 0.12, -h * 0.56, w * 0.08, h * 0.42);
      ctx.fillRect(w * 0.04, -h * 0.56, w * 0.08, h * 0.42);
    } else if (carType === 'buggy') {
      // Rear-mounted spare tire on buggy
      ctx.fillStyle = '#0F172A';
      ctx.beginPath();
      ctx.arc(0, -h * 0.36, w * 0.14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#64748B';
      ctx.beginPath();
      ctx.arc(0, -h * 0.36, w * 0.06, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Center racing stripe
      ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.fillRect(-w * 0.07, -h * 0.56, w * 0.14, h * 0.42);
    }

    // Rear spoiler wing (on sport & muscle)
    if (carType === 'sport' || carType === 'muscle') {
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(-w * 0.28, -h * 0.63, w * 0.06, h * 0.08);
      ctx.fillRect(w * 0.22, -h * 0.63, w * 0.06, h * 0.08);
      ctx.fillStyle = pal.darkHex;
      ctx.beginPath();
      ctx.roundRect(-w * 0.52, -h * 0.7, w * 1.04, h * 0.09, w * 0.03);
      ctx.fill();
    }

    // Twin taillights (glowing bright crimson when braking)
    if (isBraking) {
      ctx.fillStyle = 'rgba(255, 30, 66, 0.42)';
      ctx.beginPath();
      ctx.arc(-w * 0.32, -h * 0.34, w * 0.14, 0, Math.PI * 2);
      ctx.arc(w * 0.32, -h * 0.34, w * 0.14, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = isBraking ? '#FF1E42' : 'rgba(239, 68, 68, 0.7)';
    ctx.beginPath();
    ctx.roundRect(-w * 0.41, -h * 0.42, w * 0.18, h * 0.15, w * 0.03);
    ctx.roundRect(w * 0.23, -h * 0.42, w * 0.18, h * 0.15, w * 0.03);
    ctx.fill();
  }

  ctx.restore();

  if (label && w > 18) {
    ctx.save();
    ctx.font = '700 11px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    const tw = ctx.measureText(label).width + 12;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.beginPath();
    ctx.roundRect(x - tw * 0.5, y - h - 22, tw, 17, 4);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x, y - h - 13.5);
    ctx.restore();
  }

  if (isHonking) {
    ctx.save();
    ctx.fillStyle = '#F59E0B';
    ctx.beginPath();
    ctx.roundRect(x - 24, y - h - 42, 48, 17, 5);
    ctx.fill();
    ctx.fillStyle = '#0F172A';
    ctx.font = '800 10px "Outfit", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('HONK!', x, y - h - 33.5);
    ctx.restore();
  }

  if (bubble && w > 14) {
    const bubbleBottom = y - h - (isHonking ? 46 : label ? 27 : 10);
    drawCarBubble(ctx, x, bubbleBottom, bubble.text, bubble.kind);
  }
}

function drawHoodCamOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  colorId: string,
  isHonking: boolean
) {
  const pal = CAR_COLORS.find((c) => c.id === colorId) ?? CAR_COLORS[0];
  const hoodTop = height * 0.84;

  // Low sloped team hood at bottom 16% of viewport
  ctx.fillStyle = pal.hex;
  ctx.beginPath();
  ctx.moveTo(width * 0.1, height);
  ctx.lineTo(width * 0.25, hoodTop);
  ctx.lineTo(width * 0.75, hoodTop);
  ctx.lineTo(width * 0.9, height);
  ctx.closePath();
  ctx.fill();

  // Dual center racing stripes
  ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
  ctx.beginPath();
  ctx.moveTo(width * 0.45, height);
  ctx.lineTo(width * 0.465, hoodTop);
  ctx.lineTo(width * 0.49, hoodTop);
  ctx.lineTo(width * 0.485, height);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(width * 0.515, height);
  ctx.lineTo(width * 0.51, hoodTop);
  ctx.lineTo(width * 0.535, hoodTop);
  ctx.lineTo(width * 0.55, height);
  ctx.closePath();
  ctx.fill();

  // Specular nose lip
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(width * 0.25, hoodTop);
  ctx.lineTo(width * 0.75, hoodTop);
  ctx.stroke();

  if (isHonking) {
    ctx.fillStyle = '#F59E0B';
    ctx.beginPath();
    ctx.roundRect(width * 0.5 - 30, hoodTop - 32, 60, 22, 6);
    ctx.fill();
    ctx.fillStyle = '#0F172A';
    ctx.font = '800 12px "Outfit", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('HONK!', width * 0.5, hoodTop - 21);
  }
}

function drawDriverCockpit(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  steerDir: number,
  speed: number,
  colorId: string,
  isBraking: boolean,
  isHonking: boolean,
  mirrorDots: Array<{ side: -1 | 1; dist: number; color: string }>,
  carType: CarType = 'sport'
) {
  const pal = CAR_COLORS.find((c) => c.id === colorId) ?? CAR_COLORS[0];

  if (carType === 'open') {
    // Open-top roadster: slim chrome windshield surround, open sky overhead!
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.85)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(width * 0.04, height * 0.76);
    ctx.lineTo(width * 0.09, height * 0.14);
    ctx.lineTo(width * 0.91, height * 0.14);
    ctx.lineTo(width * 0.96, height * 0.76);
    ctx.stroke();
  } else {
    // 1. Upper Sun Visor Tint + Angled A-Pillars
    ctx.fillStyle = 'rgba(15, 23, 42, 0.20)';
    ctx.fillRect(0, 0, width, height * 0.08);

    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(width * 0.14, 0);
    ctx.lineTo(width * 0.04, height * 0.78);
    ctx.lineTo(0, height * 0.78);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(width, 0);
    ctx.lineTo(width * 0.86, 0);
    ctx.lineTo(width * 0.96, height * 0.78);
    ctx.lineTo(width, height * 0.78);
    ctx.closePath();
    ctx.fill();
  }

  // 2. Live Left & Right Wing Mirrors (showing behind cars!)
  for (const side of [-1, 1] as const) {
    const mx = side === -1 ? width * 0.08 : width * 0.92;
    const my = height * 0.56;
    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.roundRect(mx - 26, my - 15, 52, 30, 8);
    ctx.fill();
    ctx.fillStyle = '#1E293B';
    ctx.beginPath();
    ctx.roundRect(mx - 22, my - 11, 44, 22, 5);
    ctx.fill();
    ctx.strokeStyle = pal.hex;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    for (const dot of mirrorDots) {
      if (dot.side !== side) continue;
      const dotR = Math.max(2, Math.min(5, 260 / dot.dist));
      ctx.fillStyle = dot.color;
      ctx.beginPath();
      ctx.arc(mx - 4, my, dotR, 0, Math.PI * 2);
      ctx.arc(mx + 4, my, dotR, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
  }

  // 3. Sculpted Hood + Dual Racing Stripes + Dark Intake Vents
  const dashTop = height * 0.81;
  ctx.fillStyle = pal.hex;
  ctx.beginPath();
  ctx.moveTo(width * 0.14, dashTop + 8);
  ctx.lineTo(width * 0.27, dashTop - 36);
  ctx.lineTo(width * 0.73, dashTop - 36);
  ctx.lineTo(width * 0.86, dashTop + 8);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.beginPath();
  ctx.moveTo(width * 0.46, dashTop + 4);
  ctx.lineTo(width * 0.472, dashTop - 36);
  ctx.lineTo(width * 0.49, dashTop - 36);
  ctx.lineTo(width * 0.485, dashTop + 4);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(width * 0.515, dashTop + 4);
  ctx.lineTo(width * 0.51, dashTop - 36);
  ctx.lineTo(width * 0.528, dashTop - 36);
  ctx.lineTo(width * 0.54, dashTop + 4);
  ctx.closePath();
  ctx.fill();

  // Hood vents
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(width * 0.34, dashTop - 20, width * 0.06, 6);
  ctx.fillRect(width * 0.6, dashTop - 20, width * 0.06, 6);

  // 4. Layered Carbon Dashboard + Metallic Trim
  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.moveTo(0, height);
  ctx.lineTo(0, dashTop + 16);
  ctx.quadraticCurveTo(width * 0.5, dashTop - 12, width, dashTop + 16);
  ctx.lineTo(width, height);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, dashTop + 16);
  ctx.quadraticCurveTo(width * 0.5, dashTop - 12, width, dashTop + 16);
  ctx.stroke();

  // 5. Hooded Binnacle + 6 Shift-Light LEDs + Dial Gauge
  const wheelX = width * 0.5;
  const wheelY = height * 0.92;
  const wheelR = Math.min(68, Math.max(44, height * 0.16));
  const ratio = Math.min(1, Math.abs(speed) / MAX_ROAD_SPEED);

  // Shift LEDs bar above steering column
  const ledColors = ['#22C55E', '#22C55E', '#FACC15', '#FACC15', '#EF4444', '#EF4444'];
  const ledThresholds = [0.2, 0.38, 0.55, 0.72, 0.84, 0.92];
  for (let i = 0; i < 6; i++) {
    const lx = wheelX - 35 + i * 14;
    const ly = dashTop + 4;
    ctx.fillStyle = ratio >= ledThresholds[i] ? ledColors[i] : '#1E293B';
    ctx.beginPath();
    ctx.arc(lx, ly, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Dial Gauge beside steering wheel
  const dialX = wheelX + wheelR + 54;
  const dialY = height * 0.90;
  if (dialX + 44 < width) {
    const dialR = 32;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.95)';
    ctx.beginPath();
    ctx.arc(dialX, dialY, dialR + 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.arc(dialX, dialY, dialR - 4, Math.PI * 0.85, Math.PI * 2.15);
    ctx.stroke();

    ctx.strokeStyle = isBraking ? '#EF4444' : '#38BDF8';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.arc(dialX, dialY, dialR - 4, Math.PI * 0.85, Math.PI * (0.85 + ratio * 1.3));
    ctx.stroke();

    const kmh = Math.round(Math.abs(speed) * 1.32);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 14px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(kmh), dialX, dialY - 2);
    ctx.fillStyle = isBraking ? '#EF4444' : '#38BDF8';
    ctx.font = '700 9px "JetBrains Mono", monospace';
    ctx.fillText(speed < -6 ? 'R' : isBraking ? 'BRK' : 'KMH', dialX, dialY + 12);
  }

  // 6. Rotating GT Steering Wheel + Paddle Shifters + 9-and-3 Gloved Hands
  ctx.save();
  ctx.translate(wheelX, wheelY);
  ctx.rotate(steerDir * 0.62);

  // Paddle shifters behind spokes
  ctx.fillStyle = '#475569';
  ctx.fillRect(-wheelR * 0.68, -14, 12, 26);
  ctx.fillRect(wheelR * 0.68 - 12, -14, 12, 26);

  // Rim
  ctx.strokeStyle = '#1E293B';
  ctx.lineWidth = Math.max(9, wheelR * 0.21);
  ctx.beginPath();
  ctx.arc(0, 0, wheelR, 0, Math.PI * 2);
  ctx.stroke();

  // Team-colored 12-o'clock centering stripe
  ctx.strokeStyle = pal.hex;
  ctx.lineWidth = Math.max(9, wheelR * 0.21);
  ctx.beginPath();
  ctx.arc(0, 0, wheelR, -Math.PI * 0.56, -Math.PI * 0.44);
  ctx.stroke();

  // Spokes
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = Math.max(7, wheelR * 0.16);
  ctx.beginPath();
  ctx.moveTo(-wheelR * 0.88, 0);
  ctx.lineTo(wheelR * 0.88, 0);
  ctx.moveTo(0, 0);
  ctx.lineTo(0, wheelR * 0.88);
  ctx.stroke();

  // 9-and-3 Gloved Racing Hands
  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.roundRect(-wheelR * 1.12, -13, 18, 26, 6);
  ctx.roundRect(wheelR * 1.12 - 18, -13, 18, 26, 6);
  ctx.fill();
  ctx.fillStyle = pal.hex;
  ctx.fillRect(-wheelR * 1.08, -7, 5, 14);
  ctx.fillRect(wheelR * 1.08 - 5, -7, 5, 14);

  // GT Center Hub
  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.arc(0, 0, wheelR * 0.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = pal.hex;
  ctx.beginPath();
  ctx.arc(0, 0, wheelR * 0.14, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();

  if (isHonking) {
    ctx.fillStyle = '#F59E0B';
    ctx.beginPath();
    ctx.roundRect(wheelX - 30, dashTop - 54, 60, 22, 6);
    ctx.fill();
    ctx.fillStyle = '#0F172A';
    ctx.font = '800 12px "Outfit", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('HONK!', wheelX, dashTop - 43);
  }
}

export interface SkyViewParams {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  map: GameMap;
  car: { x: number; y: number; angle: number };
  carColorId: string;
  remoteCars: RemoteCarView[];
  trafficCars?: TrafficCarRenderView[];
  triggeredHintIds?: Set<string>;
  collectedBoosterIds?: Set<string>;
  fakeFinishes?: FakeFinishSpot[];
  roadBlocks?: RoadBlockBarrier[];
}

/**
 * Renders the local overhead "SKY VIEW" radar showing only the immediate
 * neighborhood (~220px radius) rotated around the player's heading — never
 * exposing the full city map or finish line.
 */
export function renderSkyView(params: SkyViewParams) {
  const {
    ctx,
    width,
    height,
    map,
    car,
    carColorId,
    remoteCars,
    trafficCars = [],
    triggeredHintIds,
    collectedBoosterIds,
    fakeFinishes = [],
    roadBlocks = [],
  } = params;
  const pal = BIOME_SCENE_PALETTE[map.biome];
  const LOCAL_CULL = 340;
  const SCALE = 0.25;

  ctx.save();
  ctx.fillStyle = pal.ground;
  ctx.fillRect(0, 0, width, height);

  // Transform world -> local overhead radar (player heading = UP)
  ctx.translate(width * 0.5, height * 0.62);
  ctx.rotate(-Math.PI * 0.5 - car.angle);
  ctx.scale(SCALE, SCALE);
  ctx.translate(-car.x, -car.y);

  // 1. Local River slice
  if (map.river) {
    ctx.fillStyle = pal.water;
    if (map.river.orientation === 'vertical') {
      if (Math.abs(map.river.pos - car.x) < LOCAL_CULL) {
        ctx.fillRect(
          map.river.pos - map.river.width * 0.5,
          car.y - LOCAL_CULL,
          map.river.width,
          LOCAL_CULL * 2
        );
      }
    } else if (Math.abs(map.river.pos - car.y) < LOCAL_CULL) {
      ctx.fillRect(
        car.x - LOCAL_CULL,
        map.river.pos - map.river.width * 0.5,
        LOCAL_CULL * 2,
        map.river.width
      );
    }
  }

  // 2. Local Road edges (filtered by bounding proximity)
  const localRoads: RoadEdge[] = [];
  for (const r of map.roads) {
    const minX = Math.min(r.ax, r.bx, r.cx ?? r.ax) - LOCAL_CULL;
    const maxX = Math.max(r.ax, r.bx, r.cx ?? r.ax) + LOCAL_CULL;
    const minY = Math.min(r.ay, r.by, r.cy ?? r.ay) - LOCAL_CULL;
    const maxY = Math.max(r.ay, r.by, r.cy ?? r.ay) + LOCAL_CULL;
    if (car.x < minX || car.x > maxX || car.y < minY || car.y > maxY) continue;
    localRoads.push(r);
  }

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const r of localRoads) {
    if (r.isShortcut) continue;
    ctx.strokeStyle = pal.shoulder;
    ctx.lineWidth = r.width + 18;
    ctx.beginPath();
    ctx.moveTo(r.ax, r.ay);
    if (r.cx !== undefined && r.cy !== undefined) ctx.quadraticCurveTo(r.cx, r.cy, r.bx, r.by);
    else ctx.lineTo(r.bx, r.by);
    ctx.stroke();
  }

  for (const r of localRoads) {
    ctx.strokeStyle = r.isShortcut ? pal.shortcut : pal.road;
    ctx.lineWidth = r.width;
    ctx.beginPath();
    ctx.moveTo(r.ax, r.ay);
    if (r.cx !== undefined && r.cy !== undefined) ctx.quadraticCurveTo(r.cx, r.cy, r.bx, r.by);
    else ctx.lineTo(r.bx, r.by);
    ctx.stroke();

    if (!r.isShortcut) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 4;
      ctx.setLineDash([16, 16]);
      ctx.beginPath();
      ctx.moveTo(r.ax, r.ay);
      if (r.cx !== undefined && r.cy !== undefined) ctx.quadraticCurveTo(r.cx, r.cy, r.bx, r.by);
      else ctx.lineTo(r.bx, r.by);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Cul-de-sacs nearby
  for (const cds of map.culDeSacs) {
    if (Math.hypot(cds.x - car.x, cds.y - car.y) > LOCAL_CULL) continue;
    ctx.fillStyle = pal.road;
    ctx.beginPath();
    ctx.arc(cds.x, cds.y, cds.r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Local bridges
  if (map.river) {
    for (const br of map.river.bridges) {
      if (Math.hypot(br.x + br.w * 0.5 - car.x, br.y + br.h * 0.5 - car.y) > LOCAL_CULL) continue;
      ctx.fillStyle = pal.road;
      ctx.fillRect(br.x, br.y, br.w, br.h);
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 4;
      ctx.strokeRect(br.x, br.y, br.w, br.h);
    }
  }

  // 3. Nearby Buildings (clean top-down footprint)
  for (const b of map.buildings) {
    if (b.kind === 'parking') continue;
    if (Math.hypot(b.x + b.w * 0.5 - car.x, b.y + b.h * 0.5 - car.y) > LOCAL_CULL) continue;
    ctx.fillStyle = b.roofColor;
    ctx.fillRect(b.x, b.y, b.w, b.h);
  }

  // 4. Nearby Road Hint Beacons
  if (map.hints) {
    for (const h of map.hints) {
      if (Math.hypot(h.x - car.x, h.y - car.y) > LOCAL_CULL) continue;
      const hit = triggeredHintIds?.has(h.id) ?? false;
      ctx.fillStyle = hit ? '#F59E0B' : '#06B6D4';
      ctx.beginPath();
      ctx.arc(h.x, h.y, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 3;
      ctx.stroke();
    }
  }

  // 4b. Nearby Uncollected Speed Drink Boosters
  if (map.boosters) {
    for (const b of map.boosters) {
      if (collectedBoosterIds?.has(b.id)) continue;
      if (Math.hypot(b.x - car.x, b.y - car.y) > LOCAL_CULL) continue;
      ctx.fillStyle = '#84CC16';
      ctx.beginPath();
      ctx.arc(b.x, b.y, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 3;
      ctx.stroke();
    }
  }

  // 4c. Nearby Fake Finish pads & Road Block barriers
  for (const ff of fakeFinishes) {
    if (Math.hypot(ff.x - car.x, ff.y - car.y) > LOCAL_CULL) continue;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(ff.x - ff.r * 0.7, ff.y - ff.r * 0.7, ff.r * 1.4, ff.r * 1.4);
    ctx.fillStyle = '#E11D48';
    ctx.fillRect(ff.x - ff.r * 0.45, ff.y - ff.r * 0.45, ff.r * 0.9, ff.r * 0.9);
  }
  for (const rb of roadBlocks) {
    if (Math.hypot(rb.x - car.x, rb.y - car.y) > LOCAL_CULL) continue;
    const px = -Math.sin(rb.angle);
    const py = Math.cos(rb.angle);
    ctx.strokeStyle = '#EA580C';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(rb.x - px * rb.halfWidth, rb.y - py * rb.halfWidth);
    ctx.lineTo(rb.x + px * rb.halfWidth, rb.y + py * rb.halfWidth);
    ctx.stroke();
    ctx.strokeStyle = '#FACC15';
    ctx.lineWidth = 4;
    ctx.stroke();
  }

  // 5. Nearby Traffic & Remote Cars (same compact world footprint)
  const drawTopCar = (x: number, y: number, angle: number, colorHex: string, borderHex: string) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = colorHex;
    ctx.strokeStyle = borderHex;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(-16, -9, 32, 18, 6);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  };

  for (const tc of trafficCars) {
    if (Math.hypot(tc.x - car.x, tc.y - car.y) > LOCAL_CULL) continue;
    const tPal = CAR_COLORS.find((c) => c.id === tc.colorId) ?? CAR_COLORS[2];
    drawTopCar(tc.x, tc.y, tc.angle, tPal.hex, '#FFFFFF');
  }

  for (const rc of remoteCars) {
    if (Math.hypot(rc.x - car.x, rc.y - car.y) > LOCAL_CULL) continue;
    const rPal = CAR_COLORS.find((c) => c.id === rc.colorId) ?? CAR_COLORS[1];
    drawTopCar(rc.x, rc.y, rc.angle, rPal.hex, '#FFFFFF');
  }

  // Player Car
  const mePal = CAR_COLORS.find((c) => c.id === carColorId) ?? CAR_COLORS[0];
  drawTopCar(car.x, car.y, car.angle, mePal.hex, '#FFFFFF');

  ctx.restore();
}

