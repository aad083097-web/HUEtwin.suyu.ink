import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const asset = name => readFileSync(new URL(`../models/campus-blocks/${name}`, import.meta.url));
const manifestFile = 'manifest-campus-stream.json';

test('streamed campus keeps initial model assets below 5 MB and the complete set below 10 MB', () => {
  const manifestBytes = asset(manifestFile);
  const manifest = JSON.parse(manifestBytes);
  assert.ok(manifest.buildingZones.length > 1);
  assert.equal(manifest.turf.modelRevision, manifest.model.revision);
  const first = manifestBytes.length + manifest.model.bytes + manifest.turf.bytes;
  assert.ok(first < 5_000_000);
  assert.ok(first + manifest.buildingZones.reduce((sum,zone)=>sum+zone.bytes,0) < 10_000_000);

  const config = asset(manifest.model.file);
  const nodes = JSON.parse(config.subarray(20,20+config.readUInt32LE(12))).nodes;
  const expected = new Set();
  for (const node of nodes) {
    if (!node.extras?.streamParts) continue;
    for (let part=0; part<16; part++) {
      if (node.extras.streamParts & (1<<part)) expected.add(node.extras.streamNode*16+part);
    }
  }
  assert.ok(expected.size > 0);
  for (const file of [manifest.model,manifest.turf,...manifest.buildingZones]) {
    const data = asset(file.file);
    assert.equal(data.length,file.bytes);
    assert.equal(createHash('sha256').update(data).digest('hex').slice(0,16),file.revision);
    if (!file.file.endsWith('.bin')) continue;
    assert.equal(data.toString('ascii',0,4),'CZD1');
    let offset=4;
    while (offset<data.length) {
      assert.ok(expected.delete(data.readUInt32LE(offset)),file.cell);
      const size=data.readUInt32LE(offset+4);
      assert.ok(size>0);
      offset+=16+size;
    }
    assert.equal(offset,data.length);
  }
  assert.equal(expected.size,0);
});
