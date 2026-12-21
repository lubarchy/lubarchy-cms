import { describe, expect, it } from "vitest";
import { CoreValidationError } from "../errors.js";
import { assertValidWorkflowTransition } from "./state-machine.js";

describe("workflow state machine", () => {
  it("allows valid transitions and future scheduled timestamps", () => {
    const now = new Date("2026-12-21T00:00:00.000Z");
    const future = new Date("2026-12-22T00:00:00.000Z");

    expect(() => assertValidWorkflowTransition("draft", "in_review", null, now)).not.toThrow();
    expect(() => assertValidWorkflowTransition("in_review", "scheduled", future, now)).not.toThrow();
    expect(() => assertValidWorkflowTransition("scheduled", "published", null, now)).not.toThrow();
    expect(() => assertValidWorkflowTransition("published", "archived", null, now)).not.toThrow();
    expect(() => assertValidWorkflowTransition("archived", "draft", null, now)).not.toThrow();
  });

  it("rejects invalid transitions and past/missing scheduledAt", () => {
    const now = new Date("2026-12-21T00:00:00.000Z");
    const past = new Date("2026-12-20T00:00:00.000Z");

    expect(() => assertValidWorkflowTransition("archived", "published", null, now)).toThrow(
      CoreValidationError,
    );
    expect(() => assertValidWorkflowTransition("published", "scheduled", new Date("2026-12-22T00:00:00.000Z"), now)).toThrow(
      CoreValidationError,
    );
    expect(() => assertValidWorkflowTransition("draft", "scheduled", null, now)).toThrow(
      CoreValidationError,
    );
    expect(() => assertValidWorkflowTransition("draft", "scheduled", past, now)).toThrow(
      CoreValidationError,
    );
  });
});
