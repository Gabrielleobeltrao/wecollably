import test from "node:test"
import assert from "node:assert/strict"
import { postOpenAiResponses, validateOpenAiResponsesRequestBody } from "../src/services/openAiResponsesRequest.js"

const sourceSelectorSchema = (enumValues: unknown[]) => ({
  type: "object", additionalProperties: false, required: ["sourceResultCollection"],
  properties: {
    sourceResultCollection: {
      type: ["string", "null"], maxLength: 80, pattern: "^[A-Za-z][A-Za-z0-9_]{0,79}$", enum: enumValues,
    },
  },
})

test("Responses request validator rejects the production sourceResultCollection enum before network I/O", async () => {
  let called = false
  const fetchImpl: typeof fetch = async () => { called = true; return new Response("{}") }
  await assert.rejects(
    postOpenAiResponses(fetchImpl, {}, { model: "fixture", tools: [{ type: "function", name: "hub_capability_unsupported", strict: true, parameters: sourceSelectorSchema(["", "brands"]) }] }),
    /sourceResultCollection\.enum\[0\]:pattern/,
  )
  assert.equal(called, false)
})

test("nullable sourceResultCollection and nested discovered tools pass the centralized validator", () => {
  assert.doesNotThrow(() => validateOpenAiResponsesRequestBody({
    model: "fixture",
    tools: [{ type: "namespace", name: "brands", tools: [{ type: "function", name: "search", strict: true, parameters: sourceSelectorSchema(["brands", null]) }] }],
  }))
})

test("central validator checks strict structured output schemas as well as tools", () => {
  const body = {
    model: "fixture",
    text: { format: { type: "json_schema", name: "result", strict: true, schema: {
      type: "object", additionalProperties: false, required: ["status"], properties: { status: { type: "string", enum: ["ok"] } },
    } } },
  }
  assert.doesNotThrow(() => validateOpenAiResponsesRequestBody(body))
  assert.throws(() => validateOpenAiResponsesRequestBody({ ...body, text: { format: { ...body.text.format, schema: { ...body.text.format.schema, required: [] } } } }), /requiredMissing/)
})

test("central validator covers every function inside dynamically loaded namespaces", () => {
  assert.throws(() => validateOpenAiResponsesRequestBody({
    tools: [{ type: "namespace", name: "dynamic", tools: [{ type: "function", name: "loaded_later", strict: true, parameters: sourceSelectorSchema(["", "templates"]) }] }],
  }), /tools\[0\]\.tools\[0\]\.parameters\.properties\.sourceResultCollection\.enum\[0\]:pattern/)
})

test("central validator rejects empty enums before provider validation", () => {
  assert.throws(() => validateOpenAiResponsesRequestBody({
    tools: [{ type: "function", name: "empty_enum", strict: true, parameters: {
      type: "object", additionalProperties: false, required: ["value"], properties: { value: { type: "string", enum: [] } },
    } }],
  }), /enumMustNotBeEmpty/)
})
