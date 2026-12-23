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
    if (!profile?.active || profile.role !== 'bgd') {
      return Response.json({ error: 'forbidden' }, { status: 403, headers: corsHeaders });
    }

    const body = await req.json();
    const userId = String(body.user_id || '');
    if (!userId) return Response.json({ error: 'invalid_input' }, { status: 400, headers: corsHeaders });
    if (userId === user.id) return Response.json({ error: 'self_delete' }, { status: 400, headers: corsHeaders });

    const admin = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: targetProfile, error: targetProfileError } = await admin
      .from('profiles')
      .select('id,role,full_name')
      .eq('id', userId)
      .maybeSingle();
    if (targetProfileError || !targetProfile) {
      return Response.json({ error: 'not_found' }, { status: 404, headers: corsHeaders });
    }
    if (targetProfile.role === 'bgd') {
      const { count } = await admin
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .eq('role', 'bgd')
        .eq('active', true);
      if ((count || 0) <= 1) {
        return Response.json({ error: 'last_bgd' }, { status: 400, headers: corsHeaders });
      }
    }

    const { error: deleteError } = await admin.auth.admin.deleteUser(userId);
    if (deleteError) {
      const linked = /foreign key|violates|constraint/i.test(deleteError.message || '');
      return Response.json(
        { error: linked ? 'account_has_data' : 'delete_failed' },
        { status: linked ? 409 : 500, headers: corsHeaders },
      );
    }
    return Response.json({ status: 'deleted', user_id: userId }, { headers: corsHeaders });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'unknown_error';
    const linked = /foreign key|violates|constraint/i.test(message);
    return Response.json(
      { error: linked ? 'account_has_data' : 'delete_failed' },
      { status: linked ? 409 : 500, headers: corsHeaders },
    );
  }
});

