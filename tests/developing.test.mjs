import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDeveloping} from '../js/echo/developing.mjs';
import {DEVELOPING_SCENES} from '../js/echo/developing-data.mjs';

function simulator(initial) {
  let stored=structuredClone(initial);
  let sky, pending, ending, retries=0;
  const script=createDeveloping({
    load:()=>stored,save:data=>{stored=structuredClone(data);},
    available:()=>true,canStart:()=>true,sceneChanged:()=>{},environment:value=>{sky=value;},
    say:()=>{},listen:()=>{},retry:()=>retries++,showEnding:value=>{ending=value;},
    openCamera:step=>{pending={photo:step};},
    show:()=>({
      storyScene(title,lines,done) {assert.ok(title&&lines.length);pending={done};},
      storyPuzzle(step,done) {assert.ok(step.answer.length);pending={done};},
      storyChoice(text,options,pick) {assert.ok(text);pending={options,pick};},
    }),
  });
  function action() {
    const goal=script.goal();
    pending=null;
    script.actionAt(goal)?.run();
    return {step:goal.step,...pending};
  }
  function advance(choose) {
    const result=action();
    if(result.options) {
      const selected=choose(result.options);
      assert.ok(selected);
      result.pick(selected);
    } else if(result.step.type==='wait') script.tick(result.step.seconds);
    else if(result.done) result.done();
  }
  return {script,action,advance,get save(){return stored;},get sky(){return sky;},get ending(){return ending;},
    get retries(){return retries;}};
}

const paths = [
  ['archive','exposure','锦上添花'],['archive','blank','留白生辉'],
  ['meeting','group','余音绕梁'],['meeting','stay','流连忘返'],
  ['rewrite','replace','完璧归赵'],['rewrite','return','黄粱一梦'],
];
for(const [route,id,title] of paths) test('The developing story reaches '+title,()=>{
  const game=simulator();
  assert.equal(game.script.start(),true);
  assert.equal(game.sky.weather,'foggy');
  let turns=0;
  while(game.script.active()&&turns++<100) {
    if(game.script.goal().arrival) {
      game.action();
      continue;
    }
    if(game.script.goal().step.type==='photo') {
      const {options,pick}=game.action();
      pick(options[0]);
      assert.equal(game.script.completePhoto(game.script.goal().step,'test-photo-'+turns),true);
      continue;
    }
    game.advance(options=>{
      if(options[0].set?.archiveEnding) return options.find(option=>option.set.archiveEnding===id);
      if(options[0].route) return options.find(option=>option.route===route);
      if(options.some(option=>option.next==='meetingPortrait')) return options.find(option=>id==='group'?option.next==='meetingPortrait':option.ending===id);
      if(options[0].ending) return options.find(option=>option.ending===id);
      if(options[0].next==='rewriteChanged') return options[id==='replace'?0:2];
      if(options[0].set?.quietPhoto!==undefined) return options[id==='exposure'?0:1];
      if(options[0].set?.graduationTogether!==undefined) return options[id==='exposure'?0:1];
      if(options[0].set?.portrait!==undefined) return options[id==='group'?0:1];
      return options[0];
    });
  }
  assert.equal(game.save.ending,id);
  assert.equal(game.ending.title,title);
  assert.equal(game.sky,null);
  assert.deepEqual(game.save.endings,[id]);
});

test('A chosen route resumes at its checkpoint and can yield tracking without losing progress',()=>{
  const snapshot={scene:'meeting2',step:1,route:'meeting',flags:{},endings:['blank'],photos:[]};
  const game=simulator(snapshot);
  assert.equal(game.script.resume(),true);
  assert.equal(game.sky.date,'夏日 · 有琴亭畔');
  game.advance(options=>options[1]);
  assert.equal(game.save.flags.path,'lamps');
  game.script.pause();
  assert.equal(game.sky,null);
  const restored=simulator(game.save);
  assert.equal(restored.script.goal(),null);
  assert.equal(restored.script.resume(),true);
  assert.equal(restored.script.goal().label,'前往选定的精工湖观景点');
  assert.deepEqual(restored.save.endings,['blank']);
});

test('An overexposed attempt leaves the player at the same choice',()=>{
  const step=DEVELOPING_SCENES.rewrite2.steps.findIndex(item=>item.options?.some(option=>option.retry));
  const game=simulator({scene:'rewrite2',step,route:'rewrite'});
  game.advance(options=>options.find(option=>option.retry));
  assert.equal(game.retries,1);
  assert.equal(game.script.goal().step,DEVELOPING_SCENES.rewrite2.steps[step]);
});

test('The meeting continues at the selected pickup point after the escort',()=>{
  const point=(game)=>{const {x,z}=game.script.goal();return {x,z};};
  const stops=['shore','lamps'].map(path=>{
    const game=simulator({scene:'meeting2',step:2,route:'meeting',flags:{path}});
    const stop=point(game);
    game.advance();
    assert.deepEqual(point(game),stop);
    game.advance(options=>options[0]);
    assert.deepEqual(point(game),stop);
    assert.equal(game.script.completePhoto(game.script.goal().step,'portrait'),true);
    assert.deepEqual(point(game),stop);
    return stop;
  });
  assert.notDeepEqual(stops[0],stops[1]);
});


test('Choosing a route leaves the current chapter in place until the player reaches its destination and starts it',()=>{
  const game=simulator({scene:'opening',step:4,flags:{},sky:{hours:7+10/60,weather:'sunny'}});
  game.advance(options=>options.find(option=>option.route==='archive'));
  const waypoint=game.script.goal();
  assert.equal(game.save.scene,'opening');
  assert.equal(game.save.nextScene,'archive1');
  assert.equal(game.sky,undefined);
  assert.equal(waypoint.name,'图书馆南广场');
  assert.equal(game.script.actionAt({x:7,z:-62}),null);
  assert.equal(game.script.actionAt({...waypoint,flying:true}),null);
  const restored=simulator(game.save);
  restored.script.restore();
  assert.equal(restored.sky.weather,'sunny');
  assert.equal(restored.script.goal().arrival,true);
  restored.script.actionAt(waypoint).run();
  assert.equal(restored.save.scene,'archive1');
  assert.equal(restored.save.nextScene,null);
  assert.equal(restored.sky.weather,'clouds');
});
