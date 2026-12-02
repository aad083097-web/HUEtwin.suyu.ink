const prefix='campus-rotate-preview:';

function scoped(getStore) {
  return {
    getItem(key) {return getStore().getItem(prefix+key);},
    setItem(key,value) {getStore().setItem(prefix+key,value);},
    removeItem(key) {getStore().removeItem(prefix+key);},
  };
}

export const localStore=scoped(()=>globalThis.localStorage);
export const sessionStore=scoped(()=>globalThis.sessionStorage);
export const previewDbName=key=>prefix+key;
