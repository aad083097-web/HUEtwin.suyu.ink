const clamp=(value,fallback)=>Number.isFinite(value)?Math.max(0,Math.min(100,value)):fallback;

export function createCampusVitals(life, persist) {
  const saved=life.vitals||{};
  const data=life.vitals={
    health:clamp(saved.health,100),
    hunger:clamp(saved.hunger,100),
    coins:Number.isSafeInteger(saved.coins)?Math.max(0,saved.coins):24,
    history:Array.isArray(saved.history)?saved.history.slice(0,10):[],
    claimed:Array.isArray(saved.claimed)?saved.claimed.slice(0,160):[],
  };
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
  function buy(label,cost) {
    if(data.coins<cost) return false;
    record(label,-cost);
    return true;
  }
  function eat() {
    if(data.hunger>=95||data.coins<6) return false;
    data.hunger=Math.min(100,data.hunger+38);
    data.health=Math.min(100,data.health+8);
    return buy('食堂简餐',6);
  }
  function tick(dt,moving,swimming) {
    data.hunger=Math.max(0,data.hunger-dt*(swimming?.125:moving?.070:.028));
    if(data.hunger===0) data.health=Math.max(0,data.health-dt*.52);
    else if(!moving&&data.hunger>=65) data.health=Math.min(100,data.health+dt*.17);
    return data.health===0;
  }
  function recover() {data.health=70;data.hunger=40;persist();}
  return {data,reward,buy,eat,tick,recover};
}
