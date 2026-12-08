import { readFileSync } from 'node:fs';
import { getStore } from '@netlify/blobs';
import type { Config, Context } from '@netlify/server';
import { createDocuments } from '../../db/documents.ts';
import { getDb } from '../../db/index.ts';
import { verifyOwner } from './owner.ts';
import { createPortfolioHandler } from './portfolio.ts';

export const config: Config = {
  path: ['/', '/admin', '/admin/', '/api/*', '/media/*'],
  includedFiles: ['templates/*.html'],
};

const importedImages = () => getStore({ name: 'portfolio-images', consistency: 'strong' });
const uploadedImages = () => getStore({ name: 'portfolio-uploads', consistency: 'strong' });
const template = (name: string) => readFileSync(new URL(`./templates/${name}.html`, import.meta.url), 'utf8');
const handle = createPortfolioHandler({
  documents: createDocuments(async statement => await getDb().execute(statement)),
  templates: { home: template('home'), admin: template('admin'), login: template('login') },
  async putImage(key, value) {
    const result = await uploadedImages().set(key, value, { onlyIfNew: true, metadata: { bytes: value.byteLength } });
    if (!result.modified) throw Error('Image key already exists');
  },
  async getImage(key, imported, head) {
    const store = imported ? importedImages() : uploadedImages();
    const result = head ? await store.getMetadata(key) : await store.getWithMetadata(key, { type: 'stream' });
    if (!result) return null;
    const bytes = result.metadata.bytes;
    return { body: 'data' in result ? result.data : null, etag: result.etag, bytes: typeof bytes === 'number' ? bytes : undefined };
  },
});

export default (request: Request, context: Context) => handle(request, context.url.origin, () => verifyOwner(context));
