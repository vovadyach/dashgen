import {
  CHART_QUESTION,
  CHART_TITLE,
  CLARIFY_CHOICES,
  CLARIFY_MESSAGE,
  DECLINE_REASON,
  FAILING_QUESTION,
  JUNK_QUESTION,
  VAGUE_QUESTION,
} from "../../../e2e/questions.ts";
import { ModelError } from "../../src/agent/errors.ts";
import type { Model, ModelReply } from "../../src/agent/types.ts";
import { checkConversation } from "../../src/agent/validation.ts";
import { reply } from "../helpers/model.ts";

/** Each e2e question's script: the model's replies in order, or an error to throw. */
const SCRIPTS = new Map<string, (ModelReply | ModelError)[]>([
  [
    CHART_QUESTION,
    [
      reply([
        "query_metrics",
        { service: "payments-service", metric: "errors", days: 7 },
      ]),
      reply([
        "create_chart",
        { type: "line", sources: ["q1"], title: CHART_TITLE },
      ]),
    ],
  ],
  [
    VAGUE_QUESTION,
    [
      reply([
        "clarify",
        { message: CLARIFY_MESSAGE, choices: CLARIFY_CHOICES },
      ]),
    ],
  ],
  [JUNK_QUESTION, [reply(["decline", { reason: DECLINE_REASON }])]],
  [
    FAILING_QUESTION,
    [new ModelError("The e2e model is down.", { retryable: false })],
  ],
]);

/**
 * The e2e backend's model: it answers each e2e question from its script, by
 * the question, so tests can ask in any order, at the same time. The next
 * step is the number of replies the conversation already has. A question with
 * no script, or past its end, fails the run, as a model that's down would.
 * Like fakeModel, it checks the conversation as the real models do.
 */
export function e2eModel(): Model {
  return {
    name: "e2e-model",
    next: (request) => {
      checkConversation(request.messages);
      const [first] = request.messages;
      const question = first?.role === "user" ? first.text : "";
      const replies = request.messages.filter(
        (message) => message.role === "model",
      ).length;
      const step =
        SCRIPTS.get(question)?.[replies] ??
        new ModelError(
          `The e2e model has no reply ${String(replies + 1)} to "${question}".`,
          { retryable: false },
        );
      return step instanceof ModelError
        ? Promise.reject(step)
        : Promise.resolve(step);
    },
  };
}
