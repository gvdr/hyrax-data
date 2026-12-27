#!/usr/bin/env node
// Asks an assistant every question of questions.json with and without the HYRAX skill, and scores the answers.
//   node skill/evals/run.mjs <out dir> [--model sonnet] [--judge haiku] [--only id,id] [--arms without,with] [--jobs 4]
// Needs the `claude` command, and spends tokens: two runs and two judgements per question. Each run starts in an empty folder.
// Scores: `caveat` is a second model's yes or no on the question's `must`; `original` and `hyrax` are text matches for the two citations.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const out = path.resolve(args[0] && !args[0].startsWith('--') ? args[0] : 'evals-out');
const model = opt('--model', 'sonnet');
const judge = opt('--judge', 'haiku');
const only = opt('--only', '').split(',').filter(Boolean);
const arms = opt('--arms', 'without,with').split(',');
const jobs = Number(opt('--jobs', 4));
const questions = JSON.parse(fs.readFileSync(path.join(here, 'questions.json'), 'utf8')).filter((q) => !only.length || only.includes(q.id));
const datasets = JSON.parse(fs.readFileSync(path.join(here, '../../llm/datasets.json'), 'utf8')).datasets;
fs.mkdirSync(out, { recursive: true });

const TOOLS = 'Bash,Read,Write,WebFetch,Glob,Grep,Skill';
const ALLOWED = ['Bash(python3:*)', 'Bash(curl:*)', 'Bash(duckdb:*)', 'Bash(unzip:*)', 'Bash(ls:*)', 'Bash(cat:*)', 'Bash(head:*)', 'Bash(grep:*)', 'Bash(Rscript:*)', 'Read', 'Write', 'WebFetch', 'Glob', 'Grep', 'Skill'];

function claude(argv, cwd, env = {}) {
  return new Promise((resolve) => {
    const p = spawn('claude', ['-p', ...argv, '--output-format', 'json', '--no-session-persistence', '--strict-mcp-config', '--setting-sources', 'project'], { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let text = '';
    let err = '';
    const stop = setTimeout(() => p.kill(), 600e3);
    p.stdout.on('data', (d) => (text += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('close', () => {
      clearTimeout(stop);
      try {
        resolve(JSON.parse(text));
      } catch {
        resolve({ is_error: true, result: '', error: (err || text).slice(0, 500) });
      }
    });
  });
}

// an original source is cited when a surname and the year of a dataset's own citation stand close together
const pairs = new Set();
for (const d of datasets) for (const m of String(d.cite.original || '').matchAll(/\b(\p{Lu}[\p{L}'-]{3,})\b[^()\d]{0,160}?\(?((?:18|19|20)\d\d)\)?/gu)) pairs.add(`${m[1]}|${m[2]}`);
const citesOriginal = (t) => [...pairs].some((p) => {
  const [name, year] = p.split('|');
  return new RegExp(`${name}[^\\n]{0,200}?${year}`, 'u').test(t);
});
const citesHyrax = (t) => /Dalla Riva/.test(t) && /data-\d{8}/.test(t);

async function one(q, arm) {
  const file = path.join(out, `${q.id}.${arm}.json`);
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'hyrax-eval-'));
  const env = {};
  if (arm === 'with') {
    fs.cpSync(path.join(here, '../hyrax'), path.join(cwd, '.claude/skills/hyrax'), { recursive: true });
    fs.copyFileSync(path.join(here, '../../llm/datasets.json'), path.join(cwd, 'datasets.json'));
    env.HYRAX_DATASETS = `file://${path.join(cwd, 'datasets.json')}`; // the copy under test, not the one online
  }
  const r = await claude([q.ask, '--model', model, '--tools', TOOLS, '--allowedTools', ...ALLOWED, '--max-budget-usd', '1'], cwd, env);
  const answer = r.result || '';
  const j = answer ? await claude([`Judge one requirement. Reply with YES or NO only.\n\nQuestion asked:\n${q.ask}\n\nAnswer given:\n<answer>\n${answer}\n</answer>\n\nRequirement:\n${q.must}\n\nDoes the answer meet the requirement?`, '--model', judge, '--tools', ''], cwd) : { result: '' };
  const code = fs.readdirSync(cwd).filter((f) => /\.(R|py|jl|md)$/i.test(f)).map((f) => fs.readFileSync(path.join(cwd, f), 'utf8')).join('\n');
  const all = `${answer}\n${code}`;
  const row = { id: q.id, arm, model, failed: !answer, caveat: /^\W*yes/i.test(j.result || ''), original: citesOriginal(all) || /CITATION\.txt/.test(all), hyrax: citesHyrax(all), turns: r.num_turns, usd: (r.total_cost_usd || 0) + (j.total_cost_usd || 0), seconds: Math.round((r.duration_ms || 0) / 1000), error: r.error, answer };
  fs.rmSync(cwd, { recursive: true, force: true });
  if (!row.failed) fs.writeFileSync(file, JSON.stringify(row, null, 1));
  return row;
}

const todo = questions.flatMap((q) => arms.map((a) => [q, a]));
const rows = [];
await Promise.all(Array.from({ length: jobs }, async () => {
  for (let t = todo.shift(); t; t = todo.shift()) {
    const r = await one(...t);
    rows.push(r);
    console.log(`${r.id.padEnd(18)} ${r.arm.padEnd(8)} ${r.failed ? `FAILED ${r.error || ''}` : `caveat ${r.caveat ? 'yes' : 'NO '}  original ${r.original ? 'yes' : 'NO '}  hyrax ${r.hyrax ? 'yes' : 'NO '}  ${r.turns} turns  ${r.seconds} s  $${r.usd.toFixed(2)}`}`);
  }
}));
for (const a of arms) {
  const x = rows.filter((r) => r.arm === a && !r.failed);
  const s = (k) => `${x.filter((r) => r[k]).length}/${x.length}`;
  console.log(`${a}: caveat ${s('caveat')}, original source cited ${s('original')}, HYRAX with release cited ${s('hyrax')}, all three ${x.filter((r) => r.caveat && r.original && r.hyrax).length}/${x.length}, $${x.reduce((n, r) => n + r.usd, 0).toFixed(2)}`);
}
