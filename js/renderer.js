// ============================================================================
// 《合成大 AGI · MERGE AGI》 — Ultra-Smooth 60 FPS Jelly-Capsule Canvas 2D Renderer
// Offscreen-cached tank backdrop & glass overlay · Zero per-frame gradients · iOS 15+ safe
// ============================================================================

import { TIERS, MAX_TIER } from './tiers.js?v=3';
import {
  TANK_WIDTH,
  TANK_HEIGHT,
  DANGER_Y,
  SPAWN_Y,
  DANGER_LIMIT_SEC,
} from './physics.js?v=3';

const MAX_PARTICLES = 96;
const MAX_RINGS = 16;
const MAX_FLOATS = 20;

function easeOutBack(t) {
  const c1 = 2.15;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

// Safari/iOS 15 safe rounded rect path (never relies on ctx.roundRect)
function roundedRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export class MergeRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: true });
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.padX = 16;
    this.padTop = 10;
    this.padBot = 20;
    this.logicalW = TANK_WIDTH + this.padX * 2;
    this.logicalH = TANK_HEIGHT + this.padTop + this.padBot;

    this.spriteCache = new Array(TIERS.length).fill(null);
    this.logoImages = new Array(TIERS.length);

    // Pre-rendered static tank layers (eliminates per-frame gradients & GPU shadow blur)
    this.tankBackCache = null;
    this.tankGlassCache = null;

    // Fixed object pools — zero runtime allocation / GC stutter
    this.particles = Array.from({ length: MAX_PARTICLES }, () => ({ active: false }));
    this.rings = Array.from({ length: MAX_RINGS }, () => ({ active: false }));
    this.floats = Array.from({ length: MAX_FLOATS }, () => ({ active: false }));
    this.activeParticles = 0;
    this.activeRings = 0;
    this.activeFloats = 0;

    this.shakeTime = 0;
    this.shakeAmp = 0;
    this.clock = 0;

    this.resize();
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    // CSS scales the tank. Only a pixel density change needs new backing stores.
    if (this.tankBackCache && dpr === this.dpr) return;
    this.dpr = dpr;
    this.openingSprite = null;
    this.canvas.width = Math.round(this.logicalW * this.dpr);
    this.canvas.height = Math.round(this.logicalH * this.dpr);
    this.buildStaticTankCaches();
  }

  buildStaticTankCaches() {
    const scale = this.dpr;
    const cw = Math.round(this.logicalW * scale);
    const ch = Math.round(this.logicalH * scale);
    const r = 24;

    // 1. Pre-rendered Tank Backdrop + Soft Baked Drop Shadow (replaces expensive CSS filter: drop-shadow!)
    const back = document.createElement('canvas');
    back.width = cw;
    back.height = ch;
    const bctx = back.getContext('2d');
    bctx.setTransform(scale, 0, 0, scale, 0, 0);
    bctx.translate(this.padX, this.padTop);

    bctx.save();
    bctx.shadowColor = 'rgba(146, 86, 26, 0.16)';
    bctx.shadowBlur = 18;
    bctx.shadowOffsetY = 9;
    bctx.beginPath();
    bctx.moveTo(0, 62);
    bctx.lineTo(0, TANK_HEIGHT - r);
    bctx.quadraticCurveTo(0, TANK_HEIGHT, r, TANK_HEIGHT);
    bctx.lineTo(TANK_WIDTH - r, TANK_HEIGHT);
    bctx.quadraticCurveTo(TANK_WIDTH, TANK_HEIGHT, TANK_WIDTH, TANK_HEIGHT - r);
    bctx.lineTo(TANK_WIDTH, 62);
    bctx.closePath();

    const bg = bctx.createLinearGradient(0, 62, 0, TANK_HEIGHT);
    bg.addColorStop(0, 'rgba(255, 253, 247, 0.78)');
    bg.addColorStop(0.75, 'rgba(255, 249, 236, 0.90)');
    bg.addColorStop(1, 'rgba(254, 239, 211, 0.96)');
    bctx.fillStyle = bg;
    bctx.fill();
    bctx.restore();
    this.tankBackCache = back;

    // 2. Pre-rendered Front Acrylic Glass Sheen & 3-Layer U-Rim
    const glass = document.createElement('canvas');
    glass.width = cw;
    glass.height = ch;
    const gctx = glass.getContext('2d');
    gctx.setTransform(scale, 0, 0, scale, 0, 0);
    gctx.translate(this.padX, this.padTop);

    // Left glossy vertical acrylic reflection
    const sheenL = gctx.createLinearGradient(4, 0, 20, 0);
    sheenL.addColorStop(0, 'rgba(255, 255, 255, 0.55)');
    sheenL.addColorStop(1, 'rgba(255, 255, 255, 0)');
    gctx.fillStyle = sheenL;
    roundedRectPath(gctx, 4, 72, 16, TANK_HEIGHT - 102, 8);
    gctx.fill();

    // Right subtle highlight
    const sheenR = gctx.createLinearGradient(TANK_WIDTH - 14, 0, TANK_WIDTH - 3, 0);
    sheenR.addColorStop(0, 'rgba(255, 255, 255, 0)');
    sheenR.addColorStop(1, 'rgba(255, 255, 255, 0.42)');
    gctx.fillStyle = sheenR;
    roundedRectPath(gctx, TANK_WIDTH - 14, 72, 10, TANK_HEIGHT - 102, 5);
    gctx.fill();

    // Crisp acrylic U-frame rim
    gctx.beginPath();
    gctx.moveTo(0, 62);
    gctx.lineTo(0, TANK_HEIGHT - r);
    gctx.quadraticCurveTo(0, TANK_HEIGHT, r, TANK_HEIGHT);
    gctx.lineTo(TANK_WIDTH - r, TANK_HEIGHT);
    gctx.quadraticCurveTo(TANK_WIDTH, TANK_HEIGHT, TANK_WIDTH, TANK_HEIGHT - r);
    gctx.lineTo(TANK_WIDTH, 62);
    gctx.lineCap = 'round';
    gctx.lineJoin = 'round';

    gctx.lineWidth = 7;
    gctx.strokeStyle = 'rgba(180, 125, 62, 0.34)';
    gctx.stroke();

    gctx.lineWidth = 4;
    gctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    gctx.stroke();

    gctx.lineWidth = 1.8;
    gctx.strokeStyle = 'rgba(217, 119, 6, 0.45)';
    gctx.stroke();

    this.tankGlassCache = glass;
  }

  registerLogo(tier, img) {
    // Reuse the evolution track's image. An icon finishing late invalidates
    // its numbered fallback, without building sprites for unused tiers.
    this.logoImages[tier] = img;
    img.addEventListener('load', () => { this.spriteCache[tier] = null; }, { once: true });
  }

  prepareSprite(tier) {
    const img = this.logoImages[tier];
    if (!img.complete) {
      img.fetchPriority = 'high';
      img.loading = 'eager';
    }
  }

  spriteFor(tier) {
    if (!this.spriteCache[tier]) {
      this.prepareSprite(tier);
      const img = this.logoImages[tier];
      const logo = img.complete && img.naturalWidth ? img : null;
      this.spriteCache[tier] = this.buildOrbSprite(TIERS[tier], logo);
    }
    return this.spriteCache[tier];
  }

  buildOrbSprite(t, logoImg, scale = 2) {
    const pad = 6;
    const size = Math.ceil((t.radius + pad) * 2 * scale);
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    const cx = size / 2;
    const cy = size / 2;
    const r = t.radius * scale;

    ctx.save();

    if (t.goldHalo) {
      const aura = ctx.createRadialGradient(cx, cy, r * 0.85, cx, cy, r + pad * scale);
      aura.addColorStop(0, 'rgba(251, 191, 36, 0.55)');
      aura.addColorStop(1, 'rgba(251, 191, 36, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(cx, cy, r + pad * scale, 0, Math.PI * 2);
      ctx.fill();
    }

    const bodyGrad = ctx.createRadialGradient(
      cx - r * 0.3,
      cy - r * 0.34,
      r * 0.08,
      cx,
      cy,
      r
    );
    bodyGrad.addColorStop(0, t.fillTop);
    bodyGrad.addColorStop(0.54, t.fillMid);
    bodyGrad.addColorStop(1, t.fillBot);

    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = bodyGrad;
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r - 1.2 * scale, 0, Math.PI * 2);
    ctx.clip();

    const subGlow = ctx.createRadialGradient(
      cx + r * 0.34,
      cy + r * 0.42,
      r * 0.05,
      cx + r * 0.25,
      cy + r * 0.35,
      r * 0.82
    );
    subGlow.addColorStop(0, 'rgba(255, 255, 255, 0.42)');
    subGlow.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = subGlow;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    if (t.prismRing) {
      const prism = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
      prism.addColorStop(0, 'rgba(66, 133, 244, 0.55)');
      prism.addColorStop(0.35, 'rgba(234, 67, 53, 0.45)');
      prism.addColorStop(0.68, 'rgba(251, 188, 5, 0.5)');
      prism.addColorStop(1, 'rgba(52, 168, 83, 0.55)');
      ctx.strokeStyle = prism;
      ctx.lineWidth = r * 0.14;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.87, 0, Math.PI * 2);
      ctx.stroke();
    }

    const coreR = r * (t.goldHalo ? 0.78 : 0.73);
    const coreGrad = ctx.createRadialGradient(cx, cy - coreR * 0.12, coreR * 0.1, cx, cy, coreR);
    if (t.goldHalo) {
      coreGrad.addColorStop(0, 'rgba(255, 254, 244, 0.96)');
      coreGrad.addColorStop(0.76, 'rgba(254, 249, 195, 0.90)');
      coreGrad.addColorStop(1, 'rgba(251, 191, 36, 0.12)');
    } else {
      coreGrad.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
      coreGrad.addColorStop(0.78, 'rgba(255, 255, 255, 0.88)');
      coreGrad.addColorStop(1, 'rgba(255, 255, 255, 0.08)');
    }
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
    ctx.fill();

    if (logoImg) {
      const iconSize = r * 2 * (t.logoScale || 0.68);
      ctx.save();
      ctx.shadowColor = 'rgba(24, 18, 12, 0.14)';
      ctx.shadowBlur = 3 * scale;
      ctx.shadowOffsetY = 1.5 * scale;
      ctx.drawImage(logoImg, cx - iconSize / 2, cy - iconSize / 2, iconSize, iconSize);
      ctx.restore();
    } else {
      ctx.fillStyle = t.rim;
      ctx.font = `bold ${r * 0.82}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(t.level), cx, cy);
    }

    ctx.save();
    ctx.translate(cx - r * 0.28, cy - r * 0.44);
    ctx.rotate(-0.46);
    const specGrad = ctx.createLinearGradient(0, -r * 0.18, 0, r * 0.18);
    specGrad.addColorStop(0, 'rgba(255, 255, 255, 0.78)');
    specGrad.addColorStop(1, 'rgba(255, 255, 255, 0.06)');
    ctx.fillStyle = specGrad;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.36, r * 0.15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.82)';
    ctx.beginPath();
    ctx.arc(cx - r * 0.56, cy - r * 0.14, Math.max(1.8 * scale, r * 0.068), 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    ctx.beginPath();
    ctx.arc(cx, cy, r - 0.9 * scale, 0, Math.PI * 2);
    ctx.lineWidth = Math.max(1.8, 2.0 * scale);
    ctx.strokeStyle = t.rim;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, r - 2.6 * scale, Math.PI * 1.12, Math.PI * 1.86);
    ctx.lineWidth = Math.max(1.2, 1.3 * scale);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.stroke();

    ctx.restore();
    return { canvas: c, halfLogical: t.radius + pad };
  }

  spawnMergeFx(x, y, tier, points, combo = 1, isSupernova = false) {
    const def = TIERS[Math.min(tier, MAX_TIER)];
    const count = isSupernova ? 32 : Math.min(20, 8 + tier * 2);

    let spawned = 0;
    for (let i = 0; i < MAX_PARTICLES && spawned < count; i++) {
      const p = this.particles[i];
      if (p.active) continue;
      const ang = (Math.PI * 2 * spawned) / count + (Math.random() - 0.5) * 0.4;
      const spd = (isSupernova ? 190 : 85 + tier * 14) * (0.55 + Math.random() * 0.75);
      p.active = true;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(ang) * spd;
      p.vy = Math.sin(ang) * spd - 45;
      p.r = (isSupernova ? 6.5 : 3.2 + tier * 0.36) * (0.7 + Math.random() * 0.6);
      p.color = isSupernova
        ? ['#fbbf24', '#38bdf8', '#f472b6', '#34d399'][spawned % 4]
        : spawned % 3 === 0
          ? '#ffffff'
          : def.particle;
      p.life = 0;
      p.maxLife = isSupernova ? 0.85 : 0.42 + Math.random() * 0.22;
      this.activeParticles++;
      spawned++;
    }

    for (let i = 0; i < MAX_RINGS; i++) {
      const ring = this.rings[i];
      if (ring.active) continue;
      ring.active = true;
      ring.x = x;
      ring.y = y;
      ring.startR = isSupernova ? 36 : def.radius * 0.55;
      ring.endR = isSupernova ? 220 : def.radius * 1.95;
      ring.color = isSupernova ? '#f59e0b' : def.particle;
      ring.life = 0;
      ring.maxLife = isSupernova ? 0.65 : 0.36;
      this.activeRings++;
      break;
    }

    for (let i = 0; i < MAX_FLOATS; i++) {
      const f = this.floats[i];
      if (f.active) continue;
      f.active = true;
      f.x = Math.max(54, Math.min(TANK_WIDTH - 54, x));
      f.y = Math.max(44, y - (isSupernova ? 24 : def.radius * 0.45));
      f.text = isSupernova
        ? `💥 +${points}`
        : combo >= 2
          ? `+${points}  x${combo}!`
          : `+${points}`;
      f.color = isSupernova || tier === MAX_TIER ? '#d97706' : combo >= 2 ? '#e11d48' : '#2c1d11';
      f.font =
        isSupernova
          ? '900 24px "PingFang SC", "SF Pro Rounded", sans-serif'
          : combo >= 2 || tier >= 8
            ? '900 20px "PingFang SC", "SF Pro Rounded", sans-serif'
            : '900 16px "PingFang SC", "SF Pro Rounded", sans-serif';
      f.life = 0;
      f.maxLife = isSupernova ? 1.2 : 0.82;
      this.activeFloats++;
      break;
    }

    if (isSupernova) {
      this.shakeTime = 0.34;
      this.shakeAmp = 7.5;
    } else if (tier >= MAX_TIER) {
      this.shakeTime = 0.28;
      this.shakeAmp = 6;
    } else if (tier >= 5 || combo >= 3) {
      this.shakeTime = 0.14;
      this.shakeAmp = Math.min(4.0, 1.4 + tier * 0.24 + combo * 0.36);
    }
  }

  updateFx(dt) {
    this.clock += dt;
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
    }

    if (this.activeParticles > 0) {
      let alive = 0;
      for (let i = 0; i < MAX_PARTICLES; i++) {
        const p = this.particles[i];
        if (!p.active) continue;
        p.life += dt;
        if (p.life >= p.maxLife) {
          p.active = false;
          continue;
        }
        p.vy += 420 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.97;
        alive++;
      }
      this.activeParticles = alive;
    }

    if (this.activeRings > 0) {
      let alive = 0;
      for (let i = 0; i < MAX_RINGS; i++) {
        const ring = this.rings[i];
        if (!ring.active) continue;
        ring.life += dt;
        if (ring.life >= ring.maxLife) ring.active = false;
        else alive++;
      }
      this.activeRings = alive;
    }

    if (this.activeFloats > 0) {
      let alive = 0;
      for (let i = 0; i < MAX_FLOATS; i++) {
        const f = this.floats[i];
        if (!f.active) continue;
        f.life += dt;
        if (f.life >= f.maxLife) f.active = false;
        else {
          f.y -= 42 * dt;
          alive++;
        }
      }
      this.activeFloats = alive;
    }
  }

  clearFx() {
    for (const p of this.particles) p.active = false;
    for (const r of this.rings) r.active = false;
    for (const f of this.floats) f.active = false;
    this.activeParticles = 0;
    this.activeRings = 0;
    this.activeFloats = 0;
    this.shakeTime = 0;
  }

  hasActiveFx() {
    return this.activeParticles > 0 || this.activeRings > 0 || this.activeFloats > 0 || this.shakeTime > 0;
  }

  render(world, isAiming = false) {
    // The opening preview is static until input, a sprite update or a DPR change.
    // Keep the physics clock running for the original session/checkpoint timings.
    if (!world.dropCount && !world.gameOver && !this.hasActiveFx()) {
      const sprite = this.spriteFor(world.currentTier);
      if (this.openingSprite === sprite && this.openingX === world.aimX && this.openingAim === isAiming) return;
      this.openingSprite = sprite;
      this.openingX = world.aimX;
      this.openingAim = isAiming;
    } else {
      this.openingSprite = null;
    }
    const ctx = this.ctx;
    const dpr = this.dpr;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.logicalW, this.logicalH);

    let sx = 0;
    let sy = 0;
    if (this.shakeTime > 0) {
      const mag = this.shakeAmp * (this.shakeTime / 0.34);
      sx = (Math.random() - 0.5) * 2 * mag;
      sy = (Math.random() - 0.5) * 2 * mag;
    }

    // 1. Blit pre-rendered static tank backdrop + baked shadow (1 fast drawImage!)
    if (this.tankBackCache) {
      ctx.drawImage(this.tankBackCache, sx, sy, this.logicalW, this.logicalH);
    }

    ctx.translate(this.padX + sx, this.padTop + sy);

    // Subtle danger top tint only while breaching
    if (world.dangerSec > 0.15) {
      const intensity = Math.min(1, world.dangerSec / DANGER_LIMIT_SEC);
      const pulse = 0.55 + 0.45 * Math.sin(this.clock * 14);
      ctx.fillStyle = `rgba(244, 63, 94, ${0.14 * intensity * pulse})`;
      ctx.fillRect(2, 64, TANK_WIDTH - 4, 88);
    }

    // 2. Danger Redline & Countdown Pill
    this.drawDangerLine(ctx, world);

    // 3. Aiming Guide Line + Exact Landing Spot Ghost Ring + Waiting Orb
    if (!world.gameOver && world.dropCooldown <= 0.18) {
      this.drawAimPreview(ctx, world, isAiming);
    }

    // 4. All Active Orbs (clipped neatly to tank bottom & sides)
    ctx.save();
    this.traceTankInnerPath(ctx);
    ctx.clip();

    const orbs = world.orbs;
    const hasDanger = world.dangerOrbIds.size > 0;
    for (let i = 0; i < orbs.length; i++) {
      const o = orbs[i];
      this.drawOrb(ctx, o, hasDanger && world.dangerOrbIds.has(o.id));
    }

    // 5. Shockwave Rings & Jelly Droplet Particles (skipped cleanly when idle!)
    if (this.activeRings > 0 || this.activeParticles > 0) {
      this.drawEffects(ctx);
    }
    ctx.restore();

    // 6. Blit pre-rendered acrylic glass reflections & 3-layer U-rim (1 fast drawImage!)
    if (this.tankGlassCache) {
      ctx.drawImage(this.tankGlassCache, -this.padX, -this.padTop, this.logicalW, this.logicalH);
    }

    // 7. Floating Score Pop Texts (skipped when idle)
    if (this.activeFloats > 0) {
      this.drawFloatingScores(ctx);
    }

    ctx.restore();
  }

  traceTankInnerPath(ctx) {
    const r = 24;
    ctx.beginPath();
    ctx.moveTo(0, -14);
    ctx.lineTo(0, TANK_HEIGHT - r);
    ctx.quadraticCurveTo(0, TANK_HEIGHT, r, TANK_HEIGHT);
    ctx.lineTo(TANK_WIDTH - r, TANK_HEIGHT);
    ctx.quadraticCurveTo(TANK_WIDTH, TANK_HEIGHT, TANK_WIDTH, TANK_HEIGHT - r);
    ctx.lineTo(TANK_WIDTH, -14);
    ctx.closePath();
  }

  drawDangerLine(ctx, world) {
    const inDanger = world.dangerSec > 0.15;
    const pulse = inDanger ? 0.55 + 0.45 * Math.sin(this.clock * 14) : 1;

    ctx.save();
    ctx.beginPath();
    ctx.setLineDash([8, 7]);
    ctx.moveTo(8, DANGER_Y);
    ctx.lineTo(TANK_WIDTH - 8, DANGER_Y);
    ctx.lineWidth = inDanger ? 2.6 : 1.6;
    ctx.strokeStyle = inDanger
      ? `rgba(225, 29, 72, ${0.55 + 0.45 * pulse})`
      : 'rgba(217, 119, 6, 0.28)';
    ctx.stroke();
    ctx.setLineDash([]);

    if (inDanger) {
      const left = Math.max(0, DANGER_LIMIT_SEC - world.dangerSec);
      const pillW = 86;
      const pillH = 26;
      roundedRectPath(ctx, TANK_WIDTH / 2 - pillW / 2, DANGER_Y - pillH / 2, pillW, pillH, 13);
      ctx.fillStyle = '#e11d48';
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.font = '900 13px "PingFang SC", "SF Pro Rounded", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`⚠ ${left.toFixed(1)}s`, TANK_WIDTH / 2, DANGER_Y + 0.5);
    }
    ctx.restore();
  }

  drawAimPreview(ctx, world, isAiming) {
    const x = world.aimX;
    const tier = world.currentTier;
    const def = TIERS[tier];
    const alpha = world.dropCooldown > 0 ? 1 - world.dropCooldown / 0.18 : 1;
    const landY = world.computeDropLandingY(x, tier);

    ctx.save();
    ctx.globalAlpha = alpha;

    // Crisp vertical drop guide stopping right at the landing spot
    const lineStart = SPAWN_Y + def.radius + 3;
    const lineEnd = Math.max(lineStart + 8, landY - def.radius * 0.65);
    ctx.beginPath();
    ctx.setLineDash([5, 6]);
    ctx.moveTo(x, lineStart);
    ctx.lineTo(x, lineEnd);
    ctx.lineWidth = isAiming ? 2.2 : 1.5;
    ctx.strokeStyle = isAiming ? 'rgba(217, 119, 6, 0.52)' : 'rgba(217, 119, 6, 0.28)';
    ctx.stroke();
    ctx.setLineDash([]);

    // Translucent landing ghost halo — shows players exact touchdown placement!
    if (landY > SPAWN_Y + def.radius + 8) {
      ctx.beginPath();
      ctx.arc(x, landY, def.radius * 0.96, 0, Math.PI * 2);
      ctx.fillStyle = isAiming ? 'rgba(255, 255, 255, 0.34)' : 'rgba(255, 255, 255, 0.16)';
      ctx.fill();
      ctx.lineWidth = isAiming ? 1.8 : 1.2;
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = isAiming ? def.rim : 'rgba(180, 114, 42, 0.35)';
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Soft glow halo behind queued orb
    ctx.fillStyle = def.glow;
    ctx.globalAlpha = alpha * (isAiming ? 0.36 : 0.2);
    ctx.beginPath();
    ctx.arc(x, SPAWN_Y, def.radius + 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = alpha;

    // Waiting orb sprite
    const sprite = this.spriteFor(tier);
    const hl = sprite.halfLogical;
    const pop = 0.88 + 0.12 * alpha;
    ctx.drawImage(sprite.canvas, x - hl * pop, SPAWN_Y - hl * pop, hl * 2 * pop, hl * 2 * pop);

    ctx.restore();
  }

  drawOrb(ctx, orb, isBreaching) {
    const sprite = this.spriteFor(orb.tier);

    ctx.save();
    ctx.translate(orb.x, orb.y);

    let scale = 1;
    if (orb.scaleAnim < 1) {
      scale = 0.56 + 0.44 * easeOutBack(orb.scaleAnim);
    }

    if (orb.squash > 0.002) {
      ctx.rotate(orb.squashAngle);
      ctx.scale(scale * (1 - orb.squash), scale * (1 + orb.squash * 0.85));
      ctx.rotate(-orb.squashAngle);
    } else if (scale !== 1) {
      ctx.scale(scale, scale);
    }

    if (isBreaching) {
      const pulse = 0.5 + 0.5 * Math.sin(this.clock * 16);
      ctx.beginPath();
      ctx.arc(0, 0, orb.r + 4 + pulse * 2.5, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(225, 29, 72, ${0.45 + 0.45 * pulse})`;
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    if (orb.tier === MAX_TIER) {
      ctx.save();
      ctx.rotate(this.clock * 0.7);
      ctx.fillStyle = 'rgba(251, 191, 36, 0.22)';
      for (let k = 0; k < 8; k++) {
        ctx.rotate(Math.PI * 0.25);
        ctx.beginPath();
        ctx.ellipse(0, -orb.r * 0.96, 8, 18, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    ctx.rotate(orb.angle);

    const hl = sprite.halfLogical;
    ctx.drawImage(sprite.canvas, -hl, -hl, hl * 2, hl * 2);

    ctx.restore();
  }

  drawEffects(ctx) {
    if (this.activeRings > 0) {
      for (let i = 0; i < MAX_RINGS; i++) {
        const ring = this.rings[i];
        if (!ring.active) continue;
        const t = ring.life / ring.maxLife;
        const eased = 1 - Math.pow(1 - t, 3);
        const r = ring.startR + (ring.endR - ring.startR) * eased;
        ctx.save();
        ctx.globalAlpha = (1 - t) * 0.75;
        ctx.strokeStyle = ring.color;
        ctx.lineWidth = Math.max(1.5, 5.5 * (1 - t));
        ctx.beginPath();
        ctx.arc(ring.x, ring.y, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    if (this.activeParticles > 0) {
      for (let i = 0; i < MAX_PARTICLES; i++) {
        const p = this.particles[i];
        if (!p.active) continue;
        const t = p.life / p.maxLife;
        ctx.globalAlpha = Math.max(0, 1 - t * t);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(1, p.r * (1 - t * 0.45)), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
  }

  drawFloatingScores(ctx) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 4.5;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)';

    for (let i = 0; i < MAX_FLOATS; i++) {
      const f = this.floats[i];
      if (!f.active) continue;
      const t = f.life / f.maxLife;
      const alpha = t < 0.2 ? t / 0.2 : Math.max(0, 1 - (t - 0.2) / 0.8);
      const pop = t < 0.16 ? 0.75 + (t / 0.16) * 0.35 : 1.0;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(f.x, f.y);
      ctx.scale(pop, pop);
      ctx.font = f.font;
      ctx.strokeText(f.text, 0, 0);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, 0, 0);
      ctx.restore();
    }
    ctx.restore();
  }

  captureSnapshot() {
    // toBlob copies this frame immediately, then encodes PNG asynchronously.
    return new Promise((resolve) => {
      try {
        this.canvas.toBlob(resolve, 'image/png');
      } catch {
        resolve(null);
      }
    });
  }
}
