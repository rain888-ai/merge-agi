// ============================================================================
// 《合成大 AGI · MERGE AGI》 — Main Game Controller
// Pure Physics · Zero Power-ups · 60 FPS Zero-Reflow · Live Global Leaderboard · X Poster
// ============================================================================

import { TIERS, MAX_TIER, TIER_LOGO_URLS, I18N } from './tiers.js?v=3';
import { MergePhysicsWorld } from './physics.js?v=3';
import { MergeRenderer } from './renderer.js?v=4';
import { sound } from './audio.js?v=3';
import { leaderboard } from './leaderboard.js?v=4';
import { generateMergePoster } from './poster.js?v=3';
import { getBeijingDateKey } from './shared-validator.js?v=3';

const $ = (id) => document.getElementById(id);

class MergeAgiApp {
  constructor() {
    this.lang = localStorage.getItem('magi_lang') === 'en' ? 'en' : 'zh';
    this.canvas = $('gameCanvas');
    this.renderer = new MergeRenderer(this.canvas);
    this.world = new MergePhysicsWorld({
      onDrop: () => this.handleDrop(),
      onBounce: (orb, intensity) => sound.playBounce(intensity),
      onMerge: (ev) => this.handleMerge(ev),
      onSupernova: (ev) => this.handleSupernova(ev),
      onGameOver: (summary) => this.handleGameOver(summary),
    });

    this.isPointerDown = false;
    this.activePointerId = null;
    this.hasDroppedOnce = false;
    this.lastFrameTs = 0;
    this.onFrame = (ts) => this.loop(ts);
    this.rafId = null;
    this.isPaused = false;
    this.toastTimer = null;
    this.celebrateTimer = null;
    this.activeBoardTab = 'daily';
    this.lastQuipMood = 'normal';
    this.inDangerAlert = false;

    this.lastRunSummary = null;
    this.lastSubmitResult = null;
    this.snapshotReady = null;

    this.keysHeld = { left: false, right: false };

    this.buildEvoTrack();
    this.bindEvents();
    this.applyLanguage();
    this.syncHud();
    this.updateSoundButton();

    this.boot();
  }

  t() {
    return I18N[this.lang];
  }

  openingTip() {
    return this.lang === 'zh' ? '别让模型堆过虚线' : 'Keep the stack below the dashed line';
  }

  boot() {
    this.syncEvoTrack();

    // Flush any queued offline runs and start live anti-tamper session
    leaderboard.flushPendingQueue().catch(() => {});
    leaderboard.startRunSession().then(() => this.refreshLiveTag());

    this.startLoop();
  }

  startLoop() {
    if (this.rafId !== null || document.hidden || this.isPaused) return;
    if (this.world.gameOver && !this.renderer.hasActiveFx()) return;
    this.lastFrameTs = performance.now();
    this.rafId = requestAnimationFrame(this.onFrame);
  }

  stopLoop() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  refreshLiveTag() {
    const tag = $('liveStatusTag');
    const copy = this.t();
    if (leaderboard.liveConnected) {
      tag.textContent = copy.liveTag;
      tag.classList.remove('local');
    } else {
      tag.textContent = copy.localTag;
      tag.classList.add('local');
    }
  }

  buildEvoTrack() {
    const track = $('evoTrack');
    track.innerHTML = '';
    for (let i = 0; i < TIERS.length; i++) {
      const def = TIERS[i];
      const node = document.createElement('div');
      node.className = 'evo-node';
      node.dataset.tier = String(i);
      node.innerHTML = `
        <div class="evo-dot" style="background: radial-gradient(circle at 32% 30%, ${def.fillTop}, ${def.fillMid} 58%, ${def.fillBot}); border-color: ${def.rim};">
          <img crossorigin="anonymous" src="${TIER_LOGO_URLS[i]}" alt="" loading="lazy" decoding="async" fetchpriority="low" />
        </div>
        <span class="evo-lv">${def.level}</span>
        <span class="evo-name"></span>
      `;
      this.renderer.registerLogo(i, node.querySelector('img'));
      track.appendChild(node);
    }
  }

  syncEvoTrack() {
    const nodes = $('evoTrack').children;
    const peak = this.world.maxTierReached;
    for (let i = 0; i < nodes.length; i++) {
      nodes[i].classList.toggle('unlocked', i <= peak);
      nodes[i].classList.toggle('peak', i === peak && this.world.dropCount > 0);
    }
  }

  syncNextPreview() {
    this.renderer.prepareSprite(this.world.currentTier);
    this.renderer.prepareSprite(this.world.nextTier);
    const def = TIERS[this.world.nextTier];
    const badge = $('nextOrbBadge');
    const img = $('nextOrbImg');
    const nameEl = $('nextOrbName');

    badge.style.background = `radial-gradient(circle at 32% 30%, ${def.fillTop}, ${def.fillMid} 58%, ${def.fillBot})`;
    badge.style.borderColor = def.rim;
    img.src = TIER_LOGO_URLS[this.world.nextTier];
    nameEl.textContent = this.lang === 'zh' ? def.nameZh : def.nameEn;

    if (badge.animate) {
      badge.animate(
        [{ transform: 'scale(0.84)' }, { transform: 'scale(1.06)' }, { transform: 'scale(1)' }],
        { duration: 180, easing: 'ease-out' }
      );
    }
  }

  syncHud(bumpScore = false) {
    const scoreEl = $('scoreVal');
    scoreEl.textContent = this.world.score.toLocaleString();
    scoreEl.classList.toggle('long-score', scoreEl.textContent.length > 5);
    // Pure GPU compositor animation — zero forced layout reflow!
    if (bumpScore && scoreEl.animate) {
      scoreEl.animate(
        [
          { transform: 'scale(1)', color: '#2c1d11' },
          { transform: 'scale(1.16)', color: '#b45309' },
          { transform: 'scale(1)', color: '#2c1d11' },
        ],
        { duration: 170, easing: 'ease-out' }
      );
    }

    const best = Math.max(leaderboard.getBestScore(), this.world.score);
    $('bestVal').textContent = best.toLocaleString();
    $('agiCountVal').textContent = String(this.world.agiCount);
  }

  setQuip(text, mood = 'normal') {
    const textEl = $('quipText');
    if (textEl.textContent !== text) {
      textEl.textContent = text;
    }
    if (this.lastQuipMood !== mood) {
      this.lastQuipMood = mood;
      const bar = $('quipBar');
      bar.classList.toggle('hot', mood === 'hot');
      bar.classList.toggle('agi-hot', mood === 'agi');
    }
  }

  showCelebrateBanner(text) {
    const el = $('celebrateBanner');
    el.textContent = text;
    el.classList.remove('hidden');
    clearTimeout(this.celebrateTimer);
    this.celebrateTimer = setTimeout(() => el.classList.add('hidden'), 2600);
  }

  showToast(text) {
    const el = $('toast');
    el.textContent = text;
    el.classList.remove('hidden');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => el.classList.add('hidden'), 2400);
  }

  // ============================================================================
  // Physics Callbacks
  // ============================================================================
  handleDrop() {
    sound.playDrop();
    if (!this.hasDroppedOnce) {
      this.hasDroppedOnce = true;
      $('dragHint').classList.add('fade-out');
    }
    this.syncNextPreview();
    this.syncEvoTrack();
  }

  handleMerge({ tier, x, y, points, combo, isAgi }) {
    const def = TIERS[tier];
    this.renderer.spawnMergeFx(x, y, tier, points, combo, false);

    if (isAgi) {
      sound.playAgiFanfare();
      this.showCelebrateBanner(this.t().agiBanner);
      this.setQuip(this.lang === 'zh' ? def.quipZh : def.quipEn, 'agi');
    } else {
      sound.playMerge(tier, combo);
      const q = this.lang === 'zh' ? def.quipZh : def.quipEn;
      const prefix = combo >= 2 ? `🔥 x${combo} · ` : '';
      this.setQuip(`${prefix}${q}`, combo >= 3 || tier >= 8 ? 'hot' : 'normal');
    }

    leaderboard.updateLocalBest(this.world.score);
    this.syncHud(true);
    this.syncEvoTrack();
  }

  handleSupernova({ x, y, points, combo }) {
    this.renderer.spawnMergeFx(x, y, MAX_TIER, points, combo, true);
    sound.playSupernova();
    this.showCelebrateBanner(this.t().supernovaBanner);
    this.setQuip(this.t().supernovaBanner, 'agi');
    leaderboard.updateLocalBest(this.world.score);
    this.syncHud(true);
  }

  async handleGameOver(summary) {
    sound.playGameOver();
    this.isPointerDown = false;
    this.activePointerId = null;

    this.lastRunSummary = summary;
    this.lastSubmitResult = null;
    this.renderer.render(this.world, false);
    this.snapshotReady = this.renderer.captureSnapshot().then((blob) => {
      if (!blob || this.lastRunSummary !== summary) return null;
      const img = $('resSnapshotImg');
      img.src = URL.createObjectURL(blob);
      img.style.visibility = 'visible';
      return img.src;
    });
    this.openResultModal(summary);

    const submitRes = await leaderboard.submitRun(summary);
    if (this.lastRunSummary !== summary) return;
    this.lastSubmitResult = submitRes;
    this.refreshLiveTag();
    this.updateResultRankUi(submitRes);
  }

  // ============================================================================
  // Result Modal & Play-First Claim-Later Flow
  // ============================================================================
  openResultModal(summary) {
    const copy = this.t();
    const peakDef = TIERS[Math.min(summary.maxTier, MAX_TIER)];

    let title = copy.resTitleNormal;
    if (summary.agiCount > 0) title = copy.resTitleAgi;
    else if (summary.maxTier >= 9) title = copy.resTitleClose;

    $('resTitle').textContent = title;
    $('resSub').textContent = copy.pureBadge;

    $('resScoreNum').textContent = summary.score.toLocaleString();

    const peakOrb = $('resPeakOrb');
    peakOrb.style.background = `radial-gradient(circle at 32% 30%, ${peakDef.fillTop}, ${peakDef.fillMid} 58%, ${peakDef.fillBot})`;
    peakOrb.style.borderColor = peakDef.rim;
    $('resPeakImg').src = TIER_LOGO_URLS[peakDef.tier];
    $('resPeakName').textContent = this.lang === 'zh' ? peakDef.nameZh : peakDef.nameEn;

    $('resAgiNum').textContent = String(summary.agiCount);
    $('resComboNum').textContent = `x${Math.max(1, summary.maxCombo)}`;

    const savedName = leaderboard.getNickname();
    $('resClaimInput').value = savedName;
    $('resRankChip').textContent = this.lang === 'zh' ? '核验上榜中...' : 'Syncing...';
    $('resClaimHint').textContent = '';

    $('resultModal').classList.remove('hidden');
  }

  updateResultRankUi(res) {
    const copy = this.t();
    const chip = $('resRankChip');
    const hint = $('resClaimHint');

    if (!res) return;
    if (res.mode === 'live' && res.dailyRank) {
      chip.textContent = copy.claimRankFmt(res.dailyRank);
      if (res.dailyRank === 1) {
        hint.textContent = copy.claimTop1;
      } else if (res.dailyNextTarget) {
        hint.textContent = copy.claimGapFmt(res.dailyNextTarget.name, res.dailyNextTarget.gap);
      } else {
        hint.textContent = copy.claimSaved;
      }
    } else if (res.mode === 'live' && !res.claimed) {
      chip.textContent = this.lang === 'zh' ? '待填昵称上榜' : 'Enter name to rank';
      hint.textContent =
        this.lang === 'zh'
          ? '填完名字立刻入榜，可与好友实时 PK！'
          : 'Claim your nickname to appear live!';
    } else {
      chip.textContent = copy.localTag;
      hint.textContent =
        this.lang === 'zh'
          ? '当前离线暂存，联网后自动同步云端榜'
          : 'Saved locally · auto-syncs online';
    }
  }

  async handleClaimSubmit() {
    const input = $('resClaimInput');
    const btn = $('resClaimBtn');
    const raw = input.value.trim();
    if (!raw) {
      this.showToast(this.lang === 'zh' ? '先输入你的昵称或 X ID 哦' : 'Enter your nickname first');
      input.focus();
      return;
    }

    btn.disabled = true;
    const res = await leaderboard.claimNickname(raw);
    btn.disabled = false;

    if (!res.ok) {
      this.showToast(res.reason || '昵称无效');
      return;
    }

    this.lastSubmitResult = { ...(this.lastSubmitResult || {}), ...res, claimed: true };
    this.refreshLiveTag();
    this.updateResultRankUi(this.lastSubmitResult);
    this.showToast(
      res.mode === 'live'
        ? res.dailyRank
          ? this.lang === 'zh'
            ? `已上榜！当前今日第 ${res.dailyRank} 名`
            : `Ranked #${res.dailyRank} Today!`
          : this.lang === 'zh'
            ? '昵称已实时同步至全服榜！'
            : 'Synced to global leaderboard!'
        : this.lang === 'zh'
          ? '昵称已本机保存，联网后自动同步'
          : 'Saved locally · auto-syncs online'
    );
  }

  // ============================================================================
  // Viral X Share (1080×1350 Poster w/ Real Tank Snapshot + Tweet Text)
  // ============================================================================
  buildXShareText() {
    const s = this.lastRunSummary || this.world.getRunSummary();
    const peak = TIERS[Math.min(s.maxTier, MAX_TIER)];
    const rank = this.lastSubmitResult?.dailyRank;
    const url = window.location.origin + window.location.pathname;

    if (this.lang === 'en') {
      const rankLine = rank ? `🏆 Ranked #${rank} globally today!\n` : '';
      const hook =
        s.agiCount > 0
          ? `✨ SINGULARITY! I merged ${s.agiCount} Ultimate AGI in MERGE AGI!`
          : s.maxTier === 9
            ? `😭 Literally 1mm away from Ultimate AGI — stuck at NVIDIA H100!`
            : `💥 Pure physics, zero power-ups: ${s.score.toLocaleString()} pts (Peak: ${peak.nameEn})!`;
      return `${hook}\n${rankLine}Can you beat my score in this AI-meme Suika game?\nPlay instant 👉 ${url}\n#MergeAGI #AI`;
    }

    const rankLine = rank ? `🏆 实时全服今日第 ${rank} 名！\n` : '';
    const hook =
      s.agiCount > 0
        ? `✨ 奇点降临！纯物理无道具在《合成大 AGI》里合出了 ${s.agiCount} 颗终极 AGI！`
        : s.maxTier === 9
          ? `😭 血压拉满！差 1 毫米合出大 AGI，卡死在老黄 NVIDIA H100！`
          : s.maxTier === 5
            ? `💩 刚合出 Claude 大便就爆显存了！拿了 ${s.score.toLocaleString()} 分！`
            : `🔥 在 AI 圈《合成大 AGI》纯物理无道具打了 ${s.score.toLocaleString()} 分（最高合出 ${peak.nameZh}）！`;
    return `${hook}\n${rankLine}点开即玩、无广告，不服来冲全服榜 👉 ${url}\n#合成大AGI #AI小游戏`;
  }

  async handleShareX() {
    const s = this.lastRunSummary || this.world.getRunSummary();
    const text = this.buildXShareText();
    const snapshotDataUrl = await this.snapshotReady;
    if (s !== this.lastRunSummary) return;
    const posterUrl = await generateMergePoster({
      lang: this.lang,
      nickname: leaderboard.getNickname() || $('resClaimInput').value.trim(),
      score: s.score,
      maxTier: s.maxTier,
      agiCount: s.agiCount,
      maxCombo: s.maxCombo,
      dropCount: s.dropCount,
      rank: this.lastSubmitResult?.dailyRank || null,
      dateKey: getBeijingDateKey(),
      snapshotDataUrl,
    });
    if (s !== this.lastRunSummary) return;

    try {
      const a = document.createElement('a');
      a.href = posterUrl;
      a.download = `merge-agi-${s.score}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch {}

    this.showToast(this.t().posterSavedToast);
    const intentUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`;
    window.open(intentUrl, '_blank', 'noopener,noreferrer');
  }

  async handleCopyX() {
    const text = this.buildXShareText();
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    this.showToast(this.t().copiedToast);
  }

  // ============================================================================
  // Live Global Leaderboard Modal (pauses physics cleanly while browsing ranks)
  // ============================================================================
  async openLeaderboard(tab = 'daily') {
    this.isPaused = true;
    this.activeBoardTab = tab;
    $('boardModal').classList.remove('hidden');
    $('boardRenameBar').classList.add('hidden');
    this.highlightBoardTab(tab);
    await this.loadBoardTab(tab);
  }

  closeLeaderboard() {
    $('boardModal').classList.add('hidden');
    this.isPaused = false;
    this.startLoop();
  }

  highlightBoardTab(tab) {
    document.querySelectorAll('.board-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tab);
    });
  }

  async loadBoardTab(tab) {
    const listEl = $('boardList');
    const copy = this.t();
    listEl.innerHTML = `<div class="board-empty">${
      this.lang === 'zh' ? '实时同步全服榜中...' : 'Loading live leaderboard...'
    }</div>`;

    const data = await leaderboard.fetchBoard(tab);
    this.refreshLiveTag();

    const modeBadge = data.mode === 'live' ? copy.liveTag : copy.localTag;
    const statsInfo =
      this.lang === 'zh'
        ? `${modeBadge} · ${data.dateKey} · 今日 ${data.totalRuns || 0} 局 · 已合出 ${data.totalAgis || 0} 颗大 AGI`
        : `${modeBadge} · ${data.dateKey} · ${data.totalRuns || 0} runs · ${data.totalAgis || 0} AGIs forged`;
    $('boardMeta').textContent = statsInfo;

    const meBanner = $('boardMeBanner');
    if (data.me && data.me.claimed && data.me.rank && tab !== 'local') {
      meBanner.classList.remove('hidden');
      $('boardMeRank').textContent =
        this.lang === 'zh'
          ? `我的排名：第 ${data.me.rank} 名 · @${data.me.nickname} (${data.me.score.toLocaleString()}分)`
          : `You: #${data.me.rank} · @${data.me.nickname} (${data.me.score.toLocaleString()} pts)`;
      if (data.me.rank === 1) {
        $('boardMeGap').textContent = copy.claimTop1;
      } else if (data.me.nextTarget) {
        $('boardMeGap').textContent = copy.claimGapFmt(data.me.nextTarget.name, data.me.nextTarget.gap);
      } else {
        $('boardMeGap').textContent = copy.claimSaved;
      }
    } else if (leaderboard.getNickname() && tab !== 'local') {
      meBanner.classList.remove('hidden');
      $('boardMeRank').textContent = `@${leaderboard.getNickname()}`;
      $('boardMeGap').textContent =
        data.mode === 'local'
          ? this.lang === 'zh'
            ? `本机最高 ${leaderboard.getBestScore().toLocaleString()} 分 · 联网后自动上全服榜`
            : `Local best ${leaderboard.getBestScore().toLocaleString()} · auto-syncs online`
          : this.lang === 'zh'
            ? '完成一局即可入榜实时排行'
            : 'Finish a run to enter live ranks';
    } else {
      meBanner.classList.add('hidden');
    }

    if (!data.rows || data.rows.length === 0) {
      listEl.innerHTML = `<div class="board-empty">${tab === 'agi' ? copy.noAgiYet : copy.noRowsYet}</div>`;
      return;
    }

    listEl.innerHTML = '';
    data.rows.forEach((row) => {
      const def = TIERS[Math.min(Number(row.maxTier || 0), MAX_TIER)];
      const el = document.createElement('div');
      el.className = `board-row${row.isMe ? ' is-me' : ''}`;
      const rankClass = row.rank <= 3 ? ` top-${row.rank}` : '';
      const rankLabel =
        row.rank === 1 ? '🥇' : row.rank === 2 ? '🥈' : row.rank === 3 ? '🥉' : `#${row.rank}`;
      const peakText = this.lang === 'zh' ? def.nameZh : def.nameEn;
      const agiPill = row.agiCount > 0 ? ` · ✨AGI×${row.agiCount}` : '';
      const subText =
        this.lang === 'zh'
          ? `最高 ${peakText}${agiPill} · 连消 x${Math.max(1, row.maxCombo || 1)}`
          : `Peak ${peakText}${agiPill} · x${Math.max(1, row.maxCombo || 1)}`;

      el.innerHTML = `
        <div class="rank-num${rankClass}">${rankLabel}</div>
        <div class="row-tier-dot" style="background: radial-gradient(circle at 32% 30%, ${def.fillTop}, ${def.fillMid} 58%, ${def.fillBot}); border-color: ${def.rim};">
          <img crossorigin="anonymous" src="${TIER_LOGO_URLS[def.tier]}" alt="" />
        </div>
        <div class="row-main">
          <div class="row-name">${this.escapeHtml(row.name)}${row.isMe ? ' (我)' : ''}</div>
          <div class="row-sub">${this.escapeHtml(subText)}</div>
        </div>
        <div class="row-score">
          <strong>${Number(row.score || 0).toLocaleString()}</strong>
          <span>Lv.${def.level}</span>
        </div>
      `;
      listEl.appendChild(el);
    });
  }

  escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // ============================================================================
  // Restart (w/ Accidental Mid-Run Wipe Protection), Controls & 60 FPS Loop
  // ============================================================================
  requestRestart() {
    if (this.world.gameOver || !this.world.dropCount) {
      this.restartGame();
      return;
    }
    const dialog = $('restartDialog');
    const zh = this.lang === 'zh';
    const score = this.world.score.toLocaleString();
    $('restartTitle').textContent = zh ? '重开一局？' : 'Restart this game?';
    $('restartNote').textContent = zh
      ? `本局 ${score} 分的进度将清空，最高分会保留。`
      : `Your current score (${score}) will reset. Your best score stays.`;
    $('cancelRestart').textContent = zh ? '继续游戏' : 'Keep playing';
    $('confirmRestart').textContent = zh ? '确认重开' : 'Restart';
    if (!dialog.showModal) {
      if (window.confirm($('restartNote').textContent)) this.restartGame();
      return;
    }
    this.isPaused = true;
    this.isPointerDown = false;
    this.activePointerId = null;
    this.keysHeld.left = this.keysHeld.right = false;
    dialog.returnValue = 'cancel';
    dialog.showModal();
  }

  restartGame() {
    this.lastRunSummary = null;
    this.lastSubmitResult = null;
    this.snapshotReady = null;
    const snapshot = $('resSnapshotImg');
    if (snapshot.src) URL.revokeObjectURL(snapshot.src);
    snapshot.removeAttribute('src');
    snapshot.style.visibility = 'hidden';
    $('resultModal').classList.add('hidden');
    $('boardModal').classList.add('hidden');
    $('celebrateBanner').classList.add('hidden');
    this.isPaused = false;
    this.inDangerAlert = false;
    this.world.reset();
    this.renderer.clearFx();
    this.syncHud(false);
    this.syncNextPreview();
    this.syncEvoTrack();
    this.setQuip(this.openingTip());
    this.startLoop();
    leaderboard.startRunSession().then(() => this.refreshLiveTag());
  }

  clientXToTankX(clientX) {
    const rect = this.canvas.getBoundingClientRect();
    const scaleX = this.renderer.logicalW / Math.max(1, rect.width);
    return (clientX - rect.left) * scaleX - this.renderer.padX;
  }

  bindEvents() {
    this.canvas.addEventListener('pointerdown', (e) => {
      if (this.world.gameOver || this.isPaused) return;
      sound.ensureContext();
      this.isPointerDown = true;
      this.activePointerId = e.pointerId;
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch {}
      this.world.setAimX(this.clientXToTankX(e.clientX));
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (this.world.gameOver || this.isPaused) return;
      if (this.isPointerDown || e.pointerType === 'mouse') {
        this.world.setAimX(this.clientXToTankX(e.clientX));
      }
    });

    const releaseDrop = (e) => {
      if (!this.isPointerDown) return;
      if (this.activePointerId !== null && e.pointerId !== this.activePointerId) return;
      this.isPointerDown = false;
      this.activePointerId = null;
      if (this.world.gameOver || this.isPaused) return;
      const tankX = this.clientXToTankX(e.clientX);
      this.world.dropCurrent(tankX);
    };

    this.canvas.addEventListener('pointerup', releaseDrop);
    this.canvas.addEventListener('pointercancel', () => {
      this.isPointerDown = false;
      this.activePointerId = null;
    });

    window.addEventListener('keydown', (e) => {
      if ($('restartDialog').open || ['INPUT', 'TEXTAREA'].includes(e.target?.tagName)) return;
      if (!$('boardModal').classList.contains('hidden')) {
        if (e.key === 'Escape') this.closeLeaderboard();
        return;
      }
      if (!$('resultModal').classList.contains('hidden')) return;
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') this.keysHeld.left = true;
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') this.keysHeld.right = true;
      if (e.key === ' ' || e.key === 'ArrowDown' || e.key === 'Enter') {
        e.preventDefault();
        sound.ensureContext();
        this.world.dropCurrent();
      }
    });

    window.addEventListener('keyup', (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') this.keysHeld.left = false;
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') this.keysHeld.right = false;
    });

    // Pause animation loop cleanly when app goes to background (zero battery drain / hitch)
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.isPointerDown = false;
        this.activePointerId = null;
        this.stopLoop();
      } else {
        this.startLoop();
      }
    });

    $('btnLeaderboard').addEventListener('click', () => this.openLeaderboard('daily'));
    $('btnRestart').addEventListener('click', () => this.requestRestart());
    $('restartDialog').addEventListener('close', (event) => {
      this.isPaused = false;
      if (event.target.returnValue === 'restart') this.restartGame();
      else this.startLoop();
    });
    $('btnSound').addEventListener('click', () => {
      sound.toggleMute();
      this.updateSoundButton();
    });
    $('btnLang').addEventListener('click', () => {
      this.lang = this.lang === 'zh' ? 'en' : 'zh';
      localStorage.setItem('magi_lang', this.lang);
      this.applyLanguage();
    });

    $('resClaimBtn').addEventListener('click', () => this.handleClaimSubmit());
    $('resClaimInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.handleClaimSubmit();
    });
    $('btnShareX').addEventListener('click', () => this.handleShareX());
    $('btnCopyX').addEventListener('click', () => this.handleCopyX());
    $('btnPlayAgain').addEventListener('click', () => this.restartGame());
    $('btnResBoard').addEventListener('click', () => {
      $('resultModal').classList.add('hidden');
      this.openLeaderboard('daily');
    });

    $('btnCloseBoard').addEventListener('click', () => this.closeLeaderboard());
    $('boardModal').addEventListener('click', (e) => {
      if (e.target === $('boardModal')) this.closeLeaderboard();
    });
    document.querySelectorAll('.board-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeBoardTab = btn.dataset.tab;
        this.highlightBoardTab(this.activeBoardTab);
        this.loadBoardTab(this.activeBoardTab);
      });
    });

    $('btnBoardRename').addEventListener('click', () => {
      const bar = $('boardRenameBar');
      bar.classList.toggle('hidden');
      if (!bar.classList.contains('hidden')) {
        $('boardRenameInput').value = leaderboard.getNickname();
        $('boardRenameInput').focus();
      }
    });

    $('boardRenameSave').addEventListener('click', async () => {
      const raw = $('boardRenameInput').value.trim();
      const res = await leaderboard.claimNickname(raw);
      if (!res.ok) {
        this.showToast(res.reason || '昵称无效');
        return;
      }
      $('boardRenameBar').classList.add('hidden');
      this.showToast(this.lang === 'zh' ? '改名成功，历史最高分已保留！' : 'Renamed! Personal best kept.');
      this.loadBoardTab(this.activeBoardTab);
    });

    let resizeTimer = null;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        this.renderer.resize();
        if (this.isPaused || this.world.gameOver) this.renderer.render(this.world, false);
      }, 100);
    });
  }

  updateSoundButton() {
    $('btnSound').textContent = sound.muted ? '🔇' : '🔊';
  }

  applyLanguage() {
    const c = this.t();
    document.documentElement.lang = this.lang === 'zh' ? 'zh-CN' : 'en';
    $('btnLeaderboard').setAttribute('aria-label', c.rankBtn);
    $('btnLeaderboard').title = c.boardTitle;
    $('btnRestart').setAttribute('aria-label', c.restartBtn);
    $('btnRestart').title = c.restartBtn;
    for (const node of $('evoTrack').children) {
      const def = TIERS[node.dataset.tier];
      const name = this.lang === 'zh' ? def.nameZh : def.nameEn;
      node.querySelector('.evo-name').textContent = name;
      node.title = `${name} (Lv.${def.level})`;
    }
    if (!this.world.dropCount) this.setQuip(this.openingTip());
    $('gameTitle').textContent = c.gameTitle;
    $('gameSub').textContent = c.gameSub;
    $('txtRankBtn').textContent = c.rankBtn;
    $('txtRestartBtn').textContent = c.restartBtn;
    $('btnLang').textContent = this.lang === 'zh' ? 'EN' : '中';
    $('lblScore').textContent = c.scoreLabel;
    $('lblBest').textContent = c.bestLabel;
    $('lblNext').textContent = c.nextLabel;
    $('lblAgiCount').textContent = c.agiCountLabel;
    $('evoTitle').textContent = c.evoTitle;
    $('dragHint').textContent = c.dragHint;
    $('lblStatScore').textContent = c.statScore;
    $('lblStatMaxTier').textContent = c.statMaxTier;
    $('lblStatAgi').textContent = c.statAgi;
    $('lblStatCombo').textContent = c.statCombo;
    $('lblClaimTitle').textContent = c.claimTitle;
    $('resClaimInput').placeholder = c.claimPlaceholder;
    $('resClaimBtn').textContent = c.claimBtn;
    $('btnShareX').textContent = c.shareX;
    $('btnCopyX').textContent = c.copyX;
    $('btnPlayAgain').textContent = c.playAgain;
    $('btnResBoard').textContent = c.viewBoard;
    $('resSnapCaption').textContent = this.lang === 'zh' ? '📸 阵亡现场实拍' : '📸 Live Snapshot';
    $('boardTitle').textContent = c.boardTitle;
    $('tabDaily').textContent = c.tabDaily;
    $('tabAll').textContent = c.tabAll;
    $('tabAgi').textContent = c.tabAgi;
    $('tabLocal').textContent = c.tabLocal;
    $('btnBoardRename').textContent = c.editName;
    this.refreshLiveTag();
    this.syncNextPreview();
  }

  loop(ts) {
    this.rafId = null;
    const dt = Math.min(0.05, Math.max(0.001, (ts - this.lastFrameTs) / 1000));
    this.lastFrameTs = ts;

    if (!this.isPaused) {
      const wasOver = this.world.gameOver;
      if (!wasOver) {
        const keySpeed = 290;
        if (this.keysHeld.left) this.world.setAimX(this.world.aimX - keySpeed * dt);
        if (this.keysHeld.right) this.world.setAimX(this.world.aimX + keySpeed * dt);
      }

      this.world.step(dt);
      this.renderer.updateFx(dt);

      if (!this.world.gameOver && this.world.dangerSec > 0.35) {
        sound.playDangerTick();
        if (!this.inDangerAlert) {
          this.inDangerAlert = true;
          this.setQuip(this.t().dangerAlert, 'hot');
        }
      } else if (this.inDangerAlert) {
        this.inDangerAlert = false;
        this.setQuip(this.t().pureBadge, 'normal');
      }

      // The transition frame was already drawn by handleGameOver. Let any
      // remaining particles and score popups finish before sleeping.
      if (!this.world.gameOver || wasOver) this.renderer.render(this.world, this.isPointerDown);
      if (!this.world.gameOver || this.renderer.hasActiveFx()) {
        this.rafId = requestAnimationFrame(this.onFrame);
      }
    }
  }
}

new MergeAgiApp();
