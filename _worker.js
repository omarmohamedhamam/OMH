// OMH Portfolio — Cloudflare Pages (Advanced Mode)
// Bindings needed: KV namespace "PROJECTS", secret "ADMIN_PASSWORD", optional AI binding "AI"
const J = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const cp = n => { try { return String.fromCodePoint(n); } catch { return ''; } };
const dec = s => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => cp(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => cp(+d))
  .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();
const safeEq = (a, b) => { a = String(a); b = String(b); let d = a.length ^ b.length; for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0); return d === 0; };
const pwOf = h => { h = h || ''; try { return decodeURIComponent(h); } catch { return h; } };
const meta = (h, k) => {
  const m = h.match(new RegExp('<meta[^>]+(?:property|name)=["\']' + k + '["\'][^>]*>', 'i'));
  if (!m) return '';
  const c = m[0].match(/content=["']([\s\S]*?)["']\s*\/?>?$/i) || m[0].match(/content=["']([^"']*)["']/i);
  return c ? dec(c[1]) : '';
};

async function buildPreview(url, env, lang = 'en') {
  const r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; OMHBot/1.0; +preview)', 'accept-language': lang === 'ar' ? 'ar,en;q=0.8' : 'en,ar;q=0.8' }, redirect: 'follow', signal: AbortSignal.timeout(9000) });
  const buf = await r.arrayBuffer();
  let cs = ((r.headers.get('content-type') || '').match(/charset=["']?([\w-]+)/i) || [])[1];
  if (!cs) cs = (new TextDecoder('latin1').decode(buf.slice(0, 4096)).match(/<meta[^>]+charset=["']?([\w-]+)/i) || [])[1];
  let html; try { html = new TextDecoder(cs || 'utf-8').decode(buf.slice(0, 900000)); } catch { html = new TextDecoder().decode(buf.slice(0, 900000)); }
  html = html.slice(0, 600000);
  const host = new URL(url).hostname.replace(/^www\./, '');
  const title = (r.ok ? (meta(html, 'og:title') || meta(html, 'twitter:title') || dec((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [, ''])[1])) : '') || host;
  const desc = r.ok ? (meta(html, 'og:description') || meta(html, 'twitter:description') || meta(html, 'description')) : '';
  let image = meta(html, 'og:image') || meta(html, 'twitter:image');
  try { if (image) image = new URL(image, url).href.replace(/^http:/, 'https:'); } catch { image = ''; }
  if (!image) image = 'https://image.thum.io/get/width/1200/crop/750/' + url; // auto screenshot fallback
  const text = dec(html.replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')).slice(0, 3500);
  let summary = desc;
  if (env.AI && r.ok && (desc || text.length > 80)) {
    try {
      const out = await env.AI.run('@cf/meta/llama-3.1-8b-instruct', {
        messages: [
          { role: 'system', content: lang === 'ar' ? 'أنت كاتب محتوى. لخّص المشروع بالعربية البسيطة في جملتين بحد أقصى 45 كلمة: إيه هو وبيعمل إيه ولمين. من غير مبالغة ومن غير مقدمات. اكتب الملخص فقط.' : 'You are a copywriter. Summarize the project in plain English, two sentences, max 45 words: what it is, what it does, who it is for. No hype, no preamble. Output the summary only.' },
          { role: 'user', content: lang === 'ar' ? `العنوان: ${title}\nالوصف: ${desc}\nمحتوى الصفحة: ${text}` : `Title: ${title}\nDescription: ${desc}\nPage content: ${text}` }
        ], max_tokens: 160
      });
      if (out && out.response) summary = out.response.trim();
    } catch (e) { /* fallback to meta description */ }
  }
  return { title: title.slice(0, 120), summary: (summary || (lang === 'ar' ? 'مشروع من أعمال OMH.' : 'A project by OMH.')).slice(0, 400), image, host };
}

export default {
  async fetch(req, env) {
    const u = new URL(req.url);
    if (!u.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    if (u.pathname === '/api/health') return J({ ok: true, kv: !!env.PROJECTS, ai: !!env.AI, admin: !!env.ADMIN_PASSWORD, time: Date.now() });
    if (!env.PROJECTS) return J({ error: 'اربط KV باسم PROJECTS من إعدادات Pages' }, 500);
    const list = async () => JSON.parse((await env.PROJECTS.get('list')) || '[]');
    if (u.pathname === '/api/projects' && req.method === 'GET') return J(await list());
    if (!env.ADMIN_PASSWORD || !safeEq(pwOf(req.headers.get('x-admin')), env.ADMIN_PASSWORD)) return J({ error: 'كلمة السر غلط' }, 401);
    if (u.pathname !== '/api/projects') return J({ error: 'not found' }, 404);
    if (req.method === 'PUT') { // drag & drop ordering: { order: [id, id, ...] }
      const body = await req.json().catch(() => ({}));
      if (!Array.isArray(body.order)) return J({ error: 'الترتيب مش صحيح' }, 400);
      const l = await list(); const byId = new Map(l.map(x => [x.id, x])); const out = [];
      for (const id of body.order.map(String)) { const it = byId.get(id); if (it) { out.push(it); byId.delete(id); } }
      for (const it of byId.values()) out.push(it); // anything not mentioned keeps its place at the end
      await env.PROJECTS.put('list', JSON.stringify(out));
      return J({ ok: true, count: out.length });
    }
    if (req.method === 'POST') {
      const body = await req.json().catch(() => ({})); const { url } = body;
      let p; try { p = new URL(url); if (!/^https?:$/.test(p.protocol)) throw 0; } catch { return J({ error: 'اللينك مش صحيح' }, 400); }
      let pv; try { pv = await buildPreview(p.href, env, body.lang === 'ar' ? 'ar' : 'en'); } catch { return J({ error: 'مقدرتش أفتح اللينك ده' }, 502); }
      // optional extras (backward compatible): category, tech
      const extra = {};
      if (typeof body.category === 'string' && body.category.trim()) extra.category = body.category.trim().slice(0, 40);
      const tech = (Array.isArray(body.tech) ? body.tech : typeof body.tech === 'string' ? body.tech.split(',') : []).map(x => String(x).trim().slice(0, 30)).filter(Boolean).slice(0, 8);
      if (tech.length) extra.tech = tech;
      for (const k of ['title', 'summary', 'image']) if (typeof body[k] === 'string' && body[k].trim()) pv[k] = body[k].trim().slice(0, k === 'summary' ? 400 : 500);
      const item = { id: crypto.randomUUID().slice(0, 8), url: p.href, ...pv, ...extra, added: Date.now() };
      const l = await list(); l.unshift(item);
      await env.PROJECTS.put('list', JSON.stringify(l));
      return J(item);
    }
    if (req.method === 'PATCH') {
      const id = u.searchParams.get('id'); const body = await req.json().catch(() => ({}));
      const l = await list(); const it = l.find(x => x.id === id);
      if (!it) return J({ error: 'المشروع مش موجود' }, 404);
      for (const k of ['title', 'summary', 'image', 'category']) if (typeof body[k] === 'string') it[k] = body[k].trim().slice(0, k === 'summary' ? 400 : 500);
      if (body.tech !== undefined) it.tech = (Array.isArray(body.tech) ? body.tech : String(body.tech).split(',')).map(x => String(x).trim().slice(0, 30)).filter(Boolean).slice(0, 8);
      if (body.pin === true) { l.splice(l.indexOf(it), 1); l.unshift(it); }
      await env.PROJECTS.put('list', JSON.stringify(l));
      return J(it);
    }
    if (req.method === 'DELETE') {
      const id = u.searchParams.get('id'); const l = await list();
      if (!l.some(x => x.id === id)) return J({ error: 'المشروع مش موجود' }, 404);
      await env.PROJECTS.put('list', JSON.stringify(l.filter(x => x.id !== id)));
      return J({ ok: true });
    }
    return J({ error: 'method' }, 405);
  }
};
