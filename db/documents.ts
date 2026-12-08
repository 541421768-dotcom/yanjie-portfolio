import { sql, type SQL } from 'drizzle-orm';
import { portfolio, siteIntro, siteFooter } from './schema.ts';
import type { Footer } from '../lib/footer.ts';
import type { Intro } from '../lib/intro.ts';
import type { Project } from '../lib/portfolio-validation.ts';

const tables = { projects: portfolio, intro: siteIntro, footer: siteFooter };
type Content = { projects: Project[]; intro: Intro; footer: Footer };
type Document<Data> = { data: Data; revision: number; updatedAt: string | null };
type DocumentVersion = Pick<Document<unknown>, 'revision' | 'updatedAt'>;

export function createDocuments(query: (statement: SQL) => Promise<{ rows: unknown[] }>) {
  return {
    async read<Key extends keyof Content>(key: Key): Promise<Document<Content[Key]>> {
      const result = await query(sql`SELECT data, revision, updated_at AS "updatedAt" FROM ${tables[key]} WHERE id = 1`);
      const row = result.rows[0] as Document<Content[Key]> | undefined;
      if (!row) throw Error('Portfolio content migration has not been applied');
      return row;
    },
    async save<Key extends keyof Content>(key: Key, data: Content[Key], revision: number, ownerId: string) {
      const result = await query(sql`
        UPDATE ${tables[key]}
        SET data = ${JSON.stringify(data)}::jsonb, revision = revision + 1,
            updated_by = ${ownerId}, updated_at = ${new Date().toISOString()}
        WHERE id = 1 AND revision = ${revision}
        RETURNING revision, updated_at AS "updatedAt"
      `);
      return result.rows[0] as DocumentVersion | undefined;
    },
    async isPublicImage(url: string) {
      const cover = JSON.stringify([{ published: true, cover: { url } }]);
      const detail = JSON.stringify([{ published: true, details: [{ url }] }]);
      const result = await query(sql`
        SELECT EXISTS (SELECT 1 FROM ${portfolio} WHERE id = 1 AND (data @> ${cover}::jsonb OR data @> ${detail}::jsonb))
          OR EXISTS (SELECT 1 FROM ${siteIntro} WHERE id = 1 AND data->'portrait'->>'url' = ${url}) AS published
      `);
      return (result.rows[0] as { published: boolean }).published;
    },
  };
}

export type Documents = ReturnType<typeof createDocuments>;
