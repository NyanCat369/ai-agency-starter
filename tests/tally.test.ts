import { test } from "node:test";
import assert from "node:assert/strict";
import { parseIncomingBody } from "../lib/tally.ts";

test("flattens a Tally submission by label and type", () => {
  const body = {
    eventType: "FORM_RESPONSE",
    data: {
      responseId: "resp_123",
      fields: [
        { label: "Full name", type: "INPUT_TEXT", value: "Jane Smith" },
        { label: "Company name", type: "INPUT_TEXT", value: "Acme IT Ltd" },
        { label: "Work e-mail", type: "INPUT_EMAIL", value: " jane@acme-it.co.uk " },
        { label: "Your time zone", type: "DROPDOWN", value: ["opt1"], options: [{ id: "opt1", text: "Europe/London" }] },
        { label: "Anything else?", type: "TEXTAREA", value: "We'd like more clients in Leeds." },
      ],
    },
  };
  assert.deepEqual(parseIncomingBody(body), {
    source: "tally",
    external_id: "resp_123",
    name: "Jane Smith",
    email: "jane@acme-it.co.uk",
    timezone: "Europe/London",
    message: "We'd like more clients in Leeds.",
  });
});

test("non-Tally bodies pass through unchanged", () => {
  const body = { name: "Jane", message: "Hello" };
  assert.equal(parseIncomingBody(body), body);
  assert.equal(parseIncomingBody(null), null);
});
