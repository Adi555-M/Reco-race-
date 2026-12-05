import type { CarInputState, GameMap, RoadEdge, TrafficCar } from './types.ts';

export const CAR_RADIUS = 11;
export const MAX_ROAD_SPEED = 138;
export const MAX_SHORTCUT_SPEED = 118;
export const MAX_REVERSE_SPEED = -80;

interface ClosestResult {
  dist: number;
  cx: number;
  cy: number;
  allowedRadius: number;
  isShortcut: boolean;
}

function closestPointOnSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): { x: number; y: number; dist: number } {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    return { x: ax, y: ay, dist: Math.hypot(px - ax, py - ay) };
  }
  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  if (t < 0) t = 0;
  if (t > 1) t = 1;
  const x = ax + t * dx;
  const y = ay + t * dy;
  return { x, y, dist: Math.hypot(px - x, py - y) };
}

function closestOnRoadEdge(px: number, py: number, road: RoadEdge): ClosestResult {
  const allowedRadius = Math.max(10, road.width * 0.5 - 4);
  if (road.cx !== undefined && road.cy !== undefined) {
    let bestDist = Infinity;
    let bestX = px;
    let bestY = py;
    let prevX = road.ax;
    let prevY = road.ay;
    for (let i = 1; i <= 6; i++) {
      const t = i / 6;
      const u = 1 - t;
      const nx = u * u * road.ax + 2 * u * t * road.cx + t * t * road.bx;
      const ny = u * u * road.ay + 2 * u * t * road.cy + t * t * road.by;
      const res = closestPointOnSegment(px, py, prevX, prevY, nx, ny);
      if (res.dist < bestDist) {
        bestDist = res.dist;
        bestX = res.x;
        bestY = res.y;
      }
      prevX = nx;
      prevY = ny;
    }
    return { dist: bestDist, cx: bestX, cy: bestY, allowedRadius, isShortcut: road.isShortcut };
  }
  const res = closestPointOnSegment(px, py, road.ax, road.ay, road.bx, road.by);
  return { dist: res.dist, cx: res.x, cy: res.y, allowedRadius, isShortcut: road.isShortcut };
}

function findClosestRoadSurface(x: number, y: number, map: GameMap): ClosestResult {
  let best: ClosestResult = {
    dist: Infinity,
    cx: x,
    cy: y,
    allowedRadius: 34,
    isShortcut: false,
  };
  let bestPenetration = Infinity;

  const consider = (cand: ClosestResult) => {
    const pen = cand.dist - cand.allowedRadius;
    if (pen < bestPenetration) {
      bestPenetration = pen;
      best = cand;
    }
  };

  for (const road of map.roads) {
    consider(closestOnRoadEdge(x, y, road));
  }

  for (const cds of map.culDeSacs) {
    consider({
      dist: Math.hypot(x - cds.x, y - cds.y),
      cx: cds.x,
      cy: cds.y,
      allowedRadius: cds.r - 4,
      isShortcut: false,
    });
  }

  consider({
    dist: Math.hypot(x - map.destination.x, y - map.destination.y),
    cx: map.destination.x,
    cy: map.destination.y,
    allowedRadius: map.destination.r + 12,
    isShortcut: false,
  });

  if (map.river) {
    for (const br of map.river.bridges) {
      const rx = Math.max(br.x + 10, Math.min(x, br.x + br.w - 10));
      const ry = Math.max(br.y + 10, Math.min(y, br.y + br.h - 10));
      consider({
        dist: Math.hypot(x - rx, y - ry),
        cx: rx,
        cy: ry,
        allowedRadius: 12,
        isShortcut: false,
      });
    }
  }

  if (map.startSlots.length > 0) {
    const s0 = map.startSlots[0];
    consider({
      dist: Math.hypot(x - s0.x, y - s0.y),
      cx: s0.x,
      cy: s0.y,
      allowedRadius: 62,
      isShortcut: false,
    });
  }

  return best;
}

function resolveCircleRect(
  cx: number,
  cy: number,
  r: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number
): { x: number; y: number; hit: boolean } {
  const closestX = Math.max(rx, Math.min(cx, rx + rw));
  const closestY = Math.max(ry, Math.min(cy, ry + rh));
  const dx = cx - closestX;
  const dy = cy - closestY;
  const distSq = dx * dx + dy * dy;

  if (distSq >= r * r) {
    return { x: cx, y: cy, hit: false };
  }

  const dist = Math.sqrt(distSq);
  if (dist > 0.0001) {
    const overlap = r - dist;
    return {
      x: cx + (dx / dist) * overlap,
      y: cy + (dy / dist) * overlap,
      hit: true,
    };
  }
  const leftPen = cx - rx;
  const rightPen = rx + rw - cx;
  const topPen = cy - ry;
  const bottomPen = ry + rh - cy;
  const minPen = Math.min(leftPen, rightPen, topPen, bottomPen);
  if (minPen === leftPen) return { x: rx - r, y: cy, hit: true };
  if (minPen === rightPen) return { x: rx + rw + r, y: cy, hit: true };
  if (minPen === topPen) return { x: cx, y: ry - r, hit: true };
  return { x: cx, y: ry + rh + r, hit: true };
}

export interface CarEventModifiers {
  speedBoost?: boolean;
  lowGrip?: boolean;
  reverseControls?: boolean;
  noBoundary?: boolean;
  spinOut?: boolean;
  airborne?: boolean;
  roadBlocks?: Array<{ x: number; y: number; angle: number; halfWidth: number }>;
}

export interface StepResult {
  x: number;
  y: number;
  angle: number;
  moveAngle: number;
  speed: number;
  collided: boolean;
  impactSpeed: number;
}

export function stepCarPhysics(
  state: { x: number; y: number; angle: number; moveAngle?: number; speed: number },
  input: CarInputState,
  dt: number,
  map: GameMap,
  otherCars: Array<{ x: number; y: number }>,
  boostActive = false,
  eventModifiers: CarEventModifiers = {}
): StepResult {
  let { x, y, angle, speed } = state;
  let moveAngle = state.moveAngle ?? angle;

  const surface = findClosestRoadSurface(x, y, map);
  const offRoadPenalty =
    eventModifiers.noBoundary && !eventModifiers.airborne && surface.dist > surface.allowedRadius + 10
      ? 0.86
      : 1;
  const boostMult =
    boostActive && eventModifiers.speedBoost
      ? 1.65
      : boostActive
      ? 1.50
      : eventModifiers.speedBoost
      ? 1.28
      : 1;
  const maxSpeed = (surface.isShortcut ? MAX_SHORTCUT_SPEED : MAX_ROAD_SPEED) * boostMult * offRoadPenalty;

  const gripFactor = eventModifiers.lowGrip ? 0.65 : 1;
  const accelRate = boostActive && eventModifiers.speedBoost ? 400 : boostActive ? 360 : eventModifiers.speedBoost ? 300 : 210;
  const brakeRate = 285 * gripFactor;
  const dragRate = 120 * (eventModifiers.lowGrip ? 0.55 : 1);

  if (eventModifiers.spinOut) {
    // Landing spin penalty: car skids and loses forward control for 2 seconds
    if (speed > 0) {
      speed = Math.max(0, speed - 180 * dt);
    } else if (speed < 0) {
      speed = Math.min(0, speed + 180 * dt);
    }
  } else if (input.accelerate) {
    if (speed < maxSpeed) {
      speed = Math.min(maxSpeed, speed + accelRate * dt);
    } else if (speed > maxSpeed) {
      speed = Math.max(maxSpeed, speed - 260 * dt);
    }
  } else if (input.brake) {
    if (speed > 16) {
      speed -= brakeRate * dt;
    } else {
      // Reverse smoothly when stopped or slow
      speed -= 160 * dt;
    }
  } else {
    if (speed > 0) {
      speed = Math.max(0, speed - dragRate * dt);
    } else if (speed < 0) {
      speed = Math.min(0, speed + dragRate * dt);
    }
  }

  if (speed > maxSpeed) {
    speed = Math.max(maxSpeed, speed - 260 * dt);
  }
  if (speed < MAX_REVERSE_SPEED) {
    speed = MAX_REVERSE_SPEED;
  }

  if (eventModifiers.spinOut) {
    angle += Math.PI * 3.1 * dt;
  } else {
    const rawSteer = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const steerDir = eventModifiers.reverseControls ? -rawSteer : rawSteer;
    if (steerDir !== 0) {
      const speedFactor = Math.min(1, Math.max(0.4, Math.abs(speed) / 88));
      const reverseFlip = speed < -8 ? -1 : 1;
      const turnRate = (eventModifiers.lowGrip ? 3.25 : 2.85) * (eventModifiers.airborne ? 0.45 : 1);
      angle += steerDir * turnRate * speedFactor * reverseFlip * dt;
    }
  }

  if (eventModifiers.lowGrip || eventModifiers.spinOut) {
    let diff = angle - moveAngle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    moveAngle += diff * Math.min(1, (eventModifiers.spinOut ? 2.2 : 3.8) * dt);
  } else {
    let diff = angle - moveAngle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    if (Math.abs(diff) > 0.01) {
      moveAngle += diff * Math.min(1, 14 * dt);
    } else {
      moveAngle = angle;
    }
  }

  x += Math.cos(moveAngle) * speed * dt;
  y += Math.sin(moveAngle) * speed * dt;

  let collided = false;
  let impactSpeed = 0;

  // Enforce solid road borders unless Fog / Low Grip ("no boundary") or airborne
  if (!eventModifiers.noBoundary && !eventModifiers.airborne) {
    const afterMove = findClosestRoadSurface(x, y, map);
    const margin = afterMove.dist - afterMove.allowedRadius;
    if (margin > 0) {
      const nx = (x - afterMove.cx) / (afterMove.dist || 1);
      const ny = (y - afterMove.cy) / (afterMove.dist || 1);
      x = afterMove.cx + nx * afterMove.allowedRadius;
      y = afterMove.cy + ny * afterMove.allowedRadius;

      // Slide smoothly along the road border without sticking
      const vx = Math.cos(angle) * speed;
      const vy = Math.sin(angle) * speed;
      const outwardDot = vx * nx + vy * ny;
      if (outwardDot > 25) {
        impactSpeed = outwardDot;
        collided = true;
      }
      speed *= 0.86;
    }
  }

  // World bounds
  if (x < CAR_RADIUS + 8) {
    x = CAR_RADIUS + 8;
    collided = true;
  } else if (x > map.width - CAR_RADIUS - 8) {
    x = map.width - CAR_RADIUS - 8;
    collided = true;
  }
  if (y < CAR_RADIUS + 8) {
    y = CAR_RADIUS + 8;
    collided = true;
  } else if (y > map.height - CAR_RADIUS - 8) {
    y = map.height - CAR_RADIUS - 8;
    collided = true;
  }

  // Buildings collision (skip while high airborne)
  if (!eventModifiers.airborne) {
    for (const b of map.buildings) {
      if (b.kind === 'parking') continue;
      const res = resolveCircleRect(x, y, CAR_RADIUS, b.x, b.y, b.w, b.h);
      if (res.hit) {
        x = res.x;
        y = res.y;
        collided = true;
      }
    }

    // Trees/Cacti/Rocks/Barriers collision
    for (const t of map.trees) {
      const dx = x - t.x;
      const dy = y - t.y;
      const minDist = CAR_RADIUS + t.r * (t.kind === 'barrier' ? 0.9 : 0.72);
      const distSq = dx * dx + dy * dy;
      if (distSq < minDist * minDist) {
        const dist = Math.sqrt(distSq) || 0.01;
        const overlap = minDist - dist;
        x += (dx / dist) * overlap;
        y += (dy / dist) * overlap;
        collided = true;
      }
    }

    // Temporary Road Block barriers
    if (eventModifiers.roadBlocks && eventModifiers.roadBlocks.length > 0) {
      for (const rb of eventModifiers.roadBlocks) {
        const px = -Math.sin(rb.angle);
        const py = Math.cos(rb.angle);
        const ax = rb.x - px * rb.halfWidth;
        const ay = rb.y - py * rb.halfWidth;
        const bx = rb.x + px * rb.halfWidth;
        const by = rb.y + py * rb.halfWidth;
        const seg = closestPointOnSegment(x, y, ax, ay, bx, by);
        const minDist = CAR_RADIUS + 10;
        if (seg.dist < minDist) {
          const dist = seg.dist || 0.01;
          const overlap = minDist - dist;
          x += ((x - seg.x) / dist) * overlap;
          y += ((y - seg.y) / dist) * overlap;
          collided = true;
        }
      }
    }

    // Light car-to-car collision
    for (const other of otherCars) {
      const dx = x - other.x;
      const dy = y - other.y;
      const minDist = CAR_RADIUS * 2;
      const distSq = dx * dx + dy * dy;
      if (distSq < minDist * minDist && distSq > 0.0001) {
        const dist = Math.sqrt(distSq);
        const overlap = (minDist - dist) * 0.55;
        x += (dx / dist) * overlap;
        y += (dy / dist) * overlap;
        if (Math.abs(speed) > 70) {
          impactSpeed = Math.max(impactSpeed, Math.abs(speed) * 0.4);
        }
        speed *= 0.85;
      }
    }
  }

  if (collided) {
    impactSpeed = Math.max(impactSpeed, Math.abs(speed) * 0.6);
    speed *= 0.72;
  }

  return { x, y, angle, moveAngle, speed, collided, impactSpeed };
}

export interface EvaluatedTrafficCar {
  id: string;
  x: number;
  y: number;
  angle: number;
  colorId: string;
}

export function evaluateTrafficCars(
  trafficCars: TrafficCar[],
  elapsedSec: number
): EvaluatedTrafficCar[] {
  const out: EvaluatedTrafficCar[] = [];
  for (const c of trafficCars) {
    const dx = c.bx - c.ax;
    const dy = c.by - c.ay;
    const rawLen = Math.hypot(dx, dy);
    if (rawLen < 20) continue;
    const ux = dx / rawLen;
    const uy = dy / rawLen;
    const nx = -uy;
    const ny = ux;
    const pad = Math.min(26, rawLen * 0.22);
    const sx = c.ax + ux * pad;
    const sy = c.ay + uy * pad;
    const ex = c.bx - ux * pad;
    const ey = c.by - uy * pad;
    const L = Math.max(30, rawLen - pad * 2);
    const r = c.laneOffset;
    const arcLen = Math.PI * r;
    const totalLen = 2 * L + 2 * arcLen;
    const rawDist = elapsedSec * c.speed + c.phase * totalLen;
    const d = ((rawDist % totalLen) + totalLen) % totalLen;

    let x = sx;
    let y = sy;
    let angle = Math.atan2(uy, ux);

    if (d < L) {
      x = sx + ux * d + nx * r;
      y = sy + uy * d + ny * r;
      angle = Math.atan2(uy, ux);
    } else if (d < L + arcLen) {
      const th = (d - L) / r;
      const cosT = Math.cos(th);
      const sinT = Math.sin(th);
      x = ex + nx * r * cosT + ux * r * sinT;
      y = ey + ny * r * cosT + uy * r * sinT;
      const tx = -nx * sinT + ux * cosT;
      const ty = -ny * sinT + uy * cosT;
      angle = Math.atan2(ty, tx);
    } else if (d < 2 * L + arcLen) {
      const p = d - (L + arcLen);
      x = ex - ux * p - nx * r;
      y = ey - uy * p - ny * r;
      angle = Math.atan2(-uy, -ux);
    } else {
      const th = (d - (2 * L + arcLen)) / r;
      const cosT = Math.cos(th);
      const sinT = Math.sin(th);
      x = sx - nx * r * cosT - ux * r * sinT;
      y = sy - ny * r * cosT - uy * r * sinT;
      const tx = nx * sinT - ux * cosT;
      const ty = ny * sinT - uy * cosT;
      angle = Math.atan2(ty, tx);
    }

    out.push({ id: c.id, x, y, angle, colorId: c.colorId });
  }
  return out;
}
