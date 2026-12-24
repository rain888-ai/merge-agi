// ============================================================================
// 《合成大 AGI · MERGE AGI》 — Deterministic Fixed-Timestep 2D Rigid-Body Engine
// 120Hz substeps · Zero per-tick GC · True rolling spin · Landing raycast · Velocity clamps
// ============================================================================

import { TIERS, MAX_TIER, SPAWNABLE_MAX_TIER, SUPERNOVA_POINTS } from './tiers.js?v=3';

export const TANK_WIDTH = 400;
export const TANK_HEIGHT = 552;
export const DANGER_Y = 86;
export const SPAWN_Y = 40;
export const DANGER_LIMIT_SEC = 2.8;

const FIXED_DT = 1 / 120;
const GRAVITY = 1360;
const SOLVER_ITERS = 5;
const COMBO_WINDOW_SEC = 1.05;
const DROP_COOLDOWN_SEC = 0.36;
const MAX_SPEED_X = 580;
const MAX_SPEED_UP = -620;
const MAX_SPEED_DOWN = 1150;
const MAX_OMEGA = 11;

export class MergePhysicsWorld {
  constructor(callbacks = {}) {
    this.cb = callbacks;
    this.orbs = [];
    this.nextOrbId = 1;

    this.score = 0;
    this.maxTierReached = 0;
    this.agiCount = 0;
    this.supernovaCount = 0;
    this.dropCount = 0;
    this.mergeCount = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.comboTimer = 0;
    this.elapsedSec = 0;

    this.currentTier = 0;
    this.nextTier = 0;
    this.aimX = TANK_WIDTH / 2;
    this.dropCooldown = 0;
    this.lastSpawnTier = -1;
    this.sameSpawnStreak = 0;

    this.dangerSec = 0;
    this.dangerOrbIds = new Set();
    this.gameOver = false;
    this.accumulator = 0;

    // Reusable scratch buffers to eliminate per-substep garbage collection
    this._mergePairs = [];
    this._removeIds = new Set();

    // Anti-tamper checkpoints & tier histogram for server verification
    this.tierMerges = new Array(TIERS.length).fill(0);
    this.checkpoints = [];
    this.nextCheckpointDrop = 6;

    this.reset();
  }

  reset() {
    this.orbs = [];
    this.nextOrbId = 1;
    this.score = 0;
    this.maxTierReached = 0;
    this.agiCount = 0;
    this.supernovaCount = 0;
    this.dropCount = 0;
    this.mergeCount = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.comboTimer = 0;
    this.elapsedSec = 0;
    this.dropCooldown = 0;
    this.dangerSec = 0;
    this.dangerOrbIds.clear();
    this.gameOver = false;
    this.accumulator = 0;
    this.lastSpawnTier = -1;
    this.sameSpawnStreak = 0;
    this.aimX = TANK_WIDTH / 2;
    this.tierMerges = new Array(TIERS.length).fill(0);
    this.checkpoints = [];
    this.nextCheckpointDrop = 6;

    // Gentle opening: first two orbs are Lv.1~Lv.3 so player gets instant merges
    this.currentTier = this.rollSpawnTier(true);
    this.nextTier = this.rollSpawnTier(true);
  }

  rollSpawnTier(opening = false) {
    const maxPool = opening ? 2 : SPAWNABLE_MAX_TIER;
    let totalW = 0;
    for (let i = 0; i <= maxPool; i++) totalW += TIERS[i].spawnWeight;

    let chosen = 0;
    for (let tries = 0; tries < 4; tries++) {
      let r = Math.random() * totalW;
      chosen = 0;
      for (let i = 0; i <= maxPool; i++) {
        r -= TIERS[i].spawnWeight;
        if (r <= 0) {
          chosen = i;
          break;
        }
      }
      // Prevent annoying 3x streak of Lv.5 DeepSeek or 4x identical drops
      if (chosen === this.lastSpawnTier && (this.sameSpawnStreak >= 2 || chosen >= 4)) {
        continue;
      }
      break;
    }

    if (chosen === this.lastSpawnTier) {
      this.sameSpawnStreak++;
    } else {
      this.lastSpawnTier = chosen;
      this.sameSpawnStreak = 1;
    }
    return chosen;
  }

  getClampedAimX(rawX, tier = this.currentTier) {
    const r = TIERS[tier].radius;
    const margin = 4;
    return Math.max(r + margin, Math.min(TANK_WIDTH - r - margin, rawX));
  }

  setAimX(rawX) {
    if (this.gameOver) return;
    this.aimX = this.getClampedAimX(rawX, this.currentTier);
  }

  // Zero-allocation vertical circle-sweep raycast: returns exact landing center Y for aim guide
  computeDropLandingY(x = this.aimX, tier = this.currentTier) {
    const r = TIERS[tier].radius;
    let bestY = TANK_HEIGHT - r;
    const orbs = this.orbs;
    for (let i = 0; i < orbs.length; i++) {
      const o = orbs[i];
      if (o.y <= SPAWN_Y) continue;
      const dx = o.x - x;
      const sumR = r + o.r;
      if (Math.abs(dx) < sumR) {
        const dy = Math.sqrt(sumR * sumR - dx * dx);
        const hitY = o.y - dy;
        if (hitY < bestY && hitY >= SPAWN_Y + 4) {
          bestY = hitY;
        }
      }
    }
    return bestY;
  }

  canDrop() {
    return !this.gameOver && this.dropCooldown <= 0;
  }

  dropCurrent(rawX = null) {
    if (!this.canDrop()) return false;
    if (rawX !== null && Number.isFinite(rawX)) {
      this.setAimX(rawX);
    }

    const tier = this.currentTier;
    const x = this.getClampedAimX(this.aimX, tier);
    const orb = this.createOrb(tier, x, SPAWN_Y);
    // Tiny organic lateral jitter prevents unnatural stiff vertical stacks
    orb.vx = (Math.random() - 0.5) * 1.4;
    orb.vy = 28;
    this.orbs.push(orb);

    this.dropCount++;
    if (tier > this.maxTierReached) this.maxTierReached = tier;
    this.dropCooldown = DROP_COOLDOWN_SEC;

    this.currentTier = this.nextTier;
    this.nextTier = this.rollSpawnTier(this.dropCount < 3);
    this.aimX = this.getClampedAimX(this.aimX, this.currentTier);

    if (this.dropCount >= this.nextCheckpointDrop) {
      this.checkpoints.push({
        d: this.dropCount,
        s: this.score,
        m: this.mergeCount,
        t: Math.round(this.elapsedSec),
      });
      this.nextCheckpointDrop += 6;
    }

    this.cb.onDrop?.(orb);
    return true;
  }

  createOrb(tier, x, y) {
    const def = TIERS[tier];
    const r = def.radius;
    const mass = r * r * 0.01;
    return {
      id: this.nextOrbId++,
      tier,
      x,
      y,
      vx: 0,
      vy: 0,
      r,
      mass,
      invMass: 1 / mass,
      // Moment of inertia of solid disk: I = 0.5 * m * r^2
      invInertia: 1 / (0.5 * mass * r * r),
      angle: (Math.random() - 0.5) * 0.25,
      omega: 0,
      age: 0,
      justMerged: false,
      scaleAnim: 1, // 0 -> 1 spring pop on merge
      squash: 0, // impact compression visual feedback
      squashAngle: 0,
      merging: false,
      hitSoundCooldown: 0,
    };
  }

  step(frameDt) {
    if (this.gameOver) return;
    const clampedDt = Math.min(frameDt, 0.05);
    this.elapsedSec += clampedDt;
    if (this.dropCooldown > 0) {
      this.dropCooldown = Math.max(0, this.dropCooldown - clampedDt);
    }
    if (this.comboTimer > 0) {
      this.comboTimer -= clampedDt;
      if (this.comboTimer <= 0) {
        this.comboTimer = 0;
        this.combo = 0;
      }
    }

    this.accumulator += clampedDt;
    let steps = 0;
    while (this.accumulator >= FIXED_DT && steps < 8) {
      this.fixedStep(FIXED_DT);
      this.accumulator -= FIXED_DT;
      steps++;
      if (this.gameOver) break;
    }
  }

  fixedStep(dt) {
    const orbs = this.orbs;
    const n = orbs.length;

    // 1. Integrate gravity, velocity, angle & visual spring timers
    for (let i = 0; i < n; i++) {
      const o = orbs[i];
      o.age += dt;
      if (o.hitSoundCooldown > 0) o.hitSoundCooldown -= dt;
      if (o.scaleAnim < 1) {
        o.scaleAnim = Math.min(1, o.scaleAnim + dt * 5.8);
      }
      if (o.squash > 0) {
        o.squash = Math.max(0, o.squash - dt * 5.0);
      }

      o.vy += GRAVITY * dt;
      // Gentle air drag & spin drag for calm settled stacks
      o.vx *= 0.9986;
      o.vy *= 0.9992;
      o.omega *= 0.989;

      // Safety velocity clamps prevent pinched-corner seed-popping glitches
      if (o.vx > MAX_SPEED_X) o.vx = MAX_SPEED_X;
      else if (o.vx < -MAX_SPEED_X) o.vx = -MAX_SPEED_X;
      if (o.vy < MAX_SPEED_UP) o.vy = MAX_SPEED_UP;
      else if (o.vy > MAX_SPEED_DOWN) o.vy = MAX_SPEED_DOWN;
      if (o.omega > MAX_OMEGA) o.omega = MAX_OMEGA;
      else if (o.omega < -MAX_OMEGA) o.omega = -MAX_OMEGA;

      o.x += o.vx * dt;
      o.y += o.vy * dt;
      o.angle += o.omega * dt;

      // Soft upper ceiling guard so no pinched orb can ever escape off-screen
      if (o.y < -36) {
        o.y = -36;
        if (o.vy < 0) o.vy = 0;
      }
    }

    // 2. Iterative rigid-body collision + merge discovery (zero per-tick array alloc)
    const mergePairs = this._mergePairs;
    mergePairs.length = 0;

    for (let iter = 0; iter < SOLVER_ITERS; iter++) {
      const isFirst = iter === 0;

      // Wall & floor contacts
      for (let i = 0; i < n; i++) {
        this.resolveWalls(orbs[i], isFirst);
      }

      // Circle-circle contacts
      for (let i = 0; i < n; i++) {
        const a = orbs[i];
        if (a.merging) continue;
        for (let j = i + 1; j < n; j++) {
          const b = orbs[j];
          if (b.merging) continue;

          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const minDist = a.r + b.r;
          // Fast AABB reject
          if (Math.abs(dx) > minDist + 2 || Math.abs(dy) > minDist + 2) continue;

          const distSq = dx * dx + dy * dy;
          const mergeTouchDist = minDist + 1.1;

          if (isFirst && a.tier === b.tier && distSq <= mergeTouchDist * mergeTouchDist) {
            a.merging = true;
            b.merging = true;
            mergePairs.push(a, b);
            continue;
          }

          if (distSq < minDist * minDist) {
            this.resolvePair(a, b, dx, dy, distSq, minDist, isFirst);
          }
        }
      }
    }

    // Final hard wall/floor clamp so no pinched orb ever clips outside the glass tank
    for (let i = 0; i < n; i++) {
      this.resolveWalls(orbs[i], false);
    }

    // 3. Process merges discovered this substep
    if (mergePairs.length > 0) {
      this.processMerges(mergePairs);
    }

    // 4. Micro-jitter sleep clamp on quiet settled balls
    for (let i = 0; i < this.orbs.length; i++) {
      const o = this.orbs[i];
      if (Math.abs(o.vx) < 1.3 && Math.abs(o.vy) < 1.3 && o.y + o.r >= TANK_HEIGHT - 1.5) {
        o.vx *= 0.84;
        o.omega *= 0.84;
      }
    }

    // 5. Evaluate Danger Redline (only orbs older than 0.8s count so fresh drops never trigger false loss)
    this.dangerOrbIds.clear();
    let breaching = false;
    for (let i = 0; i < this.orbs.length; i++) {
      const o = this.orbs[i];
      if (o.age > 0.8 && o.y - o.r < DANGER_Y) {
        breaching = true;
        this.dangerOrbIds.add(o.id);
      }
    }

    if (breaching) {
      this.dangerSec += dt;
      if (this.dangerSec >= DANGER_LIMIT_SEC) {
        this.gameOver = true;
        this.cb.onGameOver?.(this.getRunSummary());
      }
    } else if (this.dangerSec > 0) {
      this.dangerSec = Math.max(0, this.dangerSec - dt * 2.6);
    }
  }

  resolveWalls(o, emitFx) {
    const floorRestitution = Math.max(0.14, 0.23 - o.tier * 0.008);
    const wallRestitution = 0.2;
    const mu = 0.34;

    // Left wall
    if (o.x - o.r < 0) {
      o.x = o.r;
      if (o.vx < 0) {
        const impact = -o.vx;
        o.vx = -o.vx * wallRestitution;
        const vt = o.vy + o.omega * o.r;
        const jt = Math.max(-impact * mu, Math.min(impact * mu, -vt * 0.22));
        o.vy += jt;
        o.omega += (jt * o.r) * o.invInertia * o.mass;
        if (emitFx && impact > 140) this.applyImpactSquash(o, impact, 0);
      }
    }

    // Right wall
    if (o.x + o.r > TANK_WIDTH) {
      o.x = TANK_WIDTH - o.r;
      if (o.vx > 0) {
        const impact = o.vx;
        o.vx = -o.vx * wallRestitution;
        const vt = o.vy - o.omega * o.r;
        const jt = Math.max(-impact * mu, Math.min(impact * mu, -vt * 0.22));
        o.vy += jt;
        o.omega -= (jt * o.r) * o.invInertia * o.mass;
        if (emitFx && impact > 140) this.applyImpactSquash(o, impact, 0);
      }
    }

    // Floor
    if (o.y + o.r > TANK_HEIGHT) {
      o.y = TANK_HEIGHT - o.r;
      if (o.vy > 0) {
        const impact = o.vy;
        o.vy = impact < 32 ? 0 : -impact * floorRestitution;
        const vContact = o.vx - o.omega * o.r;
        const jMax = Math.max(impact, 18) * mu;
        const jRaw = (-vContact / (o.invMass + o.r * o.r * o.invInertia)) * 0.45;
        const jt = Math.max(-jMax * o.mass, Math.min(jMax * o.mass, jRaw));
        o.vx += jt * o.invMass;
        o.omega -= jt * o.r * o.invInertia;
        if (emitFx && impact > 165) {
          this.applyImpactSquash(o, impact, Math.PI / 2);
          if (o.hitSoundCooldown <= 0) {
            o.hitSoundCooldown = 0.16;
            this.cb.onBounce?.(o, Math.min(1, impact / 650));
          }
        }
      }
    }
  }

  resolvePair(a, b, dx, dy, distSq, minDist, emitFx) {
    let dist = Math.sqrt(distSq);
    let nx, ny;
    if (dist < 0.0001) {
      nx = 0;
      ny = -1;
      dist = 0.0001;
    } else {
      nx = dx / dist;
      ny = dy / dist;
    }

    // Positional separation (weighted by inverse mass)
    const overlap = minDist - dist;
    const invMassSum = a.invMass + b.invMass;
    const corr = (overlap * 0.84) / invMassSum;
    a.x -= nx * corr * a.invMass;
    a.y -= ny * corr * a.invMass;
    b.x += nx * corr * b.invMass;
    b.y += ny * corr * b.invMass;

    // Relative velocity along contact normal
    const rvx = b.vx - a.vx;
    const rvy = b.vy - a.vy;
    const velAlongNormal = rvx * nx + rvy * ny;
    if (velAlongNormal > 0) return;

    const e = Math.max(0.14, 0.23 - Math.max(a.tier, b.tier) * 0.008);
    const j = (-(1 + e) * velAlongNormal) / invMassSum;
    const jx = j * nx;
    const jy = j * ny;

    a.vx -= jx * a.invMass;
    a.vy -= jy * a.invMass;
    b.vx += jx * b.invMass;
    b.vy += jy * b.invMass;

    // Tangential friction & rolling torque between two circles
    const tx = -ny;
    const ty = nx;
    const vSurf =
      (b.vx - a.vx) * tx +
      (b.vy - a.vy) * ty -
      (a.omega * a.r + b.omega * b.r);
    const effMassT =
      invMassSum + a.r * a.r * a.invInertia + b.r * b.r * b.invInertia;
    const mu = 0.24;
    let jt = -vSurf / effMassT;
    const maxJt = j * mu;
    jt = Math.max(-maxJt, Math.min(maxJt, jt));

    a.vx -= jt * tx * a.invMass;
    a.vy -= jt * ty * a.invMass;
    b.vx += jt * tx * b.invMass;
    b.vy += jt * ty * b.invMass;

    a.omega -= jt * a.r * a.invInertia;
    b.omega -= jt * b.r * b.invInertia;

    if (emitFx) {
      const impact = -velAlongNormal;
      if (impact > 170) {
        const ang = Math.atan2(ny, nx);
        this.applyImpactSquash(a, impact, ang);
        this.applyImpactSquash(b, impact, ang);
        if (a.hitSoundCooldown <= 0 && b.hitSoundCooldown <= 0) {
          a.hitSoundCooldown = 0.16;
          b.hitSoundCooldown = 0.16;
          this.cb.onBounce?.(b, Math.min(1, impact / 680));
        }
      }
    }
  }

  applyImpactSquash(orb, impactSpeed, angle) {
    const strength = Math.min(0.13, (impactSpeed - 120) / 3700);
    if (strength > orb.squash) {
      orb.squash = strength;
      orb.squashAngle = angle;
    }
  }

  processMerges(flatPairs) {
    const removeIds = this._removeIds;
    removeIds.clear();
    const spawned = [];

    for (let k = 0; k < flatPairs.length; k += 2) {
      const a = flatPairs[k];
      const b = flatPairs[k + 1];
      removeIds.add(a.id);
      removeIds.add(b.id);

      const mx = (a.x + b.x) * 0.5;
      const my = (a.y + b.y) * 0.5;

      this.mergeCount++;
      this.combo = this.comboTimer > 0 ? this.combo + 1 : 1;
      this.comboTimer = COMBO_WINDOW_SEC;
      if (this.combo > this.maxCombo) this.maxCombo = this.combo;

      // Double Lv.11 AGI Supernova!
      if (a.tier >= MAX_TIER) {
        this.supernovaCount++;
        const pts = SUPERNOVA_POINTS;
        this.score += pts;
        this.applyMergeShockwave(mx, my, 210, 200, removeIds);
        this.cb.onSupernova?.({
          x: mx,
          y: my,
          points: pts,
          combo: this.combo,
        });
        continue;
      }

      const nextTier = a.tier + 1;
      const def = TIERS[nextTier];
      const clampedX = Math.max(def.radius + 1, Math.min(TANK_WIDTH - def.radius - 1, mx));
      const clampedY = Math.min(TANK_HEIGHT - def.radius - 1, my);

      const child = this.createOrb(nextTier, clampedX, clampedY);
      child.vx = (a.vx + b.vx) * 0.3;
      child.vy = Math.min((a.vy + b.vy) * 0.3, -82);
      child.omega = (a.omega + b.omega) * 0.25;
      child.scaleAnim = 0; // juicy pop-in!
      child.justMerged = true;
      child.age = 0.25;
      spawned.push(child);

      const comboBonus =
        this.combo >= 2 ? Math.round(def.points * 0.25 * Math.min(this.combo - 1, 6)) : 0;
      const pts = def.points + comboBonus;
      this.score += pts;
      this.tierMerges[nextTier]++;
      if (nextTier > this.maxTierReached) this.maxTierReached = nextTier;

      const isAgi = nextTier === MAX_TIER;
      if (isAgi) this.agiCount++;

      // Subtle radial bump to neighboring orbs to spark organic chain merges
      this.applyMergeShockwave(clampedX, clampedY, def.radius * 2.1, 74 + nextTier * 9, removeIds);

      this.cb.onMerge?.({
        orb: child,
        tier: nextTier,
        x: clampedX,
        y: clampedY,
        points: pts,
        combo: this.combo,
        isAgi,
      });
    }

    // In-place compaction avoids array allocation churn
    let writeIdx = 0;
    for (let i = 0; i < this.orbs.length; i++) {
      if (!removeIds.has(this.orbs[i].id)) {
        this.orbs[writeIdx++] = this.orbs[i];
      }
    }
    this.orbs.length = writeIdx;
    for (let i = 0; i < spawned.length; i++) {
      this.orbs.push(spawned[i]);
    }
  }

  applyMergeShockwave(cx, cy, maxRange, force, skipIds) {
    for (let i = 0; i < this.orbs.length; i++) {
      const o = this.orbs[i];
      if (skipIds.has(o.id)) continue;
      const dx = o.x - cx;
      const dy = o.y - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > 1 && dist < maxRange + o.r) {
        const falloff = 1 - dist / (maxRange + o.r);
        const impulse = force * falloff * (18 / Math.max(18, o.r));
        o.vx += (dx / dist) * impulse;
        o.vy += (dy / dist) * impulse - 22 * falloff;
      }
    }
  }

  getRunSummary() {
    return {
      score: this.score,
      maxTier: this.maxTierReached,
      agiCount: this.agiCount,
      supernovaCount: this.supernovaCount,
      dropCount: this.dropCount,
      mergeCount: this.mergeCount,
      maxCombo: this.maxCombo,
      timeSec: Math.max(1, Math.round(this.elapsedSec)),
      tierMerges: [...this.tierMerges],
      checkpoints: [
        ...this.checkpoints,
        {
          d: this.dropCount,
          s: this.score,
          m: this.mergeCount,
          t: Math.max(1, Math.round(this.elapsedSec)),
        },
      ].slice(0, 64),
    };
  }
}
