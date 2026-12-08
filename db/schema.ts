import { integer, jsonb, pgTable, text } from 'drizzle-orm/pg-core';
import type { Footer } from '../lib/footer.ts';
import type { Intro } from '../lib/intro.ts';
import type { Project } from '../lib/portfolio-validation.ts';

function documentColumns<Data>() {
  return {
    id: integer('id').primaryKey(),
    data: jsonb('data').$type<Data>().notNull(),
    revision: integer('revision').notNull().default(0),
    updatedBy: text('updated_by').notNull(),
    updatedAt: text('updated_at'),
  };
}

export const portfolio = pgTable('portfolio', documentColumns<Project[]>());
export const siteIntro = pgTable('site_intro', documentColumns<Intro>());
export const siteFooter = pgTable('site_footer', documentColumns<Footer>());
