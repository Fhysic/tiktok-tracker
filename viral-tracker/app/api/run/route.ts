import { makeDeps } from '@/lib/deps';
import { runTracker } from '@/lib/tracker';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';

// "Run now" button in the dashboard (protected by the password gate in proxy.ts).
export async function POST() {
  try {
    const result = await runTracker(makeDeps());
    return Response.json(result);
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
