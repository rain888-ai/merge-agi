// ============================================================================
// 《合成大 AGI · MERGE AGI》 — Live Global Synced Leaderboard Client
// Daily / All-Time / AGI Hall / Local tabs · Play-First Claim-Later · Offline Queue
// ============================================================================

import { getBeijingDateKey, sanitizeNickname } from './shared-validator.js?v=3';

const LS_CLIENT_ID = 'magi_client_id_v1';
const LS_NICKNAME = 'magi_nickname_v1';
const LS_LOCAL_RUNS = 'magi_local_runs_v1';
const LS_BEST_SCORE = 'magi_best_score_v1';
const LS_PENDING_QUEUE = 'magi_pending_queue_v1';
const LS_CACHE_PREFIX = 'magi_board_cache_v1_';

function getApiBase() {
  if (typeof window !== 'undefined' && typeof window.MERGE_AGI_API_BASE === 'string') {
    return window.MERGE_AGI_API_BASE.replace(/\/+$/, '');
  }
  return '';
}

function generateClientId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID().replace(/-/g, '').slice(0, 24);
  }
  return 'magi_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 4500) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: ctrl.signal });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) throw new Error(data?.reason || `HTTP_${res.status}`);
    return data;
  } finally {
    clearTimeout(timer);
  }
}

export class LeaderboardClient {
  constructor() {
    this.clientId = this.loadOrCreateClientId();
    this.nickname = localStorage.getItem(LS_NICKNAME) || '';
    this.bestScore = Number(localStorage.getItem(LS_BEST_SCORE) || 0);
    this.activeSession = null;
    this.liveConnected = false;
  }

  loadOrCreateClientId() {
    let id = localStorage.getItem(LS_CLIENT_ID);
    if (!id || id.length < 8) {
      id = generateClientId();
      localStorage.setItem(LS_CLIENT_ID, id);
    }
    return id;
  }

  getNickname() {
    return this.nickname;
  }

  getBestScore() {
    return this.bestScore;
  }

  updateLocalBest(score) {
    if (score > this.bestScore) {
      this.bestScore = score;
      localStorage.setItem(LS_BEST_SCORE, String(score));
    }
  }

  getLocalRuns() {
    try {
      const arr = JSON.parse(localStorage.getItem(LS_LOCAL_RUNS) || '[]');
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }

  saveLocalRun(run) {
    const list = this.getLocalRuns();
    list.unshift({
      ...run,
      nickname: this.nickname || '未命名炼丹师',
      dateKey: getBeijingDateKey(),
      ts: Date.now(),
    });
    localStorage.setItem(LS_LOCAL_RUNS, JSON.stringify(list.slice(0, 30)));
    this.updateLocalBest(run.score);
  }

  enqueuePending(payload) {
    try {
      const q = JSON.parse(localStorage.getItem(LS_PENDING_QUEUE) || '[]');
      q.push(payload);
      localStorage.setItem(LS_PENDING_QUEUE, JSON.stringify(q.slice(-10)));
    } catch {}
  }

  async flushPendingQueue() {
    let q = [];
    try {
      q = JSON.parse(localStorage.getItem(LS_PENDING_QUEUE) || '[]');
    } catch {
      return;
    }
    if (!Array.isArray(q) || q.length === 0) return;

    const remaining = [];
    for (const item of q) {
      try {
        await fetchJsonWithTimeout(`${getApiBase()}/api/run/submit`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...item, nickname: this.nickname || item.nickname || '' }),
        });
        this.liveConnected = true;
      } catch {
        remaining.push(item);
      }
    }
    localStorage.setItem(LS_PENDING_QUEUE, JSON.stringify(remaining));
  }

  async startRunSession() {
    const session = { startedAtClient: Date.now(), runId: null, runToken: null };
    this.activeSession = session;
    try {
      const data = await fetchJsonWithTimeout(
        `${getApiBase()}/api/run/start`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ clientId: this.clientId }),
        },
        3200
      );
      // A previous run's delayed response must not replace the restarted session.
      if (data.ok && this.activeSession === session) {
        this.liveConnected = true;
        this.activeSession = {
          runId: data.runId,
          runToken: data.runToken,
          startedAtClient: Date.now(),
        };
      }
    } catch {
      // Offline / static fallback: still keep startedAtClient for 30-day offline sync
    }
  }

  async submitRun(summary) {
    this.saveLocalRun(summary);

    const payload = {
      clientId: this.clientId,
      nickname: this.nickname || '',
      runId: this.activeSession?.runId || null,
      runToken: this.activeSession?.runToken || null,
      startedAtClient: this.activeSession?.startedAtClient || Date.now() - summary.timeSec * 1000,
      ...summary,
    };
    this.activeSession = null;

    try {
      const res = await fetchJsonWithTimeout(
        `${getApiBase()}/api/run/submit`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
        4500
      );
      this.liveConnected = true;
      this.flushPendingQueue().catch(() => {});
      return { mode: 'live', ...res };
    } catch {
      this.enqueuePending(payload);
      return {
        mode: 'local',
        ok: true,
        claimed: Boolean(this.nickname),
        nickname: this.nickname,
        score: summary.score,
        dailyRank: null,
        allRank: null,
        dailyNextTarget: null,
      };
    }
  }

  async claimNickname(rawName) {
    const clean = sanitizeNickname(rawName);
    if (!clean) {
      return { ok: false, reason: '请输入 1-14 位有效昵称' };
    }
    this.nickname = clean;
    localStorage.setItem(LS_NICKNAME, clean);

    // Update latest local runs display name too
    const runs = this.getLocalRuns();
    if (runs.length > 0) {
      runs[0].nickname = clean;
      localStorage.setItem(LS_LOCAL_RUNS, JSON.stringify(runs));
    }

    // Flush any queued offline runs first so server has the best score before claiming
    await this.flushPendingQueue().catch(() => {});

    try {
      const res = await fetchJsonWithTimeout(
        `${getApiBase()}/api/profile`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ clientId: this.clientId, nickname: clean }),
        },
        4500
      );
      this.liveConnected = true;
      return { mode: 'live', ...res };
    } catch {
      return { mode: 'local', ok: true, nickname: clean, dailyRank: null, allRank: null };
    }
  }

  async fetchBoard(tab = 'daily') {
    if (tab === 'local') {
      const runs = this.getLocalRuns()
        .slice()
        .sort((a, b) => b.score - a.score)
        .map((r, i) => ({
          rank: i + 1,
          name: r.nickname || this.nickname || '未命名炼丹师',
          score: r.score,
          maxTier: r.maxTier,
          agiCount: r.agiCount || 0,
          maxCombo: r.maxCombo || 0,
          timeSec: r.timeSec || 1,
          isMe: true,
        }));
      return {
        mode: 'local',
        tab: 'local',
        dateKey: getBeijingDateKey(),
        totalPlayers: runs.length,
        totalRuns: runs.length,
        totalAgis: runs.reduce((acc, r) => acc + (r.agiCount || 0), 0),
        rows: runs,
        me: null,
      };
    }

    const cacheKey = `${LS_CACHE_PREFIX}${tab}`;
    try {
      const qs = new URLSearchParams({
        tab,
        clientId: this.clientId,
      });
      const data = await fetchJsonWithTimeout(`${getApiBase()}/api/leaderboard?${qs}`, {}, 4500);
      this.liveConnected = true;
      try {
        localStorage.setItem(cacheKey, JSON.stringify({ ts: Date.now(), data }));
      } catch {}
      return { mode: 'live', ...data };
    } catch {
      this.liveConnected = false;
      // Try recent cached board first
      try {
        const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null');
        if (cached?.data && Date.now() - cached.ts < 3600_000) {
          return { mode: 'cached', ...cached.data };
        }
      } catch {}

      // Fallback to local runs so user still sees their own scores cleanly
      const localFallback = await this.fetchBoard('local');
      const filteredRows =
        tab === 'agi'
          ? localFallback.rows
              .filter((r) => Number(r.agiCount || 0) > 0)
              .map((r, i) => ({ ...r, rank: i + 1 }))
          : localFallback.rows;
      return { ...localFallback, rows: filteredRows, tab, mode: 'local' };
    }
  }
}

export const leaderboard = new LeaderboardClient();
