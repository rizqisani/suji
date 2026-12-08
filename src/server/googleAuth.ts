import {createHash,randomBytes} from 'node:crypto';
import {OAuth2Client} from 'google-auth-library';
import type {Express,Response} from 'express';
import {getPostgresPool} from './postgres.ts';
import {registerGoogleIdentity} from './googleAccounts.ts';
import {rateLimit} from './security.ts';

const digest=(value:string)=>createHash('sha256').update(value).digest('hex');
const opaque=()=>randomBytes(32).toString('base64url');
export function googleConfiguration(){
 if(process.env.APP_LOCAL_MODE==='true')return null;
 const id=process.env.GOOGLE_CLIENT_ID,secret=process.env.GOOGLE_CLIENT_SECRET,origin=process.env.APP_URL;
 if(!id||!secret||!origin)return null;
 const url=new URL(origin);
 if(url.protocol!=='https:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw new Error('Google login requires a fixed HTTPS APP_URL origin');
 return {id,secret,callback:url.origin+'/api/auth/google/callback'};
}
export function registerGoogleAuth(app:Express,setSession:(res:Response,token:string,maxAge:number)=>void){
 const config=googleConfiguration();
 app.get('/api/auth/google/config',(_req,res)=>res.json({enabled:Boolean(config),approvalRequired:true}));
 const limit=rateLimit(30,15*60*1000);
 app.get('/api/auth/google/start',limit,async(_req,res)=>{
  if(!config)return res.status(503).json({success:false,error:'Login Google belum dikonfigurasi.'});
  try{
   const state=opaque(),browser=opaque(),nonce=opaque(),verifier=opaque();
   const pool=getPostgresPool();await pool.query('DELETE FROM app_oauth_flows WHERE expires_at<NOW()');
   await pool.query("INSERT INTO app_oauth_flows VALUES($1,$2,$3,$4,NOW()+INTERVAL '10 minutes')",[digest(state),digest(browser),nonce,verifier]);
   res.setHeader('Set-Cookie',`suji_google_flow=${browser}; HttpOnly; Secure; SameSite=Lax; Path=/api/auth/google; Max-Age=600`);
   const target=new URL('https://accounts.google.com/o/oauth2/v2/auth');
   const values={client_id:config.id,redirect_uri:config.callback,response_type:'code',scope:'openid email profile',state,nonce,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256',prompt:'select_account'};
   for(const [name,value]of Object.entries(values))target.searchParams.set(name,value);
   res.redirect(302,target.href);
  }catch{res.status(503).json({success:false,error:'Login Google sementara tidak tersedia.'});}
 });
 app.get('/api/auth/google/callback',limit,async(req,res)=>{
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Set-Cookie','suji_google_flow=; HttpOnly; Secure; SameSite=Lax; Path=/api/auth/google; Max-Age=0');
  if(!config)return res.redirect('/?google=unavailable');
  try{
   const state=req.query.state,code=req.query.code;
   const browser=req.get('cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith('suji_google_flow='))?.slice('suji_google_flow='.length);
   if(typeof state!=='string'||!browser||!/^[-\w]{43}$/.test(state)||!/^[-\w]{43}$/.test(browser))throw new Error('Invalid flow');
   const flow=(await getPostgresPool().query('DELETE FROM app_oauth_flows WHERE state_hash=$1 AND browser_hash=$2 AND expires_at>NOW() RETURNING nonce,verifier',[digest(state),digest(browser)])).rows[0];
   if(!flow||typeof code!=='string'||code.length>4096||req.query.error)throw new Error('Invalid callback');
   const client=new OAuth2Client({clientId:config.id,clientSecret:config.secret,redirectUri:config.callback,transporterOptions:{timeout:15000}});
   const {tokens}=await client.getToken({code,codeVerifier:flow.verifier,redirect_uri:config.callback});
   if(!tokens.id_token)throw new Error('Missing identity');
   const ticket=await client.verifyIdToken({idToken:tokens.id_token,audience:config.id});
   const payload=ticket.getPayload();
   if(!payload||payload.nonce!==flow.nonce||payload.email_verified!==true||!payload.email||!payload.sub)throw new Error('Unverified identity');
   const result=await registerGoogleIdentity({subject:payload.sub,email:payload.email,name:payload.name||payload.email});
   if(result.pending)return res.redirect('/?google=pending');
   // Preserve flow cookie deletion when adding the application session cookie.
   const clear=res.getHeader('Set-Cookie');setSession(res,result.token!,7*24*60*60);
   res.setHeader('Set-Cookie',[String(clear),String(res.getHeader('Set-Cookie'))]);
   res.redirect('/');
  }catch{res.redirect('/?google=error');}
 });
}
