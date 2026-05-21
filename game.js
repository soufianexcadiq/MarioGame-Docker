"use strict";

(() => {
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");
  const overlay = document.getElementById("overlay");
  const overlayTitle = document.getElementById("overlayTitle");
  const overlayText = document.getElementById("overlayText");
  const primaryAction = document.getElementById("primaryAction");
  const soundButton = document.getElementById("soundButton");
  const pauseButton = document.getElementById("pauseButton");
  const restartButton = document.getElementById("restartButton");
  const scoreValue = document.getElementById("scoreValue");
  const coinValue = document.getElementById("coinValue");
  const lifeValue = document.getElementById("lifeValue");
  const powerValue = document.getElementById("powerValue");

  const VIEW_W = canvas.width;
  const VIEW_H = canvas.height;
  const TILE = 48;
  const GRAVITY = 1900;
  const FRICTION = 0.83;
  const SOLID_TILES = new Set(["g", "d", "b", "q", "u", "p"]);
  const keys = new Set();
  const input = { left: false, right: false, jump: false, run: false, fire: false };
  const pointerMap = new Map();

  let level;
  let player;
  let cameraX = 0;
  let cameraY = 36;
  let state = "menu";
  let lastTime = 0;
  let score = 0;
  let coins = 0;
  let lives = 3;
  let particles = [];
  let fireballs = [];
  let floaters = [];
  let musicStarted = false;

  class AudioEngine {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.muted = false;
      this.timer = null;
      this.step = 0;
      this.theme = [262, 330, 392, 523, 392, 330, 294, 349, 440, 587, 440, 349];
    }

    unlock() {
      if (!this.ctx) {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (AudioContext) {
          this.ctx = new AudioContext();
          const compressor = this.ctx.createDynamicsCompressor();
          compressor.threshold.value = -26;
          compressor.knee.value = 18;
          compressor.ratio.value = 7;
          compressor.attack.value = 0.004;
          compressor.release.value = 0.18;
          this.master = this.ctx.createGain();
          this.master.gain.value = 0.72;
          this.master.connect(compressor);
          compressor.connect(this.ctx.destination);
        }
      }

      if (this.ctx && this.ctx.state === "suspended") {
        this.ctx.resume();
      }
    }

    setMuted(value) {
      this.muted = value;
      if (value) {
        this.stopMusic();
      } else if (state === "playing") {
        this.startMusic();
      }
    }

    output() {
      return this.master || this.ctx.destination;
    }

    tone(freq, duration, type = "square", gain = 0.06, slide = 0, delay = 0) {
      if (!this.ctx || this.muted) return;
      const now = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const vol = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (slide) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), now + duration);
      }
      vol.gain.setValueAtTime(0.0001, now);
      vol.gain.exponentialRampToValueAtTime(gain, now + 0.015);
      vol.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(vol);
      vol.connect(this.output());
      osc.start(now);
      osc.stop(now + duration + 0.03);
    }

    noise(duration, gain = 0.035, filterFreq = 1200, delay = 0) {
      if (!this.ctx || this.muted) return;
      const now = this.ctx.currentTime + delay;
      const length = Math.max(1, Math.floor(this.ctx.sampleRate * duration));
      const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const channel = buffer.getChannelData(0);
      for (let i = 0; i < length; i += 1) {
        const fade = 1 - i / length;
        channel[i] = (Math.random() * 2 - 1) * fade;
      }

      const source = this.ctx.createBufferSource();
      const filter = this.ctx.createBiquadFilter();
      const vol = this.ctx.createGain();
      source.buffer = buffer;
      filter.type = "bandpass";
      filter.frequency.value = filterFreq;
      filter.Q.value = 1.6;
      vol.gain.setValueAtTime(gain, now);
      vol.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      source.connect(filter);
      filter.connect(vol);
      vol.connect(this.output());
      source.start(now);
      source.stop(now + duration);
    }

    sfx(name) {
      if (this.muted) return;
      this.unlock();
      const play = {
        jump: () => {
          this.tone(196, 0.12, "square", 0.04, 410);
          this.tone(494, 0.09, "triangle", 0.03, 180, 0.05);
          this.noise(0.035, 0.012, 2600);
        },
        coin: () => {
          this.tone(988, 0.055, "sine", 0.05, 90);
          this.tone(1319, 0.07, "triangle", 0.045, 120, 0.045);
          this.tone(1760, 0.06, "sine", 0.026, 0, 0.095);
        },
        power: () => {
          [262, 330, 392, 523, 659, 784].forEach((freq, index) => {
            this.tone(freq, 0.105, index % 2 ? "triangle" : "square", 0.035, 0, index * 0.045);
          });
        },
        stomp: () => {
          this.tone(150, 0.11, "triangle", 0.055, -70);
          this.noise(0.06, 0.025, 650);
        },
        hurt: () => {
          this.tone(220, 0.13, "sawtooth", 0.055, -110);
          this.tone(147, 0.16, "sawtooth", 0.05, -80, 0.08);
          this.noise(0.12, 0.022, 420, 0.02);
        },
        fire: () => {
          this.tone(620, 0.065, "square", 0.035, -120);
          this.tone(980, 0.045, "sine", 0.026, 0, 0.025);
          this.noise(0.055, 0.012, 5200);
        },
        win: () => {
          [392, 523, 659, 784, 1047, 1319].forEach((freq, index) => {
            this.tone(freq, 0.15, "triangle", 0.048, 0, index * 0.1);
            this.tone(freq / 2, 0.16, "sine", 0.016, 0, index * 0.1);
          });
        }
      };
      if (play[name]) play[name]();
    }

    startMusic() {
      if (!this.ctx || this.muted || this.timer) return;
      this.timer = setInterval(() => {
        if (state !== "playing") return;
        const freq = this.theme[this.step % this.theme.length];
        const bass = freq / 2;
        const brightBeat = this.step % 4 === 0;
        this.tone(freq, 0.115, brightBeat ? "square" : "triangle", 0.014);
        this.tone(freq * 2, 0.045, "sine", 0.006, 0, 0.018);
        if (this.step % 2 === 0) this.tone(bass, 0.18, "triangle", 0.014);
        if (this.step % 8 === 4) this.noise(0.035, 0.004, 7800);
        this.step += 1;
      }, 145);
    }

    stopMusic() {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  const audio = new AudioEngine();

  function buildLevel() {
    const rows = 12;
    const cols = 182;
    const tiles = Array.from({ length: rows }, () => Array(cols).fill("."));
    const gaps = [
      [24, 27],
      [55, 58],
      [88, 91],
      [128, 132]
    ];

    const inGap = (col) => gaps.some(([start, end]) => col >= start && col <= end);
    for (let col = 0; col < cols; col += 1) {
      if (!inGap(col)) {
        tiles[10][col] = "g";
        tiles[11][col] = "d";
      }
    }

    [
      [12, 17, 7],
      [31, 37, 7],
      [43, 48, 6],
      [63, 70, 7],
      [76, 83, 5],
      [96, 102, 7],
      [110, 118, 6],
      [137, 146, 7],
      [153, 162, 5]
    ].forEach(([start, end, row]) => {
      for (let col = start; col <= end; col += 1) tiles[row][col] = "b";
    });

    [8, 15, 34, 46, 67, 81, 99, 115, 141, 158].forEach((col) => {
      tiles[6][col] = "q";
    });

    [
      [21, 2],
      [52, 3],
      [74, 2],
      [106, 3],
      [124, 2],
      [150, 3]
    ].forEach(([col, height]) => {
      for (let row = 10 - height; row < 10; row += 1) {
        tiles[row][col] = "p";
        tiles[row][col + 1] = "p";
      }
    });

    const coinCols = [5, 6, 13, 14, 16, 33, 35, 44, 45, 47, 64, 66, 68, 79, 81, 98, 100, 112, 114, 116, 140, 142, 144, 156, 158, 160];
    const coins = coinCols.map((col, index) => ({
      x: col * TILE + TILE / 2,
      y: (index % 3 === 0 ? 5 : 4) * TILE + 22,
      radius: 11,
      collected: false,
      phase: index * 0.65
    }));

    const enemies = [18, 40, 61, 72, 94, 121, 135, 148, 166].map((col, index) => ({
      x: col * TILE,
      y: 360,
      w: 34,
      h: 30,
      vx: index % 2 === 0 ? -70 : 70,
      vy: 0,
      alive: true,
      squashed: 0,
      onGround: false,
      kind: index % 3
    }));

    return {
      rows,
      cols,
      width: cols * TILE,
      height: rows * TILE,
      tiles,
      coins,
      enemies,
      powerups: [],
      flag: { x: 174 * TILE, y: 250, h: 230 },
      time: 0
    };
  }

  function resetPlayer(toCheckpoint = false) {
    const startX = toCheckpoint && player ? player.checkpointX : 96;
    player = {
      x: startX,
      y: 280,
      w: 32,
      h: 42,
      vx: 0,
      vy: 0,
      facing: 1,
      onGround: false,
      coyote: 0,
      jumpHeld: false,
      fireHeld: false,
      invincible: 0,
      power: "small",
      fireCooldown: 0,
      checkpointX: startX,
      runFrame: 0
    };
  }

  function newGame() {
    level = buildLevel();
    score = 0;
    coins = 0;
    lives = 3;
    particles = [];
    fireballs = [];
    floaters = [];
    resetPlayer(false);
    cameraX = 0;
    state = "playing";
    setOverlay(false);
    updateHud();
    audio.unlock();
    audio.startMusic();
    musicStarted = true;
  }

  function setOverlay(visible, title = "", text = "", buttonText = "Start Game") {
    overlay.hidden = !visible;
    if (visible) {
      overlayTitle.textContent = title;
      overlayText.textContent = text;
      primaryAction.textContent = buttonText;
    }
  }

  function pauseGame() {
    if (state === "playing") {
      state = "paused";
      audio.stopMusic();
      setOverlay(true, "Paused", "Catch your breath, then jump back in.", "Resume");
    } else if (state === "paused") {
      state = "playing";
      setOverlay(false);
      audio.startMusic();
    }
    updateHud();
  }

  function updateHud() {
    scoreValue.textContent = score.toString();
    coinValue.textContent = coins.toString();
    lifeValue.textContent = lives.toString();
    powerValue.textContent = player ? player.power[0].toUpperCase() + player.power.slice(1) : "Small";
    soundButton.textContent = audio.muted ? "Sound Off" : "Sound On";
    pauseButton.textContent = state === "paused" ? "Resume" : "Pause";
  }

  function getTile(col, row) {
    if (!level || col < 0 || row < 0 || col >= level.cols) return "g";
    if (row >= level.rows) return ".";
    return level.tiles[row][col];
  }

  function setTile(col, row, value) {
    if (col >= 0 && row >= 0 && col < level.cols && row < level.rows) {
      level.tiles[row][col] = value;
    }
  }

  function rectsOverlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  function solidAt(col, row) {
    return SOLID_TILES.has(getTile(col, row));
  }

  function eachSolidTileInRect(rect, callback) {
    const left = Math.floor(rect.x / TILE);
    const right = Math.floor((rect.x + rect.w - 1) / TILE);
    const top = Math.floor(rect.y / TILE);
    const bottom = Math.floor((rect.y + rect.h - 1) / TILE);

    for (let row = top; row <= bottom; row += 1) {
      for (let col = left; col <= right; col += 1) {
        if (solidAt(col, row)) {
          callback(col, row, getTile(col, row));
        }
      }
    }
  }

  function moveActor(actor, dt, options = {}) {
    actor.vy += GRAVITY * dt;
    actor.x += actor.vx * dt;

    eachSolidTileInRect(actor, (col, row) => {
      const tileX = col * TILE;
      if (actor.vx > 0) actor.x = tileX - actor.w - 0.01;
      if (actor.vx < 0) actor.x = tileX + TILE + 0.01;
      if (options.turnOnWall) actor.vx *= -1;
      else actor.vx = 0;
    });

    actor.y += actor.vy * dt;
    actor.onGround = false;
    let hitCeiling = null;

    eachSolidTileInRect(actor, (col, row, tile) => {
      const tileY = row * TILE;
      if (actor.vy > 0) {
        actor.y = tileY - actor.h - 0.01;
        actor.vy = 0;
        actor.onGround = true;
      } else if (actor.vy < 0) {
        actor.y = tileY + TILE + 0.01;
        actor.vy = 0;
        hitCeiling = { col, row, tile };
      }
    });

    if (hitCeiling && options.onCeiling) {
      options.onCeiling(hitCeiling.col, hitCeiling.row, hitCeiling.tile);
    }
  }

  function handleBlockHit(col, row, tile) {
    if (tile === "q") {
      setTile(col, row, "u");
      const type = (col + row) % 3 === 0 ? "flower" : "mushroom";
      level.powerups.push({
        x: col * TILE + 8,
        y: row * TILE - 12,
        w: 32,
        h: 32,
        vx: type === "mushroom" ? 60 : 0,
        vy: -220,
        type,
        onGround: false
      });
      spawnParticles(col * TILE + TILE / 2, row * TILE, type === "flower" ? "#ff6f61" : "#ffd24a", 16);
      addFloater(col * TILE + 12, row * TILE - 12, type === "flower" ? "Flower" : "Power");
      audio.sfx("power");
    } else if (tile === "b") {
      if (player.power !== "small") {
        setTile(col, row, ".");
        score += 50;
        spawnParticles(col * TILE + TILE / 2, row * TILE + 20, "#b66a36", 22);
      } else {
        spawnParticles(col * TILE + TILE / 2, row * TILE, "#f0c06a", 8);
      }
    }
  }

  function collectCoin(coin) {
    coin.collected = true;
    coins += 1;
    score += 100;
    addFloater(coin.x - 14, coin.y - 22, "+100");
    spawnParticles(coin.x, coin.y, "#ffd24a", 14);
    audio.sfx("coin");
  }

  function powerUp(type) {
    if (type === "flower") {
      player.power = "fire";
    } else if (player.power === "small") {
      const feet = player.y + player.h;
      player.power = "big";
      player.h = 58;
      player.y = feet - player.h;
    }
    score += 500;
    player.invincible = 1.4;
    addFloater(player.x, player.y - 18, type === "flower" ? "Fire" : "Big");
    spawnParticles(player.x + player.w / 2, player.y + player.h / 2, type === "flower" ? "#ff6f61" : "#42c96f", 24);
    audio.sfx("power");
  }

  function hurtPlayer() {
    if (player.invincible > 0 || state !== "playing") return;
    audio.sfx("hurt");
    spawnParticles(player.x + player.w / 2, player.y + player.h / 2, "#e84838", 18);

    if (player.power === "fire") {
      player.power = "big";
      player.invincible = 1.8;
      return;
    }

    if (player.power === "big") {
      const feet = player.y + player.h;
      player.power = "small";
      player.h = 42;
      player.y = feet - player.h;
      player.invincible = 1.8;
      return;
    }

    lives -= 1;
    updateHud();
    if (lives <= 0) {
      state = "gameover";
      audio.stopMusic();
      setOverlay(true, "Game Over", `Final score: ${score}`, "Try Again");
    } else {
      resetPlayer(true);
      player.invincible = 1.6;
    }
  }

  function stompEnemy(enemy) {
    enemy.alive = false;
    enemy.squashed = 0.3;
    player.vy = -560;
    score += 250;
    addFloater(enemy.x, enemy.y - 16, "+250");
    spawnParticles(enemy.x + enemy.w / 2, enemy.y + enemy.h / 2, "#f2d17b", 16);
    audio.sfx("stomp");
  }

  function shootFireball() {
    if (player.power !== "fire" || player.fireCooldown > 0) return;
    fireballs.push({
      x: player.x + (player.facing > 0 ? player.w : -10),
      y: player.y + player.h * 0.45,
      w: 14,
      h: 14,
      vx: player.facing * 560,
      vy: -120,
      onGround: false,
      life: 1.8
    });
    player.fireCooldown = 0.28;
    audio.sfx("fire");
  }

  function addFloater(x, y, text) {
    floaters.push({ x, y, text, life: 0.9 });
  }

  function spawnParticles(x, y, color, count) {
    for (let i = 0; i < count; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 70 + Math.random() * 260;
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 80,
        life: 0.45 + Math.random() * 0.45,
        maxLife: 0.9,
        size: 3 + Math.random() * 5,
        color
      });
    }
  }

  function readInput() {
    input.left = keys.has("ArrowLeft") || keys.has("a");
    input.right = keys.has("ArrowRight") || keys.has("d");
    input.jump = keys.has(" ") || keys.has("ArrowUp") || keys.has("w");
    input.run = keys.has("Shift");
    input.fire = keys.has("f");

    pointerMap.forEach((value, control) => {
      if (value) input[control] = true;
    });
  }

  function updatePlayer(dt) {
    readInput();
    const accel = input.run ? 2100 : 1600;
    const maxSpeed = input.run ? 360 : 245;

    if (input.left) {
      player.vx -= accel * dt;
      player.facing = -1;
    }
    if (input.right) {
      player.vx += accel * dt;
      player.facing = 1;
    }
    if (!input.left && !input.right && player.onGround) {
      player.vx *= FRICTION;
      if (Math.abs(player.vx) < 8) player.vx = 0;
    }

    player.vx = Math.max(-maxSpeed, Math.min(maxSpeed, player.vx));
    player.coyote = player.onGround ? 0.11 : Math.max(0, player.coyote - dt);

    if (input.jump && !player.jumpHeld && player.coyote > 0) {
      player.vy = -760;
      player.onGround = false;
      player.coyote = 0;
      spawnParticles(player.x + player.w / 2, player.y + player.h, "#ffffff", 8);
      audio.sfx("jump");
    }

    if (!input.jump && player.vy < -220) {
      player.vy += 2300 * dt;
    }

    if (input.fire && !player.fireHeld) shootFireball();
    player.jumpHeld = input.jump;
    player.fireHeld = input.fire;
    player.invincible = Math.max(0, player.invincible - dt);
    player.fireCooldown = Math.max(0, player.fireCooldown - dt);
    player.runFrame += Math.abs(player.vx) * dt * 0.05;

    moveActor(player, dt, { onCeiling: handleBlockHit });

    if (player.x < 0) {
      player.x = 0;
      player.vx = 0;
    }

    if (player.x > player.checkpointX + 1600) {
      player.checkpointX = player.x - 240;
    }

    if (player.y > level.height + 120) {
      hurtPlayer();
    }

    if (player.x + player.w > level.flag.x) {
      winGame();
    }
  }

  function updateWorld(dt) {
    level.time += dt;
    updatePlayer(dt);

    level.coins.forEach((coin) => {
      if (!coin.collected && rectsOverlap(player, {
        x: coin.x - coin.radius,
        y: coin.y - coin.radius,
        w: coin.radius * 2,
        h: coin.radius * 2
      })) {
        collectCoin(coin);
      }
    });

    level.enemies.forEach((enemy) => {
      if (enemy.squashed > 0) {
        enemy.squashed -= dt;
        return;
      }
      if (!enemy.alive) return;
      moveActor(enemy, dt, { turnOnWall: true });

      const aheadCol = Math.floor((enemy.x + (enemy.vx > 0 ? enemy.w + 4 : -4)) / TILE);
      const footRow = Math.floor((enemy.y + enemy.h + 6) / TILE);
      if (!solidAt(aheadCol, footRow)) enemy.vx *= -1;

      if (rectsOverlap(player, enemy)) {
        const playerWasAbove = player.vy > 0 && player.y + player.h - enemy.y < 22;
        if (playerWasAbove) stompEnemy(enemy);
        else hurtPlayer();
      }
    });

    level.powerups.forEach((item) => {
      if (item.collected) return;
      moveActor(item, dt, { turnOnWall: item.type === "mushroom" });
      if (rectsOverlap(player, item)) {
        item.collected = true;
        powerUp(item.type);
      }
    });

    fireballs.forEach((ball) => {
      ball.life -= dt;
      moveActor(ball, dt);
      if (ball.onGround) ball.vy = -360;
      spawnParticles(ball.x + ball.w / 2, ball.y + ball.h / 2, "#ffb347", 1);

      level.enemies.forEach((enemy) => {
        if (enemy.alive && rectsOverlap(ball, enemy)) {
          enemy.alive = false;
          enemy.squashed = 0.2;
          ball.life = 0;
          score += 200;
          spawnParticles(enemy.x + enemy.w / 2, enemy.y + enemy.h / 2, "#ff6f61", 16);
          addFloater(enemy.x, enemy.y - 14, "+200");
        }
      });
    });
    fireballs = fireballs.filter((ball) => ball.life > 0 && ball.x > cameraX - 200 && ball.x < cameraX + VIEW_W + 260);

    particles.forEach((p) => {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += GRAVITY * 0.55 * dt;
    });
    particles = particles.filter((p) => p.life > 0);

    floaters.forEach((floater) => {
      floater.life -= dt;
      floater.y -= 34 * dt;
    });
    floaters = floaters.filter((floater) => floater.life > 0);

    cameraX = Math.max(0, Math.min(level.width - VIEW_W, player.x - VIEW_W * 0.4));
    updateHud();
  }

  function winGame() {
    if (state !== "playing") return;
    state = "win";
    audio.stopMusic();
    audio.sfx("win");
    for (let i = 0; i < 7; i += 1) {
      setTimeout(() => spawnParticles(level.flag.x + 30, 120 + Math.random() * 170, ["#ffd24a", "#42c96f", "#4fb8ff", "#ff6f61"][i % 4], 26), i * 130);
    }
    setOverlay(true, "Course Clear", `Score: ${score} | Coins: ${coins}`, "Play Again");
  }

  function update(dt) {
    if (state === "playing") updateWorld(dt);
  }

  function roundRectPath(x, y, w, h, radius) {
    const r = Math.min(radius, Math.abs(w) / 2, Math.abs(h) / 2);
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

  function fillRoundRect(x, y, w, h, radius, style) {
    ctx.fillStyle = style;
    roundRectPath(x, y, w, h, radius);
    ctx.fill();
  }

  function strokeRoundRect(x, y, w, h, radius, style, width = 2) {
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    roundRectPath(x, y, w, h, radius);
    ctx.stroke();
  }

  function drawStar(x, y, outer, inner, points, style) {
    ctx.fillStyle = style;
    ctx.beginPath();
    for (let i = 0; i < points * 2; i += 1) {
      const angle = -Math.PI / 2 + (i * Math.PI) / points;
      const radius = i % 2 === 0 ? outer : inner;
      const px = x + Math.cos(angle) * radius;
      const py = y + Math.sin(angle) * radius;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  }

  function drawBackground() {
    const sky = ctx.createLinearGradient(0, 0, 0, VIEW_H);
    sky.addColorStop(0, "#78d5ff");
    sky.addColorStop(0.58, "#c7efff");
    sky.addColorStop(1, "#f9d98d");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);

    ctx.save();
    ctx.translate(-cameraX * 0.18, 0);
    for (let i = 0; i < 14; i += 1) {
      const x = i * 280 + 60;
      const y = 70 + (i % 3) * 32;
      drawCloud(x, y, 1 + (i % 2) * 0.25);
    }
    ctx.restore();

    ctx.save();
    ctx.translate(-cameraX * 0.34, 0);
    for (let i = 0; i < 18; i += 1) {
      const x = i * 220 - 80;
      const h = 105 + (i % 4) * 32;
      ctx.fillStyle = i % 2 ? "#45b56a" : "#3aa362";
      ctx.beginPath();
      ctx.moveTo(x, VIEW_H - 36);
      ctx.lineTo(x + 120, VIEW_H - h);
      ctx.lineTo(x + 250, VIEW_H - 36);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  function drawCloud(x, y, scale) {
    ctx.fillStyle = "rgba(255, 255, 255, 0.88)";
    ctx.beginPath();
    ctx.ellipse(x, y + 18, 34 * scale, 19 * scale, 0, 0, Math.PI * 2);
    ctx.ellipse(x + 33 * scale, y + 12, 29 * scale, 24 * scale, 0, 0, Math.PI * 2);
    ctx.ellipse(x + 68 * scale, y + 20, 38 * scale, 20 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawTiles() {
    const startCol = Math.max(0, Math.floor(cameraX / TILE) - 1);
    const endCol = Math.min(level.cols - 1, Math.ceil((cameraX + VIEW_W) / TILE) + 1);

    for (let row = 0; row < level.rows; row += 1) {
      for (let col = startCol; col <= endCol; col += 1) {
        const tile = getTile(col, row);
        if (tile === ".") continue;
        const x = col * TILE - cameraX;
        const y = row * TILE - cameraY;
        drawTile(tile, x, y, col, row);
      }
    }
  }

  function drawTile(tile, x, y, col, row) {
    if (tile === "g") {
      const grass = ctx.createLinearGradient(x, y, x, y + TILE);
      grass.addColorStop(0, "#6bd74f");
      grass.addColorStop(0.24, "#38a94c");
      grass.addColorStop(1, "#287d3d");
      ctx.fillStyle = grass;
      ctx.fillRect(x, y, TILE, TILE);
      ctx.fillStyle = "#235f35";
      ctx.fillRect(x, y + 12, TILE, TILE - 12);
      ctx.fillStyle = "#75df58";
      ctx.fillRect(x, y, TILE, 9);
      ctx.fillStyle = "rgba(255,255,255,0.22)";
      for (let blade = 0; blade < 4; blade += 1) {
        const bx = x + 6 + blade * 11 + ((col + blade) % 3);
        ctx.fillRect(bx, y + 2, 3, 8 + ((col + row + blade) % 4));
      }
    } else if (tile === "d") {
      const dirt = ctx.createLinearGradient(x, y, x + TILE, y + TILE);
      dirt.addColorStop(0, "#a66a32");
      dirt.addColorStop(0.5, "#70411f");
      dirt.addColorStop(1, "#4d2f1b");
      ctx.fillStyle = dirt;
      ctx.fillRect(x, y, TILE, TILE);
      ctx.strokeStyle = "rgba(0,0,0,0.18)";
      ctx.strokeRect(x + 0.5, y + 0.5, TILE - 1, TILE - 1);
      ctx.fillStyle = "rgba(230, 172, 91, 0.5)";
      for (let i = 0; i < 4; i += 1) ctx.fillRect(x + i * 12, y + ((row + col + i) % 4) * 10, 6, 4);
    } else if (tile === "b") {
      const brick = ctx.createLinearGradient(x, y, x, y + TILE);
      brick.addColorStop(0, "#d58a4d");
      brick.addColorStop(0.55, "#a85a2e");
      brick.addColorStop(1, "#6b321f");
      ctx.fillStyle = brick;
      ctx.fillRect(x, y, TILE, TILE);
      ctx.strokeStyle = "#7d4124";
      ctx.lineWidth = 3;
      ctx.strokeRect(x + 1.5, y + 1.5, TILE - 3, TILE - 3);
      ctx.strokeStyle = "rgba(255, 222, 158, 0.18)";
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 5, y + 5, TILE - 10, TILE - 10);
      ctx.strokeStyle = "#7d4124";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x, y + 24);
      ctx.lineTo(x + TILE, y + 24);
      ctx.moveTo(x + 24, y);
      ctx.lineTo(x + 24, y + 24);
      ctx.moveTo(x + 12, y + 24);
      ctx.lineTo(x + 12, y + TILE);
      ctx.stroke();
    } else if (tile === "q" || tile === "u") {
      const block = ctx.createLinearGradient(x, y, x, y + TILE);
      if (tile === "q") {
        block.addColorStop(0, "#ffe077");
        block.addColorStop(0.5, "#efa92f");
        block.addColorStop(1, "#9d5b18");
      } else {
        block.addColorStop(0, "#bba382");
        block.addColorStop(1, "#74614d");
      }
      ctx.fillStyle = block;
      ctx.fillRect(x, y, TILE, TILE);
      ctx.fillStyle = "rgba(255,255,255,0.28)";
      ctx.fillRect(x + 6, y + 6, TILE - 12, 5);
      ctx.strokeStyle = "rgba(91, 52, 16, 0.62)";
      ctx.lineWidth = 2;
      strokeRoundRect(x + 2, y + 2, TILE - 4, TILE - 4, 5, "rgba(91, 52, 16, 0.62)", 2);
      ctx.fillStyle = "#6b471f";
      ctx.font = "bold 28px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(tile === "q" ? "?" : "*", x + TILE / 2, y + 34);
    } else if (tile === "p") {
      const pipe = ctx.createLinearGradient(x, y, x + TILE, y);
      pipe.addColorStop(0, "#0b6536");
      pipe.addColorStop(0.22, "#22bd65");
      pipe.addColorStop(0.55, "#62e985");
      pipe.addColorStop(1, "#0d6938");
      ctx.fillStyle = pipe;
      ctx.fillRect(x + 4, y, TILE - 8, TILE);
      ctx.fillStyle = "rgba(255,255,255,0.25)";
      ctx.fillRect(x + 10, y + 4, 10, TILE - 8);
      ctx.strokeStyle = "#0d6335";
      ctx.lineWidth = 3;
      ctx.strokeRect(x + 4.5, y + 1.5, TILE - 9, TILE - 3);
      if (getTile(col, row - 1) !== "p") {
        fillRoundRect(x - 2, y - 5, TILE + 4, 16, 5, pipe);
        strokeRoundRect(x - 2, y - 5, TILE + 4, 16, 5, "#0d6335", 3);
      }
    }
  }

  function drawCoins() {
    level.coins.forEach((coin) => {
      if (coin.collected) return;
      const x = coin.x - cameraX;
      const y = coin.y - cameraY + Math.sin(level.time * 5 + coin.phase) * 4;
      const spin = Math.sin(level.time * 7.2 + coin.phase);
      const face = Math.abs(spin);
      const width = 5 + face * 18;
      const shine = Math.max(0, Math.cos(level.time * 7.2 + coin.phase));

      ctx.save();
      ctx.translate(x, y);
      ctx.fillStyle = "rgba(54, 38, 10, 0.2)";
      ctx.beginPath();
      ctx.ellipse(2, 17, width * 0.85, 4, 0, 0, Math.PI * 2);
      ctx.fill();

      const rim = ctx.createLinearGradient(-width, -16, width, 16);
      rim.addColorStop(0, "#b87918");
      rim.addColorStop(0.2, "#ffd65c");
      rim.addColorStop(0.52, "#fff3a6");
      rim.addColorStop(0.82, "#e7a929");
      rim.addColorStop(1, "#8f5712");
      ctx.fillStyle = rim;
      ctx.beginPath();
      ctx.ellipse(0, 0, width, 16, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = "#8e5b12";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, width, 16, 0, 0, Math.PI * 2);
      ctx.stroke();

      if (face > 0.22) {
        const inner = ctx.createLinearGradient(-width * 0.7, -10, width * 0.7, 12);
        inner.addColorStop(0, "#f5b934");
        inner.addColorStop(0.5, "#fff1a0");
        inner.addColorStop(1, "#d58a1e");
        ctx.fillStyle = inner;
        ctx.beginPath();
        ctx.ellipse(0, 0, Math.max(2, width - 5), 10.5, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = "rgba(129, 78, 12, 0.5)";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.ellipse(0, 0, Math.max(1, width - 9), 6.5, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.fillStyle = "#fff0a0";
        ctx.fillRect(-1.5, -13, 3, 26);
      }

      if (shine > 0.66 && face > 0.4) {
        ctx.globalAlpha = (shine - 0.66) * 2.2;
        drawStar(-width * 0.22, -4, 5, 2, 4, "#ffffff");
        ctx.globalAlpha = 1;
      }

      ctx.restore();
    });
  }

  function drawPowerups() {
    level.powerups.forEach((item) => {
      if (item.collected) return;
      const x = item.x - cameraX;
      const y = item.y - cameraY;
      if (item.type === "mushroom") {
        ctx.fillStyle = "#f6e2c3";
        ctx.fillRect(x + 8, y + 17, 16, 15);
        ctx.fillStyle = "#e84838";
        ctx.fillRect(x + 2, y + 5, 28, 16);
        ctx.fillStyle = "#fff4d4";
        ctx.fillRect(x + 7, y + 8, 6, 6);
        ctx.fillRect(x + 20, y + 8, 6, 6);
      } else {
        ctx.fillStyle = "#42c96f";
        ctx.fillRect(x + 14, y + 18, 5, 14);
        ctx.fillStyle = "#ff6f61";
        ctx.beginPath();
        ctx.arc(x + 16, y + 13, 15, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ffd24a";
        ctx.beginPath();
        ctx.arc(x + 16, y + 13, 7, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }

  function drawEnemies() {
    level.enemies.forEach((enemy) => {
      if (!enemy.alive && enemy.squashed <= 0) return;
      const x = enemy.x - cameraX;
      const y = enemy.y - cameraY + (enemy.alive ? 0 : enemy.h * 0.45);
      const h = enemy.alive ? enemy.h : enemy.h * 0.35;
      ctx.fillStyle = enemy.kind === 0 ? "#7a4a2a" : enemy.kind === 1 ? "#6d4fb8" : "#cf5f35";
      ctx.fillRect(x, y + 6, enemy.w, h);
      ctx.fillStyle = "#f7e0b2";
      ctx.fillRect(x + 7, y + 13, 6, 6);
      ctx.fillRect(x + 22, y + 13, 6, 6);
      ctx.fillStyle = "#202020";
      ctx.fillRect(x + 9, y + 15, 3, 3);
      ctx.fillRect(x + 24, y + 15, 3, 3);
      ctx.fillStyle = "#2b1b14";
      ctx.fillRect(x + 2, y + h + 5, 10, 5);
      ctx.fillRect(x + 23, y + h + 5, 10, 5);
    });
  }

  function drawFireballs() {
    fireballs.forEach((ball) => {
      const x = ball.x - cameraX + ball.w / 2;
      const y = ball.y - cameraY + ball.h / 2;
      ctx.fillStyle = "#ff6f1f";
      ctx.beginPath();
      ctx.arc(x, y, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffd24a";
      ctx.beginPath();
      ctx.arc(x + 2, y - 2, 4, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  function drawPlayer() {
    const x = Math.round(player.x - cameraX);
    const y = Math.round(player.y - cameraY);
    const blink = player.invincible > 0 && Math.floor(level.time * 18) % 2 === 0;
    if (blink) return;

    const big = player.power !== "small";
    const fire = player.power === "fire";
    const headY = big ? 8 : 7;
    const headH = big ? 19 : 16;
    const bodyY = headY + headH - 1;
    const bodyH = Math.max(10, player.h - bodyY - 11);
    const stride = player.onGround ? Math.sin(player.runFrame) * 3.4 : 0;
    const hat = fire ? "#f04835" : "#e43d34";
    const hatDark = fire ? "#b72828" : "#a82125";
    const shirt = fire ? "#fff3d5" : "#e33b33";
    const shirtShadow = fire ? "#e8c99b" : "#ab2428";
    const overallsA = fire ? "#e84732" : "#2874d8";
    const overallsB = fire ? "#a72424" : "#164d9e";
    const skin = "#f4bd82";
    const skinShadow = "#cb8150";
    const boot = "#3b271d";

    ctx.save();
    ctx.translate(x, y);
    if (player.facing < 0) {
      ctx.translate(player.w, 0);
      ctx.scale(-1, 1);
    }

    ctx.fillStyle = "rgba(22, 29, 35, 0.22)";
    ctx.beginPath();
    ctx.ellipse(16, player.h + 4, 17, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();

    fillRoundRect(5, player.h - 15 + Math.max(0, stride), 9, 12, 3, overallsB);
    fillRoundRect(18, player.h - 15 + Math.max(0, -stride), 9, 12, 3, overallsB);
    fillRoundRect(3, player.h - 7 + Math.max(0, stride), 13, 7, 3, boot);
    fillRoundRect(17, player.h - 7 + Math.max(0, -stride), 13, 7, 3, boot);

    fillRoundRect(1, bodyY + 4, 9, Math.max(13, bodyH), 5, shirtShadow);
    fillRoundRect(23, bodyY + 4, 9, Math.max(13, bodyH), 5, shirt);
    fillRoundRect(0, bodyY + bodyH + 1, 8, 7, 4, "#fff7e9");
    fillRoundRect(25, bodyY + bodyH, 8, 7, 4, "#fff7e9");

    const overall = ctx.createLinearGradient(7, bodyY, 25, bodyY + bodyH + 5);
    overall.addColorStop(0, overallsA);
    overall.addColorStop(0.62, overallsB);
    overall.addColorStop(1, "#102a55");
    fillRoundRect(7, bodyY, 18, bodyH + 6, 5, overall);
    ctx.fillStyle = shirt;
    ctx.fillRect(11, bodyY, 4, Math.max(7, bodyH - 1));
    ctx.fillRect(19, bodyY, 4, Math.max(7, bodyH - 1));
    ctx.fillStyle = "#ffd24a";
    ctx.beginPath();
    ctx.arc(12, bodyY + 9, 2.2, 0, Math.PI * 2);
    ctx.arc(22, bodyY + 9, 2.2, 0, Math.PI * 2);
    ctx.fill();
    strokeRoundRect(7, bodyY, 18, bodyH + 6, 5, "rgba(12, 28, 48, 0.32)", 1.2);

    fillRoundRect(4, headY + 7, 7, 9, 4, skinShadow);
    fillRoundRect(7, headY, 20, headH, 6, skin);
    fillRoundRect(22, headY + 8, 7, 7, 4, skinShadow);
    ctx.fillStyle = "#3a211b";
    fillRoundRect(6, headY + 2, 6, 12, 3, "#3a211b");
    fillRoundRect(18, headY + 11, 10, 5, 3, "#3a211b");
    fillRoundRect(12, headY + 13, 8, 4, 3, "#2a1714");
    ctx.fillStyle = "#1d1715";
    ctx.fillRect(21, headY + 6, 3, 4);
    ctx.fillStyle = "rgba(255, 245, 220, 0.55)";
    ctx.fillRect(23, headY + 4, 2, 2);

    fillRoundRect(5, 1, 21, 10, 5, hat);
    fillRoundRect(14, 8, 18, 5, 2, hatDark);
    ctx.fillStyle = "rgba(255, 255, 255, 0.3)";
    ctx.fillRect(10, 3, 10, 2);
    ctx.fillStyle = "#fff7e9";
    ctx.beginPath();
    ctx.arc(16, 6, 3.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = hatDark;
    ctx.fillRect(15, 4, 2, 4);

    ctx.restore();
  }

  function drawFlag() {
    const x = level.flag.x - cameraX;
    const y = level.flag.y - cameraY;
    ctx.fillStyle = "#f9f5e3";
    ctx.fillRect(x, y, 6, level.flag.h);
    ctx.fillStyle = "#42c96f";
    ctx.fillRect(x + 6, y + 12, 76, 42);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(x + 15, y + 22, 22, 14);
  }

  function drawParticles() {
    particles.forEach((p) => {
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - cameraX, p.y - cameraY, p.size, p.size);
      ctx.globalAlpha = 1;
    });

    ctx.font = "bold 18px sans-serif";
    ctx.textAlign = "left";
    floaters.forEach((floater) => {
      ctx.globalAlpha = Math.max(0, floater.life);
      ctx.fillStyle = "#fff8d7";
      ctx.fillText(floater.text, floater.x - cameraX, floater.y - cameraY);
      ctx.globalAlpha = 1;
    });
  }

  function draw() {
    drawBackground();
    drawFlag();
    drawTiles();
    drawCoins();
    drawPowerups();
    drawEnemies();
    drawFireballs();
    if (player) drawPlayer();
    drawParticles();
  }

  function loop(time) {
    const dt = Math.min(0.033, (time - lastTime) / 1000 || 0);
    lastTime = time;
    update(dt);
    draw();
    requestAnimationFrame(loop);
  }

  function handlePrimaryAction() {
    audio.unlock();
    if (state === "menu" || state === "gameover" || state === "win") {
      newGame();
    } else if (state === "paused") {
      pauseGame();
    }
  }

  function setControl(control, active) {
    pointerMap.set(control, active);
    document.querySelectorAll(`[data-control="${control}"]`).forEach((button) => {
      button.classList.toggle("is-active", active);
    });
  }

  window.addEventListener("keydown", (event) => {
    if (["ArrowLeft", "ArrowRight", "ArrowUp", " ", "Shift"].includes(event.key)) event.preventDefault();
    keys.add(event.key.length === 1 ? event.key.toLowerCase() : event.key);
    if (event.key === "Enter") handlePrimaryAction();
    if (event.key.toLowerCase() === "p") pauseGame();
    if (event.key.toLowerCase() === "m") {
      audio.setMuted(!audio.muted);
      updateHud();
    }
  });

  window.addEventListener("keyup", (event) => {
    keys.delete(event.key.length === 1 ? event.key.toLowerCase() : event.key);
  });

  document.querySelectorAll("[data-control]").forEach((button) => {
    const control = button.dataset.control;
    button.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      setControl(control, true);
    });
    button.addEventListener("pointerup", () => setControl(control, false));
    button.addEventListener("pointercancel", () => setControl(control, false));
    button.addEventListener("pointerleave", () => setControl(control, false));
  });

  primaryAction.addEventListener("click", handlePrimaryAction);
  pauseButton.addEventListener("click", pauseGame);
  restartButton.addEventListener("click", newGame);
  soundButton.addEventListener("click", () => {
    audio.unlock();
    audio.setMuted(!audio.muted);
    if (!musicStarted && !audio.muted && state === "playing") audio.startMusic();
    updateHud();
  });

  level = buildLevel();
  resetPlayer(false);
  updateHud();
  requestAnimationFrame(loop);
})();
