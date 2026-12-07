import { neon } from '@neondatabase/serverless';

export function createNeonStoreData(url, sql = neon(url)) {
  async function snapshot(key) {
    const [row] = await sql`SELECT payload, revision FROM public.artize_store_data WHERE name = ${key}`;
    if (!row) throw new Error('Execute a importação da loja antes de ativar o Neon.');
    return row;
  }

  return {
    async read(key) {
      return (await snapshot(key)).payload;
    },
    async mutate(key, change) {
      for (let attempt = 0; attempt < 8; attempt++) {
        const { payload, revision } = await snapshot(key);
        const before = JSON.stringify(payload);
        const result = change(payload);
        const after = JSON.stringify(payload);
        if (before === after) return result;
        const updated = await sql`
          UPDATE public.artize_store_data SET payload = ${after}::jsonb, revision = revision + 1
          WHERE name = ${key} AND revision = ${revision} RETURNING name`;
        if (updated.length) return result;
      }
      throw new Error('Alterações simultâneas na loja. Tente novamente.');
    },
    async saveArtwork(file, bytes) {
      await sql`INSERT INTO public.artize_store_artwork (owner_key, file_name, content)
        VALUES (${file.owner}, ${file.name}, decode(${bytes.toString('base64')}, 'base64'))`;
    },
    async hasArtwork(file) {
      const rows = await sql`SELECT 1 FROM public.artize_store_artwork
        WHERE owner_key = ${file.owner} AND file_name = ${file.name}`;
      return rows.length > 0;
    },
    async readArtwork(file) {
      const [row] = await sql`SELECT encode(content, 'base64') AS content FROM public.artize_store_artwork
        WHERE owner_key = ${file.owner} AND file_name = ${file.name}`;
      return row ? Buffer.from(row.content, 'base64') : null;
    }
  };
}
