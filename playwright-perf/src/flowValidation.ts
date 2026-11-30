import { createHash } from 'node:crypto';
import { FLOW_SCHEMA_VERSION, type FlowDefinitionV1 } from './flowSchema.ts';

export type FlowIssue = { field: string; stepId?: string; code: string; explanation: string };
export type FlowValidation = { valid: boolean; executable: boolean; errors: FlowIssue[]; warnings: FlowIssue[] };
type RecordValue = Record<string, unknown>;
const object = (v: unknown): v is RecordValue => !!v && typeof v === 'object' && !Array.isArray(v);
const id = (v: unknown) => typeof v === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(v);
const nonempty = (v: unknown) => typeof v === 'string' && !!v.trim();
const finite = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
const enumOf = (v: unknown, choices: readonly string[]) => typeof v === 'string' && choices.includes(v);
const forbidden = (s: string) => /(?:\beval\s*\(|\bFunction\s*\(|\bjavascript\s*:|\bpage\.evaluate\s*\(|\bwindow\.|\bdocument\.|\bfetch\s*\(|\bimport\s*\()/i.test(s);
const sensitive = (s: string) => /(?:\b(?:password|passwd|otp|token|secret|api[_ -]?key|authorization|bearer)\b|\b\d{10,16}\b|\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i.test(s);

/** Stable hash of the definition body. Revision changes for every material edit. */
export function flowRevision(value: unknown): string {
  const normalize = (v: unknown): unknown => Array.isArray(v) ? v.map(normalize) : object(v) ? Object.fromEntries(Object.keys(v).filter(k => k !== 'revision').sort().map(k => [k, normalize(v[k])])) : v;
  return createHash('sha256').update(JSON.stringify(normalize(value))).digest('hex');
}

export function validateFlowDefinition(input: unknown, products: readonly { id: string; modes: readonly string[] }[]): FlowValidation {
  const errors: FlowIssue[] = [], warnings: FlowIssue[] = [];
  const add = (field: string, code: string, explanation: string, stepId?: string, warning = false) => (warning ? warnings : errors).push({ field, stepId, code, explanation });
  const keys = (v: RecordValue, allowed: readonly string[], field: string, stepId?: string) => Object.keys(v).forEach(k => { if (!allowed.includes(k)) add(`${field}.${k}`, 'unsupported-field', `Unsupported field ${k}`, stepId); });
  const text = (v: unknown, field: string, stepId?: string) => { if (!nonempty(v)) add(field, 'required', 'A non-empty string is required', stepId); else if (forbidden(v as string)) add(field, 'executable-expression', 'Executable browser or JavaScript expressions are forbidden', stepId); else if (sensitive(v as string)) add(field, 'sensitive-value', 'Sensitive or user-specific content must not be stored', stepId); };
  const locator = (v: unknown, field: string, stepId?: string) => {
    if (!object(v)) { add(field, 'invalid-locator', 'A locator object is required', stepId); return; }
    keys(v, ['target', 'framePath'], field, stepId);
    text(v.target, `${field}.target`, stepId);
    if (v.target === '[data-review-required]') add(`${field}.target`, 'review-locator', 'Replace the review placeholder with a verified locator', stepId);
    if (v.framePath !== undefined && (!Array.isArray(v.framePath) || v.framePath.some(f => !nonempty(f)))) add(`${field}.framePath`, 'invalid-frame', 'framePath must contain non-empty iframe selectors', stepId);
    else if (Array.isArray(v.framePath)) v.framePath.forEach((f, i) => text(f, `${field}.framePath[${i}]`, stepId));
  };
  const params = new Map<string, string>(), generated = new Map<string, string>(), captured = new Map<string, string>();
  const value = (v: unknown, field: string, stepId?: string) => {
    if (!object(v) || !enumOf(v.kind, ['fixed', 'parameter', 'generated', 'captured'])) { add(field, 'invalid-value', 'Use a fixed, parameter, generated, or captured value', stepId); return; }
    keys(v, v.kind === 'fixed' ? ['kind', 'value'] : ['kind', 'name'], field, stepId);
    if (v.kind === 'fixed') {
      if (!['string', 'number', 'boolean'].includes(typeof v.value) || (typeof v.value === 'number' && !finite(v.value))) add(`${field}.value`, 'invalid-value', 'Fixed value must be a finite number, string, or boolean', stepId);
      if (typeof v.value === 'string') text(v.value, `${field}.value`, stepId);
    } else {
      if (!nonempty(v.name)) add(`${field}.name`, 'required', 'Reference name is required', stepId);
      else if (v.kind === 'parameter' && !params.has(v.name as string)) add(`${field}.name`, 'unknown-parameter', 'Parameter is not defined', stepId);
      else if (v.kind === 'generated' && !generated.has(v.name as string)) add(`${field}.name`, 'unknown-generated-value', 'Generated value is not defined', stepId);
      else if (v.kind === 'captured' && !captured.has(v.name as string)) add(`${field}.name`, 'unknown-capture', 'Capture must appear in a preceding step', stepId);
    }
  };
  const assertion = (v: unknown, field: string, stepId?: string) => {
    if (!object(v)) { add(field, 'invalid-assertion', 'Assertion object required', stepId); return; }
    keys(v, ['kind','target','framePath','pattern','attribute','expression','min','max','other','tolerance','relativeTolerance','unavailablePattern','timeoutMs','criterion'], field, stepId);
    locator({ target: v.target, framePath: v.framePath }, field, stepId);
    if (!enumOf(v.kind, ['visible','hidden','text','number','consistent','url','computed'])) add(`${field}.kind`, 'unsupported-assertion', 'Unsupported assertion type', stepId);
    if (v.kind === 'computed' && !nonempty(v.expression)) add(`${field}.expression`, 'required', 'Computed assertion requires an arithmetic expression', stepId);
    if (typeof v.expression === 'string') text(v.expression, `${field}.expression`, stepId);
    if ((v.kind === 'text' || v.kind === 'url') && v.pattern === undefined) add(`${field}.pattern`, 'required', 'Text or URL assertion requires a pattern', stepId);
    if (typeof v.pattern === 'string') {
      text(v.pattern, `${field}.pattern`, stepId);
      try { new RegExp(v.pattern); } catch { add(`${field}.pattern`, 'invalid-pattern', 'Text pattern is not a valid regular expression', stepId); }
    } else if (v.pattern !== undefined) value(v.pattern, `${field}.pattern`, stepId);
    if (object(v.pattern) && v.pattern.kind === 'parameter' && params.get(v.pattern.name as string) !== 'string') add(`${field}.pattern`, 'parameter-type', 'Text pattern reference must be a string parameter', stepId);
    if (object(v.pattern) && v.pattern.kind === 'generated' && generated.get(v.pattern.name as string) !== 'string') add(`${field}.pattern`, 'generated-type', 'Text pattern reference must be a string generated value', stepId);
    if (object(v.pattern) && v.pattern.kind === 'captured' && captured.get(v.pattern.name as string) !== 'text') add(`${field}.pattern`, 'capture-type', 'Text pattern reference must be a text capture', stepId);
    if (object(v.pattern) && v.pattern.kind === 'fixed' && typeof v.pattern.value !== 'string') add(`${field}.pattern`, 'fixed-type', 'Text pattern fixed value must be a string', stepId);
    if (v.attribute !== undefined) text(v.attribute, `${field}.attribute`, stepId);
    if (v.kind === 'consistent' && v.other === undefined) add(`${field}.other`, 'required', 'Consistency assertion requires another locator', stepId);
    if (v.other !== undefined) locator(v.other, `${field}.other`, stepId);
    for (const k of ['min','max','tolerance','relativeTolerance']) if (v[k] !== undefined && !finite(v[k])) add(`${field}.${k}`, 'invalid-number', 'Must be a finite number', stepId);
    if (finite(v.min) && finite(v.max) && (v.min as number) > (v.max as number)) add(field, 'invalid-range', 'Minimum exceeds maximum', stepId);
    for (const k of ['tolerance','relativeTolerance']) if (finite(v[k]) && (v[k] as number) < 0) add(`${field}.${k}`, 'invalid-tolerance', 'Tolerance cannot be negative', stepId);
    if (v.unavailablePattern !== undefined) {
      text(v.unavailablePattern, `${field}.unavailablePattern`, stepId);
      try { new RegExp(v.unavailablePattern as string); } catch { add(`${field}.unavailablePattern`, 'invalid-pattern', 'Unavailable pattern is not a valid regular expression', stepId); }
    }
    if (v.timeoutMs !== undefined && (!finite(v.timeoutMs) || (v.timeoutMs as number) < 1000 || (v.timeoutMs as number) > 120000)) add(`${field}.timeoutMs`, 'invalid-timeout', 'Wait timeout must be between 1000 and 120000 milliseconds', stepId);
    if (!object(v.criterion)) add(`${field}.criterion`, 'missing-criterion', 'Acceptance criterion and provenance are required', stepId);
    else {
      keys(v.criterion, ['source','reference','verified'], `${field}.criterion`, stepId);
      if (!enumOf(v.criterion.source, ['documented-requirement','user-defined','business-rule','mathematical-invariant','observed'])) add(`${field}.criterion.source`, 'invalid-provenance', 'Known criterion source is required', stepId);
      if (typeof v.criterion.verified !== 'boolean') add(`${field}.criterion.verified`, 'required', 'Explicit verification state is required', stepId);
      if (v.criterion.reference !== undefined) text(v.criterion.reference, `${field}.criterion.reference`, stepId);
      if (v.criterion.source === 'documented-requirement' && !nonempty(v.criterion.reference)) add(`${field}.criterion.reference`, 'missing-reference', 'Documented requirement needs a reference', stepId);
      if (v.criterion.source === 'observed' && v.criterion.verified === true) add(`${field}.criterion.verified`, 'observed-unverified', 'Observed behavior cannot certify itself', stepId);
      if (v.criterion.verified === false) add(`${field}.criterion`, 'review-needed', 'Acceptance criterion needs review', stepId, true);
    }
  };
  if (!object(input)) return { valid: false, executable: false, errors: [{field:'$',code:'invalid-definition',explanation:'Flow must be an object'}], warnings };
  keys(input, ['schemaVersion','id','revision','productId','collection','tags','name','description','mode','source','lifecycle','provenance','parameters','generators','datasets','steps'], '$');
  if (input.schemaVersion !== FLOW_SCHEMA_VERSION) add('schemaVersion', 'unsupported-version', 'Only schema version 1 is supported');
  if (!id(input.id)) add('id', 'invalid-id', 'Stable lowercase dash-separated flow ID required');
  if (!id(input.productId) || !products.some(p => p.id === input.productId && p.modes.includes(input.mode as string))) add('productId', 'invalid-product', 'Product and mode must exist in pages.json');
  if (input.collection !== undefined) {
    if (typeof input.collection !== 'string') add('collection', 'invalid-collection', 'Collection must be a string');
    else if (forbidden(input.collection)) add('collection', 'executable-expression', 'Executable expressions forbidden in collection');
  }
  if (input.tags !== undefined) {
    if (!Array.isArray(input.tags)) add('tags', 'invalid-tags', 'Tags must be an array of strings');
    else {
      input.tags.forEach((tag, idx) => {
        if (typeof tag !== 'string' || !tag.trim()) add(`tags[${idx}]`, 'invalid-tag', 'Each tag must be a non-empty string');
        else if (forbidden(tag)) add(`tags[${idx}]`, 'executable-expression', 'Executable expressions forbidden in tag');
      });
    }
  }
  text(input.name, 'name'); text(input.description, 'description');
  if (!enumOf(input.mode, ['public','auth'])) add('mode', 'invalid-mode', 'Use public or auth');
  if (!enumOf(input.source, ['manual','recorded','ai-generated'])) add('source', 'invalid-source', 'Unknown creation source');
  if (!enumOf(input.lifecycle, ['draft','reviewed'])) add('lifecycle', 'invalid-lifecycle', 'Use draft or reviewed');
  if (input.revision !== flowRevision(input)) add('revision', 'stale-revision', 'Revision must be the SHA-256 hash of the definition body');
  if (input.provenance !== undefined) {
    if (!object(input.provenance)) add('provenance', 'invalid-provenance', 'Provenance must be an object');
    else {
      keys(input.provenance, ['recordingId','recordingIndex','note'], 'provenance');
      if (input.provenance.recordingId !== undefined) text(input.provenance.recordingId, 'provenance.recordingId');
      if (input.provenance.note !== undefined) text(input.provenance.note, 'provenance.note');
      if (input.provenance.recordingIndex !== undefined && (!Number.isInteger(input.provenance.recordingIndex) || (input.provenance.recordingIndex as number) < 0)) add('provenance.recordingIndex', 'invalid-recording-index', 'Recording index must be nonnegative');
    }
  }
  if (!Array.isArray(input.parameters)) add('parameters', 'required', 'Parameters array required');
  else for (const [i, p] of input.parameters.entries()) {
    const f = `parameters[${i}]`;
    if (!object(p)) { add(f, 'invalid-parameter', 'Parameter object required'); continue; }
    keys(p, ['name','type','purpose','default','required'], f);
    if (!nonempty(p.name) || !/^[a-z][a-zA-Z0-9]*$/.test(p.name as string)) add(`${f}.name`, 'invalid-name', 'Use a stable camelCase name');
    else if (params.has(p.name as string)) add(`${f}.name`, 'duplicate-parameter', 'Parameter name is duplicated');
    if (!enumOf(p.type, ['string','number','boolean'])) add(`${f}.type`, 'invalid-type', 'Unsupported parameter type');
    if (!enumOf(p.purpose, ['configurable','synthetic'])) add(`${f}.purpose`, 'invalid-purpose', 'Use configurable or synthetic');
    if (p.default !== undefined && (typeof p.default !== p.type || (p.type === 'number' && !finite(p.default)))) add(`${f}.default`, 'invalid-default', 'Default must match parameter type');
    if (typeof p.default === 'string') text(p.default, `${f}.default`);
    if (p.required !== undefined && typeof p.required !== 'boolean') add(`${f}.required`, 'invalid-required', 'required must be boolean');
    if (typeof p.name === 'string') params.set(p.name, p.type as string);
  }
  if (!Array.isArray(input.generators)) add('generators', 'required', 'Generators array required');
  else for (const [i, g] of input.generators.entries()) {
    const f = `generators[${i}]`;
    if (!object(g)) { add(f, 'invalid-generator', 'Generator object required'); continue; }
    keys(g, ['name','type','kind','min','max'], f);
    if (!nonempty(g.name) || !/^[a-z][a-zA-Z0-9]*$/.test(g.name as string) || params.has(g.name as string) || generated.has(g.name as string)) add(`${f}.name`, 'invalid-generator-name', 'Unique camelCase generator name required');
    if (!enumOf(g.kind, ['uuid','timestamp','randomInt'])) add(`${f}.kind`, 'unsupported-generator', 'Use uuid, timestamp, or randomInt');
    if (g.type !== (g.kind === 'randomInt' ? 'number' : 'string')) add(`${f}.type`, 'invalid-generator-type', 'Generator type does not match kind');
    if (g.kind === 'randomInt' && (!Number.isInteger(g.min) || !Number.isInteger(g.max) || (g.min as number) > (g.max as number))) add(f, 'invalid-generator-range', 'randomInt needs an ordered integer range');
    if (typeof g.name === 'string') generated.set(g.name, g.type as string);
  }
  if (input.datasets !== undefined) {
    if (!Array.isArray(input.datasets)) add('datasets', 'invalid-datasets', 'Datasets must be an array');
    else {
      for (const [di, ds] of input.datasets.entries()) {
        const df = `datasets[${di}]`;
        if (!object(ds)) { add(df, 'invalid-dataset', 'Dataset must be an object'); continue; }
        keys(ds, ['id','name','scenarios'], df);
        if (!nonempty(ds.id)) add(`${df}.id`, 'required', 'Dataset id is required');
        if (!nonempty(ds.name)) add(`${df}.name`, 'required', 'Dataset name is required');
        if (!Array.isArray(ds.scenarios)) add(`${df}.scenarios`, 'required', 'Scenarios array required');
        else {
          for (const [si, sc] of ds.scenarios.entries()) {
            const sf = `${df}.scenarios[${si}]`;
            if (!object(sc)) { add(sf, 'invalid-scenario', 'Scenario must be an object'); continue; }
            keys(sc, ['id','name','description','inputs','tags'], sf);
            if (!nonempty(sc.id)) add(`${sf}.id`, 'required', 'Scenario id is required');
            if (!nonempty(sc.name)) add(`${sf}.name`, 'required', 'Scenario name is required');
            if (!object(sc.inputs)) add(`${sf}.inputs`, 'required', 'Scenario inputs object required');
          }
        }
      }
    }
  }
  const steps = input.steps;
  if (!Array.isArray(steps) || !steps.length) add('steps', 'required', 'At least one ordered step required');
  else {
    const seen = new Set<string>();
    for (const [i, step] of steps.entries()) {
      const f = `steps[${i}]`;
      if (!object(step)) { add(f, 'invalid-step', 'Step object required'); continue; }
      const sid = typeof step.id === 'string' ? step.id : undefined;
      keys(step, ['id','name','recording','dependsOn','preconditions','action','expectedTransition','assertions','postconditions','captures','risk'], f, sid);
      if (!id(step.id)) add(`${f}.id`, 'invalid-id', 'Stable lowercase dash-separated step ID required', sid);
      else if (seen.has(sid!)) add(`${f}.id`, 'duplicate-step', 'Step ID is duplicated', sid);
      text(step.name, `${f}.name`, sid);
      if (step.recording !== undefined) {
        if (!object(step.recording)) add(`${f}.recording`, 'invalid-recording-ref', 'Recording provenance must be an object', sid);
        else {
          keys(step.recording, ['index','timestampMs'], `${f}.recording`, sid);
          if (!Number.isInteger(step.recording.index) || (step.recording.index as number) < 0) add(`${f}.recording.index`, 'invalid-recording-index', 'Recording index must be a nonnegative integer', sid);
          if (step.recording.timestampMs !== undefined && (!finite(step.recording.timestampMs) || (step.recording.timestampMs as number) < 0)) add(`${f}.recording.timestampMs`, 'invalid-recording-time', 'Recording time must be nonnegative', sid);
        }
      }
      if (!enumOf(step.risk, ['read-only','state-changing','financial','destructive','login','unknown'])) add(`${f}.risk`, 'invalid-risk', 'Explicit risk classification required', sid);
      else if (step.risk !== 'read-only') add(`${f}.risk`, 'unsafe-or-unreviewed', 'This action is not approved for production', sid, true);
      if (step.dependsOn !== undefined) {
        if (!Array.isArray(step.dependsOn)) add(`${f}.dependsOn`, 'invalid-dependency', 'Dependencies must be an array', sid);
        else if (step.dependsOn.some(d => d === sid)) add(`${f}.dependsOn`, 'circular-dependency', 'Step cannot depend on itself', sid);
        else if (step.dependsOn.some(d => !seen.has(d))) add(`${f}.dependsOn`, 'invalid-dependency', 'Dependencies must refer to preceding steps', sid);
      }
      if (step.action !== undefined) {
        const a = step.action;
        if (!object(a)) add(`${f}.action`, 'invalid-action', 'Action object required', sid);
        else {
          keys(a, ['kind','target','framePath','value','state','approvalId','operation'], `${f}.action`, sid);
          locator({ target:a.target, framePath:a.framePath }, `${f}.action`, sid);
          if (!enumOf(a.kind, ['click','hover','focus','scrollIntoView','fill','waitFor'])) add(`${f}.action.kind`, 'unsupported-action', 'Action is not supported by existing Playwright interaction primitives', sid);
          if (a.kind === 'fill' && a.value === undefined) add(`${f}.action.value`, 'required', 'Fill requires a value', sid);
          if (a.value !== undefined) value(a.value, `${f}.action.value`, sid);
          if (a.kind === 'fill' && object(a.value) && a.value.kind === 'parameter' && params.get(a.value.name as string) !== 'string') add(`${f}.action.value`, 'parameter-type', 'Fill reference must be a string parameter', sid);
          if (a.kind === 'fill' && object(a.value) && a.value.kind === 'generated' && generated.get(a.value.name as string) !== 'string') add(`${f}.action.value`, 'generated-type', 'Fill reference must be a string generated value', sid);
          if (a.kind === 'fill' && object(a.value) && a.value.kind === 'captured' && captured.get(a.value.name as string) !== 'text') add(`${f}.action.value`, 'capture-type', 'Fill reference must be a text capture', sid);
          if (a.kind === 'fill' && object(a.value) && a.value.kind === 'fixed' && typeof a.value.value !== 'string') add(`${f}.action.value`, 'fixed-type', 'Fill fixed value must be a string', sid);
          if (a.kind === 'waitFor' && !enumOf(a.state, ['visible','attached','hidden'])) add(`${f}.action.state`, 'invalid-state', 'waitFor requires a supported state', sid);
          if (a.approvalId !== undefined && !id(a.approvalId)) add(`${f}.action.approvalId`, 'invalid-approval-ref', 'Approval ID must reference the external approval store', sid);
          if (a.operation !== undefined) text(a.operation, `${f}.action.operation`, sid);
          if (!a.approvalId) add(`${f}.action.approvalId`, 'approval-needed', 'Action has no external approval reference', sid, true);
        }
      }
      for (const k of ['preconditions','expectedTransition','assertions','postconditions']) {
        if (step[k] !== undefined && !Array.isArray(step[k])) add(`${f}.${k}`, 'invalid-assertions', 'Expected an assertion array', sid);
        else if (Array.isArray(step[k])) step[k].forEach((a, j) => assertion(a, `${f}.${k}[${j}]`, sid));
      }
      if (!step.action && !['preconditions','expectedTransition','assertions','postconditions'].some(k => Array.isArray(step[k]) && (step[k] as unknown[]).length)) add(f, 'empty-step', 'Step needs an action or assertion', sid);
      if (step.action && !['expectedTransition','assertions','postconditions'].some(k => Array.isArray(step[k]) && (step[k] as unknown[]).length)) add(f, 'missing-acceptance', 'Action has no functional acceptance criterion', sid, true);
      if (step.captures !== undefined && !Array.isArray(step.captures)) add(`${f}.captures`, 'invalid-captures', 'Expected a capture array', sid);
      else if (Array.isArray(step.captures)) for (const [j, c] of step.captures.entries()) {
        const cf = `${f}.captures[${j}]`;
        if (!object(c)) { add(cf, 'invalid-capture', 'Capture object required', sid); continue; }
        keys(c, ['name','locator','attribute','type','timeoutMs'], cf, sid);
        locator(c.locator, `${cf}.locator`, sid);
        if (!nonempty(c.name) || captured.has(c.name as string) || params.has(c.name as string)) add(`${cf}.name`, 'invalid-capture-name', 'Unique capture name required', sid);
        if (!enumOf(c.type, ['text','number'])) add(`${cf}.type`, 'invalid-capture-type', 'Use text or number', sid);
        if (c.attribute !== undefined) text(c.attribute, `${cf}.attribute`, sid);
        if (c.timeoutMs !== undefined && (!finite(c.timeoutMs) || (c.timeoutMs as number) < 1000 || (c.timeoutMs as number) > 120000)) add(`${cf}.timeoutMs`, 'invalid-timeout', 'Wait timeout must be between 1000 and 120000 milliseconds', sid);
        if (typeof c.name === 'string') captured.set(c.name, c.type as string);
      }
      if (sid) seen.add(sid);
    }
  }
  if (input.lifecycle === 'reviewed') {
    // Collect blocking errors and unresolved review warnings (missing acceptance or unverified criteria)
    const blockingWarnings = warnings.filter(w => w.code === 'missing-acceptance' || w.code === 'review-needed');
    if (errors.length || blockingWarnings.length) {
      add('lifecycle', 'review-incomplete', `Review cannot be complete with validation issues: ${[...errors, ...blockingWarnings].map(e => e.explanation).join('; ')}`);
    }
  }
  return { valid: errors.length === 0, executable: errors.length === 0 && !warnings.some(w => w.code === 'missing-acceptance' || w.code === 'review-needed'), errors, warnings };
}

/** Caller supplies the pages.json product catalog; no URL or auth state is copied into flows. */
export function asFlowDefinition(value: unknown, products: readonly { id: string; modes: readonly string[] }[]): FlowDefinitionV1 {
  const result = validateFlowDefinition(value, products);
  if (!result.valid) throw new Error(`Invalid flow definition: ${JSON.stringify(result.errors)}`);
  return value as FlowDefinitionV1;
}

export function flowProductsFromPages(pages: unknown): { id: string; modes: string[] }[] {
  if (!Array.isArray(pages)) throw new Error('pages.json must be an array');
  return pages.map((page, index) => {
    if (!object(page) || !id(page.id) || !object(page.variants)) throw new Error(`Invalid page at index ${index}`);
    return { id: page.id as string, modes: Object.keys(page.variants).filter(mode => mode === 'public' || mode === 'auth') };
  });
}

export function validateFlowCollection(flows: readonly unknown[], products: readonly { id: string; modes: readonly string[] }[]): FlowValidation[] {
  const seen = new Set<string>();
  return flows.map(flow => {
    const result = validateFlowDefinition(flow, products);
    const flowId = object(flow) ? flow.id : undefined;
    if (typeof flowId === 'string' && seen.has(flowId)) {
      result.errors.push({ field: 'id', code: 'duplicate-flow', explanation: 'Flow ID is duplicated in this collection' });
      result.valid = false;
    }
    if (typeof flowId === 'string') seen.add(flowId);
    return result;
  });
}
