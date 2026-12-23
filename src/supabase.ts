import { createClient } from '@supabase/supabase-js';

// Dự án Supabase Nha khoa Quận 1–3. Key publishable là key công khai (an toàn khi nằm ở frontend); có thể ghi đè bằng biến môi trường.
const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string) || 'https://whncltdvycstuvdfdjyf.supabase.co';
const supabasePublishableKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string) || 'sb_publishable_pEE4gDXyMu1BN0szi-HAJQ_Ze3yJK10';
const authStorage={getItem:(key:string)=>{const keep=localStorage.getItem('theodoidata-keep-login')!=='false';return (keep?localStorage:sessionStorage).getItem(key);},setItem:(key:string,value:string)=>{const keep=localStorage.getItem('theodoidata-keep-login')!=='false';const primary=keep?localStorage:sessionStorage;const secondary=keep?sessionStorage:localStorage;primary.setItem(key,value);secondary.removeItem(key);},removeItem:(key:string)=>{localStorage.removeItem(key);sessionStorage.removeItem(key);}};
export const supabase = createClient(supabaseUrl, supabasePublishableKey,{auth:{persistSession:true,storage:authStorage}});
