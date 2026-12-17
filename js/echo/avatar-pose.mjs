// 统一的本机 & 远端玩家姿态状态机（单一真相来源）
// 以后新增任何动作/载具，只需在此处维护一次，本机(actors.js)与公共世界他人(live.js)自动 100% 一致。

export const AVATAR_MODES = {
  bike: '自行车',
  ebike: '电单车',
  car: '巡检车',
  boat: '划艇',
  sit: '坐着',
  swim: '游泳',
  fish: '钓鱼',
};

// 从本机 walk 状态提取统一模式码（供本机渲染与联机发包共用）
export function localVehicleMode(walk) {
  if (!walk) return '';
  if (walk.riding) return walk.electricBike ? 'ebike' : 'bike';
  if (walk.passenger || walk.cartCabin || walk.vehicleSpeed) return 'car';
  if (walk.boating) return 'boat';
  if (walk.sitting) return 'sit';
  if (walk.actorFishing) return 'fish';
  if (walk.swimming) return 'swim';
  return '';
}

// 统一动作归类：正确处理复合状态（如在船上钓鱼：action='fish' 且 onBoat=true, seated=true）
export function resolveAvatarAction({
  offline = false,
  mode = '',
  speed = 0,
  fishing = false,
  swimming = false,
  jumping = false,
} = {}) {
  const onBoat = mode === 'boat';
  const onBike = mode === 'bike' || mode === 'ebike';
  const onCar = mode === 'car';
  const onBench = mode === 'sit';

  let action = 'idle';
  if (offline) action = 'idle';
  else if (fishing) action = 'fish';
  else if (swimming || mode === 'swim') action = 'swim';
  else if (onBike) action = 'ride';
  else if (onCar) action = 'drive';
  else if (onBoat) action = 'boat';
  else if (onBench) action = 'sit';
  else if (jumping) action = 'jump';
  else if (speed > 4.4) action = 'run';
  else if (speed > 0.15) action = 'walk';

  const seated = onBike || onCar || onBoat || onBench;
  const quickTurn = seated;
  return {
    action,
    seated,
    onBoat,
    onBike,
    isScooter: mode === 'ebike',
    onCar,
    onBench,
    quickTurn,
  };
}

// 统一高度计算：保证岸上、船甲板、水中、跳跃高度本机与远端严格一致，不悬空
export function computeAvatarPositionY({
  onBoat = false,
  swimming = false,
  groundY = 0.24,
  waterY = null,
  boatDeck = 0.16,
  air = 0,
  sink = 0,
} = {}) {
  const hasWater = Number.isFinite(waterY);
  if (onBoat) {
    const base = hasWater ? waterY : groundY;
    return base + boatDeck;
  }
  if (swimming) {
    const base = hasWater ? waterY : groundY;
    return base - sink;
  }
  return groundY + air;
}

// 统一生成 actor.animate(...) 所需的完整参数，确保本机与远端骨骼完全一致
export function buildAnimateOptions({
  mode = '',
  speed = 0,
  offline = false,
  fishing = null,
  swim = null,
  jumping = false,
  airborne = false,
  jump = 0,
  crouch = 0,
  boatSeat = null,
  benchSeat = null,
  steering = false,
  wheelTurn = 0,
  bike = undefined,
  scooterRig = null,
  reverse = false,
  bikeSteer = 0,
  bikeLean = 0,
  bikePitch = 0,
  boost = false,
  bikeSpeed = 0,
  bikeGrounded = false,
  physics = undefined,
  reading = false,
  firstPersonOnFoot = false,
  idle = undefined,
  punch = undefined,
  scan = undefined,
} = {}) {
  const resolved = resolveAvatarAction({
    offline,
    mode,
    speed,
    fishing: Boolean(fishing),
    swimming: Boolean(swim && swim.blend > 0.02),
    jumping: Boolean(jumping || airborne),
  });

  const { action, seated, onBoat, onBench, onBike, isScooter, onCar } = resolved;

  return {
    resolved,
    moveSpeed: seated ? 0 : speed,
    options: {
      seated,
      boatSeat: onBoat && action !== 'fish' ? boatSeat : null,
      benchSeat: onBench ? benchSeat : null,
      steering: steering || (onCar ? true : false),
      wheelTurn,
      bike: onBike ? bike : undefined,
      scooter: onBike && isScooter ? scooterRig : null,
      reverse: onBike && !isScooter ? Boolean(reverse) : false,
      bikeSteer: onBike ? bikeSteer : 0,
      bikeLean: onBike ? bikeLean : 0,
      bikePitch: onBike ? bikePitch : 0,
      boost: onBike && !isScooter ? Boolean(boost) : false,
      bikeSpeed: onBike ? bikeSpeed : 0,
      bikeGrounded: onBike ? Boolean(bikeGrounded) : false,
      physics,
      airborne: !seated && !swim && Boolean(airborne || action === 'jump'),
      jump: Number.isFinite(jump) ? jump : 0,
      // 跳起来就该是站着的：离地（含远端渐变中的蹲下量）时不保留蹲姿。
      // 只看离地高度，不看跳跃动作锁（落地后还会锁 ~0.95 秒），落地后再按 C 能马上蹲下。
      crouch: seated || Boolean(swim) || Boolean(fishing) || (Number.isFinite(jump) && jump > .02) ? 0 : crouch,
      swim,
      fishing,
      reading: Boolean(reading && !seated),
      firstPersonOnFoot: Boolean(firstPersonOnFoot && !seated && !onBoat && !swim && !fishing),
      idle: idle !== undefined ? Boolean(idle) : action === 'idle',
      punch,
      scan,
    },
  };
}
