const tg = window.Telegram?.WebApp;
if (tg) { tg.ready(); tg.expand(); }

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d", { alpha: false });
const scoreEl = document.getElementById("score");
const bestEl = document.getElementById("best");
const heartsEl = document.getElementById("hearts");
const ramBadgeEl = document.getElementById("ramBadge");
const nitroBar = document.getElementById("nitroBar");
const extraNitroBar = document.getElementById("extraNitroBar");
const toastEl = document.getElementById("toast");
const restartBtn = document.getElementById("restartBtn");

const BEST_KEY = "tg_race_best_v1";
function readBest() {
  try { return Number(localStorage.getItem(BEST_KEY) || 0); } catch { return 0; }
}
function writeBest(val) {
  try { localStorage.setItem(BEST_KEY, String(val)); } catch {}
}

let bestScore = readBest();
bestEl.textContent = bestScore;

const SPRITE_ROTATIONS = {
  player: 90,
  sportsCar: -90,
  trashmaster: 90,
  coins: 0,
};

function loadSprite(src, angleDeg = 0, fallbackSrc = null) {
  const img = new Image();
  img.ready = false;
  img.angleDeg = angleDeg;
  img.onload = () => { img.ready = true; };
  img.onerror = () => {
    if (fallbackSrc && img.dataset.fallbackTried !== "1") {
      img.dataset.fallbackTried = "1";
      img.src = encodeURI(fallbackSrc);
      return;
    }
    img.ready = false;
  };
  img.src = encodeURI(src);
  return img;
}

const sprites = {
  player: loadSprite("assets/player.png", SPRITE_ROTATIONS.player),
  sportsCar: loadSprite("assets/sports-car.png", SPRITE_ROTATIONS.sportsCar),
  trashmaster: loadSprite("assets/trashmaster.png", SPRITE_ROTATIONS.trashmaster),
  coins: loadSprite("assets/coins.png", SPRITE_ROTATIONS.coins),
  asphalt: loadSprite("assets/01tizeta_asphalts2.png", 0, "assets/01tizeta_asphalts2"),
  grass: loadSprite("assets/tileable_grass_00", 0, "assets/tileable_grass_00.png"),
  fence: loadSprite("assets/fence_00.png", 0, "assets/fence_00"),
  props: [
    loadSprite("assets/tree.png", 0, "assets/tree"),
    loadSprite("assets/tree2.png", 0, "assets/tree2"),
    loadSprite("assets/tree3.png", 0, "assets/tree3"),
    loadSprite("assets/Another standard tree.png", 0, "assets/Another standard tree"),
    loadSprite("assets/bush2.png", 0, "assets/bush2"),
    loadSprite("assets/bush or tree.png", 0, "assets/bush or tree"),
    loadSprite("assets/bush or tree(1).png", 0, "assets/bush or tree(1)"),
  ],
};
const enemySprites = [sprites.sportsCar, sprites.trashmaster];

const tileCache = {
  grass: null,
  asphalt: null,
};

function buildTileCache(img, targetSize, fallbackColor) {
  if (!img?.ready || img.naturalWidth <= 0 || img.naturalHeight <= 0) return null;
  const off = document.createElement("canvas");
  off.width = targetSize;
  off.height = targetSize;
  const octx = off.getContext("2d");
  octx.imageSmoothingEnabled = false;
  octx.fillStyle = fallbackColor;
  octx.fillRect(0, 0, targetSize, targetSize);

  const stepW = img.naturalWidth;
  const stepH = img.naturalHeight;
  for (let y = 0; y < targetSize; y += stepH) {
    for (let x = 0; x < targetSize; x += stepW) {
      octx.drawImage(img, x, y);
    }
  }
  return off;
}

function drawTiledVertical(cacheOrImg, x, y, w, h, offsetY, fallbackColor) {
  const src = cacheOrImg || null;
  if (!src || (src instanceof HTMLImageElement && (!src.ready || src.naturalWidth <= 0))) {
    ctx.fillStyle = fallbackColor;
    ctx.fillRect(x, y, w, h);
    return;
  }

  const tileW = src.width || src.naturalWidth;
  const tileH = src.height || src.naturalHeight;
  const shift = ((offsetY % tileH) + tileH) % tileH;

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  for (let ty = Math.floor(y + shift - tileH); ty < y + h + tileH; ty += tileH) {
    for (let tx = Math.floor(x); tx < x + w + tileW; tx += tileW) {
      ctx.drawImage(src, tx, ty, tileW, tileH);
    }
  }
  ctx.restore();
}

function drawSpriteFitted(img, x, y, boxW, boxH, fallbackColor, alignY = "center", extraAngleDeg = 0) {
  if (!img?.ready || img.naturalWidth <= 0 || img.naturalHeight <= 0) {
    ctx.fillStyle = fallbackColor;
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(boxW), Math.round(boxH));
    return;
  }

  const totalDeg = (img.angleDeg || 0) + extraAngleDeg;
  const angle = (totalDeg * Math.PI) / 180;
  const swapped = Math.abs(Math.sin(((img.angleDeg || 0) * Math.PI) / 180)) > 0.5;
  const srcW = swapped ? img.naturalHeight : img.naturalWidth;
  const srcH = swapped ? img.naturalWidth : img.naturalHeight;

  const ratio = srcW / srcH;
  let drawW = boxW;
  let drawH = boxW / ratio;

  if (drawH > boxH) {
    drawH = boxH;
    drawW = boxH * ratio;
  }

  const drawX = x + (boxW - drawW) / 2;
  let drawY = y + (boxH - drawH) / 2;
  if (alignY === "bottom") drawY = y + boxH - drawH;

  if (Math.abs(totalDeg) < 0.01) {
    ctx.drawImage(img, Math.round(drawX), Math.round(drawY), Math.round(drawW), Math.round(drawH));
    return;
  }

  ctx.save();
  ctx.translate(Math.round(drawX + drawW / 2), Math.round(drawY + drawH / 2));
  ctx.rotate(angle);
  const targetW = swapped ? drawH : drawW;
  const targetH = swapped ? drawW : drawH;
  ctx.drawImage(img, -targetW / 2, -targetH / 2, targetW, targetH);
  ctx.restore();
}

const ROAD_WIDTH_RATIO = 0.68;
const MAX_HEARTS = 3;
const lanes = 3;

let viewW = 480;
let viewH = 800;
let dpr = 1;

let lane, currentX, prevX, speed, score;
let hearts, invulnTimer, ramCharges;
let nitro, extraNitro, nitroActive;
let gameOver, obstacles, coins, crates, propsList;
let spawnTimer, coinTimer, crateTimer, propTimer;
let dashOffset, elapsedTime, lastTime, sentResult, dtRef, toastTimeout;

function showToast(text) {
  toastEl.textContent = text;
  toastEl.classList.add("show");
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => toastEl.classList.remove("show"), 1300);
}

function updateHud() {
  const full = "♥".repeat(Math.max(0, hearts));
  const empty = "♡".repeat(Math.max(0, MAX_HEARTS - hearts));
  heartsEl.textContent = full + empty;

  if (ramCharges > 0) {
    ramBadgeEl.style.display = "inline-block";
    ramBadgeEl.textContent = `ТАРАН: ${ramCharges}`;
  } else {
    ramBadgeEl.style.display = "none";
  }
}

function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  viewW = Math.min(window.innerWidth, 480);
  viewH = window.innerHeight;
  canvas.style.width = `${viewW}px`;
  canvas.style.height = `${viewH}px`;
  canvas.width = Math.round(viewW * dpr);
  canvas.height = Math.round(viewH * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
resize();
window.addEventListener("resize", resize);

function laneX(l) {
  const roadW = viewW * ROAD_WIDTH_RATIO;
  const roadLeft = (viewW - roadW) / 2;
  return roadLeft + (roadW / lanes) * (l + 0.5);
}

function getReadyProps() {
  return sprites.props.filter((p) => p.ready && p.naturalWidth > 0);
}

function spawnPropRow(roadLeft, roadW) {
  const ready = getReadyProps();
  if (ready.length === 0) return;

  const leftMargin = roadLeft;
  const rightMargin = viewW - (roadLeft + roadW);
  const sides = [];
  if (leftMargin > 24) sides.push("left");
  if (rightMargin > 24) sides.push("right");
  if (sides.length === 0) return;

  for (const side of sides) {
    if (Math.random() < 0.22) continue;
    const sprite = ready[Math.floor(Math.random() * ready.length)];
    const marginW = side === "left" ? leftMargin : rightMargin;
    const size = Math.max(58, Math.min(marginW * 1.15, 96));
    const fenceGap = 10;

    const x = side === "left"
      ? leftMargin - fenceGap - size
      : roadLeft + roadW + fenceGap;

    propsList.push({ side, x, y: -size - 24, size, sprite });
  }
}

function drawFenceColumn(edgeX, segH, segW, offsetDash, mirrorX = false) {
  const fence = sprites.fence;
  const hasAtlas = fence?.ready && fence.naturalWidth > 16 && fence.naturalHeight > 16;

  const sx = hasAtlas ? Math.floor(fence.naturalWidth * 0.72) : 0;
  const sy = 0;
  const sw = hasAtlas ? Math.max(8, Math.floor(fence.naturalWidth * 0.28)) : 0;
  const sh = hasAtlas ? fence.naturalHeight : 0;

  const shift = ((offsetDash % segH) + segH) % segH;
  for (let y = Math.floor(shift - segH); y < viewH + segH; y += segH) {
    if (!hasAtlas) {
      ctx.fillStyle = "#6b442a";
      ctx.fillRect(Math.round(edgeX), y, Math.round(segW), Math.round(segH));
      continue;
    }
    if (mirrorX) {
      ctx.save();
      ctx.translate(Math.round(edgeX + segW / 2), Math.round(y + segH / 2));
      ctx.scale(-1, 1);
      ctx.drawImage(fence, sx, sy, sw, sh, -segW / 2, -segH / 2, segW, segH);
      ctx.restore();
    } else {
      ctx.drawImage(fence, sx, sy, sw, sh, Math.round(edgeX), y, Math.round(segW), Math.round(segH));
    }
  }
}

function drawEnvironment(roadLeft, roadW, laneW, offsetDash) {
  if (!tileCache.grass && sprites.grass.ready) {
    tileCache.grass = buildTileCache(sprites.grass, 256, "#263b26");
  }
  if (!tileCache.asphalt && sprites.asphalt.ready) {
    tileCache.asphalt = buildTileCache(sprites.asphalt, 256, "#2b2f36");
  }

  drawTiledVertical(tileCache.grass || sprites.grass, 0, 0, viewW, viewH, offsetDash, "#263b26");

  for (let i = propsList.length - 1; i >= 0; i--) {
    const p = propsList[i];
    if (!gameOver) p.y += speed * dtRef;
    drawSpriteFitted(p.sprite, p.x, p.y, p.size, p.size, "#386641", "bottom");
    if (p.y > viewH + 120) propsList.splice(i, 1);
  }

  drawTiledVertical(tileCache.asphalt || sprites.asphalt, roadLeft, 0, roadW, viewH, offsetDash, "#2b2f36");

  const dashH = 28;
  const gapH = 28;
  const period = dashH + gapH;
  const shift = ((offsetDash % period) + period) % period;
  ctx.fillStyle = "rgba(255, 255, 255, 0.55)";
  for (let i = 1; i < lanes; i++) {
    const x = Math.round(roadLeft + laneW * i - 1.5);
    for (let y = Math.floor(shift - period); y < viewH + period; y += period) {
      ctx.fillRect(x, y, 3, dashH);
    }
  }

  const fenceW = Math.max(14, Math.min(22, roadLeft * 0.36));
  const fenceH = Math.max(36, fenceW * 2.1);
  if (roadLeft >= 8) {
    drawFenceColumn(roadLeft - fenceW * 0.65, fenceH, fenceW, offsetDash, false);
    drawFenceColumn(roadLeft + roadW - fenceW * 0.35, fenceH, fenceW, offsetDash, true);
  }
}

function drawCrate(cx, cy, size) {
  const x = Math.round(cx - size / 2);
  const y = Math.round(cy - size / 2);
  const s = Math.round(size);

  ctx.fillStyle = "#8d5524";
  ctx.fillRect(x, y, s, s);
  ctx.strokeStyle = "#ffd166";
  ctx.lineWidth = 2.5;
  ctx.strokeRect(x + 1.5, y + 1.5, s - 3, s - 3);

  ctx.fillStyle = "#fff";
  ctx.font = `bold ${Math.round(s * 0.58)}px system-ui`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("?", cx, cy + 1);
  ctx.textBaseline = "alphabetic";
}

function resetGame() {
  lane = 1;
  currentX = laneX(lane);
  prevX = currentX;
  speed = 230;
  score = 0;
  hearts = MAX_HEARTS;
  invulnTimer = 0;
  ramCharges = 0;
  nitro = 100;
  extraNitro = 0;
  nitroActive = false;
  gameOver = false;
  sentResult = false;
  obstacles = [];
  coins = [];
  crates = [];
  propsList = [];
  spawnTimer = 0;
  coinTimer = 0;
  crateTimer = 3.5;
  propTimer = 0.4;
  dashOffset = 0;
  elapsedTime = 0;
  dtRef = 0;
  lastTime = performance.now();
  restartBtn.style.display = "none";
  scoreEl.textContent = "0";
  updateHud();
}

function moveLeft() { if (!gameOver && lane > 0) lane--; }
function moveRight() { if (!gameOver && lane < lanes - 1) lane++; }

window.addEventListener("keydown", (e) => {
  if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") moveLeft();
  if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") moveRight();
  if (e.code === "Space") nitroActive = true;
});
window.addEventListener("keyup", (e) => {
  if (e.code === "Space") nitroActive = false;
});

document.getElementById("leftBtn").addEventListener("pointerdown", (e) => { e.stopPropagation(); moveLeft(); });
document.getElementById("rightBtn").addEventListener("pointerdown", (e) => { e.stopPropagation(); moveRight(); });

const nitroBtn = document.getElementById("nitroBtn");
nitroBtn.addEventListener("pointerdown", (e) => { e.stopPropagation(); nitroActive = true; });
nitroBtn.addEventListener("pointerup", () => { nitroActive = false; });
nitroBtn.addEventListener("pointercancel", () => { nitroActive = false; });
nitroBtn.addEventListener("pointerleave", () => { nitroActive = false; });

let touchStartX = null;
canvas.addEventListener("pointerdown", (e) => { touchStartX = e.clientX; });
canvas.addEventListener("pointerup", (e) => {
  if (touchStartX === null) return;
  const dx = e.clientX - touchStartX;
  if (Math.abs(dx) > 32) dx < 0 ? moveLeft() : moveRight();
  touchStartX = null;
});

restartBtn.addEventListener("click", resetGame);

function applyCrateReward() {
  const roll = Math.random();
  if (roll < 0.36) {
    ramCharges += 1;
    showToast("Коробка: ТАРАН (1 машина)");
  } else if (roll < 0.68) {
    if (hearts < MAX_HEARTS) {
      hearts += 1;
      showToast("Коробка: +1 СЕРДЦЕ");
    } else {
      extraNitro = Math.min(100, extraNitro + 55);
      showToast("Полные жизни → Доп. НИТРО");
    }
  } else {
    extraNitro = 100;
    showToast("Коробка: Доп. НИТРО (x2 расход)");
  }
  updateHud();
}

function finishGame() {
  gameOver = true;
  nitroActive = false;
  const finalScore = Math.floor(score);
  if (finalScore > bestScore) {
    bestScore = finalScore;
    writeBest(bestScore);
    bestEl.textContent = bestScore;
  }
  restartBtn.style.display = "block";
  if (tg && !sentResult) {
    sentResult = true;
    tg.sendData(JSON.stringify({ score: finalScore, best: bestScore }));
  }
}

function loop(now) {
  const rawDt = (now - lastTime) / 1000;
  const dt = Math.min(0.033, Math.max(0, rawDt));
  dtRef = dt;
  lastTime = now;

  const roadW = viewW * ROAD_WIDTH_RATIO;
  const roadLeft = (viewW - roadW) / 2;
  const laneW = roadW / lanes;
  const carW = laneW * 0.56;
  const carH = carW * 1.6;
  const coinSize = laneW * 0.42;
  const crateSize = laneW * 0.48;
  const playerY = viewH - carH - 110;

  if (!gameOver) {
    elapsedTime += dt;
    if (invulnTimer > 0) invulnTimer = Math.max(0, invulnTimer - dt);

    const hasAnyNitro = nitro > 2 || extraNitro > 1;
    if (nitroActive && hasAnyNitro) {
      if (extraNitro > 0) {
        // Доп. нитро тратится в 2 раза быстрее основного (72/с против 36/с)
        extraNitro = Math.max(0, extraNitro - 72 * dt);
      } else {
        nitro = Math.max(0, nitro - 36 * dt);
      }
    } else {
      nitroActive = false;
      nitro = Math.min(100, nitro + 15 * dt);
    }

    const baseSpeed = Math.min(540, 230 + score * 0.35);
    speed = nitroActive ? baseSpeed * 1.38 : baseSpeed;
    dashOffset = (dashOffset + speed * dt) % 100000;

    score += (speed * 0.035) * dt;
    scoreEl.textContent = Math.floor(score);

    propTimer += dt;
    if (propTimer >= 0.55) {
      propTimer = 0;
      spawnPropRow(roadLeft, roadW);
    }

    spawnTimer += dt;
    const spawnInterval = Math.max(0.58, 1.25 - score * 0.0012);
    if (spawnTimer >= spawnInterval) {
      const candidateLane = Math.floor(Math.random() * lanes);
      const minGapY = carH * 1.55;
      const laneBlocked = obstacles.some(
        (ob) => ob.lane === candidateLane && ob.y < minGapY
      );

      if (!laneBlocked) {
        spawnTimer = 0;
        const sprite = enemySprites[Math.floor(Math.random() * enemySprites.length)];
        const isSports = sprite === sprites.sportsCar;
        obstacles.push({
          lane: candidateLane,
          y: -carH - 24,
          sprite,
          relSpeedFactor: isSports ? 1.06 : 1.0,
        });
      }
    }

    coinTimer += dt;
    if (coinTimer >= 1.35) {
      const candidateLane = Math.floor(Math.random() * lanes);
      const coinSpawnY = -40;
      const overlapsObstacle = obstacles.some(
        (ob) =>
          ob.lane === candidateLane &&
          coinSpawnY + coinSize > ob.y - 24 &&
          coinSpawnY - coinSize < ob.y + carH + 24
      );
      if (!overlapsObstacle) {
        coinTimer = 0;
        coins.push({ lane: candidateLane, y: coinSpawnY, taken: false });
      }
    }

    crateTimer += dt;
    if (crateTimer >= 6.5) {
      const candidateLane = Math.floor(Math.random() * lanes);
      const crateSpawnY = -46;
      const overlapsObstacle = obstacles.some(
        (ob) =>
          ob.lane === candidateLane &&
          crateSpawnY + crateSize > ob.y - 32 &&
          crateSpawnY - crateSize < ob.y + carH + 32
      );
      if (!overlapsObstacle) {
        crateTimer = 0;
        crates.push({ lane: candidateLane, y: crateSpawnY, taken: false });
      }
    }

    prevX = currentX;
    const targetX = laneX(lane);
    currentX += (targetX - currentX) * Math.min(1, dt * 16);
  }

  nitroBar.style.width = `${nitro}%`;
  extraNitroBar.style.width = `${extraNitro}%`;

  ctx.imageSmoothingEnabled = false;
  drawEnvironment(roadLeft, roadW, laneW, dashOffset);

  const steerVel = (currentX - prevX) / Math.max(dt, 0.001);
  const playerTiltDeg = Math.max(-3.5, Math.min(3.5, steerVel * 0.008));
  const playerX = currentX - carW / 2;

  const hitPadX = carW * 0.18;
  const hitPadY = carH * 0.14;
  const pLeft = playerX + hitPadX;
  const pRight = playerX + carW - hitPadX;
  const pTop = playerY + hitPadY;
  const pBottom = playerY + carH - hitPadY;

  for (let i = coins.length - 1; i >= 0; i--) {
    const c = coins[i];
    if (!gameOver) c.y += speed * dt;
    const cx = laneX(c.lane);

    const coveredByObstacle = obstacles.some((ob) => {
      if (ob.lane !== c.lane) return false;
      const ox = laneX(ob.lane) - carW / 2;
      return cx > ox + carW * 0.1 && cx < ox + carW * 0.9 && c.y > ob.y && c.y < ob.y + carH;
    });
    if (coveredByObstacle) {
      coins.splice(i, 1);
      continue;
    }

    drawSpriteFitted(sprites.coins, cx - coinSize / 2, c.y - coinSize / 2, coinSize, coinSize, "#ffd166");

    const hitCoin =
      !c.taken &&
      Math.abs(cx - currentX) < carW * 0.46 &&
      Math.abs(c.y - (playerY + carH / 2)) < carH * 0.46;

    if (hitCoin) {
      c.taken = true;
      score += 15;
      nitro = Math.min(100, nitro + 18);
      coins.splice(i, 1);
      continue;
    }
    if (c.y > viewH + 60) coins.splice(i, 1);
  }

  for (let i = crates.length - 1; i >= 0; i--) {
    const cr = crates[i];
    if (!gameOver) cr.y += speed * dt;
    const cx = laneX(cr.lane);

    drawCrate(cx, cr.y, crateSize);

    const hitCrate =
      !cr.taken &&
      Math.abs(cx - currentX) < carW * 0.5 &&
      Math.abs(cr.y - (playerY + carH / 2)) < carH * 0.5;

    if (hitCrate) {
      cr.taken = true;
      applyCrateReward();
      crates.splice(i, 1);
      continue;
    }
    if (cr.y > viewH + 70) crates.splice(i, 1);
  }

  for (let i = obstacles.length - 1; i >= 0; i--) {
    const ob = obstacles[i];
    if (!gameOver) ob.y += speed * ob.relSpeedFactor * dt;

    const ox = laneX(ob.lane) - carW / 2;
    drawSpriteFitted(ob.sprite, ox, ob.y, carW, carH, "#e63946", "bottom");

    const oLeft = ox + carW * 0.18;
    const oRight = ox + carW - carW * 0.18;
    const oTop = ob.y + carH * 0.14;
    const oBottom = ob.y + carH - carH * 0.14;

    const hit =
      pLeft < oRight &&
      pRight > oLeft &&
      pTop < oBottom &&
      pBottom > oTop;

    if (hit && !gameOver) {
      if (ramCharges > 0) {
        ramCharges -= 1;
        score += 30;
        obstacles.splice(i, 1);
        showToast("Машина уничтожена тараном!");
        updateHud();
        continue;
      }

      if (invulnTimer <= 0) {
        hearts -= 1;
        invulnTimer = 1.2;
        obstacles.splice(i, 1);
        updateHud();

        if (hearts <= 0) {
          finishGame();
          break;
        }
        showToast(`-1 сердце (осталось: ${hearts})`);
        continue;
      }
    }

    if (ob.y > viewH + 120) obstacles.splice(i, 1);
  }

  const blinkSkip = invulnTimer > 0 && Math.floor(invulnTimer * 12) % 2 === 0;
  if (!blinkSkip) {
    drawSpriteFitted(
      sprites.player,
      playerX,
      playerY,
      carW,
      carH,
      nitroActive ? "#00f5d4" : "#38b000",
      "bottom",
      playerTiltDeg
    );
  }

  if (ramCharges > 0) {
    ctx.strokeStyle = "#ffb703";
    ctx.lineWidth = 2.5;
    ctx.strokeRect(Math.round(playerX + 4), Math.round(playerY + 4), Math.round(carW - 8), Math.round(carH - 8));
  }

  if (gameOver) {
    ctx.fillStyle = "rgba(0,0,0,0.68)";
    ctx.fillRect(0, 0, viewW, viewH);
    ctx.fillStyle = "#fff";
    ctx.font = "bold 28px system-ui";
    ctx.textAlign = "center";
    ctx.fillText("Авария", viewW / 2, viewH / 2 - 44);
    ctx.font = "18px system-ui";
    ctx.fillText(`Счёт: ${Math.floor(score)} · Рекорд: ${bestScore}`, viewW / 2, viewH / 2 - 10);
  }

  requestAnimationFrame(loop);
}

resetGame();
requestAnimationFrame(loop);