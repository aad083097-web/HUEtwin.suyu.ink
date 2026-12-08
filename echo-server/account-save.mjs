const object = value => value && typeof value === 'object' && !Array.isArray(value);
export const ACCOUNT_SAVE_LIMIT = 56000;

function validSave(data) {
  if (!object(data) || ![data.story,data.play,data.position].every(value=>value===null||object(value))) return false;
  const {story,play,position}=data;
  if (story && (!Number.isSafeInteger(story.mainIndex)||story.mainIndex<0||story.mainIndex>200 ||
    !['achievements','log','seenChapters','timeline'].every(key=>story[key]===undefined||Array.isArray(story[key])))) return false;
  if (play && !['visited','collected'].every(key=>play[key]===undefined||Array.isArray(play[key]))) return false;
  return !position || ['x','z','bearing','pitch'].every(key=>Number.isFinite(position[key])&&Math.abs(position[key])<=10000);
}

export function createAccountSaves(db) {
  db.exec('CREATE TABLE IF NOT EXISTS account_saves (uid TEXT PRIMARY KEY, revision INTEGER NOT NULL, saved_at INTEGER NOT NULL, data TEXT NOT NULL)');
  const find=db.prepare('SELECT revision, saved_at, data FROM account_saves WHERE uid=?');
  const create=db.prepare('INSERT INTO account_saves VALUES (?,1,?,?) ON CONFLICT(uid) DO NOTHING');
  const update=db.prepare('UPDATE account_saves SET revision=revision+1, saved_at=?, data=? WHERE uid=? AND revision=?');
  function read(uid) {
    const row=find.get(uid);
    return row ? {revision:row.revision,updatedAt:row.saved_at,save:JSON.parse(row.data)} : null;
  }
  return {
    read,
    write(uid, revision, data) {
      if (!Number.isSafeInteger(revision)||revision<0||!validSave(data)) return {status:400,error:'存档格式有误'};
      const encoded=JSON.stringify({story:data.story,play:data.play,position:data.position});
      if(Buffer.byteLength(encoded)>ACCOUNT_SAVE_LIMIT) return {status:413,error:'存档超过容量'};
      const now=Date.now();
      const result=revision===0?create.run(uid,now,encoded):update.run(now,encoded,uid,revision);
      const current=read(uid);
      return result.changes ? {status:200,current} : {status:409,current,error:'账号存档已有更新'};
    },
  };
}
