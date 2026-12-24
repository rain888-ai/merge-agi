// ============================================================================
// 《合成大 AGI · MERGE AGI》 — Zero-Leak Web Audio API Tactile Synth Engine
// Ascending pentatonic merge chimes · Soft jelly bounce · Redline heartbeat · AGI Fanfare
// ============================================================================

class MergeAudio {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.muted = localStorage.getItem('magi_muted') === '1';
    this.pageHidden = false;
    this.lastBounceMs = 0;
    this.lastDangerMs = 0;

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        this.pageHidden = document.hidden;
        if (!this.ctx) return;
        if (document.hidden) {
          this.ctx.suspend().catch(() => {});
        } else if (!this.muted) {
          this.ctx.resume().catch(() => {});
        }
      });
    }
  }

  ensureContext() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.78;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended' && !this.pageHidden) {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  toggleMute() {
    this.muted = !this.muted;
    localStorage.setItem('magi_muted', this.muted ? '1' : '0');
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.78, this.ctx.currentTime, 0.02);
    }
    if (!this.muted) {
      this.ensureContext();
      this.playDrop();
    }
    return this.muted;
  }

  tone(freq, type, startTime, dur, gainPeak, endFreq = null) {
    if (!this.ctx || !this.masterGain || this.pageHidden || this.muted) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(24, endFreq), startTime + dur);
    }
    g.gain.setValueAtTime(0.0001, startTime);
    g.gain.linearRampToValueAtTime(gainPeak, startTime + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.onended = () => {
      try {
        osc.disconnect();
        g.disconnect();
      } catch {
        // already disconnected
      }
    };
    osc.start(startTime);
    osc.stop(startTime + dur + 0.02);
  }

  playDrop() {
    if (this.muted || this.pageHidden) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    this.tone(540, 'sine', t, 0.07, 0.14, 340);
  }

  playBounce(intensity = 0.5) {
    if (this.muted || this.pageHidden) return;
    const now = performance.now();
    if (now - this.lastBounceMs < 55) return;
    this.lastBounceMs = now;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const vol = Math.max(0.03, Math.min(0.14, intensity * 0.14));
    this.tone(240 + intensity * 120, 'sine', t, 0.055, vol, 145);
  }

  // Juicy pitch-escalating jelly pop chime — scales by BOTH tier & chain combo!
  playMerge(tier, combo = 1) {
    if (this.muted || this.pageHidden) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    // Bright C-major pentatonic climb across tiers + combo boost
    const semitones = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
    const baseSemi = semitones[Math.min(tier, semitones.length - 1)];
    const comboBoost = Math.min(combo - 1, 5) * 1.5;
    const root = 330 * Math.pow(2, (baseSemi + comboBoost) / 12);

    // Bubble "bloop" + sparkling harmonic bell
    this.tone(root * 0.72, 'sine', t, 0.085, 0.22, root * 1.18);
    this.tone(root, 'triangle', t + 0.025, 0.18, 0.20, root * 1.02);
    this.tone(root * 1.5, 'sine', t + 0.04, 0.15, 0.10);
    if (combo >= 2) {
      this.tone(root * 2, 'sine', t + 0.07, 0.19, 0.11);
    }

    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      try {
        navigator.vibrate(tier >= 6 ? 24 : 12);
      } catch {
        // ignore unsupported browsers
      }
    }
  }

  playAgiFanfare() {
    if (this.muted || this.pageHidden) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98];
    notes.forEach((f, idx) => {
      this.tone(f, 'triangle', t + idx * 0.07, 0.34, 0.20);
      this.tone(f * 1.5, 'sine', t + idx * 0.07, 0.22, 0.07);
    });
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      try {
        navigator.vibrate([30, 40, 60]);
      } catch {}
    }
  }

  playSupernova() {
    if (this.muted || this.pageHidden) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    this.tone(220, 'sine', t, 0.32, 0.26, 880);
    const chord = [523.25, 659.25, 783.99, 987.77, 1318.5, 1567.98, 2093];
    chord.forEach((f, i) => {
      this.tone(f, 'triangle', t + 0.04 + i * 0.045, 0.42, 0.16);
    });
  }

  playDangerTick() {
    if (this.muted || this.pageHidden) return;
    const now = performance.now();
    if (now - this.lastDangerMs < 480) return;
    this.lastDangerMs = now;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    this.tone(720, 'sine', t, 0.07, 0.11, 560);
  }

  playGameOver() {
    if (this.muted || this.pageHidden) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    this.tone(440, 'triangle', t, 0.18, 0.16, 370);
    this.tone(349.23, 'triangle', t + 0.18, 0.20, 0.16, 293.66);
    this.tone(261.63, 'sine', t + 0.38, 0.44, 0.18, 174.61);
  }
}

export const sound = new MergeAudio();
