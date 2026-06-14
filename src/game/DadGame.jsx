import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import {
  checkWinLoss,
  cloneLevel,
  createAttack,
  distance,
  enemyTurn,
  resolveAttackArrival,
  updateAttacks,
  updateTroopGrowth,
} from "./gameLogic.js";
import { levels } from "./levels.js";

const BOARD_WIDTH = 15.2;
const BOARD_DEPTH = 9.2;
const OWNER_COLORS = {
  player: 0x2489ff,
  enemy: 0xee3f59,
  neutral: 0x8a93a2,
};
const OWNER_DARK = {
  player: 0x1055aa,
  enemy: 0x9f2338,
  neutral: 0x4e5968,
};
const OWNER_GLOW = {
  player: 0x5bb8ff,
  enemy: 0xff5f70,
  neutral: 0xc5ceda,
};
const CONNECTION_DISTANCE = 0.26;

function worldFromBase(base) {
  return new THREE.Vector3((base.x - 0.5) * BOARD_WIDTH, 0, (base.y - 0.5) * BOARD_DEPTH);
}

function makeTextSprite(text, options = {}) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
  });
  const sprite = new THREE.Sprite(material);
  const color = options.color ?? "#ffffff";
  const background = options.background ?? "rgba(5, 12, 22, 0.78)";

  const setText = (nextText) => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = background;
    roundRect(ctx, 26, 28, 204, 72, 18);
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.font = "800 54px Inter, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(nextText, 128, 66);
    texture.needsUpdate = true;
  };

  setText(text);
  sprite.userData.setText = setText;
  sprite.userData.lastText = text;
  return sprite;
}

function roundRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + width, y, x + width, y + height, radius);
  ctx.arcTo(x + width, y + height, x, y + height, radius);
  ctx.arcTo(x, y + height, x, y, radius);
  ctx.arcTo(x, y, x + width, y, radius);
  ctx.closePath();
}

function disposeObject(object) {
  object.traverse((child) => {
    if (child.geometry) {
      child.geometry.dispose();
    }
    if (child.material) {
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      materials.forEach((material) => {
        if (material.map) {
          material.map.dispose();
        }
        material.dispose();
      });
    }
  });
}

function clearGroup(group) {
  while (group.children.length > 0) {
    const child = group.children.pop();
    disposeObject(child);
  }
}

function setArmyColor(group, owner) {
  group.traverse((child) => {
    if (child.isMesh && child.userData.armyPart) {
      child.material.color.setHex(child.userData.darkPart ? OWNER_DARK[owner] : OWNER_COLORS[owner]);
    }
  });
}

function createSoldier(owner, scale = 1) {
  const group = new THREE.Group();
  group.scale.setScalar(scale);

  const bodyMaterial = new THREE.MeshStandardMaterial({
    color: OWNER_COLORS[owner],
    roughness: 0.58,
    metalness: 0.04,
  });
  const darkMaterial = new THREE.MeshStandardMaterial({
    color: OWNER_DARK[owner],
    roughness: 0.68,
    metalness: 0.02,
  });
  const skinMaterial = new THREE.MeshStandardMaterial({
    color: 0xf4c49a,
    roughness: 0.7,
  });

  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.42, 8), bodyMaterial);
  body.position.y = 0.48;
  body.castShadow = true;
  body.userData.armyPart = true;
  group.add(body);

  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.2, 0.08), darkMaterial);
  pack.position.set(0, 0.49, -0.13);
  pack.castShadow = true;
  pack.userData.armyPart = true;
  pack.userData.darkPart = true;
  group.add(pack);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), skinMaterial);
  head.position.y = 0.78;
  head.castShadow = true;
  group.add(head);

  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.58), darkMaterial);
  helmet.position.y = 0.83;
  helmet.castShadow = true;
  helmet.userData.armyPart = true;
  helmet.userData.darkPart = true;
  group.add(helmet);

  const limbGeometry = new THREE.CylinderGeometry(0.035, 0.04, 0.33, 7);
  const makeLimb = (x, y, z, material) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, z);
    const limb = new THREE.Mesh(limbGeometry.clone(), material);
    limb.position.y = -0.16;
    limb.castShadow = true;
    limb.userData.armyPart = true;
    limb.userData.darkPart = material === darkMaterial;
    pivot.add(limb);
    group.add(pivot);
    return pivot;
  };

  const leftArm = makeLimb(-0.13, 0.62, 0.02, bodyMaterial);
  const rightArm = makeLimb(0.13, 0.62, 0.02, bodyMaterial);
  const leftLeg = makeLimb(-0.07, 0.28, 0.01, darkMaterial);
  const rightLeg = makeLimb(0.07, 0.28, 0.01, darkMaterial);

  const rifle = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.46), darkMaterial);
  rifle.position.set(0.17, 0.55, 0.16);
  rifle.rotation.x = 0.45;
  rifle.castShadow = true;
  rifle.userData.armyPart = true;
  rifle.userData.darkPart = true;
  group.add(rifle);

  group.userData.limbs = { leftArm, rightArm, leftLeg, rightLeg };
  return group;
}

function animateSoldier(soldier, time, phase = 0, running = true) {
  const limbs = soldier.userData.limbs;
  if (!limbs) {
    return;
  }

  const stride = running ? Math.sin(time * 12 + phase) : Math.sin(time * 3 + phase) * 0.15;
  limbs.leftLeg.rotation.x = stride * 0.78;
  limbs.rightLeg.rotation.x = -stride * 0.78;
  limbs.leftArm.rotation.x = -stride * 0.65;
  limbs.rightArm.rotation.x = stride * 0.65;
}

function createBaseGroup(base) {
  const group = new THREE.Group();
  const basePosition = worldFromBase(base);
  group.position.copy(basePosition);
  group.userData.baseId = base.id;

  const zone = new THREE.Mesh(
    new THREE.CircleGeometry(1.82, 48),
    new THREE.MeshBasicMaterial({
      color: OWNER_GLOW[base.owner],
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
    }),
  );
  zone.rotation.x = -Math.PI / 2;
  zone.position.y = 0.015;
  group.add(zone);

  const tileMaterial = new THREE.MeshStandardMaterial({
    color: 0x253446,
    roughness: 0.84,
    metalness: 0.03,
  });
  const tile = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 0.16, 6), tileMaterial);
  tile.position.y = 0.04;
  tile.rotation.y = Math.PI / 6;
  tile.receiveShadow = true;
  tile.userData.baseId = base.id;
  group.add(tile);

  const padMaterial = new THREE.MeshStandardMaterial({
    color: OWNER_COLORS[base.owner],
    roughness: 0.48,
    metalness: 0.04,
    emissive: OWNER_DARK[base.owner],
    emissiveIntensity: base.owner === "enemy" ? 0.22 : 0.08,
  });
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.86, 0.98, 0.44, 6), padMaterial);
  pad.position.y = 0.28;
  pad.rotation.y = Math.PI / 6;
  pad.castShadow = true;
  pad.receiveShadow = true;
  pad.userData.baseId = base.id;
  group.add(pad);

  const towerMaterial = new THREE.MeshStandardMaterial({
    color: OWNER_DARK[base.owner],
    roughness: 0.5,
    metalness: 0.05,
    emissive: OWNER_DARK[base.owner],
    emissiveIntensity: base.owner === "enemy" ? 0.16 : 0.04,
  });
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.52, 0.72, 12), towerMaterial);
  tower.position.y = 0.86;
  tower.castShadow = true;
  tower.userData.baseId = base.id;
  group.add(tower);

  const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.36, 0.18, 6), towerMaterial);
  roof.position.y = 1.31;
  roof.rotation.y = Math.PI / 6;
  roof.castShadow = true;
  roof.userData.baseId = base.id;
  group.add(roof);

  const antenna = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.018, 0.54, 8),
    new THREE.MeshStandardMaterial({ color: 0xf8fbff, roughness: 0.45, metalness: 0.25 }),
  );
  antenna.position.set(-0.28, 1.66, 0.05);
  antenna.castShadow = true;
  antenna.userData.baseId = base.id;
  group.add(antenna);

  const dish = new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
    new THREE.MeshStandardMaterial({ color: 0xf8fbff, roughness: 0.4, metalness: 0.22 }),
  );
  dish.position.set(-0.28, 1.95, 0.05);
  dish.rotation.x = -0.7;
  dish.castShadow = true;
  dish.userData.baseId = base.id;
  group.add(dish);

  const bunkerMaterial = new THREE.MeshStandardMaterial({
    color: 0x1b2634,
    roughness: 0.72,
    metalness: 0.04,
  });
  const barricades = new THREE.Group();
  for (let index = 0; index < 3; index += 1) {
    const barricade = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.18, 0.18), bunkerMaterial);
    const angle = index * ((Math.PI * 2) / 3) + 0.4;
    barricade.position.set(Math.cos(angle) * 1.02, 0.22, Math.sin(angle) * 1.02);
    barricade.rotation.y = -angle;
    barricade.castShadow = true;
    barricade.userData.baseId = base.id;
    barricades.add(barricade);
  }
  group.add(barricades);

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(1.28, 0.055, 8, 56),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95 }),
  );
  ring.position.y = 0.18;
  ring.rotation.x = Math.PI / 2;
  ring.visible = false;
  group.add(ring);

  const enemyGlow = new THREE.Mesh(
    new THREE.TorusGeometry(1.46, 0.055, 8, 64),
    new THREE.MeshBasicMaterial({
      color: 0xff4058,
      transparent: true,
      opacity: 0.32,
    }),
  );
  enemyGlow.position.y = 0.12;
  enemyGlow.rotation.x = Math.PI / 2;
  enemyGlow.visible = base.owner === "enemy";
  group.add(enemyGlow);

  const hitArea = new THREE.Mesh(
    new THREE.SphereGeometry(1.38, 16, 10),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
  );
  hitArea.position.y = 0.62;
  hitArea.userData.baseId = base.id;
  group.add(hitArea);

  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.025, 0.025, 0.92, 8),
    new THREE.MeshStandardMaterial({ color: 0xf5f7fb, roughness: 0.55 }),
  );
  pole.position.set(0.42, 1.35, 0.04);
  pole.castShadow = true;
  group.add(pole);

  const flag = new THREE.Mesh(
    new THREE.PlaneGeometry(0.58, 0.34),
    new THREE.MeshBasicMaterial({ color: OWNER_COLORS[base.owner], side: THREE.DoubleSide }),
  );
  flag.position.set(0.74, 1.6, 0.04);
  flag.rotation.y = -0.18;
  group.add(flag);

  const label = makeTextSprite(String(Math.floor(base.troops)));
  label.position.set(0, 1.92, 0);
  label.scale.set(1.62, 0.82, 1);
  group.add(label);

  const garrison = new THREE.Group();
  for (let index = 0; index < 4; index += 1) {
    const soldier = createSoldier(base.owner, 0.38);
    const angle = index * (Math.PI / 2) + Math.PI / 4;
    soldier.position.set(Math.cos(angle) * 0.62, 0.16, Math.sin(angle) * 0.62);
    soldier.rotation.y = -angle + Math.PI / 2;
    garrison.add(soldier);
  }
  group.add(garrison);

  group.userData.parts = { zone, pad, tower, roof, ring, enemyGlow, flag, label, garrison };
  return group;
}

function updateBaseGroup(group, base, selectedBaseId, hoveredBaseId, effect, time) {
  const parts = group.userData.parts;
  const selected = selectedBaseId === base.id;
  const hovered = hoveredBaseId === base.id;
  const capturePulse = effect?.type === "captured" ? Math.max(0, 1 - effect.age / 0.72) : 0;
  const attackedPulse = effect?.type === "attacked" ? Math.max(0, 1 - effect.age / 0.45) : 0;

  group.position.copy(worldFromBase(base));
  if (effect?.type === "attacked") {
    group.position.x += Math.sin(time * 60) * 0.055 * attackedPulse;
    group.position.z += Math.cos(time * 54) * 0.045 * attackedPulse;
  }

  const selectedPulse = selected ? 1 + Math.sin(time * 6.5) * 0.075 : 1;
  const hoverLift = hovered ? 0.08 : 0;
  parts.pad.position.y = 0.28 + hoverLift + capturePulse * 0.08;
  parts.tower.position.y = 0.86 + hoverLift + capturePulse * 0.12;
  parts.roof.position.y = 1.31 + hoverLift + capturePulse * 0.12;
  parts.flag.position.y = 1.6 + hoverLift + capturePulse * 0.12;
  parts.ring.scale.setScalar(selectedPulse + capturePulse * 0.25);
  parts.enemyGlow.scale.setScalar(1 + Math.sin(time * 4) * 0.035);

  parts.zone.scale.setScalar(base.owner === "neutral" ? 0.96 : 1.08);
  parts.zone.material.color.setHex(OWNER_GLOW[base.owner]);
  parts.zone.material.opacity = base.owner === "neutral" ? 0.13 : 0.23;
  parts.pad.material.color.setHex(OWNER_COLORS[base.owner]);
  parts.pad.material.emissive.setHex(OWNER_DARK[base.owner]);
  parts.pad.material.emissiveIntensity = base.owner === "enemy" ? 0.24 : 0.09 + capturePulse * 0.6;
  parts.tower.material.color.setHex(OWNER_DARK[base.owner]);
  parts.tower.material.emissive.setHex(OWNER_DARK[base.owner]);
  parts.tower.material.emissiveIntensity = base.owner === "enemy" ? 0.18 : capturePulse * 0.45;
  parts.roof.material.color.setHex(OWNER_DARK[base.owner]);
  parts.roof.material.emissive.setHex(OWNER_DARK[base.owner]);
  parts.roof.material.emissiveIntensity = base.owner === "enemy" ? 0.18 : capturePulse * 0.45;
  parts.flag.material.color.setHex(OWNER_COLORS[base.owner]);
  parts.ring.visible = selected || capturePulse > 0.01;
  parts.ring.material.color.setHex(capturePulse > 0.01 ? OWNER_GLOW[base.owner] : 0xffffff);
  parts.ring.material.opacity = selected ? 0.95 : capturePulse;
  parts.enemyGlow.visible = base.owner === "enemy";
  parts.garrison.visible = base.owner !== "neutral" && base.troops >= 4;

  const nextText = String(Math.floor(base.troops));
  if (parts.label.userData.lastText !== nextText) {
    parts.label.userData.setText(nextText);
    parts.label.userData.lastText = nextText;
  }

  parts.garrison.children.forEach((soldier, index) => {
    setArmyColor(soldier, base.owner);
    animateSoldier(soldier, time, index * 0.6, false);
  });
}

function createAttackGroup(attack) {
  const group = new THREE.Group();
  group.userData.attackId = attack.id;

  const material = new THREE.LineBasicMaterial({
    color: attack.owner === "player" ? 0x80d6ff : 0xff8392,
    transparent: true,
    opacity: 0.72,
  });
  const line = new THREE.Line(new THREE.BufferGeometry(), material);
  group.add(line);

  const soldiers = new THREE.Group();
  const soldierCount = Math.max(4, Math.min(10, Math.ceil(attack.amount / 4)));
  for (let index = 0; index < soldierCount; index += 1) {
    const soldier = createSoldier(attack.owner, 0.68);
    soldier.userData.phase = index * 0.65;
    soldier.userData.sideOffset = (index - (soldierCount - 1) / 2) * 0.25;
    soldiers.add(soldier);
  }
  group.add(soldiers);

  const dots = new THREE.Group();
  const dotMaterial = new THREE.MeshBasicMaterial({
    color: attack.owner === "player" ? 0xaee8ff : 0xffa2ae,
    transparent: true,
    opacity: 0.95,
  });
  for (let index = 0; index < 4; index += 1) {
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.14 - index * 0.014, 12, 8), dotMaterial);
    dot.userData.lag = index * 0.06;
    dots.add(dot);
  }
  group.add(dots);

  const label = makeTextSprite(String(attack.amount), {
    background: attack.owner === "player" ? "rgba(8, 60, 116, 0.86)" : "rgba(118, 18, 36, 0.86)",
  });
  label.scale.set(1.35, 0.68, 1);
  group.add(label);

  group.userData.parts = { line, soldiers, dots, label };
  return group;
}

function updateAttackGroup(group, attack, bases, time) {
  const source = bases.find((base) => base.id === attack.sourceId);
  const target = bases.find((base) => base.id === attack.targetId);
  if (!source || !target) {
    group.visible = false;
    return;
  }

  group.visible = true;
  const start = worldFromBase(source);
  const end = worldFromBase(target);
  const current = start.clone().lerp(end, attack.progress);
  const direction = end.clone().sub(start);
  const yaw = Math.atan2(direction.x, direction.z);
  const side = new THREE.Vector3(direction.z, 0, -direction.x).normalize();
  const parts = group.userData.parts;

  parts.line.geometry.dispose();
  parts.line.geometry = new THREE.BufferGeometry().setFromPoints([
    start.clone().setY(0.18),
    current.clone().setY(0.18),
  ]);

  parts.soldiers.children.forEach((soldier, index) => {
    const lag = index * 0.018;
    const progress = Math.max(0, attack.progress - lag);
    const position = start.clone().lerp(end, progress);
    position.add(side.clone().multiplyScalar(soldier.userData.sideOffset));
    position.y = 0.18 + Math.sin(time * 12 + soldier.userData.phase) * 0.045;
    soldier.position.copy(position);
    soldier.rotation.y = yaw;
    animateSoldier(soldier, time, soldier.userData.phase, true);
  });

  parts.dots.children.forEach((dot, index) => {
    const progress = Math.max(0, attack.progress - dot.userData.lag);
    const position = start.clone().lerp(end, progress);
    position.y = 0.66 + Math.sin(time * 10 + index) * 0.05;
    dot.position.copy(position);
  });

  parts.label.position.copy(current).add(new THREE.Vector3(0, 1.55, 0));
}

function createFeedbackGroup(effect, base) {
  const group = new THREE.Group();
  group.userData.effectId = effect.id;
  group.position.copy(worldFromBase(base));

  const color = effect.owner ? OWNER_GLOW[effect.owner] : 0xffffff;
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(1.25, 0.07, 8, 72),
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    }),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.26;
  group.add(ring);

  const flash = new THREE.Mesh(
    new THREE.CircleGeometry(1.45, 48),
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    }),
  );
  flash.rotation.x = -Math.PI / 2;
  flash.position.y = 0.075;
  group.add(flash);

  group.userData.parts = { ring, flash };
  return group;
}

function updateFeedbackGroup(group, effect, base) {
  const parts = group.userData.parts;
  const duration = effect.type === "captured" ? 0.86 : 0.48;
  const progress = Math.min(effect.age / duration, 1);
  const fade = 1 - progress;
  group.position.copy(worldFromBase(base));
  parts.ring.scale.setScalar(1 + progress * (effect.type === "captured" ? 1.1 : 0.45));
  parts.flash.scale.setScalar(1 + progress * 0.55);
  parts.ring.material.opacity = fade * (effect.type === "captured" ? 0.95 : 0.62);
  parts.flash.material.opacity = fade * (effect.type === "captured" ? 0.34 : 0.2);
}

function createRouteLine(start, end) {
  const direction = end.clone().sub(start);
  const length = direction.length();
  const geometry = new THREE.CylinderGeometry(0.095, 0.095, length, 12);
  const material = new THREE.MeshBasicMaterial({
    color: 0xe7f3ff,
    transparent: true,
    opacity: 0.52,
  });
  const cylinder = new THREE.Mesh(geometry, material);
  cylinder.position.copy(start).lerp(end, 0.5).setY(0.115);
  cylinder.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.clone().normalize());
  return cylinder;
}

function pointFromWorld(vector) {
  return new THREE.Vector2(vector.x, vector.z);
}

function createBlobShape(base) {
  const center = pointFromWorld(worldFromBase(base));
  const shape = new THREE.Shape();
  const points = [];
  const sides = 12;
  const seed = [...base.id].reduce((sum, char) => sum + char.charCodeAt(0), 0);

  for (let index = 0; index < sides; index += 1) {
    const angle = index * ((Math.PI * 2) / sides);
    const wobble = 1 + Math.sin(seed * 0.37 + index * 1.72) * 0.12;
    const radius = (base.owner === "neutral" ? 1.42 : 1.55) * wobble;
    points.push(new THREE.Vector2(center.x + Math.cos(angle) * radius, center.y + Math.sin(angle) * radius));
  }

  shape.moveTo(points[0].x, points[0].y);
  points.slice(1).forEach((point) => shape.lineTo(point.x, point.y));
  shape.closePath();
  return shape;
}

function createConnectorShape(source, target) {
  const start = pointFromWorld(worldFromBase(source));
  const end = pointFromWorld(worldFromBase(target));
  const direction = end.clone().sub(start).normalize();
  const normal = new THREE.Vector2(-direction.y, direction.x);
  const width = 0.72;
  const cap = 0.46;
  const shape = new THREE.Shape();
  const points = [
    start.clone().add(normal.clone().multiplyScalar(width)).sub(direction.clone().multiplyScalar(cap)),
    end.clone().add(normal.clone().multiplyScalar(width)).add(direction.clone().multiplyScalar(cap)),
    end.clone().add(normal.clone().multiplyScalar(width * 0.35)).add(direction.clone().multiplyScalar(cap + 0.34)),
    end.clone().sub(normal.clone().multiplyScalar(width)).add(direction.clone().multiplyScalar(cap)),
    start.clone().sub(normal.clone().multiplyScalar(width)).sub(direction.clone().multiplyScalar(cap)),
    start.clone().sub(normal.clone().multiplyScalar(width * 0.35)).sub(direction.clone().multiplyScalar(cap + 0.34)),
  ];

  shape.moveTo(points[0].x, points[0].y);
  points.slice(1).forEach((point) => shape.lineTo(point.x, point.y));
  shape.closePath();
  return shape;
}

function createTerritoryMesh(shape, owner, opacity = 0.23) {
  const mesh = new THREE.Mesh(
    new THREE.ShapeGeometry(shape),
    new THREE.MeshBasicMaterial({
      color: OWNER_GLOW[owner],
      transparent: true,
      opacity,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.024;
  return mesh;
}

function createTerritoryLayer(bases, routePairs) {
  const group = new THREE.Group();
  const basePatches = new Map();
  const connectorPatches = [];

  routePairs.forEach(([source, target]) => {
    const mesh = createTerritoryMesh(createConnectorShape(source, target), "neutral", 0.15);
    mesh.userData.sourceId = source.id;
    mesh.userData.targetId = target.id;
    connectorPatches.push(mesh);
    group.add(mesh);
  });

  bases.forEach((base) => {
    const mesh = createTerritoryMesh(createBlobShape(base), base.owner, base.owner === "neutral" ? 0.16 : 0.27);
    mesh.userData.baseId = base.id;
    basePatches.set(base.id, mesh);
    group.add(mesh);
  });

  group.userData.basePatches = basePatches;
  group.userData.connectorPatches = connectorPatches;
  return group;
}

function updateTerritoryLayer(group, bases) {
  const baseMap = new Map(bases.map((base) => [base.id, base]));
  group.userData.basePatches.forEach((mesh, baseId) => {
    const base = baseMap.get(baseId);
    if (!base) {
      return;
    }

    mesh.material.color.setHex(OWNER_GLOW[base.owner]);
    mesh.material.opacity = base.owner === "neutral" ? 0.16 : 0.29;
  });

  group.userData.connectorPatches.forEach((mesh) => {
    const source = baseMap.get(mesh.userData.sourceId);
    const target = baseMap.get(mesh.userData.targetId);
    if (!source || !target) {
      return;
    }

    if (source.owner === target.owner) {
      mesh.material.color.setHex(OWNER_GLOW[source.owner]);
      mesh.material.opacity = source.owner === "neutral" ? 0.12 : 0.24;
    } else {
      mesh.material.color.setHex(0xb7cadb);
      mesh.material.opacity = 0.13;
    }
  });
}

function createHexBackground() {
  const group = new THREE.Group();
  const geometry = new THREE.CylinderGeometry(0.58, 0.58, 0.018, 6);
  const material = new THREE.MeshBasicMaterial({
    color: 0x9fb7c9,
    transparent: true,
    opacity: 0.055,
    depthWrite: false,
  });
  const xStep = 0.92;
  const zStep = 0.82;
  let row = 0;

  for (let z = -BOARD_DEPTH / 2 - 0.6; z <= BOARD_DEPTH / 2 + 0.6; z += zStep) {
    for (let x = -BOARD_WIDTH / 2 - 0.6; x <= BOARD_WIDTH / 2 + 0.6; x += xStep) {
      const tile = new THREE.Mesh(geometry, material);
      tile.position.set(x + (row % 2) * (xStep / 2), 0.004, z);
      tile.rotation.y = Math.PI / 6;
      group.add(tile);
    }
    row += 1;
  }

  return group;
}

function buildScene(container, currentLevel) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x07101c);
  scene.fog = new THREE.Fog(0x07101c, 18, 34);

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    preserveDrawingBuffer: true,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.className = "game-canvas";
  renderer.domElement.setAttribute("aria-label", "Dad Capture 3D game board");
  container.appendChild(renderer.domElement);

  const camera = new THREE.PerspectiveCamera(44, 1, 0.1, 80);
  const ambient = new THREE.HemisphereLight(0xb9d7ff, 0x13202f, 2.8);
  scene.add(ambient);

  const sun = new THREE.DirectionalLight(0xffffff, 2.35);
  sun.position.set(-5, 12, 7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  scene.add(sun);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(26, 18),
    new THREE.MeshStandardMaterial({ color: 0x152334, roughness: 0.92, metalness: 0.02 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.02;
  ground.receiveShadow = true;
  scene.add(ground);
  scene.add(createHexBackground());

  const bases = cloneLevel(currentLevel);
  const routePairs = [];
  for (let a = 0; a < bases.length; a += 1) {
    for (let b = a + 1; b < bases.length; b += 1) {
      if (distance(bases[a], bases[b]) <= CONNECTION_DISTANCE) {
        routePairs.push([bases[a], bases[b]]);
      }
    }
  }

  const territoryGroup = createTerritoryLayer(bases, routePairs);
  const routeGroup = new THREE.Group();
  const baseGroup = new THREE.Group();
  const attackGroup = new THREE.Group();
  const feedbackGroup = new THREE.Group();
  scene.add(territoryGroup, routeGroup, baseGroup, attackGroup, feedbackGroup);

  routePairs.forEach(([source, target]) => {
    routeGroup.add(createRouteLine(worldFromBase(source), worldFromBase(target)));
  });

  const baseMeshes = new Map();
  bases.forEach((base) => {
    const group = createBaseGroup(base);
    baseMeshes.set(base.id, group);
    baseGroup.add(group);
  });

  return {
    scene,
    renderer,
    camera,
    territoryGroup,
    routeGroup,
    baseGroup,
    attackGroup,
    feedbackGroup,
    baseMeshes,
    attackMeshes: new Map(),
    feedbackMeshes: new Map(),
    raycaster: new THREE.Raycaster(),
    pointer: new THREE.Vector2(),
  };
}

function resizeRenderer(view, container) {
  const rect = container.getBoundingClientRect();
  const width = Math.max(1, rect.width);
  const height = Math.max(1, rect.height);
  view.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  view.renderer.setSize(width, height, false);
  view.camera.aspect = width / height;
  view.camera.fov = width < 520 ? 72 : 44;
  view.camera.position.set(0, width < 520 ? 16.2 : 11.6, width < 520 ? 14.4 : 10.8);
  view.camera.lookAt(0, 0, 0);
  view.camera.updateProjectionMatrix();
}

function updateView(view, state, time) {
  updateTerritoryLayer(view.territoryGroup, state.bases);

  const baseEffects = new Map();
  state.feedback.forEach((effect) => {
    const current = baseEffects.get(effect.baseId);
    if (!current || effect.age < current.age) {
      baseEffects.set(effect.baseId, effect);
    }
  });

  state.bases.forEach((base) => {
    const group = view.baseMeshes.get(base.id);
    if (group) {
      updateBaseGroup(group, base, state.selectedBaseId, state.hoveredBaseId, baseEffects.get(base.id), time);
    }
  });

  const activeAttackIds = new Set(state.attacks.map((attack) => attack.id));
  state.attacks.forEach((attack) => {
    let group = view.attackMeshes.get(attack.id);
    if (!group) {
      group = createAttackGroup(attack);
      view.attackMeshes.set(attack.id, group);
      view.attackGroup.add(group);
    }
    updateAttackGroup(group, attack, state.bases, time);
  });

  [...view.attackMeshes.entries()].forEach(([id, group]) => {
    if (!activeAttackIds.has(id)) {
      view.attackMeshes.delete(id);
      view.attackGroup.remove(group);
      disposeObject(group);
    }
  });

  const activeEffectIds = new Set(state.feedback.map((effect) => effect.id));
  state.feedback.forEach((effect) => {
    const base = state.bases.find((item) => item.id === effect.baseId);
    if (!base) {
      return;
    }

    let group = view.feedbackMeshes.get(effect.id);
    if (!group) {
      group = createFeedbackGroup(effect, base);
      view.feedbackMeshes.set(effect.id, group);
      view.feedbackGroup.add(group);
    }
    updateFeedbackGroup(group, effect, base);
  });

  [...view.feedbackMeshes.entries()].forEach(([id, group]) => {
    if (!activeEffectIds.has(id)) {
      view.feedbackMeshes.delete(id);
      view.feedbackGroup.remove(group);
      disposeObject(group);
    }
  });

  view.renderer.render(view.scene, view.camera);
}

function findBaseFromObject(object) {
  let current = object;
  while (current) {
    if (current.userData.baseId) {
      return current.userData.baseId;
    }
    current = current.parent;
  }
  return null;
}

export default function DadGame() {
  const containerRef = useRef(null);
  const frameRef = useRef(null);
  const pointerDownRef = useRef(null);
  const viewRef = useRef(null);
  const stateRef = useRef(null);
  const [levelIndex, setLevelIndex] = useState(0);
  const [restartKey, setRestartKey] = useState(0);
  const [result, setResult] = useState("playing");
  const [selectedBaseId, setSelectedBaseId] = useState(null);
  const [eventMessage, setEventMessage] = useState("");
  const [baseCounts, setBaseCounts] = useState({ player: 0, enemy: 0 });

  const currentLevel = levels[levelIndex];
  const isFinalLevel = levelIndex === levels.length - 1;

  const resetLevel = useCallback(() => {
    setRestartKey((key) => key + 1);
  }, []);

  const nextLevel = useCallback(() => {
    setLevelIndex((index) => Math.min(index + 1, levels.length - 1));
    setRestartKey((key) => key + 1);
  }, []);

  useEffect(() => {
    stateRef.current = {
      bases: cloneLevel(currentLevel),
      attacks: [],
      feedback: [],
      selectedBaseId: null,
      hoveredBaseId: null,
      result: "playing",
      lastTime: 0,
      enemyTimer: -2,
      eventMessage: "",
      eventMessageTimer: 0,
      countUpdateTimer: 0,
    };
    setResult("playing");
    setSelectedBaseId(null);
    setEventMessage("");
    setBaseCounts({
      player: currentLevel.bases.filter((base) => base.owner === "player").length,
      enemy: currentLevel.bases.filter((base) => base.owner === "enemy").length,
    });
  }, [currentLevel, restartKey]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return undefined;
    }

    const oldCanvas = container.querySelector("canvas");
    if (oldCanvas) {
      oldCanvas.remove();
    }

    const view = buildScene(container, currentLevel);
    viewRef.current = view;
    resizeRenderer(view, container);

    const handleResize = () => resizeRenderer(view, container);
    const observer = new ResizeObserver(() => resizeRenderer(view, container));
    observer.observe(container);
    window.addEventListener("resize", handleResize);

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", handleResize);
      if (frameRef.current) {
        cancelAnimationFrame(frameRef.current);
      }
      clearGroup(view.territoryGroup);
      clearGroup(view.routeGroup);
      clearGroup(view.baseGroup);
      clearGroup(view.attackGroup);
      clearGroup(view.feedbackGroup);
      view.renderer.dispose();
      view.renderer.domElement.remove();
      viewRef.current = null;
    };
  }, [currentLevel]);

  useEffect(() => {
    const render = (time) => {
      const state = stateRef.current;
      const view = viewRef.current;
      if (!state || !view) {
        frameRef.current = requestAnimationFrame(render);
        return;
      }

      const seconds = time / 1000;
      const deltaSeconds = state.lastTime ? Math.min((time - state.lastTime) / 1000, 0.05) : 0;
      state.lastTime = time;

      if (state.result === "playing") {
        updateTroopGrowth(state.bases, deltaSeconds);
        const nextAttacks = updateAttacks(state.attacks, deltaSeconds);
        state.attacks = nextAttacks.active;
        nextAttacks.arrived.forEach((attack) => {
          const event = resolveAttackArrival(state.bases, attack);
          if (!event) {
            return;
          }

          const feedback = {
            ...event,
            id: `${event.type}-${event.baseId}-${time}-${Math.random().toString(16).slice(2)}`,
            age: 0,
          };
          state.feedback.push(feedback);

          if (event.type === "captured") {
            const message = event.owner === "player" ? "Base captured!" : "Enemy captured a base!";
            state.eventMessage = message;
            state.eventMessageTimer = 1.45;
            setEventMessage(message);
          } else if (event.type === "attacked" && event.targetOwner === "player") {
            const message = "Base under attack!";
            state.eventMessage = message;
            state.eventMessageTimer = 1.1;
            setEventMessage(message);
          }
        });

        state.enemyTimer += deltaSeconds;
        if (state.enemyTimer >= 2.35) {
          state.enemyTimer = 0;
          const attack = enemyTurn(state.bases);
          if (attack) {
            state.attacks.push(attack);
          }
        }

        state.feedback.forEach((effect) => {
          effect.age += deltaSeconds;
        });
        state.feedback = state.feedback.filter((effect) => effect.age < (effect.type === "captured" ? 0.9 : 0.5));

        if (state.eventMessageTimer > 0) {
          state.eventMessageTimer -= deltaSeconds;
          if (state.eventMessageTimer <= 0) {
            state.eventMessage = "";
            setEventMessage("");
          }
        }

        state.countUpdateTimer += deltaSeconds;
        if (state.countUpdateTimer >= 0.22) {
          state.countUpdateTimer = 0;
          const nextCounts = {
            player: state.bases.filter((base) => base.owner === "player").length,
            enemy: state.bases.filter((base) => base.owner === "enemy").length,
          };
          setBaseCounts((counts) =>
            counts.player === nextCounts.player && counts.enemy === nextCounts.enemy ? counts : nextCounts,
          );
        }

        const nextResult = checkWinLoss(state.bases);
        if (nextResult !== "playing") {
          state.result = nextResult;
          state.selectedBaseId = null;
          setResult(nextResult);
          setSelectedBaseId(null);
        }
      }

      updateView(view, state, seconds);
      frameRef.current = requestAnimationFrame(render);
    };

    frameRef.current = requestAnimationFrame(render);
    return () => {
      if (frameRef.current) {
        cancelAnimationFrame(frameRef.current);
      }
    };
  }, [levelIndex, restartKey]);

  const getTappedBase = (event) => {
    const view = viewRef.current;
    if (!view) {
      return null;
    }

    const rect = view.renderer.domElement.getBoundingClientRect();
    view.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    view.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    view.raycaster.setFromCamera(view.pointer, view.camera);
    const targets = [...view.baseMeshes.values()];
    const hits = view.raycaster.intersectObjects(targets, true);
    if (hits.length === 0) {
      return null;
    }

    const baseId = findBaseFromObject(hits[0].object);
    return stateRef.current?.bases.find((base) => base.id === baseId) ?? null;
  };

  const handlePointerDown = (event) => {
    pointerDownRef.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const handlePointerUp = (event) => {
    const state = stateRef.current;
    if (!state || state.result !== "playing") {
      return;
    }

    const down = pointerDownRef.current;
    pointerDownRef.current = null;
    event.currentTarget.releasePointerCapture?.(event.pointerId);

    if (down && Math.hypot(event.clientX - down.x, event.clientY - down.y) > 18) {
      return;
    }

    const tappedBase = getTappedBase(event);
    if (!tappedBase) {
      return;
    }

    const source = state.bases.find((base) => base.id === state.selectedBaseId);

    if (tappedBase.owner === "player") {
      state.selectedBaseId = tappedBase.id;
      setSelectedBaseId(tappedBase.id);
      return;
    }

    if (source?.id === tappedBase.id) {
      state.selectedBaseId = tappedBase.id;
      setSelectedBaseId(tappedBase.id);
      return;
    }

    if (!source || source.owner !== "player" || Math.floor(source.troops) < 2) {
      state.selectedBaseId = tappedBase.owner === "player" ? tappedBase.id : null;
      setSelectedBaseId(state.selectedBaseId);
      return;
    }

    const attack = createAttack(source, tappedBase, "player");
    if (attack) {
      state.attacks.push(attack);
    }

    state.selectedBaseId = null;
    setSelectedBaseId(null);
  };

  const handlePointerMove = (event) => {
    const state = stateRef.current;
    if (!state || event.pointerType !== "mouse") {
      return;
    }

    const hoveredBase = getTappedBase(event);
    const nextHoveredBaseId = hoveredBase?.id ?? null;
    if (state.hoveredBaseId !== nextHoveredBaseId) {
      state.hoveredBaseId = nextHoveredBaseId;
    }
  };

  const handlePointerLeave = () => {
    const state = stateRef.current;
    if (state) {
      state.hoveredBaseId = null;
    }
  };

  const statusText = useMemo(() => {
    if (eventMessage) {
      return eventMessage;
    }
    if (result === "won" && isFinalLevel) {
      return "Campaign complete";
    }
    if (result === "won") {
      return "You captured all regions";
    }
    if (result === "lost") {
      return "You lost all regions";
    }
    if (selectedBaseId) {
      return "Choose a target";
    }
    return "Select a blue base";
  }, [eventMessage, isFinalLevel, result, selectedBaseId]);

  return (
    <section className="game-shell" aria-label="Dad Capture game">
      <header className="game-header">
        <div className="title-row">
          <h1>Dad Capture</h1>
          <p className="instruction-line">Tap a blue base, then tap a target.</p>
          <div className="status-bar" aria-live="polite">
            <span>{statusText}</span>
          </div>
        </div>
        <div className="hud-panel">
          <div className="stat-card">
            <span>Level</span>
            <strong>
              {levelIndex + 1}/{levels.length}
            </strong>
          </div>
          <div className="stat-card blue">
            <span>Blue</span>
            <strong>{baseCounts.player}</strong>
          </div>
          <div className="stat-card red">
            <span>Red</span>
            <strong>{baseCounts.enemy}</strong>
          </div>
          <button className="game-button secondary" type="button" onClick={resetLevel} disabled={result !== "playing"}>
            Restart Level
          </button>
        </div>
      </header>

      <div
        ref={containerRef}
        className="canvas-frame"
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
      />
      {result !== "playing" ? (
        <div className={`result-overlay ${result}`} role="dialog" aria-modal="true">
          <div className={`result-panel ${result}`}>
            {result === "won" ? (
              <>
                <span className="completion-badge">Level Complete</span>
                <h2 className="victory-title">Victory</h2>
                <div className="star-stage">
                  <div className="star-rating" aria-label="3 star rating">
                    <span>★</span>
                    <span>★</span>
                    <span>★</span>
                  </div>
                </div>
                <p className="result-subtitle">You captured all regions</p>
              </>
            ) : (
              <>
                <span className="result-kicker lost">Defeat</span>
                <h2>You lost all regions</h2>
              </>
            )}
            {result === "won" && !isFinalLevel ? (
              <button className="game-button modal-action" type="button" onClick={nextLevel}>
                Next Level
              </button>
            ) : (
              <button className="game-button modal-action" type="button" onClick={resetLevel}>
                Restart
              </button>
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
}
