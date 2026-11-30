import { NextResponse } from 'next/server';
import { accessRequired, currentSession, mailConfigured } from '@/lib/access-session';
import { loadAccessDirectory } from '@/lib/access-store';

// Lee Supabase y la sesión: nunca se genera al compilar, solo al recibir la petición.
export const dynamic = 'force-dynamic';

export async function GET() {
  const session = currentSession();
  const loaded = await loadAccessDirectory().catch(() => ({ directory: { users: [], otps: [] }, setupSql: undefined }));
  return NextResponse.json({
    user: session ? { email: session.email, name: session.name, role: session.role } : null,
    required: accessRequired(),
    mail: mailConfigured(),
    empty: loaded.directory.users.length === 0,
    setupSql: loaded.setupSql,
  });
}
