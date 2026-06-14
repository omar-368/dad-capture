export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function distance(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

export function cloneLevel(level) {
  return level.bases.map((base) => ({ ...base }));
}

export function updateTroopGrowth(bases, deltaSeconds) {
  bases.forEach((base) => {
    if (base.troops < base.maxTroops) {
      base.troops = clamp(base.troops + base.growthRate * deltaSeconds, 0, base.maxTroops);
    }
  });
}

export function createAttack(source, target, owner) {
  if (!source || !target || source.id === target.id) {
    return null;
  }

  const amount = Math.floor(source.troops / 2);
  if (amount < 1) {
    return null;
  }

  source.troops = Math.max(0, source.troops - amount);

  return {
    id: `${owner}-${source.id}-${target.id}-${Date.now()}-${Math.random().toString(16).slice(2)}`,
    sourceId: source.id,
    targetId: target.id,
    owner,
    amount,
    progress: 0,
    duration: clamp(distance(source, target) * 2.55, 0.55, 1.45),
  };
}

export function updateAttacks(attacks, deltaSeconds) {
  const active = [];
  const arrived = [];

  attacks.forEach((attack) => {
    const nextAttack = {
      ...attack,
      progress: clamp(attack.progress + deltaSeconds / attack.duration, 0, 1),
    };

    if (nextAttack.progress >= 1) {
      arrived.push(nextAttack);
    } else {
      active.push(nextAttack);
    }
  });

  return { active, arrived };
}

export function resolveAttackArrival(bases, attack) {
  const target = bases.find((base) => base.id === attack.targetId);
  if (!target) {
    return null;
  }

  if (target.owner === attack.owner) {
    target.troops = clamp(target.troops + attack.amount, 0, target.maxTroops);
    return {
      type: "reinforced",
      baseId: target.id,
      owner: attack.owner,
      amount: attack.amount,
    };
  }

  const previousOwner = target.owner;
  if (attack.amount > target.troops) {
    const remainingTroops = attack.amount - target.troops;
    target.owner = attack.owner;
    target.troops = clamp(remainingTroops, 1, target.maxTroops);
    return {
      type: "captured",
      baseId: target.id,
      owner: attack.owner,
      previousOwner,
      amount: attack.amount,
    };
  }

  target.troops = Math.max(0, target.troops - attack.amount);
  return {
    type: "attacked",
    baseId: target.id,
    owner: attack.owner,
    targetOwner: previousOwner,
    amount: attack.amount,
  };
}

export function checkWinLoss(bases) {
  const playerBases = bases.filter((base) => base.owner === "player").length;
  const enemyOrNeutralBases = bases.filter((base) => base.owner !== "player").length;

  if (playerBases === 0) {
    return "lost";
  }

  if (enemyOrNeutralBases === 0) {
    return "won";
  }

  return "playing";
}

export function enemyTurn(bases) {
  const enemyBases = bases
    .filter((base) => base.owner === "enemy" && Math.floor(base.troops) >= 10)
    .sort((a, b) => b.troops - a.troops);

  if (enemyBases.length === 0) {
    return null;
  }

  const source = enemyBases[0];
  const neutrals = bases.filter((base) => base.owner === "neutral");
  const players = bases.filter((base) => base.owner === "player");

  let target = null;

  if (neutrals.length > 0) {
    target = [...neutrals].sort((a, b) => distance(source, a) - distance(source, b))[0];
  } else if (players.length > 0) {
    target = [...players].sort((a, b) => {
      const scoreA = a.troops + distance(source, a) * 24;
      const scoreB = b.troops + distance(source, b) * 24;
      return scoreA - scoreB;
    })[0];
  }

  return createAttack(source, target, "enemy");
}

export function getBaseAtPoint(bases, point, width, height, radius) {
  const hitRadius = radius + 14;

  for (let index = bases.length - 1; index >= 0; index -= 1) {
    const base = bases[index];
    const x = base.x * width;
    const y = base.y * height;
    const dx = point.x - x;
    const dy = point.y - y;

    if (Math.hypot(dx, dy) <= hitRadius) {
      return base;
    }
  }

  return null;
}
