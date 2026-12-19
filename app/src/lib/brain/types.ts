/** Shared types for the master's capability layer: registry (what exists), protocols (how to use it), skills (how to do it well). */

export type Permission = "safe" | "costly" | "external";

export interface JsonSchema {
  type?: string | string[];
  description?: string;
  enum?: unknown[];
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  minimum?: number;
  maximum?: number;
  anyOf?: JsonSchema[];
  default?: unknown;
  [k: string]: unknown;
}

export interface Domain {
  id: string;
  title: string;
  module: string;
  summary: string;
  triggers: string[];
}

export type AsyncSpec =
  | { mode: "sync"; timeout_s?: number }
  | { mode: "background"; timeout_s?: number }
  | {
      mode: "poll";
      id_path: string;
      poll: { capability: string; arg: string };
      state_path: string;
      done: string[];
      failed: string[];
      result_path?: string;
      error_path?: string;
      progress_path?: string;
      interval_s?: number;
      timeout_s?: number;
    };

export type Transport =
  | { kind: "mcp"; module: string; tool: string }
  | { kind: "http"; port: number; method: "GET" | "POST"; path: string }
  | { kind: "native"; handler: string };

/** A capability as authored in registry/capabilities/*.json (schema comes from the module's own MCP snapshot). */
export interface CapabilitySpec {
  id: string;
  /** Override of the file's module when this tool lives on another module's MCP server. */
  module?: string;
  tool?: string;
  summary: string;
  permission: Permission;
  transport?: { kind: "http" | "native"; port?: number; method?: "GET" | "POST"; path?: string; handler?: string };
  expose?: string[];
  /** Parameters holding file or folder paths: each must be a path the user named (or live under the workspaces folder). */
  paths?: string[];
  defaults?: Record<string, unknown>;
  locked?: Record<string, unknown>;
  escalate?: Array<{ when: Record<string, unknown>; permission: Permission }>;
  inject_skills?: Record<string, string[]>;
  use_when?: string;
  notes?: string[];
  examples?: Array<{ user: string; args: Record<string, unknown> }>;
  output?: { untrusted?: boolean; pick?: string[]; rows?: { path: string; fields: string[] }; max_chars?: number };
  async?: AsyncSpec;
}

export interface Capability extends Omit<CapabilitySpec, "transport" | "tool"> {
  domain: string;
  module: string;
  transport: Transport;
  /** Input schema restricted to the exposed parameters (what the model may set). */
  schema: JsonSchema;
  /** The module's own description of the tool. */
  description: string;
}

export interface Skill {
  name: string;
  description: string;
  runs_on: Array<"master" | "cloud" | "cli">;
  modes: string[];
  triggers: string[];
  capabilities: string[];
  body: string;
  path: string;
}

export interface Registry {
  domains: Domain[];
  capabilities: Map<string, Capability>;
  skills: Map<string, Skill>;
  /** Modules installed on this machine (modules.json) plus "core". */
  installed: Set<string>;
  /** Authoring problems (unknown tool names, bad JSON...): surfaced by tests and `registry` diagnostics. */
  problems: string[];
}

export interface FileEntry {
  path: string;
  text: string;
}

export interface HttpResult {
  ok: boolean;
  status: number;
  body?: string;
}

/** What a capability call needs from the host: loopback HTTP and MCP tool calls. */
export interface Backend {
  http(port: number, method: "GET" | "POST", path: string, body?: unknown, timeoutMs?: number): Promise<HttpResult>;
  mcp(module: string, tool: string, args: Record<string, unknown>, timeoutMs?: number): Promise<McpResult>;
}

export interface McpResult {
  ok: boolean;
  /** Parsed JSON when the tool returned JSON text or structured content, else the raw text. */
  data: unknown;
  text: string;
  error?: string;
}
