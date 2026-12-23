import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Cache-Control':'no-store'};
Deno.serve(async(req:Request)=>{
 if(req.method==='OPTIONS') return new Response('ok',{headers:corsHeaders});
 try{
  const authHeader=req.headers.get('Authorization');
  if(!authHeader) return Response.json({error:'unauthorized'},{status:401,headers:corsHeaders});
  const url=Deno.env.get('SUPABASE_URL')!, anonKey=Deno.env.get('SUPABASE_ANON_KEY')!, serviceKey=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const caller=createClient(url,anonKey,{global:{headers:{Authorization:authHeader}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:{user},error:userError}=await caller.auth.getUser();
  if(userError||!user) return Response.json({error:'unauthorized'},{status:401,headers:corsHeaders});
  const {data:profile}=await caller.rpc('get_my_profile_v2').single();
  if(!profile?.active||profile.role!=='bgd') return Response.json({error:'forbidden'},{status:403,headers:corsHeaders});
  const body=await req.json();
  const userId=String(body.user_id||''); const fullName=String(body.full_name||'').trim(); const email=String(body.email||'').trim().toLowerCase();
  if(!userId||!fullName||!email||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return Response.json({error:'invalid_input'},{status:400,headers:corsHeaders});
  const admin=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:target}=await admin.from('profiles').select('id').eq('id',userId).maybeSingle();
  if(!target) return Response.json({error:'not_found'},{status:404,headers:corsHeaders});
  const {error:authError}=await admin.auth.admin.updateUserById(userId,{email,email_confirm:true,user_metadata:{full_name:fullName}});
  if(authError){const duplicate=authError.code==='email_exists'||/already|registered|exists/i.test(authError.message||'');return Response.json({error:duplicate?'email_exists':'auth_update_failed'},{status:400,headers:corsHeaders});}
  const {error:profileError}=await admin.from('profiles').update({full_name:fullName}).eq('id',userId);
  if(profileError) return Response.json({error:'profile_update_failed'},{status:500,headers:corsHeaders});
  return Response.json({ok:true,email,full_name:fullName},{headers:corsHeaders});
 }catch{return Response.json({error:'update_failed'},{status:500,headers:corsHeaders});}
});
