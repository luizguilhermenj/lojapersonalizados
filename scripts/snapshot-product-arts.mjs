import { writeFile } from 'node:fs/promises';
import { squeezeArts } from '../lib/squeeze-arts.js';

const ids = ['squeeze-aluminio', 'squeeze-termico', 'squeeze-termico-bambu', 'relogio-azulejo'];
const entries = await Promise.all(ids.map(async id => {
  const arts = await squeezeArts(id);
  if (!arts.length) throw new Error(`Nenhuma arte disponível para ${id}.`);
  return [id, Object.fromEntries(arts.map(art => [art.id, art.image]))];
}));
await writeFile(new URL('../data/product-art-images.json', import.meta.url), JSON.stringify(Object.fromEntries(entries), null, 2) + '\n');
