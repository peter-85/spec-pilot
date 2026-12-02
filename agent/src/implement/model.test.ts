import { describe, expect, it } from "vitest";
import { DEFAULT_IMPLEMENT_MODEL, pickModel } from "./model.ts";

describe("pickModel", () => {
  it("uses the default model when there is no flag or model label", () => {
    expect(pickModel({ labels: ["specpilot", "bug"] })).toEqual({
      model: DEFAULT_IMPLEMENT_MODEL,
      source: "default",
    });
  });

  it.each([
    ["model:haiku", "claude-haiku-5-5"],
    ["model:sonnet", "claude-sonnet-5-5"],
    ["model:opus", "claude-opus-5-5"],
  ])("maps the %s label to %s", (label, model) => {
    expect(pickModel({ labels: ["specpilot", label] })).toEqual({
      model,
      source: "label",
    });
  });

  it("lets the --model flag override the label", () => {
    expect(
      pickModel({ flag: "claude-opus-5-5", labels: ["model:haiku"] }),
    ).toEqual({ model: "claude-opus-5-5", source: "flag" });
  });

  it("rejects an unknown model label", () => {
    expect(() => pickModel({ labels: ["model:gpt"] })).toThrow(
      'Unknown model label "model:gpt"',
    );
  });

  it("rejects more than one model label", () => {
    expect(() =>
      pickModel({ labels: ["model:haiku", "model:opus"] }),
    ).toThrow("more than one model label");
  });

  it("ignores a repeated identical label", () => {
    expect(pickModel({ labels: ["model:haiku", "model:haiku"] })).toEqual({
      model: "claude-haiku-5-5",
      source: "label",
    });
  });
});
