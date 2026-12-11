-- SpecPilot project memory.

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS memory_chunks (
  id           text PRIMARY KEY,          -- stable key: repo + source + section
  repo         text NOT NULL,             -- e.g. peter-85/to-do-app-node
  kind         text NOT NULL,             -- spec | pr | review | issue
  ref          integer,                   -- issue or PR number
  title        text NOT NULL,             -- short label shown in search results
  url          text NOT NULL,             -- link back to the source
  content      text NOT NULL,             -- the text that was embedded
  content_hash text NOT NULL,             -- skip re-embedding when unchanged
  embedding    vector(1024) NOT NULL,
  updated_at   timestamptz NOT NULL DEFAULT now()
);

-- Approximate nearest-neighbour search with cosine distance (operator <=>).
CREATE INDEX IF NOT EXISTS memory_chunks_embedding_idx
  ON memory_chunks USING hnsw (embedding vector_cosine_ops);

CREATE INDEX IF NOT EXISTS memory_chunks_repo_idx ON memory_chunks (repo);
