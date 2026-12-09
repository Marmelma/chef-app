import {
  boolean,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

export interface RecipeRecord {
  id: string;
  title: string;
  tag: string;
  timeMinutes: number;
  difficulty: string;
  description: string;
  usedProducts: string[];
  urgentProducts: string[];
  buyList: string[];
  steps: string[];
  tip?: string;
}

export const generations = pgTable("generations", {
  id: serial("id").primaryKey(),
  mode: text("mode").notNull(), // "home" | "store"
  inputText: text("input_text").notNull().default(""),
  basics: jsonb("basics").$type<string[]>().notNull().default([]),
  hasImage: boolean("has_image").notNull().default(false),
  detected: jsonb("detected").$type<string[]>().notNull().default([]),
  recipes: jsonb("recipes").$type<RecipeRecord[]>().notNull().default([]),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export type Generation = typeof generations.$inferSelect;
export type NewGeneration = typeof generations.$inferInsert;
