import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CHALLENGE_RULESET, CHALLENGES, FORKS, challengeResult, crossFork, runChallenge } from '../js/echo/challenge.mjs';
import { BROADCAST_STEPS, MAIN, QUESTS, SIDE } from '../js/echo/story-data.js';
import { createStory } from '../js/echo/story.js';
import { decodeGrid, campusPath } from '../js/echo/route-worker.js';
import { PLACE, NPC } from '../js/echo/world.mjs';

const bank = { x: -36, z: -52 };
const info = { hours: 12, weather: 'sunny', placeId: 'gate', visited: 0, sprinting: false };
function openStory(seed = {}, registry = {}) {
  const storage = new Map([['campus-echo-story-v1', JSON.stringify(seed)]]);
  globalThis.localStorage = {
    getItem: key => storage.get(key),
    setItem: (key, value) => storage.set(key, value),
  };
  const story = createStory({ state: { resources: {} }, say() {}, lakeBank: bank });
  story.attach(registry);
  return { story, stored: () => JSON.parse(storage.get('campus-echo-story-v1')) };
}

test('23 main quests have text, valid speakers and reachable navigation goals', () => {
  const grid = decodeGrid(JSON.parse(readFileSync(new URL('../assets/echo-navigation.json', import.meta.url))));
  assert.equal(MAIN.length, 23);
  const puzzles = new Set();
  for (const [mainIndex, id] of MAIN.entries()) {
    const q = QUESTS[id];
    for (const [step, st] of q.steps.entries()) {
      assert.equal(typeof st.text, 'string', id);
      if (st.t === 'talk') assert.ok(PLACE[st.at] && st.lines?.length, id);
      if (st.t === 'npc') assert.ok(NPC[st.npc] && st.lines?.length, id);
      if (st.t === 'puzzle') {
        puzzles.add(st.id);
        assert.deepEqual(st.answer.toSorted(), st.options.map((_, i) => i));
      }
      const goal = openStory({ started: true, mainIndex, step }).story.goal();
      const path = campusPath(grid, PLACE[goal.place], goal);
      assert.ok(path, id + ': ' + st.text);
      const lastWalkable = path.points.at(-2);
      assert.ok(Math.hypot(lastWalkable[0] - goal.x, lastWalkable[1] - goal.z) <= goal.r,
        id + ': ' + st.text);
    }
  }
  assert.equal(puzzles.size, 5);
});

test('side quests can be reached from their public waypoint', () => {
  const grid = decodeGrid(JSON.parse(readFileSync(new URL('../assets/echo-navigation.json', import.meta.url))));
  assert.equal(Object.keys(SIDE).length, 8);
  for (const q of Object.values(SIDE)) {
    for (const step of q.steps.keys()) {
      const { story } = openStory({ version: 2, started: true, mainIndex: 12, tracking: 'side',
        activeSide: q.id, side: { [q.id]: { step } } });
      const goal = story.goal(), place = PLACE[goal.place];
      const path = campusPath(grid, place, goal);
      const [x, z] = path.points.at(-2);
      assert.ok(Math.hypot(x - goal.x, z - goal.z) <= goal.r, goal.text);
    }
  }
});

test('a fresh dialog must finish explicitly and a stale callback cannot advance the following step', () => {
  let finish;
  const { story } = openStory({ started: true, mainIndex: 0 }, {
    storyScene(_title, lines, done) { assert.ok(lines.length); finish = done; },
  });
  assert.ok(story.actionAt(PLACE.gate));
  story.actionAt(PLACE.gate).run();
  assert.equal(story.state.step, 0);
  finish();
  assert.equal(story.state.step, 1);
  finish();
  assert.equal(story.state.step, 1);
});

test('old repeat progress resumes without reset and a former completed puzzle is recorded', () => {
  const mainIndex = MAIN.indexOf('c4-1');
  const { story, stored } = openStory({ started: true, mainIndex, step: 0, stepDone: 1 });
  story.restore();
  assert.equal(story.state.stepDone, 1);
  assert.equal(story.state.puzzles.length, 3);
  story.actionAt(PLACE.library).run();
  assert.equal(stored().step, 1);
  assert.equal(stored().stepDone, 0);
});

test('broadcast choice sets the number of sites and earns the expanded broadcast bonus once', () => {
  for (const scale of ['small', 'big']) {
    const mainIndex = MAIN.indexOf('c4-1');
    const { story, stored } = openStory({ started: true, mainIndex, flags: { ['broadcast:' + scale]: true } });
    assert.equal(story.page().quest.steps.length, BROADCAST_STEPS[scale]);
    for (let i = 0; i < BROADCAST_STEPS[scale]; i++) {
      const goal = story.goal();
      for (let j = 0; j < goal.step.repeat; j++) story.actionAt(goal).run();
    }
    assert.equal(stored().mainIndex, mainIndex + 1);
    assert.equal(stored().stats.rep, scale === 'big' ? 13 : 5);
  }
});

test('the playback decision changes the final broadcast without changing the ending gate', () => {
  const mainIndex = MAIN.indexOf('c4-4');
  const step = QUESTS['c4-4'].steps.findIndex(st => st.t === 'listen');
  for (const recording of [true, false]) {
    const { story } = openStory({ started:true, mainIndex, step, flags: { 'tape:record': recording } }, {
      storyBroadcast(st) {
        assert.equal(st.segments.length, recording ? 5 : 4);
      },
    });
    story.actionAt(story.goal()).run();
  }
});

test('archive unlock is honest and every ending works when eligible', () => {
  for (const id of ['archive', 'new', 'silent']) {
    let ending;
    const authorized = id === 'archive';
    const { story } = openStory({ started: true, mainIndex: MAIN.length - 1,
      stats: { rep: authorized ? 60 : 59, echoes: authorized ? 10 : 9 }, sideDone: authorized ? 4 : 3 }, {
      storyChoice(_prompt, options, choose) {
        assert.equal(options[0].locked, !authorized);
        if (!authorized) {
          choose(options[0]);
          assert.equal(story.state.ending, null);
        }
        choose(options.find(o => o.key === id));
      },
      storyEnding(picked) { ending = picked.id; },
    });
    story.actionAt(story.goal()).run();
    assert.equal(ending, id);
    assert.ok(story.page().finished);
  }
});

test('starwatch waits at the correct place and resuming another side quest retains progress', () => {
  const mainIndex = MAIN.indexOf('c2-1');
  const { story, stored } = openStory({ started: true, mainIndex });
  assert.ok(story.acceptSide('s8'));
  story.tick(.12, 120, story.goal(), info);
  assert.equal(story.goal().step.t, 'condition');
  assert.ok(story.acceptSide('s4'));
  assert.ok(story.acceptSide('s8'));
  assert.equal(story.goal().step.t, 'condition');
  const night = { ...info, hours: 21.5, placeId: 'hill' };
  story.tick(20, 20000, PLACE.gate, night);
  assert.equal(story.goal().step.t, 'condition');
  story.tick(.12, 20120, story.goal(), night);
  assert.equal(story.goal().step.t, 'wait');
  story.tick(8, 28120, story.goal(), night);
  assert.equal(stored().side.s8.done, true);
  assert.equal(stored().side.s4.done, false);
});

test('snow success cannot claim a rain side quest', () => {
  const { story, stored } = openStory({ started: true, mainIndex: MAIN.indexOf('c1-1') });
  assert.ok(story.acceptSide(SIDE.s7.id));
  story.notify('mission', 'snow');
  assert.equal(stored().side.s7.done, false);
  story.notify('mission', 'rain');
  assert.equal(stored().side.s7.done, true);
  assert.equal(stored().sideDone, 1);
});

test('the north plaza base layer cannot cover its lawn and paving pattern', () => {
  const source = readFileSync(new URL('../js/model.js', import.meta.url), 'utf8');
  assert.match(source, /HIDDEN_NODES\s*=\s*new Set\(\[[\s\S]*?'central_square__浅色铺装'/);
  const main = readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');
  assert.match(main, /PLAZA_TREE_KEEP_OUT\s*=\s*\[\[-57,\s*86,\s*-30,\s*110\]\]/);
  assert.match(main, /function treeOnLand\(\[x,z\]\)\s*\{\s*if \(PLAZA_TREE_KEEP_OUT\.some/);
});

test('the timed routes have a real distance and resource trade-off', () => {
  const grid = decodeGrid(JSON.parse(readFileSync(new URL('../assets/echo-navigation.json', import.meta.url))));
  const path = (a, b) => campusPath(grid, a, b, true).distance;
  const lake = { x: -37, z: -35 };
  const distances = Object.values(FORKS).map(fork => path(lake, fork) + path(fork, PLACE.j01));
  assert.deepEqual(distances, [309, 473]);
  const q = choice => ({ kind:'snow', index:2, choice, energy:45, battery:25, lit:true });
  const short = q('shortcut'), safe = q('lit');
  crossFork(short);
  crossFork(safe);
  assert.equal(short.energy, 9);
  assert.equal(short.battery, 0);
  assert.equal(safe.energy, 100);
  assert.equal(safe.battery, 63);
  assert.equal(crossFork(short), '');
  assert.equal(runChallenge(short, 60, true, false), '体力用尽了');
});

test('timeout, medal edges, record improvement and per-mode rewards are deterministic', () => {
  assert.equal(CHALLENGE_RULESET, 'campus-echo-2');
  const records = {};
  const q = (kind, choice, used) => ({ kind, choice, race: kind==='race', seconds: CHALLENGES[kind].seconds - used });
  assert.equal(runChallenge(q('race','course',330), .01, false, false), '时间用完了');
  assert.deepEqual(challengeResult(q('rain','lit',205), records),
    { used:205, grade:'金章', first:true, personalBest:true });
  assert.deepEqual(challengeResult(q('rain','lit',206), records),
    { used:206, grade:'银章', first:false, personalBest:false });
  assert.equal(challengeResult(q('rain','shortcut',170), records).first, false);
  assert.equal(challengeResult(q('snow','lit',255), records).first, true);
  assert.deepEqual(records, { rain:{lit:205,shortcut:170}, snow:{lit:255} });
});
