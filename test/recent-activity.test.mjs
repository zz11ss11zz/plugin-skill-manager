import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {activityIcon,safeActivityIcon} from '../src/frontend/assets/activity-icons.mjs';
import {translator} from '../src/frontend/i18n/i18n.mjs';
import {calendarDays} from '../src/frontend/format/calendar.mjs';
import {createActivityViewModel} from '../src/frontend/viewmodels/activity.vm.mjs';
import {activityViews} from '../src/backend/domain/activity/views.mjs';
import {recentActivity,activityToday} from '../src/backend/domain/activity/activity.mjs';

test('recent activity uses ledger timezone, inclusive 30 days and separates adoption totals',()=>{
  const now=Date.parse('2026-10-27T17:00:00Z');
  const usage={catalog:[{id:'github',name:'github'}],coverage:{from:'2026-01-01T00:00:00Z',to:new Date(now).toISOString()},activity:{timeZone:'Asia/Shanghai',days:[
    {date:'2026-09-28',entries:[{id:'github',calls:99}]},
    {date:'2026-09-29',entries:[{id:'github',calls:2}]},
    {date:'2026-10-28',entries:[{id:'github',calls:3}]},
    {date:'2026-10-29',entries:[{id:'github',calls:88}]}
  ]}};
  assert.equal(activityToday(usage,now),'2026-10-28');
  let recent=recentActivity({skills:[],usage},'plugins',2026,'calls',now);
  assert.equal(recent.from,'2026-09-29');assert.equal(recent.to,'2026-10-28');assert.equal(recent.dates.length,30);
  assert.equal(recent.total,5);assert.equal(recent.activeDays,2);assert.equal(recent.usedItems,1);
  const adopted={...usage,catalog:[],activity:{...usage.activity,days:[{date:'2026-10-28',entries:[{id:'s',adoptions:7,calls:900}]}]}};
  recent=recentActivity({skills:[{id:'s',name:'Example',source:'user'}],usage:adopted},'skills',2026,'adoptions',now);
  assert.equal(recent.total,7);
  const yearEnd=recentActivity({skills:[],usage},'plugins',2025,'calls',now);
  assert.equal(yearEnd.to,'2025-12-31');assert.equal(yearEnd.from,'2025-12-02');
  const january=recentActivity({skills:[],usage},'plugins',2026,'calls',Date.parse('2026-01-02T00:00:00Z'));
  assert.equal(january.from,'2026-01-01');assert.equal(january.dates.length,2);
});

test('bars and calendar share pinned dates, hover stays informational and back restores the period',async()=>{
  const elements=[];
  class Element {
    constructor(tag){this.tag=tag;this.children=[];this.listeners={};this.style={setProperty(){}};elements.push(this);}
    append(...items){for(const item of items)item.parentNode=this;this.children.push(...items);}
    get firstChild(){return this;}
    replaceChildren(...items){this.children=items;}
    setAttribute(name,value){(this.attributes ||= {})[name]=value;}
    addEventListener(event,fn){this.listeners[event]=fn;}
    checkValidity(){return true;}
    dispatchEvent(event){this.listeners[event.type]?.(event);}
    focus(){this.listeners.focus?.();}
  }
  const source=(await readFile(new URL('../src/frontend/views/activity.view.mjs',import.meta.url),'utf8')).replace(/^import .*;\r?\n/gm,'').replace('export function','function');
  const context=vm.createContext({document:{createElement:tag=>new Element(tag)},calendarDays,translator,Event,activityIcon,safeActivityIcon});
  vm.runInContext(source+'\nglobalThis.createPanel=createActivityPanel;',context);
  let serverInventory;
  const model=createActivityViewModel({loadViews:async requests=>activityViews(serverInventory,requests)});
  const root=new Element('root'),panel=context.createPanel(root,'zh',undefined,model);
  const render=async inventory=>{serverInventory=inventory;await panel(inventory);};
  render.setLocale=panel.setLocale;
  const today=new Date().toISOString().slice(0,10),prior=new Date(Date.parse(today)-86400000).toISOString().slice(0,10);
  const usage={catalog:[{id:'github',name:'GitHub',detail:'fixture'},{id:'notes',name:'Notes',detail:'fixture'}],coverage:{from:prior+'T00:00:00Z',to:new Date().toISOString()},activity:{timeZone:'UTC',days:[
    {date:prior,entries:[{id:'github',calls:2}]},
    {date:today,entries:[{id:'notes',calls:3},{id:'github',calls:1}]}
  ]}};
  await render({skills:[],pluginCalls:usage});
  const all=e=>[e,...e.children.flatMap(all)];
  const find=c=>all(root).find(e=>e.className===c);
  const bar=date=>find('recent-plot').children.find(e=>e.title.startsWith(date));
  const cell=date=>find('calendar-cells').children.find(e=>e.title?.startsWith(date));
  const text=e=>[e.textContent||'',...e.children.map(text)].join(' ');
  assert.equal(find('activity-metrics').children[0].children[1].textContent,'6');
  assert.equal(bar(today).title,cell(today).title);
  await bar(today).listeners.mouseenter();
  assert.match(find('activity-tooltip').textContent,/4 次工具调用尝试/);
  assert.equal(find('entity-panel').hidden,false);
  await bar(today).listeners.click();
  assert.equal(bar(today).attributes['aria-pressed'],'true');assert.equal(cell(today).attributes['aria-pressed'],'true');
  assert.equal(find('entity-panel').hidden,true);assert.equal(find('activity-rankings').hidden,true);
  assert.match(text(find('daily-heading')),new RegExp(today));
  const list=find('activity-ranking daily-list');
  assert.match(text(list.children[0]),/Notes.*3 次/);assert.match(text(list.children[1]),/GitHub.*1 次/);
  if(prior.startsWith(today.slice(0,4))){
    await bar(prior).listeners.mouseenter();
    assert.match(find('activity-tooltip').textContent,/2 次工具调用尝试/);
    assert.match(text(find('daily-heading')),new RegExp(today),'hover cannot replace a pinned daily ranking');
    await cell(prior).listeners.click();
    assert.equal(bar(prior).attributes['aria-pressed'],'true');assert.equal(bar(today).attributes['aria-pressed'],'false');
  }
  render.setLocale('en');
  assert.equal(find('clear-day').textContent,'Back to all');
  await find('clear-day').listeners.click();
  assert.equal(find('daily-ranking').hidden,true);assert.equal(find('entity-panel').hidden,false);
  assert.ok(find('recent-plot').children.every(e=>e.attributes['aria-pressed']==='false'));
  const unknown=find('recent-plot').children.find(e=>e.className.includes('bar-unknown'));
  if(unknown){assert.match(unknown.title,/activity is unknown/);assert.doesNotMatch(unknown.title,/: 0/);}
  const future=new Date(Date.parse(today)+86400000).toISOString().slice(0,10);
  if(future.startsWith(today.slice(0,4))){assert.match(cell(future).className,/heat-future/);assert.match(cell(future).title,/Future date/);}
  await render({skills:[],pluginCalls:null});
  assert.equal(find('activity-metrics').children[0].children[1].textContent,'—','unreadable data is never rendered as zero');
  assert.ok(find('activity-metrics').children[0].children[1].title,'an unknown metric explains itself');
});

test('loading and failed panels are stated, and keyboard entry starts at today',async()=>{
  class Element {
    constructor(tag){this.tag=tag;this.children=[];this.listeners={};this.style={setProperty(){}};this.attributes={};}
    append(...items){for(const item of items)item.parentNode=this;this.children.push(...items);}
    get firstChild(){return this;}
    replaceChildren(...items){this.children=items;}
    setAttribute(name,value){this.attributes[name]=value;}
    addEventListener(event,fn){this.listeners[event]=fn;}
    checkValidity(){return true;}
    focus(){this.focused=true;this.listeners.focus?.();}
  }
  const source=(await readFile(new URL('../src/frontend/views/activity.view.mjs',import.meta.url),'utf8')).replace(/^import .*;\r?\n/gm,'').replace('export function','function');
  const context=vm.createContext({document:{createElement:tag=>new Element(tag)},calendarDays,translator,activityIcon,safeActivityIcon});
  vm.runInContext(source+'\nglobalThis.createPanel=createActivityPanel;',context);
  let fail=true,serverInventory;
  const model=createActivityViewModel({loadViews:async requests=>{if(fail)throw new Error('offline');return activityViews(serverInventory,requests);}});
  const root=new Element('root'),panel=context.createPanel(root,'zh',undefined,model);
  const all=e=>[e,...e.children.flatMap(all)];
  const find=c=>all(root).find(e=>e.className===c);
  serverInventory={skills:[]};
  await panel(serverInventory);
  assert.equal(find('activity-caption').hidden,false);
  assert.equal(find('activity-caption').textContent,'统计暂不可读取，不将失败当作零。','a failed load is reported, not left blank');
  for(const c of ['activity-metrics','recent-activity','calendar-scroll','entity-panel','activity-rankings']) assert.equal(find(c).hidden,true,c);
  assert.equal(root.attributes['aria-busy'],'false');
  assert.equal(find('activity-tabs').attributes.role,'group');

  fail=false;
  const today=new Date().toISOString().slice(0,10),year=today.slice(0,4);
  serverInventory={skills:[],pluginCalls:{catalog:[{id:'github',name:'GitHub',detail:'fixture'}],coverage:{from:`${year}-01-01T00:00:00Z`,to:new Date().toISOString()},activity:{timeZone:'UTC',days:[{date:today,entries:[{id:'github',calls:1}]}]},period:{}}};
  await panel(serverInventory);
  assert.equal(find('activity-caption').hidden,true);
  assert.equal(find('activity-metrics').hidden,false);
  const cells=find('calendar-cells').children.filter(e=>e.tag==='button');
  const cell=date=>cells.find(e=>e.title.startsWith(date));
  assert.equal(cells.filter(e=>e.tabIndex===0).length,1,'one roving tab stop');
  assert.equal(cell(today).tabIndex,0,'keyboard entry starts at today, not January 1');
  assert.equal(cell(today).attributes['aria-current'],'date');
  assert.match(cell(today).className,/heat-today/);
  const bars=find('recent-plot').children;
  assert.equal(bars.filter(e=>e.tabIndex===0).length,1);
  assert.equal(bars.at(-1).tabIndex,0,'bar chart entry is the latest day');
  const key=(button,name)=>button.listeners.keydown({key:name,preventDefault(){}});
  key(cell(today),'Home');
  assert.equal(cells[0].tabIndex,0);assert.ok(cells[0].focused);
  key(cells[0],'End');
  assert.equal(cell(today).tabIndex,0,'End returns to the latest date with data');
  key(bars.at(-1),'Home');
  assert.equal(bars[0].tabIndex,0);
});
