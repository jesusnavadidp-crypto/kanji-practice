const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const base = path.join(__dirname, '..');
let checks = 0;
const check = (name, fn) => { fn(); checks++; };
const storage = new Map();
const elements = new Map();
const element = () => ({ innerHTML: '', textContent: '', classList: { toggle() {}, contains() { return false; }, add() {}, remove() {} }, addEventListener() {}, setAttribute() {}, querySelector() { return element(); }, querySelectorAll() { return []; } });
const document = { getElementById(id) { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); }, querySelectorAll() { return []; } };
const ctx = vm.createContext({ window: {}, document, localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k,v) => storage.set(k,v) }, console });
const load = file => vm.runInContext(fs.readFileSync(path.join(base, file), 'utf8'), ctx, { filename: file });
for (const file of ['data/kanji.js', 'data/rtk.js', 'data/jlpt.js', 'data/kanjidic.js', 'data/radicals.js', 'js/srs.js', 'js/state.js', 'js/ui.js', 'js/data.js', 'js/flashcard.js']) load(file);
const W = ctx.window, S = W.State;
const today = W.Srs.today();
check('Daily count includes only first-time kanji, with no toggle inflation', () => {
  S.setStudying('一', true, {isKanji:true}); S.setStudying('一', false); S.setStudying('一', true, {isKanji:true});
  S.setStudying('⺅', true); S.setStudying('丨', true, {isKanji:true});
  assert.equal(S.getDailyCount(), 1);
});
check('Existing v2 progress defaults safely and cannot become new activity', () => {
  S.replaceProgressBundle({version:2, chars:{'二':{studying:true,srs:{meaning:{level:4,due:today},writing:{level:2,due:today}}}}});
  assert.equal(S.getDailyCount(), 0); assert.equal(S.getDailyGoal(), 5); assert.equal(S.getThemePreset(),'single');
  S.setStudying('二', false); S.setStudying('二',true,{isKanji:true}); assert.equal(S.getDailyCount(),0);
  assert.equal(S.getSrs('二').meaning.level,4);
});
check('New settings/activity round trip; old weights are ignored', () => {
  S.setDailyGoal(8); S.setThemePreset('christmas'); S.setStudying('三',true,{isKanji:true});
  const bundle=JSON.parse(JSON.stringify(S.getProgressBundle())); bundle.practiceSettings={weights:{new:100}};
  S.replaceProgressBundle(bundle);
  assert.equal(S.getDailyGoal(),8); assert.equal(S.getDailyCount(),1); assert.equal(S.getThemePreset(),'christmas');
  assert.equal('practiceSettings' in S.getProgressBundle(),false);
  S.setThemeColor('#abcdef'); assert.equal(S.getThemePreset(),'single');
});
check('Local calendar rollover resets the displayed count', () => {
  const bundle=JSON.parse(JSON.stringify(S.getProgressBundle()));
  bundle.dailyActivity={'2000-01-01':['三']}; S.replaceProgressBundle(bundle); assert.equal(S.getDailyCount(),0);
});
check('Legacy conversion remains available internally', () => {
  const result=S.convertLegacyBundle({'一':3}); assert.equal(result.bundle.chars['一'].srs.meaning.level,4);
});
S.replaceProgressBundle({version:2,chars:{}});
const pool = ['一','二','三','四','五','六','七','八','九','十','百','千'];
const longTerm=(chars,meaning=5,writing=0)=>S.replaceProgressBundle({version:2,chars:Object.fromEntries(chars.map(char=>[char,
  {studying:true,srs:{meaning:{level:meaning,nextSrsReviewDate:'2099-01-01'},writing:{level:writing,nextSrsReviewDate:'2099-01-01'}}}]))});
longTerm(pool);
let card;
W.Flashcard.render = (_, opts) => {card=opts;};
load('js/testView.js');
const dataset=W.Data.loadDataset();
W.TestView.renderTestView(dataset,()=>{});
check('Practice covers each eligible kanji once per cycle and separates cycle boundaries', () => {
  let previous;
  for (let round=0;round<20;round++) {
    const dealt=[];
    for(let i=0;i<pool.length;i++) {if(i===0 && previous) assert.notEqual(card.char,previous); dealt.push(card.char);previous=card.char;card.onAnswer(i%2===0);}
    assert.equal(new Set(dealt).size,pool.length);
  }
});
check('Practice answers never alter SRS or persisted progress', () => {
  const before=JSON.stringify(S.getProgressBundle());
  for(let i=0;i<100;i++) card.onAnswer(i%2===0);
  assert.equal(JSON.stringify(S.getProgressBundle()),before);
});
check('Excluding or disabling a current character skips without grading', () => {
  const excluded=card.char; const before=JSON.stringify(S.getSrs(excluded));
  S.setExcludedFromTests(excluded,true); W.TestView.refreshTestIfEmpty(); assert.notEqual(card.char,excluded);
  const disabled=card.char; S.setStudying(disabled,false); W.TestView.refreshTestIfEmpty(); assert.notEqual(card.char,disabled);
  for(let i=0;i<40;i++) {assert.notEqual(card.char,excluded);assert.notEqual(card.char,disabled);card.onAnswer(true);}
  assert.equal(JSON.stringify(S.getSrs(excluded)),before);
});
check('Gesture handler ignores component gestures, multi-touch and cancellation', () => {
  const events={}; let moved=0;
  W.Ui.onHorizontalSwipe({addEventListener:(name,fn)=>events[name]=fn},40,()=>moved++);
  const start=(blocked=false,touches=[{clientX:100,clientY:0}])=>events.touchstart({touches,target:{closest:()=>blocked}});
  const end=()=>events.touchend({touches:[],changedTouches:[{clientX:0,clientY:0}]});
  start(true);end();assert.equal(moved,0);start();end();assert.equal(moved,1);
  start();events.touchcancel();end();assert.equal(moved,1);
  start(false,[{clientX:100,clientY:0},{clientX:120,clientY:0}]);end();assert.equal(moved,1);
});
check('Swipes can start on chip buttons but not on text controls', () => {
  const events={}; let moved=0;
  W.Ui.onHorizontalSwipe({addEventListener:(name,fn)=>events[name]=fn},40,()=>moved++);
  const swipeFrom=tag=>{
    events.touchstart({touches:[{clientX:100,clientY:0}],target:{closest:selector=>selector.split(', ').includes(tag)}});
    events.touchend({touches:[],changedTouches:[{clientX:0,clientY:0}]});
  };
  swipeFrom('button'); assert.equal(moved,1);
  swipeFrom('input'); assert.equal(moved,1);
});
check('Practice keeps its cycle when the pool changes mid-way', () => {
  longTerm(pool);
  W.TestView.refreshTestIfEmpty();
  card.onAnswer(true);
  const dealt=new Set();
  const take=()=>{assert.ok(!dealt.has(card.char),`${card.char} repeated within a cycle`);dealt.add(card.char);card.onAnswer(true);};
  // Finish whatever cycle is under way, then start counting from a fresh one.
  for(let i=0;i<pool.length;i++) card.onAnswer(true);
  W.TestView.renderTestView(dataset,()=>{});
  for(let i=0;i<5;i++) take();
  const unseen=pool.filter(c=>!dealt.has(c)&&c!==card.char);
  S.setExcludedFromTests(unseen[0],true); W.TestView.refreshTestIfEmpty();
  for(let i=0;i<pool.length-6;i++) take();
  assert.equal(dealt.size,pool.length-1);
});
check('A new practice cycle does not open with what just ended the last one', () => {
  longTerm(pool);
  W.TestView.renderTestView(dataset,()=>{});
  const seen=[];
  for(let i=0;i<pool.length*200;i++) {seen.push(card.char);card.onAnswer(true);}
  for(let i=0;i<seen.length;i++) assert.ok(!seen.slice(Math.max(0,i-5),i).includes(seen[i]));
});
check('Practice only deals kanji whose Meaning is on the last two steps', () => {
  const track=level=>({level,nextSrsReviewDate:'2099-01-01'});
  const at=(meaning,writing=0)=>({studying:true,srs:{meaning:track(meaning),writing:track(writing)}});
  S.replaceProgressBundle({version:2,chars:{'一':at(4,6),'二':at(5),'三':at(6),'四':at(0),'五':at(9),'六':{...at(6),studying:false}}});
  W.TestView.renderTestView(dataset,()=>{});
  const dealt=new Set(); for(let i=0;i<30;i++) {dealt.add(card.char);card.onAnswer(true);}
  assert.deepEqual([...dealt].sort(),['二','三','五'].sort());
  // A failed review drops the kanji out of the session.
  const failed=card.char; S.gradeTrack(failed,'meaning',false); W.TestView.refreshTestIfEmpty();
  for(let i=0;i<30;i++) {assert.notEqual(card.char,failed);card.onAnswer(true);}
  S.replaceProgressBundle({version:2,chars:{'一':at(3)}}); W.TestView.renderTestView(dataset,()=>{});
  assert.match(elements.get('test-view').innerHTML,/30 or 60 day/);
  assert.deepEqual([0,1].map(level=>W.Srs.isLongInterval(level,1)),[false,true]);
  assert.deepEqual([0,1,2].map(level=>W.Srs.isLongInterval(level,2)),[false,true,true]);
});
load('js/srsView.js');
check('SRS keeps the two tracks of a kanji apart and sends failures back', () => {
  for(const size of [1,2,3,6,20]) {
    const cards=Array.from({length:size},(_,i)=>[{char:`k${i}`,track:'meaning'},{char:`k${i}`,track:'writing'}]).flat();
    for(let run=0;run<500;run++) {
      const queue=W.SrsView.buildQueue(cards);
      assert.equal(new Set(queue).size,cards.length);
      // Small queues can't reach the full gap; they must still never touch.
      const gap=size>=10?5:size>1?2:1;
      queue.forEach((c,i)=>assert.ok(!queue.slice(Math.max(0,i-gap+1),i).some(p=>p.char===c.char)));
    }
  }
  const [a,b,c,d,a2]=['a','b','c','d','a'].map(char=>({char}));
  assert.deepEqual([...W.SrsView.requeue([b,c,d,a2],a)],[b,c,a2,d,a]);
  assert.deepEqual([...W.SrsView.requeue([b,a2],a)],[b,a2,a]);
});
check('Test direction limits due cards, tile color and the review queue', () => {
  const track=level=>({level,nextSrsReviewDate:today});
  S.replaceProgressBundle({version:2,chars:{'一':{studying:true,srs:{meaning:track(6),writing:track(0)}}}});
  assert.equal(S.getTestDirection(),'both'); assert.equal(S.getDueCards().length,2); assert.equal(S.getChipBand('一'),1);
  W.SrsView.renderSrsView(dataset,()=>{});
  S.setTestDirection('meaning'); W.SrsView.refreshSrsIfEmpty();
  assert.equal(S.getDueCards().map(c=>c.track).join(),'meaning'); assert.equal(card.direction,'meaning'); assert.equal(S.getChipBand('一'),3);
  S.setTestDirection('writing'); W.SrsView.refreshSrsIfEmpty();
  assert.equal(card.direction,'writing'); assert.equal(S.getChipBand('一'),1);
  const bundle=JSON.parse(JSON.stringify(S.getProgressBundle()));
  S.setTestDirection('both'); S.replaceProgressBundle(bundle); assert.equal(S.getTestDirection(),'writing');
  assert.equal(S.getSrs('一').meaning.level,6);
  S.setTestDirection('nonsense'); assert.equal(S.getTestDirection(),'both');
  S.replaceProgressBundle({version:2,chars:{'一':{studying:true,srs:{meaning:track(0),writing:track(6)}}}});
  assert.equal(S.getStatus('一'),1);
  W.TestView.renderTestView(dataset,()=>{}); card=null;
  S.setTestDirection('writing'); W.TestView.refreshTestIfEmpty();
  assert.equal(S.getStatus('一'),3); assert.equal(card?.char,'一');
  S.setTestDirection('both');
});
check('Disabled characters are listed and can be re-enabled', () => {
  S.replaceProgressBundle({version:2,chars:{}});
  S.setExcludedFromTests('二',true); S.setExcludedFromTests('一',true);
  assert.equal([...S.getExcludedChars()].sort().join(),['一','二'].sort().join());
  S.setExcludedFromTests('二',false); assert.equal([...S.getExcludedChars()].join(),'一');
});
check('Progress uses bundled denominators and actual SRS levels for excluded kanji', () => {
  S.replaceProgressBundle({version:2,chars:{'一':{studying:true,excludedFromTests:true,srs:{meaning:{level:0,nextSrsReviewDate:today},writing:{level:0,nextSrsReviewDate:today}}}}});
  load('js/progressChart.js'); load('js/progressView.js'); W.ProgressView.init(dataset);
  const html=elements.get('progress-view').innerHTML;
  assert.match(html,/1 \/ 2200 studying/);assert.match(html,/1 \/ 79 studying/);assert.match(html,/Mature: 0 both tracks/);
});
const plain=value=>JSON.parse(JSON.stringify(value));
check('Status changes are logged per day, survive exports and ignore bad data', () => {
  const track=level=>({level,nextSrsReviewDate:today});
  S.replaceProgressBundle({version:2,chars:{'一':{studying:true,srs:{meaning:track(6),writing:track(2)}}}});
  assert.deepEqual(plain(S.getStatusHistory()),[[today,{'一':2}]]);
  S.setStudying('二',true,{isKanji:true}); S.gradeTrack('一','writing',false); S.setStudying('⺅',true); S.setStudying('丨',true,{isKanji:true});
  assert.deepEqual(plain(S.getStatusHistory()),[[today,{'一':1,'二':1}]]);
  S.setExcludedFromTests('二',true); assert.equal(S.getStatus('二'),1);
  const bundle=plain(S.getProgressBundle()); assert.deepEqual(bundle.statusHistory,{[today]:{1:'一二'}});
  // Earlier days stay as they were; only what differs from them is added today.
  bundle.statusHistory={'2020-01-01':{1:'一',3:'二'},junk:{1:'三'},'2020-01-02':{1:5,7:'四',2:'zz'}};
  S.replaceProgressBundle(bundle);
  assert.deepEqual(plain(S.getStatusHistory()),[['2020-01-01',{'一':1,'二':3}],[today,{'二':1}]]);
  S.setStudying('一',false);
  assert.deepEqual(plain(S.getStatusHistory()).at(-1),[today,{'二':1,'一':0}]);
  // A clock that moved back appends to the newest day instead of rewriting the past.
  S.replaceProgressBundle({version:2,chars:bundle.chars,statusHistory:{'2099-01-01':{1:'一'}}});
  assert.deepEqual(plain(S.getStatusHistory()),[['2099-01-01',{'一':1,'二':1}]]);
});
check('The chart replays the log into daily counts and moves', () => {
  const log=[['2026-01-30',{'一':1,'二':2}],['2026-02-01',{'一':2,'二':0,'三':1}]];
  const days=plain(W.ProgressChart.buildDays(log,'2026-02-02'));
  assert.deepEqual(days.map(d=>d.date),['2026-01-30','2026-01-31','2026-02-01','2026-02-02']);
  assert.deepEqual(days.map(d=>d.counts.slice(1)),[[1,1,0],[1,1,0],[1,1,0],[1,1,0]]);
  assert.deepEqual(days.map(d=>d.moves.length),[0,0,3,0]);
  assert.deepEqual(plain(W.ProgressChart.buildDays(log,'2026-02-02',c=>c==='三')).map(d=>d.counts[1]),[0,0,1,1]);
  assert.equal(W.ProgressChart.buildDays([],today).length,0);
});
check('Progress lists every JLPT kanji with its status in RTK order, but not RTK', () => {
  S.replaceProgressBundle({version:2,chars:{'一':{studying:true,excludedFromTests:true,srs:{meaning:{level:0},writing:{level:0}}}}});
  W.ProgressView.refresh();
  const lists=[...elements.get('progress-view').innerHTML.matchAll(/<details[^]*?<\/details>/g)].map(m=>m[0]);
  assert.equal(lists.length,5);
  const chars=[...lists[0].matchAll(/data-char="(.)"/gu)].map(m=>m[1]);
  assert.equal(chars.length,79); assert.equal(chars[0],'一');
  const numbers=chars.map(c=>dataset.getRtkNumber(c)??Infinity);
  assert.deepEqual(numbers,[...numbers].sort((a,b)=>a-b));
  assert.match(lists[0],/class="chip band-1 excluded"[^>]*data-char="一"/);assert.match(lists[0],/78 not studying/);
});
// Headings sit on the page, unstudied tiles are white, and the title and idle tabs sit on the header.
const assertReadable = (values, label) => {
  for(const [ink,paper] of [['--muted','--bg'],['--muted','--header-bg'],['--muted','#ffffff'],['--accent','--bg'],['--accent','--accent-soft'],['#262433','--header-bg'],
    ...[1,2,3].map(band=>[`--band-${band}-ink`,`--band-${band}-bg`])])
    assert.ok(W.Theme.contrast(values[ink]??ink,values[paper]??paper)>=4.5,`${label}: ${ink} on ${paper}`);
};
check('Theme presets produce readable text and reset to a custom single color', () => {
  const values={}; document.documentElement={dataset:{},style:{values,setProperty:(key,value)=>values[key]=value,removeProperty:key=>delete values[key]}};
  load('js/theme.js');
  assert.deepEqual(Object.keys(W.Theme.PRESETS).sort(),['autumn','christmas','halloween','spring','summer','winter']);
  for(const preset of Object.keys(W.Theme?.PRESETS ?? {})) {
    S.setThemePreset(preset); assert.equal(document.documentElement.dataset.theme,preset);
    assert.equal(S.getThemePreset(),preset);
    for(const band of [1,2,3]) assert.ok(W.Theme.contrast(values[`--band-${band}-ink`],values[`--band-${band}-bg`])>=4.5,`${preset} band ${band}`);
    assertReadable(values,preset);
  }
  S.setThemeColor('#2f78cf'); assert.equal(document.documentElement.dataset.theme,'single');assert.equal(Object.keys(values).length,0);
});
check('Dual color stays readable for any pair and round-trips through exports', () => {
  const extremes=['#000000','#ffffff','#ffff00','#ff0000','#00ff00','#0000ff','#777777'];
  for(const page of extremes) for(const tiles of extremes) assertReadable(W.Theme.duo(page,tiles),`${page} + ${tiles}`);
  S.setDualColor('page','#123456'); S.setDualColor('tiles','#ABCDEF');
  assert.equal(S.getThemePreset(),'dual');
  assert.equal(document.documentElement.style.values['--pastel-blue-line'],'#123456');
  const bundle=JSON.parse(JSON.stringify(S.getProgressBundle()));
  S.setDualColor('page','#000000'); S.replaceProgressBundle(bundle);
  assert.deepEqual({...S.getDualColors()},{page:'#123456',tiles:'#abcdef'});
  S.replaceProgressBundle({version:2,chars:{},uiSettings:{dualColors:{page:'red'}}});
  assert.deepEqual({...S.getDualColors()},{page:'#bd5560',tiles:'#2f78cf'});
});
check('Configurations renders the new controls and omits obsolete options', () => {
  load('js/configView.js'); W.ConfigView.renderConfigView(dataset);
  const html=elements.get('config-view').innerHTML;
  assert.match(html,/daily-goal/);assert.match(html,/dual-page/);assert.match(html,/dual-tiles/);assert.match(html,/theme-preset/);
  assert.doesNotMatch(html,/weight-input|convert-input|Convert old progress/);
});
check('Full script-order startup, Progress navigation and goal completion work together', () => {
  const nodes=new Map();
  const node=(id='')=> {
    const classes=new Set(id==='detail-overlay' || (id.endsWith('-view') && id!=='radicals-view') ? ['hidden']:[]);
    const listeners={};
    return {innerHTML:'',value:'',textContent:'',dataset:{},listeners,
      classList:{contains:name=>classes.has(name),add:name=>classes.add(name),remove:name=>classes.delete(name),toggle(name,on){const next=on===undefined?!classes.has(name):on;if(next)classes.add(name);else classes.delete(name);}},
      addEventListener:(event,fn)=>listeners[event]=fn,remove(){},setAttribute(){},getAttribute(){return 'false';},
      querySelector(selector){return get(`${id}:${selector}`);},querySelectorAll(){return [];}};
  };
  const get=id=>{if(!nodes.has(id))nodes.set(id,node(id));return nodes.get(id);};
  const local=new Map();
  const doc={getElementById:get,querySelector:selector=>get(selector),querySelectorAll:()=>[],addEventListener(){},documentElement:{dataset:{},style:{setProperty(){},removeProperty(){}}}};
  const full=vm.createContext({window:{addEventListener(){}},document:doc,localStorage:{getItem:key=>local.get(key)??null,setItem:(key,value)=>local.set(key,value)},setInterval(){},setTimeout(){},clearTimeout(){},console});
  const scripts=[...fs.readFileSync(path.join(base,'index.html'),'utf8').matchAll(/<script src="([^"]+)"/g)].map(m=>m[1]);
  for(const file of scripts) vm.runInContext(fs.readFileSync(path.join(base,file),'utf8'),full,{filename:file});
  get('progress-menu-btn').listeners.click();
  assert.equal(get('progress-view').classList.contains('hidden'),false);
  assert.equal(get('kanji-view').classList.contains('hidden'),true);
  assert.match(get('progress-view').innerHTML,/2200/);
  full.window.State.setDailyGoal(1);
  full.window.State.setStudying('一',true,{isKanji:true});
  assert.match(get('activated-badge').innerHTML,/1\/1/);
  assert.match(get('goal-celebration').textContent,/Daily goal complete/);
});

module.exports={checks};
if(require.main===module) console.log(`${checks} regression checks passed.`);
