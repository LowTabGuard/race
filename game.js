const tg = window.Telegram?.WebApp;
if (tg) { tg.ready(); tg.expand(); }

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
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

// Настройка поворота спрайтов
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

let asphaltPattern = null;
let grassPattern = null;

function drawSpriteFitted(img, x, y, boxW, boxH, fallbackColor, alignY = "center", extraAngleDeg = 0) {
  if (!img?.ready || img.naturalWidth <= 0 || img.naturalHeight <= 0) {
    ctx.fillStyle = fallbackColor;
    ctx.fillRect(x, y, boxW, boxH);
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

  ctx.save();
  ctx.translate(drawX + drawW / 2, drawY + drawH / 2);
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
  canvas.width = Math.min(window.innerWidth, 480);
  canvas.height = window.innerHeight;
}
resize();
window.addEventListener("resize", resize);

function laneX(l) {
  const roadW = canvas.width * ROAD_WIDTH_RATIO;
  const roadLeft = (canvas.width - roadW) / 2;
  return roadLeft + (roadW / lanes) * (l + 0.5);
}

function getReadyProps() {
  return sprites.props.filter((p) => p.ready && p.naturalWidth > 0);
}

function spawnPropRow(roadLeft, roadW) {
  const ready = getReadyProps();
  if (ready.length === 0) return;

  const leftMargin = roadLeft;
  const rightMargin = canvas.width - (roadLeft + roadW);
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

    propsList.push({
      side,
      x,
      y: -size - 24,
      size,
      sprite,
    });
  }
}

function drawFenceColumn(edgeX, segH, segW, offsetDash, mirrorX = false) {
  const fence = sprites.fence;
  const hasAtlas = fence?.ready && fence.naturalWidth > 16 && fence.naturalHeight > 16;

  const sx = hasAtlas ? Math.floor(fence.naturalWidth * 0.72) : 0;
  const sy = 0;
  const sw = hasAtlas ? Math.max(8, Math.floor(fence.naturalWidth * 0.28)) : 0;
  const sh = hasAtlas ? fence.naturalHeight : 0;

  const offset = offsetDash % segH;
  for (let y = -segH + offset; y < canvas.height + segH; y += segH) {
    ctx.save();
    if (mirrorX) {
      ctx.translate(edgeX + segW / 2, y + segH / 2);
      ctx.scale(-1, 1);
      if (hasAtlas) {
        ctx.drawImage(fence, sx, sy, sw, sh, -segW / 2, -segH / 2, segW, segH);
      } else {
        ctx.fillStyle = "#6b442a";
        ctx.fillRect(-segW / 2, -segH / 2, segW, segH);
      }
    } else if (hasAtlas) {
      ctx.drawImage(fence, sx, sy, sw, sh, edgeX, y, segW, segH);
    } else {
      ctx.fillStyle = "#6b442a";
      ctx.fillRect(edgeX, y, segW, segH);
    }
    ctx.restore();
  }
}

function drawEnvironment(roadLeft, roadW, laneW, offsetDash) {
  // Текстура травы на обочинах
  if (sprites.grass.ready && sprites.grass.naturalWidth > 0) {
    if (!grassPattern) {
      grassPattern = ctx.createPattern(sprites.grass, "repeat");
    }
    if (grassPattern) {
      const tileH = sprites.grass.naturalHeight || 64;
      const offsetY = offsetDash % tileH;
      ctx.save();
      ctx.translate(0, offsetY);
      ctx.fillStyle = grassPattern;
      ctx.fillRect(0, -tileH, canvas.width, canvas.height + tileH * 2);
      ctx.restore();
    } else {
      ctx.fillStyle = "#263b26";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
  } else {
    ctx.fillStyle = "#263b26";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  // Деревья и кусты
  for (let i = propsList.length - 1; i >= 0; i--) {
    const p = propsList[i];
    if (!gameOver) p.y += speed * dtRef;
    drawSpriteFitted(p.sprite, p.x, p.y, p.size, p.size, "#386641", "bottom");
    if (p.y > canvas.height + 120) propsList.splice(i, 1);
  }

  // Полотно дороги
  ctx.save();
  ctx.beginPath();
  ctx.rect(roadLeft, 0, roadW, canvas.height);
  ctx.clip();

  if (sprites.asphalt.ready && sprites.asphalt.naturalWidth > 0) {
    if (!asphaltPattern) {
      asphaltPattern = ctx.createPattern(sprites.asphalt, "repeat");
    }
    if (asphaltPattern) {
      const tileH = sprites.asphalt.naturalHeight || 128;
      const offsetY = offsetDash % tileH;
      ctx.save();
      ctx.translate(roadLeft, offsetY);
      ctx.fillStyle = asphaltPattern;
      ctx.fillRect(-roadLeft, -tileH, canvas.width + roadLeft, canvas.height + tileH * 2);
      ctx.restore();
    }
  } else {
    ctx.fillStyle = "#2b2f36";
    ctx.fillRect(roadLeft, 0, roadW, canvas.height);
  }

  // Разметка полос
  ctx.strokeStyle = "rgba(255, 255, 255, 0.55)";
  ctx.lineWidth = 3;
  ctx.setLineDash([28, 28]);
  ctx.lineDashOffset = -offsetDash;
  for (let i = 1; i < lanes; i++) {
    const x = roadLeft + laneW * i;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, canvas.height);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.restore();

  // Заборы по краям дороги
  const fenceW = Math.max(14, Math.min(22, roadLeft * 0.36));
  const fenceH = Math.max(36, fenceW * 2.1);
  if (roadLeft >= 8) {
    drawFenceColumn(roadLeft - fenceW * 0.65, fenceH, fenceW, offsetDash, false);
    drawFenceColumn(roadLeft + roadW - fenceW * 0.35, fenceH, fenceW, offsetDash, true);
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

function getObstacleCenterX(ob, laneW, carW) {
  const base = laneX(ob.lane);
  const maxSway = laneW * 0.11;
  const sway = Math.sin(elapsedTime * ob.swayFreq + ob.phase) * maxSway;
  return base + sway;
}

function loop(now) {
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  dtRef = dt;
  lastTime = now;

  const roadW = canvas.width * ROAD_WIDTH_RATIO;
  const roadLeft = (canvas.width - roadW) / 2;
  const laneW = roadW / lanes;
  const carW = laneW * 0.56;
  const carH = carW * 1.6;
  const coinSize = laneW * 0.42;
  const playerY = canvas.height - carH - 110;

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
          // Разница скоростей: спорткар едет быстрее встречного потока, мусоровоз — медленнее
          relSpeedFactor: isSports ? 1.22 : 0.82,
          phase: Math.random() * Math.PI * 2,
          swayFreq: 1.4 + Math.random() * 1.1,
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

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = false;

  drawEnvironment(roadLeft, roadW, laneW, dashOffset);

  const steerVel = (currentX - prevX) / Math.max(dt, 0.001);
  const playerTiltDeg = Math.max(-7, Math.min(7, steerVel * 0.015));
  const playerJitterY = gameOver ? 0 : Math.sin(elapsedTime * 38) * (nitroActive ? 1.6 : 0.7);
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
      const obCenterX = getObstacleCenterX(ob, laneW, carW);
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

    const bobY = c.y + Math.sin(elapsedTime * 6 + i) * 3;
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
    if (c.y > canvas.height + 60) coins.splice(i, 1);
  }

  for (let i = obstacles.length - 1; i >= 0; i--) {
    const ob = obstacles[i];
    if (!gameOver) ob.y += speed * ob.relSpeedFactor * dt;

    const obCenterX = getObstacleCenterX(ob, laneW, carW);
    const ox = obCenterX - carW / 2;
    const swayDeriv = Math.cos(elapsedTime * ob.swayFreq + ob.phase) * ob.swayFreq * laneW * 0.11;
    const obTiltDeg = Math.max(-4, Math.min(4, swayDeriv * 0.08));
    const obJitterY = gameOver ? 0 : Math.sin(elapsedTime * 30 + ob.phase) * 0.6;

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
    if (ob.y > canvas.height + 120) obstacles.splice(i, 1);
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
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#fff";
    ctx.font = "bold 28px system-ui";
    ctx.textAlign = "center";
    ctx.fillText("Авария", canvas.width / 2, canvas.height / 2 - 44);
    ctx.font = "18px system-ui";
    ctx.fillText(`Счёт: ${Math.floor(score)} · Рекорд: ${bestScore}`, canvas.width / 2, canvas.height / 2 - 10);
  }

  requestAnimationFrame(loop);
}

resetGame();
requestAnimationFrame(loop);