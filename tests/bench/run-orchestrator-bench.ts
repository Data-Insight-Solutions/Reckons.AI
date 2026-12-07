#!/usr/bin/env npx tsx
/**
 * ORCHESTRATOR BENCH — how well each local model acts as an offline orchestrator.
 *
 * Tests the decisions a deputy makes: decomposing pending queue entries into sub-agent jobs,
 * writing TTL space statements for new schedules/entities, routing findings through the ladder
 * (script → agent-local → agent-subagent → opus), batch-triage of related items, and editing
 * entity properties in TTL graphs.
 *
 * Single-shot per task: model receives a prompt and produces structured output (JSON, Turtle, or
 * FINDING lines). The answer is PARSED, and each expectation is a predicate over the parse, 1 point
 * each — TTL must parse with N3, JSON must parse (see orchestration-scoring.ts). Per-expectation
 * pass rate reveals which models fail on which dimensions.
 *
 * Metrics: overall score, per-task pass rate, per-expectation pass rate, tokens, latency.
 *
 * SAFETY: default models are LOCAL Ollama only. Model names matching /^(claude|opus|sonnet|
 * haiku|fable)/i route to the CLOUD executor: `claude -p` headless, spawned with every
 * ANTHROPIC- and CLAUDE-prefixed env var stripped and cwd in an empty temp dir, so the child uses Matt's
 * default ~/.claude login instead of this deputy session's Ollama-pointing env (which would
 * silently make the "cloud side" qwen4). If that login is out of quota, the cloud rows fail
 * loudly and are reported as failures — they are never silently served by Ollama. Cloud output
 * is scored by the SAME parse-based predicates as local output.
 *
 * Usage:
 *   npx tsx tests/bench/run-orchestrator-bench.ts
 *   npx tsx tests/bench/run-orchestrator-bench.ts --models qwen4,qwen3-coder,mistral-small3.2:24b
 *   npx tsx tests/bench/run-orchestrator-bench.ts --models claude-opus-5-5 --save
 *   npx tsx tests/bench/run-orchestrator-bench.ts --models qwen4,claude-opus-5-5 --save
 *   npx tsx tests/bench/run-orchestrator-bench.ts --models qwen4 --tasks t2-write-schedule-ttl --save
 */

import { writeFileSync, mkdirSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { ORCHESTRATION_TASKS, TOTAL } from './orchestration-tasks.js';
import { scoreOutput, type ExpectationResult, type ScoredTask } from './orchestration-scoring.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const RESULTS = resolve(__dirname, 'results');

const args = process.argv.slice(2);
const save = args.includes('--save');
const getArg = (n: string, d: string) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const OLLAMA_URL = getArg('--url', process.env.OLLAMA_BASE_URL ?? 'http://localhost:11434');
const NUM_CTX = parseInt(getArg('--ctx', '16384'), 10);
const TEMPERATURE = parseFloat(getArg('--temp', '0') as string);
const TASK_FILTER = getArg('--tasks', '').split(',').map((s) => s.trim()).filter(Boolean);
const TASKS = TASK_FILTER.length ? ORCHESTRATION_TASKS.filter((t) => TASK_FILTER.includes(t.id)) : ORCHESTRATION_TASKS;
const DEFAULT_MODELS = ['qwen4', 'qwen3-coder', 'mistral-small3.2:24b'];
const MODELS = getArg('--models', DEFAULT_MODELS.join(',')).split(',').map((s) => s.trim()).filter(Boolean);
const CLOUD_TIMEOUT_MS = parseInt(getArg('--cloud-timeout', '600000'), 10);

// ── Executor routing: which side of the comparison a model name belongs to ───────

const CLOUD_RE = /^(claude|opus|sonnet|haiku|fable)([-:].*)?$/i;
export const isCloudModel = (name: string) => CLOUD_RE.test(name);

// ── Ollama chat (single-shot, no tools) ──────────────────────────────────────────

interface ChatResult { content: string; tokens: number; ms: number; inputTokens?: number; costUsd?: number; }

async function chat(model: string, systemPrompt: string, userPrompt: string): Promise<ChatResult> {
  const t0 = Date.now();
  const res = await fetch(`${OLLAMA_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      stream: false,
      keep_alive: '5m',
      options: { temperature: TEMPERATURE, num_ctx: NUM_CTX },
    }),
  });
  if (!res.ok) throw new Error(`ollama ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = await res.json() as { message?: { content?: string }; eval_count?: number };
  return { content: j.message?.content ?? '', tokens: j.eval_count ?? 0, ms: Date.now() - t0 };
}

async function unload(model: string) {
  try {
    await fetch(`${OLLAMA_URL}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages: [], keep_alive: 0 }),
    });
  } catch { /* best effort */ }
}

// ── Cloud chat (claude CLI headless, Matt's default ~/.claude login) ────────────
//
// The deputy session exports ANTHROPIC_BASE_URL/ANTHROPIC_AUTH_TOKEN pointing at local
// Ollama, plus CLAUDE_CONFIG_DIR pointing at the deputy's own config. A `claude -p` child
// that inherited those would answer the "Opus side" with qwen4. So we strip EVERY
// ANTHROPIC_*/CLAUDE* var, run with cwd in an empty temp dir (no project context, no
// tool permission prompts against this repo), and let the CLI use the user's real login.
// An exhausted/unauthenticated subscription surfaces as a non-zero exit — reported as a
// failed model row, never papered over.

function cleanEnv(): NodeJS.ProcessEnv {
  const env: Record<string, string | undefined> = { ...process.env };
  for (const k of Object.keys(env)) {
    if (/^(ANTHROPIC_|CLAUDE)/i.test(k)) delete env[k];
  }
  return env;
}

function chatCloud(model: string, systemPrompt: string, userPrompt: string): ChatResult {
  const t0 = Date.now();
  const scratch = mkdtempSync(join(tmpdir(), 'orchbench-'));
  try {
    const res = spawnSync(
      'claude',
      ['-p', `${systemPrompt}\n\n${userPrompt}`, '--model', model, '--output-format', 'json'],
      { cwd: scratch, env: cleanEnv(), encoding: 'utf8', timeout: CLOUD_TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024 },
    );
    if (res.error) throw new Error(`claude CLI spawn failed: ${(res.error as Error).message}`);
    if (res.status !== 0) {
      throw new Error(`claude CLI exit ${res.status}: ${(res.stderr || res.stdout || '').slice(0, 300)}`);
    }
    let j: Record<string, unknown>;
    try {
      j = JSON.parse(res.stdout.trim());
    } catch {
      throw new Error(`claude CLI stdout is not JSON: ${res.stdout.slice(0, 200)}`);
    }
    if (j.type !== 'result' || j.is_error) {
      throw new Error(`claude CLI result error: ${JSON.stringify(j).slice(0, 300)}`);
    }
    const usage = (j.usage ?? {}) as Record<string, number>;
    return {
      content: (j.result as string) ?? '',
      tokens: usage.output_tokens ?? 0,
      ms: (j.duration_ms as number) ?? Date.now() - t0,
      inputTokens: (usage.input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0),
      costUsd: (j.total_cost_usd as number) ?? undefined,
    };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

// ── Task scoring (parsing + per-expectation predicates live in orchestration-scoring.ts) ──

type TaskOutcome = ScoredTask & {
  taskId: string; taskLabel: string; tokens: number; ms: number; contentLength: number; content: string;
  inputTokens?: number; costUsd?: number;
};

function scoreTask(task: typeof ORCHESTRATION_TASKS[number], result: ChatResult): TaskOutcome {
  return {
    ...scoreOutput(task, result.content),
    taskId: task.id,
    taskLabel: task.label,
    tokens: result.tokens,
    ms: result.ms,
    contentLength: result.content.length,
    content: result.content,
  };
}

// ── Report formatting ────────────────────────────────────────────────────────────

function printReport(modelResults: Map<string, TaskOutcome[]>) {
  console.log(`\n${'═'.repeat(78)}`);
  console.log(`ORCHESTRATOR BENCH — ${TOTAL} expectations across ${ORCHESTRATION_TASKS.length} tasks`);
  console.log('═'.repeat(78));

  const ranked = Array.from(modelResults.entries())
    .map(([model, outcomes]) => {
      const totalExpectations = outcomes.reduce((s, o) => s + o.maxScore, 0);
      const totalPassed = outcomes.reduce((s, o) => s + o.score, 0);
      return { model, totalExpectations, totalPassed, outcomes };
    })
    .sort((a, b) => b.totalPassed / b.totalExpectations - a.totalPassed / a.totalExpectations);

  // Leaderboard. tokens column = generated (output) tokens on BOTH sides, so it is
  // comparable; cloud rows also carry input tokens (prompt side) which local Ollama
  // bills separately as prompt_eval_count — not shown here to keep the table honest.
  console.log('\nLEADERBOARD (ranked by overall expectation score)\n');
  const hdr = 'model'.padEnd(22) + 'side'.padStart(6) + 'exp✓'.padStart(7) + '%'.padStart(6) + 'tasks'.padStart(7) +
    'out tok'.padStart(9) + 'in tok'.padStart(9) + 'cost$'.padStart(8) + 'ms'.padStart(8);
  console.log(hdr);
  console.log('─'.repeat(hdr.length));

  for (const r of ranked) {
    const pct = ((r.totalPassed / r.totalExpectations) * 100).toFixed(0);
    const cloud = isCloudModel(r.model);
    const inTok = r.outcomes.reduce((s, o) => s + (o.inputTokens ?? 0), 0);
    const cost = r.outcomes.reduce((s, o) => s + (o.costUsd ?? 0), 0);
    console.log(
      r.model.padEnd(22) +
      (cloud ? 'cloud' : 'local').padStart(6) +
      `${r.totalPassed}/${r.totalExpectations}`.padStart(7) +
      `${pct}%`.padStart(6) +
      `${r.outcomes.length}/${ORCHESTRATION_TASKS.length}`.padStart(7) +
      String(r.outcomes.reduce((s, o) => s + o.tokens, 0)).padStart(9) +
      (cloud ? inTok.toLocaleString() : '—').padStart(9) +
      (cloud && cost > 0 ? cost.toFixed(4) : '—').padStart(8) +
      `${Math.round(r.outcomes.reduce((s, o) => s + o.ms, 0))}`.padStart(8),
    );
  }

  // Per-task detail
  console.log('\nPER-TASK (expectation scores out of max)\n');
  const taskHead = 'task'.padEnd(24) + ranked.map((r) => r.model.slice(0, 16).padStart(18)).join('');
  console.log(taskHead);
  console.log('─'.repeat(taskHead.length));

  for (const task of TASKS) {
    let row = `${task.id} (${task.label.slice(0, 24)})`.padEnd(24);
    for (const r of ranked) {
      const o = r.outcomes.find((x) => x.taskId === task.id);
      if (o) {
        const scoreStr = `${o.score}/${o.maxScore}`;
        row += scoreStr.padStart(18);
      } else {
        row += 'N/A'.padStart(18);
      }
    }
    console.log(row);
  }

  // Failure detail
  for (const r of ranked) {
    const failures = r.outcomes.flatMap((o) =>
      o.expectations.filter((e) => !e.pass).map((e) => ({ ...e, taskLabel: o.taskLabel, model: r.model }))
    );
    if (failures.length > 0) {
      console.log(`\n• ${r.model} — failures (${failures.length}):`);
      const grouped = new Map<string, ExpectationResult[]>();
      for (const f of failures) {
        const group = f.taskLabel;
        if (!grouped.has(group)) grouped.set(group, []);
        grouped.get(group)!.push(f);
      }
      for (const [task, fails] of grouped) {
        console.log(`  [${task}]:`);
        for (const f of fails.slice(0, 3)) { // top 3 per task
          const n = `#${f.n}`.padStart(4);
          const detail = f.detail ? ` (${f.detail})` : '';
          console.log(`    ${n} ${f.text.slice(0, 75)}${detail}`);
        }
      }
    }

    // Structured output that could not be read at all
    const unreadable = r.outcomes.filter((o) => o.parseNote);
    if (unreadable.length > 0) {
      console.log(`\n  Unreadable output in ${unreadable.length} task(s):`);
      for (const o of unreadable) console.log(`    [${o.taskId}] ${o.parseNote}`);
    }
  }

  console.log('');
}

// ── Main ─────────────────────────────────────────────────────────────────────────

async function main() {
  console.log(`Ollama: ${OLLAMA_URL}`);
  console.log(`Models: ${MODELS.join(', ')}`);
  console.log(`Context: ${NUM_CTX}, Temperature: ${TEMPERATURE}\n`);

  // Check installed models
  let installed: string[] = [];
  try {
    const tags = (await (await fetch(`${OLLAMA_URL}/api/tags`)).json()) as { models?: { name: string }[] };
    installed = (tags.models ?? []).map((m) => m.name);
  } catch (e) {
    console.error(`Cannot reach Ollama: ${(e as Error).message}`);
    process.exit(1);
  }

  const allResults = new Map<string, TaskOutcome[]>();

  for (const model of MODELS) {
    const cloud = isCloudModel(model);
    if (!cloud) {
      // Check if model is installed (exact match or prefix match)
      const isInstalled = installed.some((n) => n === model || n.startsWith(`${model}:`));
      if (!isInstalled) {
        console.log(`\n⊘ ${model} — NOT INSTALLED, skipping`);
        continue;
      }
    }

    console.log(`\n◇ ${model} (${cloud ? 'cloud: claude CLI' : 'local: Ollama'}) — ${TASKS.length} tasks…`);
    if (!cloud) await unload(model);

    const outcomes: TaskOutcome[] = [];
    for (const task of TASKS) {
      let result: ChatResult;
      try {
        result = cloud
          ? chatCloud(model, 'You are an offline orchestrator for Reckons.AI. You decompose pending queue entries into sub-agent jobs, write TTL space statements, route findings through the tiering ladder, and triage batches of related items.', task.prompt)
          : await chat(model, 'You are an offline orchestrator for Reckons.AI. You decompose pending queue entries into sub-agent jobs, write TTL space statements, route findings through the tiering ladder, and triage batches of related items.', task.prompt);
      } catch (e) {
        // A failed side is a finding, not a crash: record it and keep the run going.
        console.log(`  ERROR ${task.id}: ${(e as Error).message.slice(0, 200)}`);
        outcomes.push({
          ...scoreOutput(task, `ERROR: ${(e as Error).message}`),
          taskId: task.id, taskLabel: task.label, tokens: 0, ms: 0,
          contentLength: 0, content: `ERROR: ${(e as Error).message}`,
        });
        continue;
      }

      const outcome = scoreTask(task, result);
      const status = outcome.score === outcome.maxScore ? '✓' : `${outcome.score}/${outcome.maxScore}`;
      console.log(`  ${status.padEnd(6)} ${task.id.padEnd(28)} ${result.ms}ms ${outcome.tokens.toLocaleString()}tok`);

      if (outcome.score < outcome.maxScore) {
        const failTexts = outcome.expectations.filter((e) => !e.pass).map((e) => `#${e.n}:${e.text.slice(0, 50)}`).join('; ');
        console.log(`    ✗ ${failTexts}`);
      }

      outcomes.push(outcome);
    }

    allResults.set(model, outcomes);
    if (!cloud) await unload(model);
  }

  printReport(allResults);

  if (save) {
    if (!existsSync(RESULTS)) mkdirSync(RESULTS, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const out = join(RESULTS, `orchestrator-bench_${stamp}.json`);
    const data = Array.from(allResults.entries()).map(([model, outcomes]) => ({
      model,
      side: isCloudModel(model) ? 'cloud' : 'local',
      tasks: outcomes.map((o) => ({
        id: o.taskId,
        label: o.taskLabel,
        score: `${o.score}/${o.maxScore}`,
        failed: o.expectations.filter((e) => !e.pass).map((e) => e.n),
        parseNote: o.parseNote,
        tokens: o.tokens,
        inputTokens: o.inputTokens,
        costUsd: o.costUsd,
        ms: o.ms,
        content: o.content,
      })),
    }));
    writeFileSync(out, JSON.stringify({ url: OLLAMA_URL, ctx: NUM_CTX, temp: TEMPERATURE, reports: data }, null, 2));
    console.log(`\nSaved → ${out}\n`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
