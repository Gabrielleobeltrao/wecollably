const OPENAI_RESPONSES_URL = "https://api.openai.com/v1/responses"

type JsonRecord = Record<string, any>

function isRecord(value: unknown): value is JsonRecord {
  return Boolean(value && typeof value === "object" && !Array.isArray(value))
}

function matchesType(value: unknown, type: string): boolean {
  switch (type) {
    case "null": return value === null
    case "object": return isRecord(value)
    case "array": return Array.isArray(value)
    case "string": return typeof value === "string"
    case "integer": return typeof value === "number" && Number.isInteger(value)
    case "number": return typeof value === "number" && Number.isFinite(value)
    case "boolean": return typeof value === "boolean"
    default: return true
  }
}

function validateValue(value: unknown, schema: JsonRecord, path: string): string | null {
  if (Array.isArray(schema.anyOf)) {
    if (!schema.anyOf.some((branch: unknown) => isRecord(branch) && validateValue(value, branch, path) === null)) return `${path}:anyOf`
  }
  if (Array.isArray(schema.oneOf)) {
    if (schema.oneOf.filter((branch: unknown) => isRecord(branch) && validateValue(value, branch, path) === null).length !== 1) return `${path}:oneOf`
  }
  const types = Array.isArray(schema.type) ? schema.type : typeof schema.type === "string" ? [schema.type] : []
  if (types.length && !types.some((type: unknown) => typeof type === "string" && matchesType(value, type))) return `${path}:type`
  if (Array.isArray(schema.enum) && !schema.enum.some((allowed: unknown) => Object.is(allowed, value))) return `${path}:enum`
  if (Array.isArray(schema.const) && !schema.const.some((allowed: unknown) => Object.is(allowed, value))) return `${path}:const`
  if (typeof value === "string") {
    if (Number.isInteger(schema.minLength) && value.length < schema.minLength) return `${path}:minLength`
    if (Number.isInteger(schema.maxLength) && value.length > schema.maxLength) return `${path}:maxLength`
    if (typeof schema.pattern === "string") {
      let pattern: RegExp
      try { pattern = new RegExp(schema.pattern) } catch { return `${path}:invalidPattern` }
      if (!pattern.test(value)) return `${path}:pattern`
    }
  }
  if (typeof value === "number") {
    if (typeof schema.minimum === "number" && value < schema.minimum) return `${path}:minimum`
    if (typeof schema.maximum === "number" && value > schema.maximum) return `${path}:maximum`
  }
  if (Array.isArray(value)) {
    if (Number.isInteger(schema.minItems) && value.length < schema.minItems) return `${path}:minItems`
    if (Number.isInteger(schema.maxItems) && value.length > schema.maxItems) return `${path}:maxItems`
    if (isRecord(schema.items)) {
      for (let index = 0; index < value.length; index += 1) {
        const issue = validateValue(value[index], schema.items, `${path}[${index}]`)
        if (issue) return issue
      }
    }
  }
  if (isRecord(value) && isRecord(schema.properties)) {
    const required = Array.isArray(schema.required) ? schema.required : []
    for (const name of required) if (typeof name === "string" && !Object.prototype.hasOwnProperty.call(value, name)) return `${path}.${name}:required`
    for (const [name, item] of Object.entries(value)) {
      const childSchema = schema.properties[name]
      if (isRecord(childSchema)) {
        const issue = validateValue(item, childSchema, `${path}.${name}`)
        if (issue) return issue
      } else if (schema.additionalProperties === false) return `${path}.${name}:additionalProperties`
    }
  }
  return null
}

function validateStrictSchema(schema: unknown, path: string): string[] {
  const errors: string[] = []
  if (!isRecord(schema)) return [`${path}:schemaObjectRequired`]
  if (schema.type === "object" || (Array.isArray(schema.type) && schema.type.includes("object"))) {
    if (!isRecord(schema.properties)) errors.push(`${path}:propertiesRequired`)
    else {
      if (schema.additionalProperties !== false) errors.push(`${path}:additionalPropertiesMustBeFalse`)
      const required = Array.isArray(schema.required) ? schema.required : []
      for (const name of Object.keys(schema.properties)) if (!required.includes(name)) errors.push(`${path}.properties.${name}:requiredMissing`)
      for (const [name, child] of Object.entries(schema.properties)) errors.push(...validateStrictSchema(child, `${path}.properties.${name}`))
    }
  }
  if (isRecord(schema.items)) errors.push(...validateStrictSchema(schema.items, `${path}.items`))
  for (const branchKey of ["anyOf", "oneOf", "allOf"]) {
    if (Array.isArray(schema[branchKey])) schema[branchKey].forEach((child: unknown, index: number) => errors.push(...validateStrictSchema(child, `${path}.${branchKey}[${index}]`)))
  }
  if (Array.isArray(schema.enum) && schema.enum.length === 0) errors.push(`${path}:enumMustNotBeEmpty`)
  if (Array.isArray(schema.enum)) {
    for (let index = 0; index < schema.enum.length; index += 1) {
      const issue = validateValue(schema.enum[index], { ...schema, enum: undefined }, `${path}.enum[${index}]`)
      if (issue) errors.push(issue)
    }
  }
  if (typeof schema.pattern === "string") {
    try { new RegExp(schema.pattern) } catch { errors.push(`${path}:invalidPattern`) }
  }
  return errors
}

/** Validate every tool and structured-output schema in an actual Responses API request body. */
export function validateOpenAiResponsesRequestBody(body: unknown): void {
  if (!isRecord(body)) throw new Error("openai_responses_schema_invalid:body")
  const issues: string[] = []
  const visitTool = (tool: unknown, path: string) => {
    if (!isRecord(tool)) { issues.push(`${path}:toolObjectRequired`); return }
    if (tool.type === "function") {
      if (tool.strict !== true) issues.push(`${path}:strictMustBeTrue`)
      issues.push(...validateStrictSchema(tool.parameters, `${path}.parameters`))
    } else if (tool.type === "namespace") {
      if (!Array.isArray(tool.tools)) issues.push(`${path}.tools:arrayRequired`)
      else tool.tools.forEach((nested: unknown, index: number) => visitTool(nested, `${path}.tools[${index}]`))
    }
  }
  if (Array.isArray(body.tools)) body.tools.forEach((tool: unknown, index: number) => visitTool(tool, `tools[${index}]`))
  const format = body.text?.format
  if (isRecord(format) && format.type === "json_schema") {
    if (format.strict !== true) issues.push("text.format:strictMustBeTrue")
    issues.push(...validateStrictSchema(format.schema, "text.format.schema"))
  }
  if (issues.length) throw new Error(`openai_responses_schema_invalid:${issues.slice(0, 12).join(",")}`)
}

/** The single network boundary for all Responses API requests in the backend. */
export async function postOpenAiResponses(fetchImpl: typeof fetch, init: RequestInit, body: unknown): Promise<Response> {
  validateOpenAiResponsesRequestBody(body)
  return fetchImpl(OPENAI_RESPONSES_URL, { ...init, method: "POST", body: JSON.stringify(body) })
}
