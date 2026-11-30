import { randomInt, randomUUID } from 'node:crypto';
import type { FlowDefinitionV1, FlowValue } from './flowSchema.ts';

const privateData = (value: string) => /(?:password|passwd|otp|token|secret|bearer|\b\d{10,16}\b|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i.test(value);
export type FlowBindings = { parameters: Record<string, string | number | boolean>; generated: Record<string, string | number>; captured: Record<string, string | number> };

/** In-memory bindings only. Never serialize input or captured values into a definition. */
export function bindFlowValues(flow: FlowDefinitionV1, inputs: Record<string, unknown> = {}): FlowBindings {
  const bindings: FlowBindings = { parameters: {}, generated: {}, captured: {} };
  for (const key of Object.keys(inputs)) if (!flow.parameters.some(p => p.name === key)) throw new Error(`Unknown flow parameter: ${key}`);
  for (const p of flow.parameters) {
    const supplied = Object.hasOwn(inputs, p.name) ? inputs[p.name] : p.default;
    if (supplied === undefined) {
      if (p.required) throw new Error(`Required flow parameter missing: ${p.name}`);
      continue;
    }
    if (typeof supplied !== p.type || (typeof supplied === 'number' && !Number.isFinite(supplied))) throw new Error(`Invalid parameter type: ${p.name}`);
    if (typeof supplied === 'string' && privateData(supplied)) throw new Error(`Sensitive flow parameter rejected: ${p.name}`);
    bindings.parameters[p.name] = supplied as string | number | boolean;
  }
  for (const generator of flow.generators) {
    bindings.generated[generator.name] = generator.kind === 'uuid' ? randomUUID()
      : generator.kind === 'timestamp' ? new Date().toISOString()
      : randomInt(generator.min!, generator.max! + 1);
  }
  return bindings;
}

export function resolveFlowValue(value: FlowValue, bindings: FlowBindings): string | number | boolean {
  if (value.kind === 'fixed') return value.value;
  const group = value.kind === 'parameter' ? bindings.parameters : value.kind === 'generated' ? bindings.generated : bindings.captured;
  const resolved = group[value.name];
  if (resolved === undefined) throw new Error(`Unresolved ${value.kind} value: ${value.name}`);
  return resolved;
}

/** Interpolate `{{parameter.NAME}}`, `{{generated.NAME}}`, and `{{captured.NAME}}` in selectors and patterns. */
export function resolveTargetTemplate(target: string, bindings?: FlowBindings): string {
  if (!target || typeof target !== 'string' || !bindings) return target;
  return target
    .replace(/\{\{parameter\.([a-zA-Z0-9_-]+)\}\}/g, (match, key) => {
      const val = bindings.parameters[key];
      return val !== undefined ? String(val) : match;
    })
    .replace(/\{\{generated\.([a-zA-Z0-9_-]+)\}\}/g, (match, key) => {
      const val = bindings.generated[key];
      return val !== undefined ? String(val) : match;
    })
    .replace(/\{\{captured\.([a-zA-Z0-9_-]+)\}\}/g, (match, key) => {
      const val = bindings.captured[key];
      return val !== undefined ? String(val) : match;
    });
}
