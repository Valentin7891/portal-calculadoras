/// <reference types="@cloudflare/workers-types" />

interface Env {
  ASSETS: Fetcher;
  ANALYTICS_KV: KVNamespace;
}

const ADMIN_KEY = 'admin2026';

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatDateDDMM(date: Date): string {
  const d = date.getDate().toString().padStart(2, '0');
  const m = (date.getMonth() + 1).toString().padStart(2, '0');
  return `${d}/${m}`;
}

async function getDailySeries(kv: KVNamespace): Promise<{ date: string; views: number }[]> {
  const series: { date: string; views: number }[] = [];
  const now = new Date();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    const key = `views:${d.toISOString().slice(0, 10)}`;
    const val = parseInt((await kv.get(key)) || '0', 10);
    series.push({ date: formatDateDDMM(d), views: val });
  }
  return series;
}

async function increment(kv: KVNamespace, key: string): Promise<void> {
  const current = parseInt((await kv.get(key)) || '0', 10);
  await kv.put(key, String(current + 1));
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/api/track' && request.method === 'POST') {
      try {
        const body = (await request.json()) as {
          path?: string;
          sessionId?: string;
          isNewVisit?: boolean;
        };
        const path = typeof body.path === 'string' && body.path.startsWith('/') ? body.path : '/';
        const sessionId = typeof body.sessionId === 'string' ? body.sessionId.slice(0, 64) : '';
        if (!sessionId) {
          return new Response('Bad request', { status: 400 });
        }

        // Usuario online en tiempo real (clave autorenovable cada ping, TTL 5 min)
        await env.ANALYTICS_KV.put(`online:${sessionId}`, String(Date.now()), {
          expirationTtl: 300,
        });

        if (body.isNewVisit === true) {
          const day = todayKey();
          await increment(env.ANALYTICS_KV, `views:${day}`);
          await increment(env.ANALYTICS_KV, 'views:total');
          await increment(env.ANALYTICS_KV, `page:${path}`);
        }
        return new Response('ok');
      } catch {
        return new Response('Bad request', { status: 400 });
      }
    }

    if (url.pathname === '/api/stats' && request.method === 'GET') {
      const key = url.searchParams.get('key') || '';
      if (key !== ADMIN_KEY) {
        return new Response('Unauthorized', { status: 401 });
      }
      const day = todayKey();

      const [online, todayViews, totalViews, pageKeys, dailySeries] = await Promise.all([
        env.ANALYTICS_KV.list({ prefix: 'online:' }),
        env.ANALYTICS_KV.get(`views:${day}`),
        env.ANALYTICS_KV.get('views:total'),
        env.ANALYTICS_KV.list({ prefix: 'page:' }),
        getDailySeries(env.ANALYTICS_KV),
      ]);

      const pages = await Promise.all(
        pageKeys.keys.map(async (k) => ({
          path: k.name.slice('page:'.length),
          views: parseInt((await env.ANALYTICS_KV.get(k.name)) || '0', 10),
        }))
      );
      pages.sort((a, b) => b.views - a.views);

      return new Response(
        JSON.stringify({
          onlineNow: online.keys.length,
          todayViews: parseInt(todayViews || '0', 10),
          totalViews: parseInt(totalViews || '0', 10),
          topPages: pages,
          dailySeries,
        }),
        { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } }
      );
    }

    // Servir el sitio estático (404-page incluido)
    return env.ASSETS.fetch(request);
  },
};
