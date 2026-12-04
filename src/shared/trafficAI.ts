import { CAR_COLORS } from './types.ts';
import type { GameMap, RoadEdge } from './types.ts';

interface GraphEdge {
  id: number;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  cx?: number;
  cy?: number;
  len: number;
  nodeA: string;
  nodeB: string;
}

export interface CityTrafficAgent {
  id: string;
  edgeId: number;
  forward: boolean;
  progress: number;
  prevNode: string;
  x: number;
  y: number;
  angle: number;
  laneShift: number;
  speed: number;
  baseSpeed: number;
  colorId: string;
  rerouteCooldown: number;
}

export interface CityTrafficSystem {
  edges: GraphEdge[];
  adj: Map<string, number[]>;
  agents: CityTrafficAgent[];
  rngState: number;
}

export interface TrafficCarRenderView {
  id: string;
  x: number;
  y: number;
  angle: number;
  colorId: string;
  isBraking: boolean;
}

function nextRand(sys: CityTrafficSystem): number {
  let a = (sys.rngState = (sys.rngState + 0x6d2b79f5) | 0);
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function nodeKey(x: number, y: number): string {
  return `${Math.round(x)},${Math.round(y)}`;
}

function estimateEdgeLen(r: RoadEdge): number {
  if (r.cx !== undefined && r.cy !== undefined) {
    return (
      Math.hypot(r.cx - r.ax, r.cy - r.ay) + Math.hypot(r.bx - r.cx, r.by - r.cy)
    ) * 0.88;
  }
  return Math.hypot(r.bx - r.ax, r.by - r.ay);
}

function sampleEdgePose(
  edge: GraphEdge,
  tRaw: number,
  forward: boolean,
  laneShift: number
): { x: number; y: number; angle: number } {
  const t = Math.max(0, Math.min(1, forward ? tRaw : 1 - tRaw));
  let px: number;
  let py: number;
  let tx: number;
  let ty: number;

  if (edge.cx !== undefined && edge.cy !== undefined) {
    const u = 1 - t;
    px = u * u * edge.ax + 2 * u * t * edge.cx + t * t * edge.bx;
    py = u * u * edge.ay + 2 * u * t * edge.cy + t * t * edge.by;
    tx = 2 * u * (edge.cx - edge.ax) + 2 * t * (edge.bx - edge.cx);
    ty = 2 * u * (edge.cy - edge.ay) + 2 * t * (edge.by - edge.cy);
  } else {
    px = edge.ax + (edge.bx - edge.ax) * t;
    py = edge.ay + (edge.by - edge.ay) * t;
    tx = edge.bx - edge.ax;
    ty = edge.by - edge.ay;
  }

  if (!forward) {
    tx = -tx;
    ty = -ty;
  }
  const len = Math.hypot(tx, ty) || 1;
  const ux = tx / len;
  const uy = ty / len;
  // Right-hand driving lane perpendicular
  const nx = -uy;
  const ny = ux;
  return {
    x: px + nx * laneShift,
    y: py + ny * laneShift,
    angle: Math.atan2(uy, ux),
  };
}

function pickNextEdge(
  sys: CityTrafficSystem,
  atNode: string,
  fromEdgeId: number,
  avoidPos?: { x: number; y: number }
): { edgeId: number; forward: boolean } {
  const edgeIds = sys.adj.get(atNode) ?? [];
  if (edgeIds.length === 0) {
    return { edgeId: fromEdgeId, forward: true };
  }

  const nonBacktrack = edgeIds.filter((id) => id !== fromEdgeId);
  const candidates = nonBacktrack.length > 0 ? nonBacktrack : edgeIds;

  // Score candidates to wander smoothly across the city and steer away from nearby player
  let bestChoice = candidates[Math.floor(nextRand(sys) * candidates.length)];
  if (candidates.length > 1) {
    const scored = candidates.map((eid) => {
      const e = sys.edges[eid];
      const forward = e.nodeA === atNode;
      const farX = forward ? e.bx : e.ax;
      const farY = forward ? e.by : e.ay;
      let score = nextRand(sys) * 1.2;
      if (avoidPos) {
        const dFar = Math.hypot(farX - avoidPos.x, farY - avoidPos.y);
        score += Math.min(2.5, dFar / 220);
      }
      return { eid, score };
    });
    scored.sort((a, b) => b.score - a.score);
    bestChoice = scored[0].eid;
  }

  const chosen = sys.edges[bestChoice];
  return {
    edgeId: bestChoice,
    forward: chosen.nodeA === atNode,
  };
}

export function createCityTrafficSystem(map: GameMap, desiredCount = 9): CityTrafficSystem {
  const edges: GraphEdge[] = [];
  const adj = new Map<string, number[]>();

  for (const r of map.roads) {
    if (r.isShortcut) continue;
    const len = estimateEdgeLen(r);
    if (len < 30) continue;
    const nodeA = nodeKey(r.ax, r.ay);
    const nodeB = nodeKey(r.bx, r.by);
    const id = edges.length;
    edges.push({
      id,
      ax: r.ax,
      ay: r.ay,
      bx: r.bx,
      by: r.by,
      cx: r.cx,
      cy: r.cy,
      len,
      nodeA,
      nodeB,
    });
    if (!adj.has(nodeA)) adj.set(nodeA, []);
    if (!adj.has(nodeB)) adj.set(nodeB, []);
    adj.get(nodeA)!.push(id);
    adj.get(nodeB)!.push(id);
  }

  const sys: CityTrafficSystem = {
    edges,
    adj,
    agents: [],
    rngState: (map.seed ^ 0x9e3779b9) >>> 0,
  };

  if (edges.length === 0) return sys;

  const startRef = map.startSlots[0] ?? { x: 0, y: 0 };
  const spawnCandidates = edges.filter((e) => {
    const mx = (e.ax + e.bx) * 0.5;
    const my = (e.ay + e.by) * 0.5;
    if (Math.hypot(mx - startRef.x, my - startRef.y) < 260) return false;
    if (Math.hypot(mx - map.destination.x, my - map.destination.y) < 160) return false;
    return e.len >= 90;
  });

  const pool = spawnCandidates.length > 0 ? [...spawnCandidates] : [...edges];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand(sys) * (i + 1));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }

  for (let i = 0; i < pool.length && sys.agents.length < desiredCount; i++) {
    const e = pool[i];
    const forward = nextRand(sys) < 0.5;
    const progress = 0.2 + nextRand(sys) * 0.6;
    const pose = sampleEdgePose(e, progress, forward, 16);
    if (sys.agents.some((a) => Math.hypot(a.x - pose.x, a.y - pose.y) < 360)) {
      continue;
    }
    const col = CAR_COLORS[Math.floor(nextRand(sys) * CAR_COLORS.length)].id;
    const baseSpeed = 52 + Math.floor(nextRand(sys) * 22);
    sys.agents.push({
      id: `city-tc-${sys.agents.length}`,
      edgeId: e.id,
      forward,
      progress,
      prevNode: forward ? e.nodeA : e.nodeB,
      x: pose.x,
      y: pose.y,
      angle: pose.angle,
      laneShift: 16,
      speed: baseSpeed,
      baseSpeed,
      colorId: col,
      rerouteCooldown: 0,
    });
  }

  return sys;
}

function lerpAngle(cur: number, target: number, alpha: number): number {
  let diff = target - cur;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return cur + diff * alpha;
}

export function stepCityTrafficSystem(
  sys: CityTrafficSystem,
  dt: number,
  player: { x: number; y: number; angle: number },
  remoteCars: Array<{ x: number; y: number }>
): TrafficCarRenderView[] {
  const clampedDt = Math.min(0.05, Math.max(0.001, dt));
  const views: TrafficCarRenderView[] = [];

  for (let i = 0; i < sys.agents.length; i++) {
    const tc = sys.agents[i];
    const edge = sys.edges[tc.edgeId];
    if (!edge) continue;

    if (tc.rerouteCooldown > 0) {
      tc.rerouteCooldown = Math.max(0, tc.rerouteCooldown - clampedDt);
    }

    const fx = Math.cos(tc.angle);
    const fy = Math.sin(tc.angle);
    const rx = -fy;
    const ry = fx;

    let desiredSpeed = tc.baseSpeed;
    let targetLaneShift = 16;
    let isBraking = false;
    let avoidTarget: { x: number; y: number } | undefined;

    // 1. Check player car: yield early, pull aside, and change route if oncoming/blocking!
    {
      const dx = player.x - tc.x;
      const dy = player.y - tc.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 220) {
        const fwd = dx * fx + dy * fy;
        const lat = dx * rx + dy * ry;
        const oncomingDot = Math.cos(player.angle) * fx + Math.sin(player.angle) * fy;
        if (fwd > -18 && Math.abs(lat) < 52) {
          avoidTarget = { x: player.x, y: player.y };
          // Pull right toward curb so we never strike player
          targetLaneShift = 25;

          if (dist < 85 && fwd > 0) {
            desiredSpeed = 0;
            isBraking = true;
          } else if (fwd > 0) {
            desiredSpeed = Math.min(desiredSpeed, tc.baseSpeed * 0.25);
            isBraking = true;
          }

          // Change route immediately if player is oncoming or blocking head-on!
          if (tc.rerouteCooldown <= 0 && fwd > 12 && dist < 190) {
            const currentEndNode = tc.forward ? edge.nodeB : edge.nodeA;
            const endOutEdges = sys.adj.get(currentEndNode) ?? [];
            if (tc.progress > 0.55 && endOutEdges.length > 1) {
              const next = pickNextEdge(sys, currentEndNode, tc.edgeId, player);
              tc.edgeId = next.edgeId;
              tc.forward = next.forward;
              tc.progress = 0.08;
              tc.prevNode = currentEndNode;
              tc.rerouteCooldown = 2.6;
            } else if (oncomingDot < -0.15 || dist < 130) {
              tc.forward = !tc.forward;
              tc.progress = Math.max(0.05, Math.min(0.95, 1 - tc.progress));
              tc.rerouteCooldown = 3.0;
            }
          }
        }
      }
    }

    // 2. Yield politely to remote multiplayer cars and other traffic cars ahead
    for (const rc of remoteCars) {
      const dx = rc.x - tc.x;
      const dy = rc.y - tc.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 120) {
        const fwd = dx * fx + dy * fy;
        const lat = dx * rx + dy * ry;
        if (fwd > 0 && Math.abs(lat) < 34) {
          targetLaneShift = 22;
          desiredSpeed = dist < 60 ? 0 : Math.min(desiredSpeed, tc.baseSpeed * 0.35);
          isBraking = true;
        }
      }
    }

    for (let j = 0; j < sys.agents.length; j++) {
      if (i === j) continue;
      const other = sys.agents[j];
      const dx = other.x - tc.x;
      const dy = other.y - tc.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 82) {
        const fwd = dx * fx + dy * fy;
        const lat = dx * rx + dy * ry;
        if (fwd > 0 && Math.abs(lat) < 22) {
          desiredSpeed = dist < 44 ? 0 : Math.min(desiredSpeed, other.speed * 0.85);
          if (dist < 52) isBraking = true;
        }
      }
    }

    // Smooth speed & lateral lane shift
    const accel = desiredSpeed < tc.speed ? 220 : 95;
    if (tc.speed < desiredSpeed) {
      tc.speed = Math.min(desiredSpeed, tc.speed + accel * clampedDt);
    } else {
      tc.speed = Math.max(desiredSpeed, tc.speed - accel * clampedDt);
    }
    tc.laneShift += (targetLaneShift - tc.laneShift) * Math.min(1, clampedDt * 6);

    const activeEdge = sys.edges[tc.edgeId];
    tc.progress += (tc.speed * clampedDt) / Math.max(30, activeEdge.len);

    // Advance across intersections through the entire city!
    let safety = 0;
    while (tc.progress >= 1 && safety < 4) {
      safety++;
      const curEdge = sys.edges[tc.edgeId];
      const arrivedNode = tc.forward ? curEdge.nodeB : curEdge.nodeA;
      const leftover = (tc.progress - 1) * curEdge.len;
      const next = pickNextEdge(sys, arrivedNode, tc.edgeId, avoidTarget);
      const nextEdge = sys.edges[next.edgeId];
      tc.edgeId = next.edgeId;
      tc.forward = next.forward;
      tc.prevNode = arrivedNode;
      tc.progress = Math.min(0.5, leftover / Math.max(30, nextEdge.len));
    }

    const finalEdge = sys.edges[tc.edgeId];
    const targetPose = sampleEdgePose(finalEdge, tc.progress, tc.forward, tc.laneShift);
    const posAlpha = 1 - Math.exp(-10 * clampedDt);
    const angAlpha = 1 - Math.exp(-8 * clampedDt);
    tc.x += (targetPose.x - tc.x) * posAlpha;
    tc.y += (targetPose.y - tc.y) * posAlpha;
    tc.angle = lerpAngle(tc.angle, targetPose.angle, angAlpha);

    views.push({
      id: tc.id,
      x: tc.x,
      y: tc.y,
      angle: tc.angle,
      colorId: tc.colorId,
      isBraking,
    });
  }

  return views;
}
