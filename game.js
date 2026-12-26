const tg = window.Telegram?.WebApp;
if (tg) { tg.ready(); tg.expand(); }

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d", { alpha: false });
const scoreEl = document.getElementById("score");
const bestEl = document.getElementById("best");
const nitroBar = document.getElementById("nitroBar");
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

// Кеш тайлов для снижения нагрузки на мобильный WebView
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
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
    return;
  }

  const tileW = src.width || src.naturalWidth;
  const tileH = src.height || src.naturalHeight;
  const shift = ((offsetY % tileH) + tileH) % tileH;

  ctx.save();
  ctx.beginPath();
  ctx.rect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  ctx.clip();

  for (let ty = Math.floor(y + shift - tileH); ty < y + h + tileH; ty += tileH) {
    for (let tx = Math.floor(x); tx < x + w + tileW; tx += tileW) {
      ctx.drawImage(src, tx, ty, tileW, tileH);
    }
  }
  ctx.restore();
}

function drawSpriteFitted(img, x, y, boxW, boxH, fallbackColor, alignY = "center", extraAngleDeg = 0) {
  const rx = Math.round(x);
  const ry = Math.round(y);
  const rw = Math.round(boxW);
  const rh = Math.round(boxH);

  if (!img?.ready || img.naturalWidth <= 0 || img.naturalHeight <= 0) {
    ctx.fillStyle = fallbackColor;
    ctx.fillRect(rx, ry, rw, rh);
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
const lanes = 3;
let lane, currentX, prevX, speed, score, nitro, nitroActive, gameOver, obstacles, coins, propsList, spawnTimer, coinTimer, propTimer, dashOffset, elapsedTime, lastTime, sentResult, dtRef;

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  const cssW = Math.min(window.innerWidth, 480);
  const cssH = window.innerHeight;
  canvas.style.width = `${cssW}px`;
  canvas.style.height = `${cssH}px`;
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
resize();
window.addEventListener("resize", resize);

function getViewSize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  return { w: canvas.width / dpr, h: canvas.height / dpr };
}

function laneX(l) {
  const { w } = getViewSize();
  const roadW = w * ROAD_WIDTH_RATIO;
  const roadLeft = (w - roadW) / 2;
  return roadLeft + (roadW / lanes) * (l + 0.5);
}

function getReadyProps() {
  return sprites.props.filter((p) => p.ready && p.naturalWidth > 0);
}

function spawnPropRow(roadLeft, roadW, viewW) {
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

function drawFenceColumn(edgeX, segH, segW, offsetDash, viewH, mirrorX = false) {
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

function drawEnvironment(roadLeft, roadW, laneW, offsetDash, viewW, viewH) {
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

  // Разметка полос без setLineDash на каждом кадре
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
    drawFenceColumn(roadLeft - fenceW * 0.65, fenceH, fenceW, offsetDash, viewH, false);
    drawFenceColumn(roadLeft + roadW - fenceW * 0.35, fenceH, fenceW, offsetDash, viewH, true);
  }
}

function resetGame() {
  lane = 1;
  currentX = laneX(lane);
  prevX = currentX;
  speed = 230;
  score = 0;
  nitro = 100;
  nitroActive = false;
  gameOver = false;
  sentResult = false;
  obstacles = [];
  coins = [];
  propsList = [];
  spawnTimer = 0;
  coinTimer = 0;
  propTimer = 0.4;
  dashOffset = 0;
  elapsedTime = 0;
  dtRef = 0;
  lastTime = performance.now();
  restartBtn.style.display = "none";
  scoreEl.textContent = "0";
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

function getObstacleCenterX(ob, laneW) {
  const base = laneX(ob.lane);
  const maxSway = laneW * 0.035;
  const sway = Math.sin(elapsedTime * ob.swayFreq + ob.phase) * maxSway;
  return base + sway;
}

function loop(now) {
  const rawDt = (now - lastTime) / 1000;
  const dt = Math.min(0.033, Math.max(0, rawDt));
  dtRef = dt;
  lastTime = now;

  const { w: viewW, h: viewH } = getViewSize();
  const roadW = viewW * ROAD_WIDTH_RATIO;
  const roadLeft = (viewW - roadW) / 2;
  const laneW = roadW / lanes;
  const carW = laneW * 0.56;
  const carH = carW * 1.6;
  const coinSize = laneW * 0.42;
  const playerY = viewH - carH - 110;

  if (!gameOver) {
    elapsedTime += dt;

    if (nitroActive && nitro > 2) {
      nitro = Math.max(0, nitro - 36 * dt);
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
      spawnPropRow(roadLeft, roadW, viewW);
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
          phase: Math.random() * Math.PI * 2,
          swayFreq: 0.9 + Math.random() * 0.5,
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

    prevX = currentX;
    const targetX = laneX(lane);
    currentX += (targetX - currentX) * Math.min(1, dt * 16);
  }

  nitroBar.style.width = `${nitro}%`;

  ctx.imageSmoothingEnabled = false;
  drawEnvironment(roadLeft, roadW, laneW, dashOffset, viewW, viewH);

  const steerVel = (currentX - prevX) / Math.max(dt, 0.001);
  const playerTiltDeg = Math.max(-3.5, Math.min(3.5, steerVel * 0.008));
  const playerJitterY = gameOver ? 0 : Math.sin(elapsedTime * 32) * (nitroActive ? 0.6 : 0.25);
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
      const obCenterX = getObstacleCenterX(ob, laneW);
      const ox = obCenterX - carW / 2;
      return (
        cx > ox + carW * 0.1 &&
        cx < ox + carW * 0.9 &&
        c.y > ob.y - coinSize * 0.35 &&
        c.y < ob.y + carH + coinSize * 0.35
      );
    });
    if (coveredByObstacle) {
      coins.splice(i, 1);
      continue;
    }

    const bobY = c.y + Math.sin(elapsedTime * 5 + i) * 1.5;
    if (sprites.coins.ready && sprites.coins.naturalWidth > 0) {
      drawSpriteFitted(sprites.coins, cx - coinSize / 2, bobY - coinSize / 2, coinSize, coinSize, "#ffd166");
    } else {
      ctx.fillStyle = "#ffd166";
      ctx.beginPath();
      ctx.arc(cx, bobY, coinSize * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }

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

  for (let i = obstacles.length - 1; i >= 0; i--) {
    const ob = obstacles[i];
    if (!gameOver) ob.y += speed * ob.relSpeedFactor * dt;

    const obCenterX = getObstacleCenterX(ob, laneW);
    const ox = obCenterX - carW / 2;
    const swayDeriv = Math.cos(elapsedTime * ob.swayFreq + ob.phase) * ob.swayFreq * laneW * 0.035;
    const obTiltDeg = Math.max(-1.8, Math.min(1.8, swayDeriv * 0.05));
    const obJitterY = gameOver ? 0 : Math.sin(elapsedTime * 24 + ob.phase) * 0.2;

    drawSpriteFitted(ob.sprite, ox, ob.y + obJitterY, carW, carH, "#e63946", "bottom", obTiltDeg);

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
      gameOver = true;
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
    if (ob.y > viewH + 120) obstacles.splice(i, 1);
  }

  drawSpriteFitted(
    sprites.player,
    playerX,
    playerY + playerJitterY,
    carW,
    carH,
    nitroActive ? "#00f5d4" : "#38b000",
    "bottom",
    playerTiltDeg
  );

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