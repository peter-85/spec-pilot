import pg from "pg";

if (!process.env.MEMORY_DATABASE_URL) {
  throw new Error("MEMORY_DATABASE_URL is not set");
}

export const pool = new pg.Pool({ connectionString: process.env.MEMORY_DATABASE_URL });

// pgvector accepts vectors as text: '[0.1,0.2,...]'
export const toVector = (v: number[]) => `[${v.join(",")}]`;
