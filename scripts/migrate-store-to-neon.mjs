import fs from 'node:fs/promises';
import path from 'node:path';
import { neon } from '@neondatabase/serverless';

const source = process.argv[2];
const url = process.env.DATABASE_URL;
if (!source || !url) throw new Error('Informe a pasta de backup e configure DATABASE_URL no ambiente.');

const sql = neon(url);
const records = [
  ['users', 'users.json', []],
  ['orders', 'orders.json', []],
  ['sessions', 'sessions.json', []],
  ['production', 'production-days.json', {}],
  ['commerce', 'commerce.json', { prices: {}, coupons: {} }]
];
const fresh = process.argv.includes('--empty');
const entries = await Promise.all(records.map(async ([name, file, fallback]) => {
  let data;
  try {
    data = JSON.parse(await fs.readFile(path.join(source, file), 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT' || (!fresh && Array.isArray(fallback))) throw error;
    data = fallback;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data) !== Array.isArray(fallback)
    || (name === 'commerce' && (!data.prices || !data.coupons))) {
    throw new Error(`Formato inválido em ${file}.`);
  }
  return [name, data];
}));
const artDir = path.join(source, 'customer-art');
const directories = await fs.readdir(artDir, { withFileTypes: true }).catch(error => {
  if (error.code === 'ENOENT') return [];
  throw error;
});
const assets = [];
for (const owner of directories) {
  if (!owner.isDirectory() || !/^[a-f0-9]{64}$/.test(owner.name)) continue;
  const files = await fs.readdir(path.join(artDir, owner.name), { withFileTypes: true });
  for (const file of files) {
    if (!file.isFile() || !/^[a-f0-9-]{36}\.png$/.test(file.name)) continue;
    assets.push([owner.name, file.name, await fs.readFile(path.join(artDir, owner.name, file.name))]);
  }
}

await sql.transaction([
  sql`CREATE TABLE IF NOT EXISTS public.artize_store_data (
    name text PRIMARY KEY, payload jsonb NOT NULL, revision bigint NOT NULL DEFAULT 0
  )`,
  sql`CREATE TABLE IF NOT EXISTS public.artize_store_artwork (
    owner_key text NOT NULL, file_name text NOT NULL, content bytea NOT NULL,
    PRIMARY KEY (owner_key, file_name)
  )`,
  ...entries.map(([name, data]) => sql`INSERT INTO public.artize_store_data (name, payload)
    VALUES (${name}, ${JSON.stringify(data)}::jsonb) ON CONFLICT DO NOTHING`),
  ...assets.map(([owner, name, data]) => sql`INSERT INTO public.artize_store_artwork (owner_key, file_name, content)
    VALUES (${owner}, ${name}, decode(${data.toString('base64')}, 'base64')) ON CONFLICT DO NOTHING`)
]);
console.log(`Neon preparado. ${entries.length} coleções e ${assets.length} arquivos verificados. Registros existentes foram preservados.`);
