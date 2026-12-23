import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Cache-Control': 'no-store',
};

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return Response.json({ error: 'unauthorized' }, { status: 401, headers: corsHeaders });
    const url = Deno.env.get('SUPABASE_URL')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const caller = createClient(url, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error: userError } = await caller.auth.getUser();
    if (userError || !user) return Response.json({ error: 'unauthorized' }, { status: 401, headers: corsHeaders });
    const { data: profile } = await caller.rpc('get_my_profile_v2').single();
    if (!profile?.active || !['bgd', 'manager'].includes(profile.role)) {
      return Response.json({ error: 'forbidden' }, { status: 403, headers: corsHeaders });
    }

    const body = await req.json();
    const userId = String(body.user_id || '');
    const admin = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: target, error: targetError } = await admin.auth.admin.getUserById(userId);
    if (targetError || !target.user?.email) {
      return Response.json({ error: 'not_found' }, { status: 404, headers: corsHeaders });
    }

    const { data: linkData, error: linkError } = await admin.auth.admin.generateLink({
      type: 'recovery',
      email: target.user.email,
    });
    const actionLink = linkData?.properties?.action_link;
    if (linkError || !actionLink) {
      return Response.json({ error: 'link_failed' }, { status: 500, headers: corsHeaders });
    }
    return Response.json({
      status: 'manual_link',
      email_sent: false,
      email: target.user.email,
      action_link: actionLink,
    }, { headers: corsHeaders });
  } catch {
    return Response.json({ error: 'link_failed' }, { status: 500, headers: corsHeaders });
  }
});

