// Voyage AI embeddings. "document" for indexed text, "query" for searches:
// Voyage optimizes the vectors differently for each.
//
// Batches are limited by count AND by estimated tokens, and a 429 (rate limit)
// is retried after a pause, so it also works on Voyage's reduced free limits.

const API_URL =
  process.env.VOYAGE_API_URL ?? "https://api.voyageai.com/v1/embeddings";
export const EMBEDDING_MODEL = process.env.VOYAGE_MODEL ?? "voyage-4-large";
export const DIMENSIONS = 1024; // must match vector(1024) in schema.sql

const MAX_TEXTS_PER_BATCH = 64;
const MAX_TOKENS_PER_BATCH = Number(
  process.env.VOYAGE_MAX_BATCH_TOKENS ?? 8000,
);
const MAX_RETRIES = 5;

// Rough estimate: about 4 characters per token for English text.
const estimateTokens = (text: string) => Math.ceil(text.length / 4);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Splits texts into batches under both the count and the token limit. */
function makeBatches(texts: string[]): string[][] {
  const batches: string[][] = [];
  let current: string[] = [];
  let tokens = 0;
  for (const text of texts) {
    const t = estimateTokens(text);
    if (
      current.length &&
      (current.length >= MAX_TEXTS_PER_BATCH ||
        tokens + t > MAX_TOKENS_PER_BATCH)
    ) {
      batches.push(current);
      current = [];
      tokens = 0;
    }
    current.push(text);
    tokens += t;
  }
  if (current.length) batches.push(current);
  return batches;
}

async function embedBatch(input: string[], inputType: "document" | "query") {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.VOYAGE_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: EMBEDDING_MODEL,
        input,
        input_type: inputType,
        output_dimension: DIMENSIONS,
      }),
    });

    if (res.status === 429 && attempt <= MAX_RETRIES) {
      // Rate limited: wait for the per-minute window to reset, then try again.
      const waitSeconds =
        Number(res.headers.get("retry-after")) || 25 * attempt;
      console.error(
        `Voyage rate limit (429). Waiting ${waitSeconds} s, then retrying (${attempt}/${MAX_RETRIES})...`,
      );
      await sleep(waitSeconds * 1000);
      continue;
    }
    if (!res.ok)
      throw new Error(`Voyage API ${res.status}: ${await res.text()}`);

    return (await res.json()) as {
      data: { index: number; embedding: number[] }[];
      usage?: { total_tokens: number };
    };
  }
}

export async function embed(
  texts: string[],
  inputType: "document" | "query",
): Promise<{ vectors: number[][]; tokens: number }> {
  const vectors: number[][] = [];
  let tokens = 0;

  for (const batch of makeBatches(texts)) {
    const json = await embedBatch(batch, inputType);
    vectors.push(
      ...json.data.sort((a, b) => a.index - b.index).map((d) => d.embedding),
    );
    tokens += json.usage?.total_tokens ?? 0;
  }

  return { vectors, tokens };
}
