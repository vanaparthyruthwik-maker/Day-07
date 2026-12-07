(() => {
  "use strict";

  const canvas = document.getElementById("game-canvas");
  const ctx = canvas.getContext("2d");
  const overlay = document.getElementById("overlay");
  const startButton = document.getElementById("start-button");
  const difficultySelect = document.getElementById("difficulty");
  const soundButton = document.getElementById("sound-toggle");
  const keys = new Set();
  const WIDTH = canvas.width;
  const HEIGHT = canvas.height;

  const difficultySettings = {
    easy: { spawnEvery: 1.45, zombieHealth: 1, speed: 43, damage: 6 },
    normal: { spawnEvery: 1.05, zombieHealth: 1, speed: 54, damage: 9 },
    hard: { spawnEvery: 0.78, zombieHealth: 2, speed: 65, damage: 12 }
  };
  const weapons = {
    pistol: { label: "SIDEARM", cooldown: 0.24, speed: 590, damage: 1, pellets: 1, spread: 0.035 },
    shotgun: { label: "LAB SHOTGUN", cooldown: 0.72, speed: 480, damage: 1, pellets: 6, spread: 0.48 }
  };

  let player, zombies, bullets, particles, gameRunning = false, soundOn = true;
  let score = 0, wave = 1, spawnTimer = 0, waveTimer = 0, elapsed = 0;
  let lastTime = 0, lastShot = 0, lastDamage = 0, firing = false;
  let aim = { x: WIDTH * 0.72, y: HEIGHT * 0.5 };
  let audioContext;
  let musicGain;
  let randomSeed = 17;

  function rand() {
    randomSeed = (randomSeed * 16807) % 2147483647;
    return (randomSeed - 1) / 2147483646;
  }

  function resetGame() {
    player = { x: WIDTH / 2, y: HEIGHT / 2, radius: 13, speed: 205, health: 100, angle: 0, invulnerable: 0 };
    zombies = [];
    bullets = [];
    particles = [];
    score = 0;
    wave = 1;
    spawnTimer = 0.65;
    waveTimer = 0;
    elapsed = 0;
    lastShot = 0;
    lastDamage = 0;
    randomSeed = Math.floor(Math.random() * 200000) + 1;
    setWeapon("pistol");
    updateHud();
  }

  function startGame() {
    ensureAudio();
    resetGame();
    gameRunning = true;
    overlay.classList.add("hidden");
    showWaveBanner();
    lastTime = performance.now();
    requestAnimationFrame(loop);
  }

  function endGame() {
    gameRunning = false;
    document.getElementById("overlay-title").innerHTML = "SEMESTER<br><span>OVER.</span>";
    document.getElementById("overlay-copy").textContent = `You scored ${String(score).padStart(6, "0")} and made it to wave ${wave}. The campus will remember you.`;
    startButton.innerHTML = 'TRY AGAIN <span>↻</span>';
    overlay.classList.remove("hidden");
  }

  function setWeapon(name) {
    player.weapon = name;
    document.getElementById("weapon-value").innerHTML = `${weapons[name].label} <span>∞</span>`;
    document.getElementById("pistol-loadout").classList.toggle("active", name === "pistol");
    document.getElementById("shotgun-loadout").classList.toggle("active", name === "shotgun");
  }

  function updateHud() {
    if (!player) return;
    const health = Math.max(0, Math.ceil(player.health));
    document.getElementById("health-value").textContent = `${health}%`;
    const fill = document.getElementById("health-fill");
    fill.style.width = `${health}%`;
    fill.style.background = health <= 30 ? "#ff6268" : "";
    document.getElementById("score-value").textContent = String(score).padStart(6, "0");
    document.getElementById("wave-value").textContent = String(wave).padStart(2, "0");
    document.getElementById("zombie-count").textContent = `THREATS ON CAMPUS: ${zombies.length}`;
  }

  function showWaveBanner() {
    const banner = document.getElementById("wave-banner");
    banner.textContent = `WAVE ${String(wave).padStart(2, "0")} · CLASS IS IN SESSION`;
    banner.classList.add("show");
    window.setTimeout(() => banner.classList.remove("show"), 1700);
  }

  function ensureAudio() {
    if (!audioContext) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (AudioContextClass) {
        audioContext = new AudioContextClass();
        musicGain = audioContext.createGain();
        musicGain.gain.value = soundOn ? 0.018 : 0;
        musicGain.connect(audioContext.destination);
        [110, 164.81, 220].forEach((frequency, index) => {
          const oscillator = audioContext.createOscillator();
          const voice = audioContext.createGain();
          oscillator.type = index === 1 ? "triangle" : "sine";
          oscillator.frequency.value = frequency;
          voice.gain.value = index === 1 ? 0.3 : 0.45;
          oscillator.connect(voice);
          voice.connect(musicGain);
          oscillator.start();
        });
      }
    }
    if (audioContext && audioContext.state === "suspended") audioContext.resume();
  }

  function sound(type) {
    if (!soundOn || !audioContext) return;
    const now = audioContext.currentTime;
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    oscillator.connect(gain);
    gain.connect(audioContext.destination);
    const sounds = {
      shot: [type === "shotgun" ? 105 : 230, type === "shotgun" ? 45 : 90, 0.11, "sawtooth"],
      hit: [180, 95, 0.08, "triangle"],
      hurt: [110, 55, 0.2, "sawtooth"],
      kill: [420, 180, 0.12, "square"]
    };
    const [from, to, duration, waveType] = sounds[type];
    oscillator.type = waveType;
    oscillator.frequency.setValueAtTime(from, now);
    oscillator.frequency.exponentialRampToValueAtTime(to, now + duration);
    gain.gain.setValueAtTime(type === "shotgun" ? 0.07 : 0.045, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    oscillator.start(now);
    oscillator.stop(now + duration);
  }

  function arenaPoint(event) {
    const bounds = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - bounds.left) * WIDTH / bounds.width,
      y: (event.clientY - bounds.top) * HEIGHT / bounds.height
    };
  }

  function shoot() {
    if (!gameRunning || !player) return;
    const weapon = weapons[player.weapon];
    if (elapsed - lastShot < weapon.cooldown) return;
    lastShot = elapsed;
    player.angle = Math.atan2(aim.y - player.y, aim.x - player.x);
    for (let i = 0; i < weapon.pellets; i++) {
      const angle = player.angle + (rand() - 0.5) * weapon.spread;
      bullets.push({
        x: player.x + Math.cos(angle) * 19,
        y: player.y + Math.sin(angle) * 19,
        vx: Math.cos(angle) * weapon.speed,
        vy: Math.sin(angle) * weapon.speed,
        damage: weapon.damage,
        life: 1.1
      });
    }
    sound(player.weapon === "shotgun" ? "shotgun" : "shot");
    for (let i = 0; i < (player.weapon === "shotgun" ? 6 : 3); i++) {
      particles.push({ x: player.x + Math.cos(player.angle) * 21, y: player.y + Math.sin(player.angle) * 21, vx: (rand() - .5) * 70, vy: (rand() - .5) * 70, life: .13, color: "#ffe59b" });
    }
  }

  function spawnZombie() {
    const edge = Math.floor(rand() * 4);
    let x = edge === 0 ? -20 : edge === 1 ? WIDTH + 20 : rand() * WIDTH;
    let y = edge === 2 ? -20 : edge === 3 ? HEIGHT + 20 : rand() * HEIGHT;
    if (Math.hypot(x - player.x, y - player.y) < 230) {
      x = x < WIDTH / 2 ? -20 : WIDTH + 20;
      y = rand() * HEIGHT;
    }
    const large = wave >= 4 && rand() < Math.min(.13 + wave * .015, .35);
    const settings = difficultySettings[difficultySelect.value];
    zombies.push({
      x, y, radius: large ? 17 : 12 + rand() * 2,
      speed: settings.speed * (large ? .7 : 0.84 + rand() * .28) + Math.min(wave * 2, 28),
      health: settings.zombieHealth + (large ? 2 : 0),
      maxHealth: settings.zombieHealth + (large ? 2 : 0),
      damage: settings.damage, attack: 0, phase: rand() * Math.PI * 2, large
    });
  }

  function update(dt) {
    elapsed += dt;
    player.invulnerable = Math.max(0, player.invulnerable - dt);
    player.angle = Math.atan2(aim.y - player.y, aim.x - player.x);
    let dx = 0, dy = 0;
    if (keys.has("w") || keys.has("arrowup")) dy--;
    if (keys.has("s") || keys.has("arrowdown")) dy++;
    if (keys.has("a") || keys.has("arrowleft")) dx--;
    if (keys.has("d") || keys.has("arrowright")) dx++;
    if (dx || dy) {
      const length = Math.hypot(dx, dy);
      player.x += dx / length * player.speed * dt;
      player.y += dy / length * player.speed * dt;
    }
    player.x = Math.max(19, Math.min(WIDTH - 19, player.x));
    player.y = Math.max(20, Math.min(HEIGHT - 20, player.y));
    if (firing || keys.has(" ")) shoot();

    const settings = difficultySettings[difficultySelect.value];
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnZombie();
      spawnTimer = Math.max(.24, settings.spawnEvery * (1 - Math.min(wave - 1, 12) * .045)) * (.75 + rand() * .5);
    }
    waveTimer += dt;
    if (waveTimer >= 24 + Math.min(wave * 1.5, 14)) {
      wave++;
      waveTimer = 0;
      showWaveBanner();
      for (let i = 0; i < Math.min(2 + Math.floor(wave / 2), 8); i++) spawnZombie();
    }

    for (const bullet of bullets) {
      bullet.x += bullet.vx * dt;
      bullet.y += bullet.vy * dt;
      bullet.life -= dt;
      for (const zombie of zombies) {
        if (zombie.health > 0 && Math.hypot(bullet.x - zombie.x, bullet.y - zombie.y) < zombie.radius + 3) {
          zombie.health -= bullet.damage;
          bullet.life = 0;
          sound("hit");
          for (let i = 0; i < 4; i++) particles.push({ x: bullet.x, y: bullet.y, vx: (rand() - .5) * 95, vy: (rand() - .5) * 95, life: .25, color: "#d55855" });
          break;
        }
      }
    }
    bullets = bullets.filter(b => b.life > 0 && b.x > -10 && b.y > -10 && b.x < WIDTH + 10 && b.y < HEIGHT + 10);

    for (const zombie of zombies) {
      zombie.phase += dt * 5;
      zombie.attack = Math.max(0, zombie.attack - dt);
      const angle = Math.atan2(player.y - zombie.y, player.x - zombie.x);
      const distance = Math.hypot(player.x - zombie.x, player.y - zombie.y);
      if (distance > zombie.radius + player.radius + 5) {
        zombie.x += Math.cos(angle) * zombie.speed * dt;
        zombie.y += Math.sin(angle) * zombie.speed * dt;
      } else if (zombie.attack <= 0 && player.invulnerable <= 0) {
        player.health -= zombie.damage;
        player.invulnerable = .55;
        zombie.attack = .8;
        lastDamage = elapsed;
        sound("hurt");
        updateHud();
      }
    }
    const dead = zombies.filter(z => z.health <= 0);
    if (dead.length) {
      score += dead.reduce((sum, z) => sum + (z.large ? 250 : 100) + wave * 10, 0);
      for (const zombie of dead) {
        sound("kill");
        for (let i = 0; i < 9; i++) particles.push({ x: zombie.x, y: zombie.y, vx: (rand() - .5) * 130, vy: (rand() - .5) * 130, life: .38 + rand() * .2, color: zombie.large ? "#94c55a" : "#b9574c" });
      }
      zombies = zombies.filter(z => z.health > 0);
    }
    for (const p of particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; }
    particles = particles.filter(p => p.life > 0);
    if (player.health <= 0) { player.health = 0; updateHud(); draw(); endGame(); return; }
    updateHud();
  }

  function drawBackground() {
    ctx.fillStyle = "#29412e";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#2d4632";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    for (let i = 0; i < 130; i++) {
      const x = (i * 197 + 31) % WIDTH;
      const y = (i * 113 + 47) % HEIGHT;
      ctx.fillStyle = i % 3 === 0 ? "rgba(151,177,104,.09)" : "rgba(9,24,14,.1)";
      ctx.fillRect(x, y, 2, 2);
    }
    ctx.fillStyle = "#39483b";
    ctx.fillRect(0, 272, WIDTH, 56);
    ctx.fillRect(449, 0, 62, HEIGHT);
    ctx.fillStyle = "rgba(191,205,170,.11)";
    ctx.fillRect(0, 276, WIDTH, 2);
    ctx.fillRect(0, 322, WIDTH, 2);
    ctx.fillRect(454, 0, 2, HEIGHT);
    ctx.fillRect(504, 0, 2, HEIGHT);
    ctx.setLineDash([12, 12]);
    ctx.strokeStyle = "rgba(206,216,190,.18)";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, 300); ctx.lineTo(WIDTH, 300); ctx.moveTo(480, 0); ctx.lineTo(480, HEIGHT); ctx.stroke();
    ctx.setLineDash([]);

    drawBuilding(44, 44, 180, 116, "LIBRARY", "#69735c");
    drawBuilding(729, 42, 185, 122, "SCIENCE HALL", "#566b5c");
    drawBuilding(45, 431, 194, 122, "STUDENT UNION", "#657058");
    drawBuilding(725, 430, 190, 124, "DORMITORIES", "#586c5a");
    drawTree(279, 93); drawTree(662, 91); drawTree(279, 503); drawTree(673, 500);
    drawTree(376, 214); drawTree(594, 387); drawTree(378, 389); drawTree(592, 213);
    ctx.fillStyle = "rgba(13,22,15,.55)";
    ctx.font = "10px 'DM Mono', monospace";
    ctx.fillText("NORTH QUAD", 421, 256);
    ctx.fillStyle = "rgba(183,243,107,.75)";
    ctx.fillRect(473, 288, 14, 2);
    ctx.fillRect(479, 282, 2, 14);
  }

  function drawBuilding(x, y, w, h, label, color) {
    ctx.fillStyle = "rgba(9,18,11,.27)";
    ctx.fillRect(x + 7, y + 9, w, h);
    ctx.fillStyle = "#354638";
    ctx.fillRect(x - 5, y - 5, w + 10, h + 10);
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = "rgba(224,225,182,.18)";
    ctx.fillRect(x + 9, y + 9, w - 18, 3);
    ctx.fillStyle = "rgba(19,32,21,.34)";
    for (let cx = x + 17; cx < x + w - 10; cx += 34) {
      for (let cy = y + 25; cy < y + h - 10; cy += 27) ctx.fillRect(cx, cy, 15, 10);
    }
    ctx.fillStyle = "rgba(226,234,211,.76)";
    ctx.font = "9px 'DM Mono', monospace";
    ctx.textAlign = "center";
    ctx.fillText(label, x + w / 2, y + h + 18);
    ctx.textAlign = "left";
  }

  function drawTree(x, y) {
    ctx.fillStyle = "rgba(8,18,10,.3)";
    ctx.beginPath(); ctx.ellipse(x + 4, y + 8, 19, 13, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#514832";
    ctx.fillRect(x - 3, y - 1, 7, 18);
    ctx.fillStyle = "#334f34";
    ctx.beginPath(); ctx.arc(x, y - 4, 17, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#3e603b";
    ctx.beginPath(); ctx.arc(x - 5, y - 8, 10, 0, Math.PI * 2); ctx.fill();
  }

  function drawCharacter(x, y, angle, color, radius, isPlayer) {
    ctx.save();
    ctx.translate(x, y);
    if (isPlayer && player.invulnerable > 0 && Math.floor(elapsed * 16) % 2 === 0) ctx.globalAlpha = .45;
    ctx.fillStyle = "rgba(9,18,11,.4)";
    ctx.beginPath(); ctx.ellipse(1, radius * .75, radius * 1.2, radius * .58, 0, 0, Math.PI * 2); ctx.fill();
    ctx.rotate(angle);
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(0, 0, radius, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = isPlayer ? "#d8e6c6" : "#d9d3a8";
    ctx.beginPath(); ctx.arc(3, -radius * .15, radius * .65, 0, Math.PI * 2); ctx.fill();
    if (isPlayer) {
      ctx.fillStyle = "#263629";
      ctx.fillRect(-radius * .55, -radius * .7, radius * 1.1, 5);
      ctx.fillStyle = "#99bf62";
      ctx.fillRect(-radius * .2, -radius * .94, radius * .4, 3);
      ctx.fillStyle = "#242a20";
      ctx.fillRect(7, -4, 16, 7);
      ctx.fillStyle = "#758967";
      ctx.fillRect(17, -3, 10, 5);
    } else {
      ctx.fillStyle = "#c54343";
      ctx.fillRect(4, -radius * .4, 3, 3);
      ctx.fillRect(4, radius * .15, 3, 3);
    }
    ctx.restore();
  }

  function draw() {
    drawBackground();
    for (const particle of particles) {
      ctx.globalAlpha = Math.max(0, particle.life * 2.5);
      ctx.fillStyle = particle.color;
      ctx.fillRect(particle.x, particle.y, 3, 3);
    }
    ctx.globalAlpha = 1;
    for (const bullet of bullets) {
      ctx.strokeStyle = "#ffe69a";
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(bullet.x, bullet.y); ctx.lineTo(bullet.x - bullet.vx * .018, bullet.y - bullet.vy * .018); ctx.stroke();
    }
    for (const zombie of zombies) {
      const wobble = Math.sin(zombie.phase) * 1.5;
      drawCharacter(zombie.x + wobble, zombie.y, Math.atan2(player.y - zombie.y, player.x - zombie.x), zombie.large ? "#77944c" : "#708b4e", zombie.radius, false);
      if (zombie.maxHealth > 1) {
        ctx.fillStyle = "#312d24"; ctx.fillRect(zombie.x - 12, zombie.y - zombie.radius - 8, 24, 3);
        ctx.fillStyle = "#ff7770"; ctx.fillRect(zombie.x - 12, zombie.y - zombie.radius - 8, 24 * Math.max(0, zombie.health) / zombie.maxHealth, 3);
      }
    }
    drawCharacter(player.x, player.y, player.angle, "#a9cf69", player.radius, true);
    ctx.strokeStyle = "rgba(225,243,207,.5)";
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(aim.x, aim.y, 7, 0, Math.PI * 2); ctx.moveTo(aim.x - 11, aim.y); ctx.lineTo(aim.x - 5, aim.y); ctx.moveTo(aim.x + 5, aim.y); ctx.lineTo(aim.x + 11, aim.y); ctx.moveTo(aim.x, aim.y - 11); ctx.lineTo(aim.x, aim.y - 5); ctx.moveTo(aim.x, aim.y + 5); ctx.lineTo(aim.x, aim.y + 11); ctx.stroke();
    if (elapsed - lastDamage < .12) {
      ctx.fillStyle = `rgba(226, 42, 48, ${.16 * (1 - (elapsed - lastDamage) / .12)})`;
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
    }
  }

  function loop(now) {
    if (!gameRunning) return;
    const dt = Math.min((now - lastTime) / 1000, .04);
    lastTime = now;
    update(dt);
    draw();
    if (gameRunning) requestAnimationFrame(loop);
  }

  startButton.addEventListener("click", startGame);
  soundButton.addEventListener("click", () => {
    soundOn = !soundOn;
    soundButton.innerHTML = soundOn ? '♫ <span>SOUND ON</span>' : '♫ <span>SOUND OFF</span>';
    soundButton.setAttribute("aria-label", soundOn ? "Turn sound off" : "Turn sound on");
    if (soundOn) ensureAudio();
    if (musicGain && audioContext) musicGain.gain.setTargetAtTime(soundOn ? 0.018 : 0, audioContext.currentTime, 0.12);
  });
  canvas.addEventListener("pointermove", event => { aim = arenaPoint(event); });
  canvas.addEventListener("pointerdown", event => {
    if (event.button !== 0) return;
    aim = arenaPoint(event);
    firing = true;
    shoot();
  });
  window.addEventListener("pointerup", () => { firing = false; });
  window.addEventListener("keydown", event => {
    const key = event.key.toLowerCase();
    if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(key)) event.preventDefault();
    keys.add(key);
    if (key === "q") setWeapon(player && player.weapon === "pistol" ? "shotgun" : "pistol");
    if (key === "1") setWeapon("pistol");
    if (key === "2") setWeapon("shotgun");
    if (key === " " && !event.repeat) shoot();
  });
  window.addEventListener("keyup", event => {
    keys.delete(event.key.toLowerCase());
  });
  window.addEventListener("blur", () => { keys.clear(); firing = false; });

  resetGame();
  player.health = 100;
  player.weapon = "pistol";
  drawBackground();
  drawCharacter(player.x, player.y, 0, "#a9cf69", player.radius, true);
})();
