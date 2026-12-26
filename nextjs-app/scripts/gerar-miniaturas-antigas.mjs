// Gera a miniatura (<arquivo>.thumb.webp, até 640 px) das fotos de ad-images
// enviadas antes de o upload passar a gerá-la. Só ACRESCENTA arquivos: não
// altera nem apaga foto, e não mexe na tabela ads. Pode rodar de novo.
//   node scripts/gerar-miniaturas-antigas.mjs            (só mostra)
//   node scripts/gerar-miniaturas-antigas.mjs --apply    (envia)
import fs from 'node:fs';
import sharp from 'sharp';
import { createClient } from '@supabase/supabase-js';

const env = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)
  .map(l => l.match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map(m => [m[1], m[2].replace(/^"|"$/g, '').trim()]));
const url = env.NEXT_PUBLIC_SUPABASE_URL;
const db = createClient(url, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const bucket = db.storage.from('ad-images');
const aplicar = process.argv.includes('--apply');

async function listar(pasta = '') {
  const arquivos = [];
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await bucket.list(pasta, { limit: 100, offset });
    if (error) throw error;
    for (const o of data) {
      const caminho = pasta ? `${pasta}/${o.name}` : o.name;
      if (o.id) arquivos.push(caminho); else arquivos.push(...await listar(caminho));
    }
    if (data.length < 100) return arquivos;
  }
}

const todos = await listar();
const existe = new Set(todos);
const faltam = todos.filter(p => !p.endsWith('.thumb.webp') && !p.endsWith('.v2.webp') && !existe.has(`${p}.thumb.webp`));
console.log(`${new URL(url).hostname}: ${todos.length} arquivos, ${faltam.length} sem miniatura`);
if (!aplicar) process.exit(0);

let ok = 0, bytes = 0;
const falhas = [];
const fila = [...faltam];
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let p; (p = fila.shift());) {
    try {
      const { data, error } = await bucket.download(p);
      if (error) throw error;
      const thumb = await sharp(Buffer.from(await data.arrayBuffer()))
        .rotate().resize(640, 640, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 75 }).toBuffer();
      // Blob, e não Buffer: Buffer era gravado ilegível (ver upload-ad-image).
      const { error: e2 } = await bucket.upload(`${p}.thumb.webp`, new Blob([new Uint8Array(thumb)], { type: 'image/webp' }),
        { contentType: 'image/webp', cacheControl: '31536000', upsert: false });
      if (e2) throw e2;
      ok++; bytes += thumb.length;
    } catch (e) { falhas.push(`${p}: ${e.message}`); }
  }
}));
console.log(`criadas ${ok}, média ${Math.round(bytes / Math.max(ok, 1) / 1024)} KB, falhas ${falhas.length}`);
falhas.slice(0, 10).forEach(f => console.log(' -', f));
