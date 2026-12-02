// Chooses the model for an implement run.
//
// A person picks the model when triaging the issue, by adding a label such as
// `model:haiku`. The --model flag overrides the label (useful for local runs and
// comparisons); with neither, the default model is used.

export const DEFAULT_IMPLEMENT_MODEL = "claude-sonnet-5-5";

const LABEL_PREFIX = "model:";

// Only these labels are accepted, so a label can never inject an arbitrary model ID.
export const MODEL_LABELS: Record<string, string> = {
  "model:haiku": "claude-haiku-5-5",
  "model:sonnet": "claude-sonnet-5-5",
  "model:opus": "claude-opus-5-5",
};

export type ModelChoice = {
  model: string;
  source: "flag" | "label" | "default";
};

/**
 * Picks the model: --model flag > `model:*` issue label > default.
 * Throws on an unknown `model:*` label or on more than one, instead of
 * silently falling back to the default.
 */
export function pickModel(input: {
  flag?: string;
  labels: string[];
}): ModelChoice {
  if (input.flag) return { model: input.flag, source: "flag" };

  const modelLabels = [
    ...new Set(input.labels.filter((l) => l.startsWith(LABEL_PREFIX))),
  ];
  if (modelLabels.length > 1)
    throw new Error(
      `Issue has more than one model label: ${modelLabels.join(", ")}. Keep one.`,
    );

  const [label] = modelLabels;
  if (label === undefined)
    return { model: DEFAULT_IMPLEMENT_MODEL, source: "default" };

  const model = MODEL_LABELS[label];
  if (!model)
    throw new Error(
      `Unknown model label "${label}". Use one of: ${Object.keys(MODEL_LABELS).join(", ")}.`,
    );
  return { model, source: "label" };
}
