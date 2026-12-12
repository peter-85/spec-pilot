// Creates the pgvector extension, table and indexes from schema.sql.
import { readFile } from "node:fs/promises";
import { pool } from "./db.ts";

const sql = await readFile(new URL("../schema.sql", import.meta.url), "utf8");
await pool.query(sql);
const { rows } = await pool.query(
  "SELECT extversion FROM pg_extension WHERE extname = 'vector'",
);
console.log(`Schema ready. pgvector version: ${rows[0]?.extversion}`);
await pool.end();
