import { readFileSync } from 'node:fs';
import { formatCategoryLabel } from '../public/js/art-categories.js';
import { listFolderArts } from './cloudinary-arts.js';

let index;
let clockIndex;
let publishedImages;
const folders = new Map([
  ['squeeze-aluminio', '743-mosquetao'],
  ['squeeze-termico', '1575-termico'],
  ['squeeze-termico-bambu', '727-termico-bambu']
]);
const cache = new Map();

function artEntries(product) {
  return product === 'relogio-azulejo'
    ? (clockIndex ??= JSON.parse(readFileSync(new URL('../data/relogio-arts-index.json', import.meta.url))))
    : (index ??= JSON.parse(readFileSync(new URL('../data/squeeze-arts-index.json', import.meta.url))))[product];
}

function artRecord(entry, image) {
  return { id: entry.displayName, image, name: entry.name, theme: entry.theme,
    themeLabel: entry.themeLabel || formatCategoryLabel(entry.theme.replaceAll('-', ' ')), number: entry.number };
}

export function publishedSqueezeArts(product) {
  if (!folders.has(product) && product !== 'relogio-azulejo') return null;
  publishedImages ??= JSON.parse(readFileSync(new URL('../data/product-art-images.json', import.meta.url)));
  const snapshot = publishedImages[product];
  return artEntries(product).flatMap(entry => snapshot?.[entry.displayName]
    ? [artRecord(entry, snapshot[entry.displayName])] : []);
}

export function squeezeArts(product) {
  const folder = folders.get(product);
  const clock = product === 'relogio-azulejo';
  if (!folder && !clock) return null;
  const cached = cache.get(product);
  if (cached?.expires > Date.now()) return cached.result;
  const entries = artEntries(product);
  const result = listFolderArts({folder: clock ? 'Artize/Relogio em azulejo' : 'Artize/Squeeze/' + folder}).then(assets => {
    const byName = new Map(assets.map(art => [art.name.replace(/\.png$/i, ''), art]));
    return entries.flatMap(entry => {
      const art = byName.get(entry.displayName);
      if (!art) return [];
      return [artRecord(entry, art.image)];
    });
  }).catch(error => { cache.delete(product); throw error; });
  cache.set(product, {result, expires: Date.now() + 15 * 60_000});
  return result;
}
