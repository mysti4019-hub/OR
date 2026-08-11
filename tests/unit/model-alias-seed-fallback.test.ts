import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Isolated DATA_DIR so a fresh DB (empty modelAliases namespace) reproduces the
// exact production "alias unmapped in database" scenario — the root cause of the
// 401 the PR fixes. Without this the test would read a developer's real aliases.
const TEST_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "omniroute-alias-fallback-"));
process.env.DATA_DIR = TEST_DATA_DIR;

const core = await import("../../src/lib/db/core.ts");
const modelsDb = await import("../../src/lib/db/models.ts");
const {
  resolveDefaultModelAlias,
  resolveModelAliasOnBody,
  invalidateAliasCache,
} = await import("../../src/lib/modelAliasResolver");
const { DEFAULT_MODEL_ALIAS_SEED } = await import("../../src/lib/modelAliasSeed.ts");

async function resetStorage() {
  core.resetDbInstance();
  invalidateAliasCache();
  fs.rmSync(TEST_DATA_DIR, { recursive: true, force: true });
  fs.mkdirSync(TEST_DATA_DIR, { recursive: true });
}

test.beforeEach(async () => {
  await resetStorage();
});

test.after(() => {
  core.resetDbInstance();
  fs.rmSync(TEST_DATA_DIR, { recursive: true, force: true });
});

test("resolveDefaultModelAlias: empty DB (unmapped alias) falls back to DEFAULT_MODEL_ALIAS_SEED", async () => {
  // Prove the DB really has no aliases — the production condition that caused 401s.
  const dbAliases = await modelsDb.getModelAliases();
  assert.deepEqual(dbAliases, {});
  assert.equal(dbAliases["claude-opus-4-6-thinking"], undefined);

  const opus = await resolveDefaultModelAlias("claude-opus-4-6-thinking");
  assert.equal(opus, "agy/claude-opus-4-6-thinking");

  const flash = await resolveDefaultModelAlias("gemini-3.6-flash-low");
  assert.equal(flash, "agy/gemini-3.6-flash-low");
});

test("resolveDefaultModelAlias: unmapped alias still resolves once seeded in DB", async () => {
  // After seeding, the DB alias wins (no 401 — the mapped target is used).
  await modelsDb.setModelAlias("claude-sonnet-4-6", DEFAULT_MODEL_ALIAS_SEED["claude-sonnet-4-6"]);
  const sonnet = await resolveDefaultModelAlias("claude-sonnet-4-6");
  assert.equal(sonnet, "agy/claude-sonnet-4-6");
});

test("resolveDefaultModelAlias: unknown model is returned unchanged (no false mapping)", async () => {
  const unknown = await resolveDefaultModelAlias("unknown-custom-model-999");
  assert.equal(unknown, "unknown-custom-model-999");
});

test("resolveModelAliasOnBody: rewrites body.model through the fallback when DB is unmapped", async () => {
  const body = { model: "claude-opus-4-6-thinking" };
  await resolveModelAliasOnBody(body);
  assert.equal(body.model, "agy/claude-opus-4-6-thinking");
});
