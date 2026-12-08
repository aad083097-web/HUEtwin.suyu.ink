const calendar = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
});
const CHECK_IN_AMOUNT = 100;

export function createCampusWallet(life, persist, now = () => new Date()) {
  // Keep the save key so existing balances, spending and activity rewards survive.
  const saved = life.vitals || {};
  const data = life.vitals = {
    coins: Number.isSafeInteger(saved.coins) ? Math.max(0, saved.coins) : 0,
    history: Array.isArray(saved.history) ? saved.history.slice(0, 10) : [],
    claimed: Array.isArray(saved.claimed) ? saved.claimed.slice(0, 160) : [],
    lastCheckIn: typeof saved.lastCheckIn === 'string' ? saved.lastCheckIn : '',
    checkIns: Number.isSafeInteger(saved.checkIns) ? Math.max(0, saved.checkIns) : 0,
  };

  function record(label, amount) {
    data.coins += amount;
    data.history = [{label, amount}, ...data.history].slice(0, 10);
    return persist();
  }

  function reward(label, amount, key) {
    if (key && data.claimed.includes(key)) return false;
    if (key) data.claimed = [key, ...data.claimed].slice(0, 160);
    record(label, amount);
    return true;
  }

  function syncCheckIn(stored) {
    if (!stored || !Number.isSafeInteger(stored.checkIns) || stored.checkIns <= data.checkIns
      || typeof stored.lastCheckIn !== 'string' || stored.lastCheckIn <= data.lastCheckIn) return;
    const credit = (stored.checkIns - data.checkIns) * CHECK_IN_AMOUNT;
    data.coins += credit;
    data.checkIns = stored.checkIns;
    data.lastCheckIn = stored.lastCheckIn;
    data.history = [{label: '每日签到', amount: credit}, ...data.history].slice(0, 10);
  }

  function canCheckIn() {
    return calendar.format(now()) > data.lastCheckIn;
  }

  function checkIn() {
    const today = calendar.format(now());
    if (today <= data.lastCheckIn) return 'claimed';
    const previous = {...data};
    data.lastCheckIn = today;
    data.checkIns++;
    if (record('每日签到', CHECK_IN_AMOUNT) === false) {
      Object.assign(data, previous);
      persist();
      return 'unsaved';
    }
    return 'granted';
  }

  function buy(label, cost) {
    if (data.coins < cost) return false;
    record(label, -cost);
    return true;
  }

  return {data, reward, buy, syncCheckIn, canCheckIn, checkIn};
}
