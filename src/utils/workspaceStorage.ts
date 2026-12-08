let workspaceId:string|null=null;
export const isWebWorkspace=import.meta.env?.MODE!==undefined&&import.meta.env.MODE!=='desktop';
const prefix='siujian:workspace:';
const authEvent='siujian:auth-changed';
export function selectWorkspace(id:string):void { workspaceId=id; }
export function selectedWorkspace():string|null {return workspaceId;}

export function createWorkspaceStorage(local:Storage,tab:Storage,web:boolean,getWorkspace:()=>string|null){
  const key=(name:string)=>web?`${prefix}${getWorkspace()||'signed-out'}:${name}`:name;
  const store=()=>web?tab:local;
  return {
    getItem:(name:string)=>store().getItem(key(name)),
    setItem:(name:string,value:string)=>store().setItem(key(name),value),
    removeItem:(name:string)=>store().removeItem(key(name)),
  };
}
function storage(){return createWorkspaceStorage(localStorage,isWebWorkspace?sessionStorage:localStorage,isWebWorkspace,()=>workspaceId);}
export const browserStorage={
  getItem:(name:string)=>storage().getItem(name),
  setItem:(name:string,value:string)=>storage().setItem(name,value),
  removeItem:(name:string)=>storage().removeItem(name),
};
export function notifyAccountChanged():void {
  if(!isWebWorkspace)return;
  for(let index=sessionStorage.length-1;index>=0;index--){const key=sessionStorage.key(index);if(key?.startsWith(prefix))sessionStorage.removeItem(key);}
  // Old web versions used global persistent keys. Never import those into another account.
  for(let index=localStorage.length-1;index>=0;index--){const key=localStorage.key(index);if(key?.startsWith('si_ujian_')||key?.startsWith('siujian_'))localStorage.removeItem(key);}
  localStorage.setItem(authEvent,crypto.randomUUID());
}
export function installWorkspaceFetch():void {
  if(!isWebWorkspace)return;
  const original=window.fetch.bind(window);
  window.fetch=createWorkspaceFetch(original,window.location.href,()=>workspaceId,()=>window.location.reload());
  window.addEventListener('storage',event=>{if(event.key===authEvent)window.location.reload();});
}
export function createWorkspaceFetch(original:typeof fetch,base:string,getWorkspace:()=>string|null,onSessionChanged:()=>void):typeof fetch {
  return async(input,init={})=>{
    const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url,base);
    if(url.origin!==new URL(base).origin||!url.pathname.startsWith('/api/'))return original(input,init);
    const expectedWorkspace=getWorkspace();
    const headers=new Headers(input instanceof Request?input.headers:undefined);
    new Headers(init.headers).forEach((value,key)=>headers.set(key,value));
    if(expectedWorkspace&&!['/api/auth/login','/api/auth/session'].includes(url.pathname))headers.set('x-workspace-id',expectedWorkspace);
    const response=await original(input,{...init,headers});
    if(expectedWorkspace&&getWorkspace()===expectedWorkspace&&![ '/api/auth/login','/api/auth/session' ].includes(url.pathname)&&(response.status===401||response.status===409)){
      const error=await response.clone().json().catch(()=>null);
      if(response.status===401||error?.code==='WORKSPACE_SESSION_CHANGED')onSessionChanged();
    }
    return response;
  };
}
