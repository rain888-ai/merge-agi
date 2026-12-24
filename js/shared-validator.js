// ============================================================================
// 《合成大 AGI · MERGE AGI》 — Shared Leaderboard Utilities & Anti-Tamper Validator
// ============================================================================

export const TIER_BASE_POINTS = [2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048];
export const SUPERNOVA_POINTS = 5000;

export function getBeijingDateKey(nowMs = Date.now()) {
  const bj = new Date(nowMs + 8 * 3600 * 1000);
  const y = bj.getUTCFullYear();
  const m = String(bj.getUTCMonth() + 1).padStart(2, '0');
  const d = String(bj.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isValidClientId(id) {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(id);
}

export function sanitizeNickname(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .replace(/^@+/, '')
    .replace(/\s+/g, ' ')
    .replace(/[^\u4e00-\u9fa5\u3040-\u30ffA-Za-z0-9 ._·-]/g, '')
    .trim()
    .slice(0, 14);
}

export async function signRunToken(runId, clientId, startedAt, secret) {
  const data = new TextEncoder().encode(
    `${runId}:${clientId}:${startedAt}:${secret || 'merge-agi-live-v1'}`
  );
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .slice(0, 16)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function verifyMergeRunPlausibility(payload, sessionRow, nowMs = Date.now()) {
  const score = Math.floor(Number(payload.score) || 0);
  const maxTier = Math.floor(Number(payload.maxTier) || 0);
  const agiCount = Math.floor(Number(payload.agiCount) || 0);
  const supernovaCount = Math.floor(Number(payload.supernovaCount) || 0);
  const dropCount = Math.floor(Number(payload.dropCount) || 0);
  const mergeCount = Math.floor(Number(payload.mergeCount) || 0);
  const maxCombo = Math.floor(Number(payload.maxCombo) || 0);
  const timeSec = Math.floor(Number(payload.timeSec) || 0);

  if (score < 0 || score > 250000) {
    return { ok: false, reason: '分数超出合理范围' };
  }
  if (maxTier < 0 || maxTier > 10) {
    return { ok: false, reason: '最高模型等级异常' };
  }
  if (agiCount < 0 || agiCount > 25 || supernovaCount < 0 || supernovaCount > 12) {
    return { ok: false, reason: 'AGI 合成次数异常' };
  }
  if (agiCount > 0 && maxTier < 10) {
    return { ok: false, reason: '最高等级与 AGI 次数不一致' };
  }
  if (dropCount < 1 || dropCount > 4000) {
    return { ok: false, reason: '投球次数异常' };
  }
  if (mergeCount < 0 || mergeCount > dropCount + 12) {
    return { ok: false, reason: '合成次数与投球数不匹配' };
  }
  if (timeSec < 1 || timeSec > 14400) {
    return { ok: false, reason: '对局耗时异常' };
  }
  // Drop cooldown is 0.42s => max ~2.5 drops/sec (+ generous burst margin)
  if (dropCount > Math.max(12, Math.ceil(timeSec * 3.0) + 10)) {
    return { ok: false, reason: '投球速率超出冷却极限' };
  }
  // Mathematically, even all Lv.5 drops require >= 64 drops per Lv.11 AGI
  if (agiCount > 0 && dropCount < agiCount * 52) {
    return { ok: false, reason: 'AGI 合成所需投球数核验未通过' };
  }
  if (supernovaCount > Math.floor(agiCount / 2)) {
    return { ok: false, reason: '超新星触发次数核验未通过' };
  }

  // Validate tierMerges histogram against claimed score (allows combo bonus up to 2.5x)
  if (Array.isArray(payload.tierMerges) && payload.tierMerges.length === 11) {
    let basePts = 0;
    let sumMerges = 0;
    for (let t = 0; t < 11; t++) {
      const cnt = Math.max(0, Math.floor(Number(payload.tierMerges[t]) || 0));
      sumMerges += cnt;
      basePts += cnt * TIER_BASE_POINTS[t];
    }
    const maxPlausibleScore = Math.ceil(basePts * 2.55) + supernovaCount * SUPERNOVA_POINTS + 120;
    if (score > maxPlausibleScore) {
      return { ok: false, reason: '分数与合成明细不符' };
    }
    if (Math.abs(sumMerges + supernovaCount - mergeCount) > 4) {
      return { ok: false, reason: '合成明细总数不一致' };
    }
  }

  // Wall-clock plausibility check against server session start
  if (sessionRow) {
    const wallSec = Math.max(1, Math.floor((nowMs - sessionRow.started_at) / 1000) + 10);
    if (timeSec > wallSec + 30) {
      return { ok: false, reason: '对局时钟核验未通过' };
    }
  }

  // Monotonic checkpoints verification
  if (Array.isArray(payload.checkpoints) && payload.checkpoints.length > 0) {
    let prevScore = -1;
    let prevDrops = -1;
    for (const cp of payload.checkpoints.slice(0, 64)) {
      const s = Number(cp.s) || 0;
      const d = Number(cp.d) || 0;
      if (s < prevScore || d < prevDrops) {
        return { ok: false, reason: '分段战绩轨迹不一致' };
      }
      prevScore = s;
      prevDrops = d;
    }
    if (prevScore > score + 64) {
      return { ok: false, reason: '分段终点分数不匹配' };
    }
  }

  return {
    ok: true,
    clean: {
      score,
      maxTier,
      agiCount,
      supernovaCount,
      dropCount,
      mergeCount,
      maxCombo: Math.max(0, Math.min(50, maxCombo)),
      timeSec,
    },
  };
}

export function assignTiedRanks(rows) {
  let prevScore = null;
  let currentRank = 0;
  return rows.map((row, idx) => {
    if (prevScore === null || row.score !== prevScore) {
      currentRank = idx + 1;
      prevScore = row.score;
    }
    return { ...row, rank: currentRank };
  });
}
