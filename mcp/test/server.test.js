import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LAYERS, loadLayers } from '../../core/src/node.js';
import { ALTERNATIVE_CAVEAT } from '../../core/src/rules.js';

const server = fileURLToPath(new URL('../server.js', import.meta.url));
const data = fileURLToPath(new URL('../../data/dist/', import.meta.url));
const ready = existsSync(new URL('../../data/dist/manifest.json', import.meta.url));
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const letterkenny = { lat: 40.02077, lon: -77.69888 };

test('stdio server initializes, lists and calls both tools with the built layers', {
  skip: !ready && 'no data/dist: run the ingest first', timeout: 10_000,
}, async t => {
  const requests = [
    ['initialize', { protocolVersion: '2025-06-18' }],
    ['notifications/initialized'],
    ['ping'],
    ['tools/list'],
    ['tools/call', { name: 'check_launch_point', arguments: letterkenny }],
    ['tools/call', { name: 'nearest_alternative', arguments: letterkenny }],
    ['tools/call', { name: 'check_launch_point', arguments: { lat: '40', lon: -77 } }],
    ['tools/call', { name: 'check_launch_point', arguments: { lat: 41, lon: -90 } }],
    ['tools/call', { name: 'nearest_alternative', arguments: { ...letterkenny, max_km: 11 } }],
  ];
  // File-backed stdio also works in sandboxes that block Node's child-process socketpairs.
  const directory = mkdtempSync(join(tmpdir(), 'pennfly-mcp-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const inputPath = join(directory, 'stdin');
  const outputPath = join(directory, 'stdout');
  writeFileSync(inputPath, requests.map(([method, params], i) =>
    JSON.stringify({ jsonrpc: '2.0', method, params, id: i === 1 ? undefined : i })).join('\n') + '\n');
  const stdin = openSync(inputPath, 'r');
  const stdout = openSync(outputPath, 'w');
  const child = spawn(process.execPath, [server, '--data', data], { stdio: [stdin, stdout, 'inherit'] });
  t.after(() => child.kill());
  closeSync(stdin);
  closeSync(stdout);
  assert.deepEqual(await once(child, 'close'), [0, null]);

  const replies = readFileSync(outputPath, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(replies.map(reply => reply.id), [0, 2, 3, 4, 5, 6, 7, 8]);
  for (const reply of replies) {
    assert.equal(reply.jsonrpc, '2.0');
    assert.equal(reply.error, undefined);
  }
  const [initialization, ping, listing, check, alternatives, badInput, outside, badRadius] =
    replies.map(reply => reply.result);

  assert.deepEqual(initialization, {
    protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'pennfly', version },
  });
  assert.deepEqual(ping, {});
  const { tools } = listing;
  assert.deepEqual(tools.map(tool => tool.name), ['check_launch_point', 'nearest_alternative']);
  for (const tool of tools) assert.match(tool.description, /compliance aid.*Not legal advice.*never grants authorization.*Check current TFRs/);

  assert.equal(check.structuredContent.verdict, 'restricted');
  const result = check.structuredContent;
  const checkText = check.content[0].text;
  assert.equal(result.summary.status, 'dont_launch');
  const { layers } = loadLayers(data);
  const incompleteGround = LAYERS.some(layer => !layers[layer]);
  assert.equal(result.ground.status, incompleteGround ? 'unknown' : 'no_mapped_restriction');
  assert.equal(result.airspace.status, 'restricted');
  assert.equal(result.live.tfr, 'not_checked');
  assert.ok(checkText.startsWith(`${result.summary.title}\n${result.summary.detail}\n`));
  assert.match(checkText, /\nGround\n[\s\S]*\nAirspace\n[\s\S]*\nLive conditions\n[\s\S]*\nNext steps\n- Find a nearby spot/);
  assert.match(checkText, /Letterkenny/i);
  assert.match(check.content[0].text, /AIRAC effective \d{4}-\d{2}-\d{2}/);
  assert.match(check.content[0].text, /Not legal advice — verify before you fly/);
  assert.match(check.content[0].text, /https:\/\/tfr\.faa\.gov\//);

  const { ok, not_restricted } = alternatives.structuredContent;
  if (incompleteGround) {
    assert.equal(ok, null);
    assert.equal(not_restricted.result.summary.title, 'Not confirmed');
  } else {
    assert.equal(ok.result.verdict, 'ok');
    assert.ok(not_restricted.distance_m <= ok.distance_m);
    assert.ok(alternatives.content[0].text.includes(ALTERNATIVE_CAVEAT));
  }

  assert.equal(badInput.isError, true);
  assert.equal(outside.isError, true);
  assert.equal(outside.structuredContent.summary.status, 'outside');
  assert.match(outside.content[0].text, /^Outside Pennsylvania\n/);
  assert.equal(badRadius.isError, true);
});
