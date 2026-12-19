import type { JsonSchema } from "./types";

/**
 * Small JSON-Schema validator/coercer for model-produced arguments. Small models write "6" for 6 and "true" for
 * true, add made-up keys and forget required ones: coerce what is unambiguous, drop what is unknown, and return
 * precise, repairable errors for the rest.
 */
export interface Validation {
  ok: boolean;
  value: Record<string, unknown>;
  errors: string[];
  dropped: string[];
}

const MAX_STRING = 20000;

function typeOf(v: unknown): string {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  return typeof v;
}

function coerce(schema: JsonSchema, v: unknown, path: string, errors: string[]): unknown {
  if (schema.anyOf?.length) {
    for (const branch of schema.anyOf) {
      const errs: string[] = [];
      const out = coerce(branch, v, path, errs);
      if (!errs.length) return out;
    }
    errors.push(`${path}: does not match any allowed form`);
    return v;
  }
  const types = Array.isArray(schema.type) ? schema.type : schema.type ? [schema.type] : [];
  if (v === null && types.includes("null")) return v;
  if (!types.length) return v;
  let value = v;
  const want = types[0];
  if (want === "integer" || want === "number") {
    if (typeof value === "string" && value.trim() !== "" && !Number.isNaN(Number(value))) value = Number(value);
    if (typeof value !== "number" || !Number.isFinite(value)) {
      errors.push(`${path}: must be a ${want}`);
      return v;
    }
    if (want === "integer" && !Number.isInteger(value)) {
      errors.push(`${path}: must be a whole number`);
      return v;
    }
    if (typeof schema.minimum === "number" && value < schema.minimum) errors.push(`${path}: must be >= ${schema.minimum}`);
    if (typeof schema.maximum === "number" && value > schema.maximum) errors.push(`${path}: must be <= ${schema.maximum}`);
  } else if (want === "boolean") {
    if (value === "true" || value === "yes") value = true;
    else if (value === "false" || value === "no") value = false;
    if (typeof value !== "boolean") {
      errors.push(`${path}: must be true or false`);
      return v;
    }
  } else if (want === "string") {
    if (typeof value === "number" || typeof value === "boolean") value = String(value);
    if (typeof value !== "string") {
      errors.push(`${path}: must be text`);
      return v;
    }
    if (value.length > MAX_STRING) errors.push(`${path}: too long (${value.length} characters, max ${MAX_STRING})`);
  } else if (want === "array") {
    if (typeof value === "string") {
      // "a, b" for a list of strings
      const parts = value.split(/\s*,\s*/).filter(Boolean);
      if (schema.items?.type === "string" || schema.items?.type === "integer") value = parts;
    }
    if (!Array.isArray(value)) {
      errors.push(`${path}: must be a list`);
      return v;
    }
    const items = schema.items;
    if (items) value = (value as unknown[]).map((x, i) => coerce(items, x, `${path}[${i}]`, errors));
  } else if (want === "object") {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      errors.push(`${path}: must be an object`);
      return v;
    }
    if (schema.properties) {
      const out: Record<string, unknown> = {};
      const obj = value as Record<string, unknown>;
      for (const [k, sub] of Object.entries(schema.properties)) if (k in obj) out[k] = coerce(sub, obj[k], `${path}.${k}`, errors);
      for (const k of Object.keys(obj)) if (!(k in out)) out[k] = obj[k]; // nested extras are the module's business
      for (const r of schema.required ?? []) if (!(r in out)) errors.push(`${path}.${r}: required`);
      value = out;
    }
  }
  if (schema.enum && !schema.enum.includes(value)) {
    // Case-insensitive match for string enums ("Claude" → "claude").
    const hit = typeof value === "string" ? schema.enum.find((e) => typeof e === "string" && e.toLowerCase() === (value as string).toLowerCase()) : undefined;
    if (hit !== undefined) value = hit;
    else errors.push(`${path}: must be one of ${schema.enum.map((e) => JSON.stringify(e)).join(", ")}`);
  }
  return value;
}

/** Validate top-level arguments against the exposed schema; unknown keys are dropped (and reported). */
export function validateArgs(schema: JsonSchema, args: unknown): Validation {
  const errors: string[] = [];
  const dropped: string[] = [];
  if (typeof args !== "object" || args === null || Array.isArray(args)) {
    return { ok: false, value: {}, errors: ["arguments must be a JSON object"], dropped };
  }
  const props = schema.properties ?? {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args as Record<string, unknown>)) {
    const sub = props[k];
    if (!sub) {
      dropped.push(k);
      continue;
    }
    if (v === undefined) continue;
    if (v === null || v === "") continue; // "not provided"
    out[k] = coerce(sub, v, k, errors);
  }
  for (const r of schema.required ?? []) if (!(r in out)) errors.push(`${r}: required`);
  return { ok: errors.length === 0, value: out, errors, dropped };
}

/** `name: type` list for cards, required first. */
export function signature(schema: JsonSchema): string {
  const props = schema.properties ?? {};
  const req = new Set(schema.required ?? []);
  const order = [...Object.keys(props)].sort((a, b) => Number(req.has(b)) - Number(req.has(a)));
  return order
    .map((k) => {
      const p = props[k];
      const t = p.enum ? p.enum.map(String).join("|") : shortType(p);
      return `${k}${req.has(k) ? "" : "?"}: ${t}`;
    })
    .join(", ");
}

export function shortType(p: JsonSchema): string {
  if (p.anyOf?.length) return p.anyOf.map(shortType).filter((t) => t !== "null").join("|") || "any";
  const t = Array.isArray(p.type) ? p.type.filter((x) => x !== "null")[0] : p.type;
  if (t === "array") return `${p.items ? shortType(p.items) : "any"}[]`;
  return t ?? "any";
}

/** Placeholder value for an example call. */
export function sampleValue(p: JsonSchema): unknown {
  if (p.enum?.length) return p.enum[0];
  if (p.default !== undefined) return p.default;
  const t = Array.isArray(p.type) ? p.type[0] : p.type;
  switch (t) {
    case "integer":
    case "number":
      return 1;
    case "boolean":
      return false;
    case "array":
      return [];
    case "object":
      return {};
    default:
      return "...";
  }
}

export { typeOf };
