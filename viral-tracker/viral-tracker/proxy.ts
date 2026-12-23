import { NextResponse, type NextRequest } from 'next/server';

// Password gate for the dashboard and its API (browser asks once; any username works).
// The Telegram webhook and the scheduler endpoint are open here because they check their own secrets.
export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (pathname === '/api/telegram' || pathname.startsWith('/api/cron/')) return NextResponse.next();

  const password = process.env.APP_PASSWORD;
  if (!password) {
    return new NextResponse('Set APP_PASSWORD in your Vercel environment variables, then redeploy.', { status: 503 });
  }
  const header = req.headers.get('authorization') || '';
  if (header.startsWith('Basic ')) {
    try {
      const decoded = atob(header.slice(6));
      const given = decoded.slice(decoded.indexOf(':') + 1);
      if (given === password) return NextResponse.next();
    } catch {
      /* fall through */
    }
  }
  return new NextResponse('Password required', {
    status: 401,
    headers: { 'WWW-Authenticate': 'Basic realm="Viral Tracker", charset="UTF-8"' }
  });
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)']
};
