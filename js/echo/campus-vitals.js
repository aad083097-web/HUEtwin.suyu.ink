const clamp=(value,fallback)=>Number.isFinite(value)?Math.max(0,Math.min(100,value)):fallback;

export function createCampusVitals(life, persist) {
  const saved=life.vitals||{};
  const data=life.vitals={
    health:clamp(saved.health,100),
    hunger:clamp(saved.hunger,100),
    coins:Number.isSafeInteger(saved.coins)?Math.max(0,saved.coins):24,
    history:Array.isArray(saved.history)?saved.history.slice(0,10):[],
    claimed:Array.isArray(saved.claimed)?saved.claimed.slice(0,160):[],
    allowanceSeason:Number.isSafeInteger(saved.allowanceSeason)?saved.allowanceSeason:-1,
  };
  let starvingSeconds=0;
  function record(label,amount) {
    data.coins+=amount;
    data.history.unshift({label,amount});
    data.history.length=Math.min(10,data.history.length);
    persist();
  }
  function reward(label,amount,key) {
    if(key&&data.claimed.includes(key)) return false;
    if(key) {
      data.claimed.unshift(key);
      data.claimed.length=Math.min(160,data.claimed.length);
    }
    record(label,amount);
    return true;
  }
  function grantAllowance(season) {
    if(!Number.isSafeInteger(season)||season<=data.allowanceSeason) return false;
    data.allowanceSeason=season;
    record('生活费到账',1000);
    return true;
  }
  function buy(label,cost) {
    if(data.coins<cost) return false;
    record(label,-cost);
    return true;
  }
  function eat() {
    if((data.hunger>=95&&data.health>=95)||data.coins<6) return false;
    data.hunger=Math.min(100,data.hunger+38);
    starvingSeconds=0;
    data.health=Math.min(100,data.health+8);
    return buy('食堂简餐',6);
  }
  function tick(dt,moving,swimming) {
    const rate=swimming?.060:moving?.034:.013;
    const untilEmpty=data.hunger/rate;
    data.hunger=Math.max(0,data.hunger-dt*rate);
    if(data.hunger===0) {
      starvingSeconds+=Math.max(0,dt-untilEmpty);
      const damage=Math.floor((starvingSeconds+1e-9)/5);
      if(damage) {
        starvingSeconds=Math.max(0,starvingSeconds-damage*5);
        data.health=Math.max(0,data.health-damage);
      }
    } else {
      starvingSeconds=0;
      if(!moving&&data.hunger>=65) data.health=Math.min(100,data.health+dt*.17);
    }
    return data.health===0;
  }
  function recover() {data.health=70;data.hunger=40;starvingSeconds=0;persist();}
  return {data,reward,grantAllowance,buy,eat,tick,recover};
}
