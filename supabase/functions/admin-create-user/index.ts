import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';
const corsHeaders={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Cache-Control':'no-store'};
Deno.serve(async(req:Request)=>{
 if(req.method==='OPTIONS')return new Response('ok',{headers:corsHeaders});
 try{
  const authHeader=req.headers.get('Authorization');
  if(!authHeader)return Response.json({error:'unauthorized'},{status:401,headers:corsHeaders});
  const url=Deno.env.get('SUPABASE_URL')!,anonKey=Deno.env.get('SUPABASE_ANON_KEY')!,serviceKey=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const caller=createClient(url,anonKey,{global:{headers:{Authorization:authHeader}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:{user},error:userError}=await caller.auth.getUser();
  if(userError||!user)return Response.json({error:'unauthorized'},{status:401,headers:corsHeaders});
  const [{data:profile},{data:canManage}]=await Promise.all([caller.rpc('get_my_profile_v4').single(),caller.rpc('has_effective_permission_v2',{p_permission_key:'employee_management'})]);
  if(!profile?.active||canManage!==true)return Response.json({error:'forbidden'},{status:403,headers:corsHeaders});
  const body=await req.json(),email=String(body.email||'').trim().toLowerCase(),fullName=String(body.full_name||'').trim(),departmentId=Number(body.department_id||0),department=String(body.department||'').trim();
  if(!email||!fullName||!Number.isInteger(departmentId)||departmentId<=0)return Response.json({error:'invalid_input'},{status:400,headers:corsHeaders});
  const admin=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:departmentRow,error:departmentError}=await admin.from('departments').select('id,code,name,business_block,legacy_role,active').eq('id',departmentId).eq('active',true).single();
  if(departmentError||!departmentRow)return Response.json({error:'invalid_department'},{status:400,headers:corsHeaders});
  const compatibilityRole=departmentRow.legacy_role??null;
  const {data:created,error:createError}=await admin.auth.admin.createUser({email,email_confirm:true,user_metadata:{full_name:fullName}});
  if(createError||!created.user){const duplicate=createError?.code==='email_exists'||/already|registered|exists/i.test(createError?.message||'');return Response.json({error:duplicate?'email_exists':'create_failed'},{status:400,headers:corsHeaders});}
  const {error:profileError}=await admin.from('profiles').insert({id:created.user.id,full_name:fullName,role:compatibilityRole,department:department||null,department_id:departmentId,active:true,must_set_password:true});
  if(profileError){await admin.auth.admin.deleteUser(created.user.id);return Response.json({error:'profile_failed'},{status:500,headers:corsHeaders});}
  const {data:linkData,error:linkError}=await admin.auth.admin.generateLink({type:'recovery',email});
  return Response.json({id:created.user.id,email,status:'pending',email_sent:false,action_link:linkError?null:linkData?.properties?.action_link||null},{headers:corsHeaders});
 }catch{return Response.json({error:'create_failed'},{status:500,headers:corsHeaders});}
});
