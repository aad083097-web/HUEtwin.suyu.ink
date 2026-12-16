import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeGrid, campusPath } from '../js/echo/route-worker.js';

const asset = name => readFileSync(new URL('../assets/'+name, import.meta.url), 'utf8');
const grid = decodeGrid(JSON.parse(asset('echo-map-grid.json')));
const cell = (x,z) => grid.cells[Math.round((z-grid.z)/grid.step)*grid.width + Math.round((x-grid.x)/grid.step)];

test('campus map and routing use the same model-local X/Z extent', () => {
  const svg = asset('echo-campus-vector.svg');
  assert.ok(svg.includes('viewBox="'+grid.bounds.join(' ')+'"'));
  assert.equal(grid.cells.length, grid.width*grid.height);
  // Surveyed against the continuous asphalt mesh in all three material variants.
  for (const [x,z] of [[0,112],[-250,405.5],[350,-449.5],[375,406]]) {
    assert.equal(cell(x,z), 1, 'road at '+x+','+z);
  }
  assert.equal(cell(376,360), 3);
  assert.equal(cell(0,-200), 0); // lake
  assert.equal(cell(0,160), 0); // library roof
  const route = campusPath(grid,{x:376,z:406},{x:516,z:406},true);
  assert.ok(route.points.every(([x,z])=>cell(x,z)===1 && Math.abs(z-406)<=grid.step));
});
