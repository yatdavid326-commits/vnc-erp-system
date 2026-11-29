import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/db/supabase';

export async function GET(request: NextRequest) {
  try {
    if (!supabaseAdmin) {
      return NextResponse.json(
        { error: 'Server configuration error' },
        { status: 500 }
      );
    }

    // Get the user from the Authorization header (Bearer token)
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const token = authHeader.substring(7);

    // Verify the token and get the user ID
    const {
      data: { user },
      error: tokenError,
    } = await supabaseAdmin.auth.getUser(token);

    if (tokenError || !user) {
      return NextResponse.json({ error: 'Invalid token' }, { status: 401 });
    }

    // Get the user profile using the admin client (bypasses RLS)
    const { data: profile, error } = await supabaseAdmin
      .from('user_profiles')
      .select('*')
      .eq('auth_id', user.id)
      .single();

    if (error) {
      console.error('Error fetching profile:', error);
      return NextResponse.json({ error: 'Profile not found' }, { status: 404 });
    }

    const permission = await supabaseAdmin
      .from('user_password_permissions')
      .select('can_change_own_password')
      .eq('profile_id', profile.id)
      .maybeSingle();
    if (permission.error) {
      console.error('Error fetching password permission:', permission.error);
      return NextResponse.json({ error: 'No se pudo consultar el permiso de contraseña.' }, { status: 500 });
    }

    return NextResponse.json({
      ...profile,
      can_change_own_password: permission.data?.can_change_own_password === true,
    });
  } catch (error) {
    console.error('Error in /api/user/profile:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
