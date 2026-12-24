// ============================================================================
// 《合成大 AGI · MERGE AGI》 — 1080×1350 HD Viral X Share Poster Generator
// Embeds the ACTUAL live tank overflow snapshot + peak AI orb + real-time rank!
// ============================================================================

import { TIERS, MAX_TIER, loadTierImage } from './tiers.js?v=3';

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawCard(ctx, x, y, w, h, r, fill, stroke = 'rgba(180,125,62,0.38)', shadow = 10) {
  if (shadow > 0) {
    roundRect(ctx, x, y + shadow, w, h, r);
    ctx.fillStyle = 'rgba(120, 72, 24, 0.14)';
    ctx.fill();
  }
  roundRect(ctx, x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}

function loadImg(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawMiniJellyOrb(ctx, cx, cy, r, tierDef, logoImg) {
  ctx.save();
  const body = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.34, r * 0.08, cx, cy, r);
  body.addColorStop(0, tierDef.fillTop);
  body.addColorStop(0.55, tierDef.fillMid);
  body.addColorStop(1, tierDef.fillBot);
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = body;
  ctx.fill();

  const core = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r * 0.74);
  core.addColorStop(0, 'rgba(255,255,255,0.96)');
  core.addColorStop(0.8, 'rgba(255,255,255,0.88)');
  core.addColorStop(1, 'rgba(255,255,255,0.08)');
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.74, 0, Math.PI * 2);
  ctx.fill();

  if (logoImg) {
    const s = r * 2 * (tierDef.logoScale || 0.68);
    ctx.drawImage(logoImg, cx - s / 2, cy - s / 2, s, s);
  }

  // Curved top-left specular gloss
  ctx.save();
  ctx.translate(cx - r * 0.28, cy - r * 0.44);
  ctx.rotate(-0.45);
  ctx.fillStyle = 'rgba(255,255,255,0.68)';
  ctx.beginPath();
  ctx.ellipse(0, 0, r * 0.34, r * 0.14, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.beginPath();
  ctx.arc(cx, cy, r - 1.5, 0, Math.PI * 2);
  ctx.lineWidth = 4;
  ctx.strokeStyle = tierDef.rim;
  ctx.stroke();
  ctx.restore();
}

export async function generateMergePoster({
  lang = 'zh',
  nickname = '',
  score = 0,
  maxTier = 0,
  agiCount = 0,
  maxCombo = 1,
  dropCount = 0,
  rank = null,
  dateKey = '',
  snapshotDataUrl = null,
}) {
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const isZh = lang === 'zh';

  const peakDef = TIERS[Math.min(maxTier, MAX_TIER)];
  const [snapImg, peakLogo] = await Promise.all([
    loadImg(snapshotDataUrl),
    loadTierImage(Math.min(maxTier, MAX_TIER)),
  ]);

  // 1. Sunlit Cream-Peach Jelly Studio Background
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#fffbf2');
  bg.addColorStop(0.55, '#fef2d6');
  bg.addColorStop(1, '#fce3b2');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Soft sunlit warm glow top-right
  const sun = ctx.createRadialGradient(930, 120, 20, 930, 120, 420);
  sun.addColorStop(0, 'rgba(253, 224, 71, 0.34)');
  sun.addColorStop(1, 'rgba(253, 224, 71, 0)');
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, W, 560);

  // Outer warm cream frame
  roundRect(ctx, 30, 30, W - 60, H - 60, 40);
  ctx.lineWidth = 5;
  ctx.strokeStyle = 'rgba(180, 114, 42, 0.38)';
  ctx.stroke();

  // 2. Top Header Lockup
  ctx.textAlign = 'center';
  ctx.fillStyle = '#92400e';
  ctx.font = '800 26px "PingFang SC", "SF Pro Rounded", sans-serif';
  ctx.fillText(
    isZh
      ? `MERGE AGI · ${dateKey} · 纯物理无道具冲榜`
      : `MERGE AGI · ${dateKey} · PURE PHYSICS · ZERO ITEMS`,
    W / 2,
    102
  );

  // Chunky outlined game title
  ctx.font = '900 94px "PingFang SC", "SF Pro Rounded", sans-serif';
  ctx.lineWidth = 14;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#78350f';
  const titleText = isZh ? '合成大 AGI' : 'MERGE AGI';
  ctx.strokeText(titleText, W / 2, 208);
  ctx.fillStyle = '#fffdf7';
  ctx.fillText(titleText, W / 2, 208);

  // Player handle + Live rank pill
  const cleanName = (nickname || (isZh ? '算力炼丹师' : 'AGI_Alchemist')).replace(/^@/, '');
  const rankStr = rank
    ? isZh
      ? `  ·  今日全服第 ${rank} 名`
      : `  ·  Global #${rank} Today`
    : '';
  const pillText = `@${cleanName}${rankStr}`;
  roundRect(ctx, 180, 240, W - 360, 56, 28);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#d97706';
  ctx.stroke();
  ctx.fillStyle = '#451a03';
  ctx.font = '800 26px "PingFang SC", "SF Pro Rounded", sans-serif';
  ctx.fillText(pillText, W / 2, 277);

  // 3. Main Hero Card: Left = Live Tank Overflow Snapshot, Right = Peak Orb + Score!
  drawCard(ctx, 64, 330, W - 128, 690, 34, 'rgba(255, 253, 248, 0.96)', 'rgba(180,114,42,0.35)', 12);

  // Left: Framed Live Tank Snapshot ("阵亡现场实拍")
  const snapBoxX = 96;
  const snapBoxY = 366;
  const snapBoxW = 446;
  const snapBoxH = 610;
  drawCard(ctx, snapBoxX, snapBoxY, snapBoxW, snapBoxH, 26, '#fff8eb', '#d97706', 0);

  if (snapImg) {
    ctx.save();
    roundRect(ctx, snapBoxX + 10, snapBoxY + 10, snapBoxW - 20, snapBoxH - 64, 20);
    ctx.clip();
    // Aspect-fit live tank snapshot cleanly
    const targetW = snapBoxW - 20;
    const targetH = snapBoxH - 64;
    const imgRatio = snapImg.width / snapImg.height;
    const boxRatio = targetW / targetH;
    let dw = targetW;
    let dh = targetH;
    if (imgRatio > boxRatio) {
      dh = targetW / imgRatio;
    } else {
      dw = targetH * imgRatio;
    }
    ctx.drawImage(
      snapImg,
      snapBoxX + 10 + (targetW - dw) / 2,
      snapBoxY + 10 + (targetH - dh) / 2,
      dw,
      dh
    );
    ctx.restore();
  }

  // Snapshot bottom polaroid label
  ctx.textAlign = 'center';
  ctx.fillStyle = '#b45309';
  ctx.font = '800 22px "PingFang SC", "SF Pro Rounded", sans-serif';
  ctx.fillText(
    isZh ? '📸 阵亡现场实拍 · 差一点就合出来了' : '📸 LIVE FINAL TANK SNAPSHOT',
    snapBoxX + snapBoxW / 2,
    snapBoxY + snapBoxH - 22
  );

  // Right column: Score + Peak Orb + Stats
  const rightCenterX = 774;

  // Big Score
  ctx.fillStyle = '#92400e';
  ctx.font = '800 25px "PingFang SC", "SF Pro Rounded", sans-serif';
  ctx.fillText(isZh ? '本局算力分' : 'FINAL SCORE', rightCenterX, 412);

  ctx.fillStyle = '#2c1d11';
  ctx.font = '900 84px "SF Pro Rounded", "PingFang SC", sans-serif';
  ctx.fillText(score.toLocaleString(), rightCenterX, 496);

  // Peak Synthesized Model Jelly Orb Showcase
  drawMiniJellyOrb(ctx, rightCenterX, 622, 84, peakDef, peakLogo);

  ctx.fillStyle = '#78350f';
  ctx.font = '900 32px "PingFang SC", "SF Pro Rounded", sans-serif';
  ctx.fillText(
    isZh ? `最高合出：${peakDef.nameZh}` : `PEAK: ${peakDef.nameEn}`,
    rightCenterX,
    746
  );

  // 2x2 Mini Stat Pills on right column
  const miniStats = [
    { k: isZh ? '合出大 AGI' : 'AGI FORGED', v: `${agiCount}` },
    { k: isZh ? '最高连消' : 'MAX COMBO', v: `x${Math.max(1, maxCombo)}` },
    { k: isZh ? '最高等级' : 'PEAK LV', v: `Lv.${peakDef.level}` },
    { k: isZh ? '累计投球' : 'DROPS', v: `${dropCount}` },
  ];
  miniStats.forEach((st, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const sx = 578 + col * 204;
    const sy = 778 + row * 102;
    drawCard(ctx, sx, sy, 188, 86, 18, '#fff7e6', 'rgba(217, 119, 6, 0.34)', 0);
    ctx.fillStyle = idx === 0 && agiCount > 0 ? '#d97706' : '#2c1d11';
    ctx.font = '900 34px "SF Pro Rounded", "PingFang SC", sans-serif';
    ctx.fillText(st.v, sx + 94, sy + 42);
    ctx.fillStyle = '#92400e';
    ctx.font = '700 19px "PingFang SC", sans-serif';
    ctx.fillText(st.k, sx + 94, sy + 70);
  });

  // 4. Viral Hook Banner
  drawCard(ctx, 64, 1054, W - 128, 184, 28, '#2c1d11', '#451a03', 0);

  let headline;
  if (agiCount >= 1) {
    headline = isZh
      ? `✨ 奇点降临！我合出了 ${agiCount} 颗终极 AGI！`
      : `✨ SINGULARITY! I forged ${agiCount} Ultimate AGI!`;
  } else if (maxTier === 9) {
    headline = isZh
      ? '😭 差 1 毫米合出大 AGI！老黄显卡卡死在箱子里！'
      : '😭 1mm away from AGI! Stuck at NVIDIA H100!';
  } else if (maxTier === 5) {
    headline = isZh
      ? '💩 刚合出 Claude 大便就爆显存了！谁能救救我？'
      : '💩 Merged Claude 💩 right before tank overflow!';
  } else {
    headline = isZh
      ? `纯物理无道具拿了 ${score.toLocaleString()} 分，不服来战！`
      : `Pure physics, zero items: ${score.toLocaleString()} pts. Beat it!`;
  }

  ctx.fillStyle = '#fde047';
  ctx.font = '900 36px "PingFang SC", "SF Pro Rounded", sans-serif';
  ctx.fillText(headline, W / 2, 1134);

  ctx.fillStyle = '#fed7aa';
  ctx.font = '700 22px "PingFang SC", sans-serif';
  ctx.fillText(
    isZh
      ? '0 广告 · 点开即玩 · 香蕉 → 豆包 → Kimi → 千问 → DS → Claude💩 → Grok → GPT → Gemini → H100 → AGI'
      : 'Zero Ads · Instant Play · Nano → Doubao → Kimi → Qwen → DS → Claude💩 → Grok → GPT → Gemini → H100 → AGI',
    W / 2,
    1192
  );

  // 5. Crisp Bottom Watermark
  ctx.textAlign = 'left';
  ctx.fillStyle = '#78350f';
  ctx.font = '800 24px "PingFang SC", sans-serif';
  ctx.fillText('MERGE AGI · AI 圈纯物理大合成', 72, 1294);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#92400e';
  ctx.font = '800 26px "PingFang SC", sans-serif';
  ctx.fillText('@RainG999', W - 72, 1294);

  return canvas.toDataURL('image/png');
}
