// Integration tests: the real data file together with the real validator. A unit
// test with sample data cannot tell you that the file you publish is valid.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { searchPapers, validateCatalog } from '../src/catalog.js';

const load = async () =>
  JSON.parse(await readFile(join(import.meta.dirname, '..', 'data', 'papers.json'), 'utf8'));

test('papers.json passes validation', async () => {
  validateCatalog(await load());
});

test('papers.json has 60 to 100 papers, and papers in all 12 tracks', async () => {
  const { tracks, papers } = await load();
  assert.ok(papers.length >= 60 && papers.length <= 100, `${papers.length} papers`);
  assert.equal(tracks.length, 12);
  const used = new Set(papers.map((paper) => paper.track));
  assert.deepEqual(tracks.map((track) => track.id).filter((id) => !used.has(id)), []);
});

test('no paper is listed twice under different ids', async () => {
  const { papers } = await load();
  for (const field of ['url', 'title']) {
    assert.equal(new Set(papers.map((paper) => paper[field].toLowerCase())).size, papers.length, field);
  }
});

test('common names find their paper in the real catalog', async () => {
  const { papers } = await load();
  const names = {
    LSTM: 'lstm', PPO: 'ppo', DQN: 'dqn', 'GPT-2': 'gpt-2', 'DALL-E': 'dall-e', RAG: 'rag', AlexNet: 'alexnet',
    ResNet: 'deep-residual-learning', ViT: 'vision-transformer', MoE: 'mixture-of-experts',
    KAN: 'kan', 'SAM 2': 'sam-2', 'Mamba-2': 'mamba-2', 'Llama 3': 'llama-3', GRPO: 'deepseekmath', OPSD: 'on-policy-self-distillation',
    GraphRAG: 'graphrag', 'Stable Diffusion 3': 'stable-diffusion-3', VAR: 'visual-autoregressive-modeling', Mixtral: 'mixtral',
  };
  for (const [name, id] of Object.entries(names)) {
    const found = searchPapers(papers, name).map((paper) => paper.id);
    assert.ok(found.includes(id), `"${name}" found: ${found}`);
  }
});
