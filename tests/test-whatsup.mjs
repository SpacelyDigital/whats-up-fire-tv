// node --test tests/  — What's Up: place labels, cargo brands, map building from a real tile.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync as __rd} from 'node:fs';
globalThis.__fs={readdirSync:__rd};
import {placeLabel} from '../web/place.mjs';
import {cargoBrand,cargoCounts} from '../web/model.mjs';

test('place labels read like "City, ST" in the US and Canada, else the country',()=>{
  assert.equal(placeLabel({name:'Cincinnati',admin:'Ohio',countryCode:'US',country:'United States'}),'Cincinnati, OH');
  assert.equal(placeLabel({name:'Toronto',admin:'Ontario',countryCode:'CA',country:'Canada'}),'Toronto, ON');
  assert.equal(placeLabel({name:'London',admin:'England',countryCode:'GB',country:'United Kingdom'}),'London, UK');
  assert.equal(placeLabel({name:'Lyon',admin:'Auvergne-Rhône-Alpes',countryCode:'FR',country:'France'}),'Lyon, France');
  assert.equal(placeLabel({name:'Kuala Lumpur',countryCode:'MY',country:'Malaysia'}),'Kuala Lumpur, Malaysia');
});

test('cargo brands come from callsign prefixes worldwide, Amazon from the owner',()=>{
  assert.equal(cargoBrand('FDX1234',''),'FedEx');
  assert.equal(cargoBrand('UPS2925',''),'UPS');
  assert.equal(cargoBrand('BCS714',''),'DHL');
  assert.equal(cargoBrand('DHK283',''),'DHL');
  assert.equal(cargoBrand('CLX795',''),'Cargolux');
  assert.equal(cargoBrand('CJT487',''),'Cargojet');
  assert.equal(cargoBrand('ATN3417','AMAZON.COM SERVICES LLC'),'Amazon');
  assert.equal(cargoBrand('ATN3417',''),'ATI');
  assert.equal(cargoBrand('UAL2631','UNITED AIRLINES INC'),'');
  assert.deepEqual(cargoCounts({a:'UPS',b:'FedEx',c:'UPS'}),[['UPS',2],['FedEx',1]]);
});

test('map: rings survive simplification and the layers we draw are kept',async()=>{
  // A real OpenFreeMap z10 tile (Cincinnati, CVG) saved as a fixture, served to buildMap.
  const tile=readFileSync(new URL('./fixtures/cincinnati-10-271-391.pbf',import.meta.url));
  const {VectorTile}=await import('../vendor/node_modules/@mapbox/vector-tile/index.js');
  const {default:Pbf}=await import('../vendor/node_modules/pbf/index.js');
  const {buildMap}=await import('../web/mapgen.mjs');
  const net={getJson:async()=>({status:200,payload:{tiles:['https://tiles.openfreemap.org/planet/test/{z}/{x}/{y}.pbf']}}),
    getBytes:async url=>url.endsWith('/10/271/391.pbf')?new Uint8Array(tile):new Uint8Array(0)}; // other tiles: empty
  const m=await buildMap({latitude:39.10,longitude:-84.41},10,{net,MVT:{VectorTile,Pbf}});
  assert.ok(m.water.length>0&&m.water.every(r=>r.length>=4),'water rings');
  assert.ok(m.runways.length>0,'runways');
  assert.ok(m.roads.some(r=>r.major),'motorways');
  assert.ok(m.airports.some(a=>a.iata==='CVG')&&m.airports.some(a=>a.iata==='LUK'),'airports from the tile');
  assert.equal(m.airports[0].iata,'CVG');
  // Shorelines: the tile's own edges are not drawn as shore (they made a grid over lakes).
  const cos=Math.cos(39.10*Math.PI/180),lon=x=>x/1024*360-180,lat=y=>Math.atan(Math.sinh(Math.PI-2*Math.PI*y/1024))*180/Math.PI;
  const xs=[271,272].map(t=>(lon(t)+84.41)*69.172*cos),ys=[391,392].map(t=>(lat(t)-39.10)*69.0);
  // a segment on or past one tile edge (the clip strip the tile carries beyond its border)
  const onEdge=([ax,ay],[bx,by])=>ax<=xs[0]+.01&&bx<=xs[0]+.01||ax>=xs[1]-.01&&bx>=xs[1]-.01||ay>=ys[0]-.01&&by>=ys[0]-.01||ay<=ys[1]+.01&&by<=ys[1]+.01;
  assert.ok(m.shore.length>0,'shore lines');
  assert.ok(m.shore.every(l=>l.every((p,i)=>!i||!onEdge(l[i-1],p))),'no shore segment along a tile edge');
  assert.ok(m.water.some(r=>r.some((p,i)=>i&&onEdge(r[i-1],p))),'(the water rings themselves do)');
});

test('map: a tile that fails twice fails the build (no map with a hole); a stale build stops',async()=>{
  const tile=readFileSync(new URL('./fixtures/cincinnati-10-271-391.pbf',import.meta.url));
  const {VectorTile}=await import('../vendor/node_modules/@mapbox/vector-tile/index.js');
  const {default:Pbf}=await import('../vendor/node_modules/pbf/index.js');
  const {buildMap,STALE}=await import('../web/mapgen.mjs');
  let asked=0;
  const net={getJson:async()=>({status:200,payload:{tiles:['https://tiles.openfreemap.org/planet/test/{z}/{x}/{y}.pbf']}}),
    getBytes:async url=>{asked++;return url.endsWith('/10/271/391.pbf')?null:new Uint8Array(tile);}};
  await assert.rejects(buildMap({latitude:39.10,longitude:-84.41},10,{net,MVT:{VectorTile,Pbf}}),/unavailable/);
  let n=0;
  await assert.rejects(buildMap({latitude:39.10,longitude:-84.41},10,{net:{...net,getBytes:async()=>new Uint8Array(tile)},MVT:{VectorTile,Pbf},alive:()=>++n<3}),new RegExp(STALE));
});
test('map: place names, and the detail map round-trips through its saved form',async()=>{
  const tile=readFileSync(new URL('./fixtures/cincinnati-10-271-391.pbf',import.meta.url));
  const {VectorTile}=await import('../vendor/node_modules/@mapbox/vector-tile/index.js');
  const {default:Pbf}=await import('../vendor/node_modules/pbf/index.js');
  const {buildMap,buildDetail,decodeDetail}=await import('../web/mapgen.mjs');
  const net={getJson:async()=>({status:200,payload:{tiles:['https://tiles.openfreemap.org/planet/test/{z}/{x}/{y}.pbf']}}),
    getBytes:async url=>url.endsWith('/10/271/391.pbf')?new Uint8Array(tile):new Uint8Array(0)}; // other tiles: empty
  const home={latitude:39.10,longitude:-84.41};
  const m=await buildMap(home,10,{net,MVT:{VectorTile,Pbf}});
  assert.ok(m.places.some(p=>p.name==='Cincinnati'),'town names');
  assert.ok(m.roads.every(r=>r.c),'road classes');
  // Serve the same tile for every detail request: enough to exercise decoding and the encoding.
  const any={...net,getBytes:async()=>new Uint8Array(tile)};
  const saved=await buildDetail(home,{net:any,MVT:{VectorTile,Pbf},range:3,buildings:0});
  assert.equal(typeof saved.roads[0].p,'string');
  const d=decodeDetail(JSON.parse(JSON.stringify(saved)));
  assert.ok(d.roads.length&&d.roads.every(r=>r.p instanceof Int16Array&&r.p.length>=4),'roads decode');
  assert.ok(d.water.every(w=>w.r instanceof Int16Array&&w.r.length>=8),'water rings decode');
  assert.ok(d.roads.every(r=>r.p.every(v=>Math.abs(v)<=32000)),'coordinates (1/1000 mi) fit Int16');
});
test('aircraft silhouettes: family from the type designator, else the category',async()=>{
  const {silhouetteFamily:f,SILHOUETTES}=await import('../web/silhouettes.mjs');
  const want={A320:'narrow',B38M:'narrow',B789:'wide',A359:'wide',B744:'quad',A124:'quad',CRJ9:'regional',E75L:'regional',
    AT76:'turboprop',DH8D:'turboprop',C56X:'bizjet',C172:'single',PA28:'single',EC45:'heli',C130:'military',C17:'military'};
  for(const [t,fam] of Object.entries(want))assert.equal(f({aircraft_type:t}),fam,t);
  assert.equal(f({category:'A7'}),'heli');assert.equal(f({}),'narrow');
  for(const fam of new Set(Object.values(want)))assert.ok(SILHOUETTES[fam]);
});
test('photos: Planespotters reply parsed, URLs kept unchanged, anything off-host rejected',async()=>{
  const {parsePhoto,PHOTO_URL}=await import('../web/photos.mjs');
  const ok={photos:[{thumbnail:{src:'https://t.plnspttrs.net/06912/1987982_fe0fcc4132_t.jpg',size:{width:200,height:133}},
    thumbnail_large:{src:'https://t.plnspttrs.net/06912/1987982_fe0fcc4132_280.jpg',size:{width:420,height:280}},
    link:'https://www.planespotters.net/photo/1987982/n27270?utm_source=api',photographer:'John Robert Murdoch'}]};
  const p=parsePhoto(ok);
  assert.equal(p.src,'https://t.plnspttrs.net/06912/1987982_fe0fcc4132_280.jpg');
  assert.equal(p.link,'https://www.planespotters.net/photo/1987982/n27270?utm_source=api');
  assert.equal(p.photographer,'John Robert Murdoch');
  assert.equal(parsePhoto({photos:[]}),null);
  assert.equal(parsePhoto({photos:[{...ok.photos[0],thumbnail_large:{src:'https://evil.example/x.jpg'},thumbnail:{src:'https://evil.example/y.jpg'}}]}),null);
  assert.equal(parsePhoto({photos:[{...ok.photos[0],link:'javascript:alert(1)'}]}),null);
  assert.equal(PHOTO_URL('hex','a2b150'),'https://api.planespotters.net/pub/photos/hex/a2b150');
});
test('photos: a photo link that isn\'t printable ASCII is refused (the QR code carries one byte a character: it would open another page)',async()=>{
  const {parsePhoto}=await import('../web/photos.mjs');
  const photo=link=>parsePhoto({photos:[{thumbnail:{src:'https://t.plnspttrs.net/06912/1987982_fe0fcc4132_t.jpg'},link,photographer:'A B'}]});
  assert.ok(photo('https://www.planespotters.net/photo/1234567/n123ab-delta-air-lines?utm_source=api'));
  assert.ok(photo('https://www.planespotters.net/photo/1234567/%E6%9D%B1'),'percent-encoded is fine');
  for(const link of ['https://www.planespotters.net/photo/1234567/\u6771\u4eac','https://www.planespotters.net/photo/1234567/caf\u00e9','https://www.planespotters.net/photo/1 2'])
    assert.equal(photo(link),null,link);
});
test('Departures: a flap per character as read, never half an emoji or a mark on its own; a city in another script gives its airport code',async()=>{
  const {glyphs,boardCity}=await import('../web/kit.mjs');
  const delhi=glyphs('\u0926\u093f\u0932\u094d\u0932\u0940'); // Delhi in Devanagari
  assert.equal(delhi.join(''),'\u0926\u093f\u0932\u094d\u0932\u0940');
  assert.ok(delhi.length<=3&&delhi.every(g=>!/^[\u093e-\u094d]/.test(g)),`no vowel sign or virama on a flap of its own: ${delhi.join('|')}`);
  assert.deepEqual(glyphs('AB\u{1F600}CD'),['A','B','\u{1F600}','C','D']);
  assert.deepEqual(glyphs('\u{1F468}\u200D\u{1F469}\u200D\u{1F467}!'),['\u{1F468}\u200D\u{1F469}\u200D\u{1F467}','!']);
  const dep=readFileSync(new URL('../web/layouts/departures.mjs',import.meta.url),'utf8');
  assert.match(dep,/chars=glyphs\(String\(text\)\.toUpperCase\(\)\)/,'setFlaps splits with glyphs');
  assert.equal(boardCity('Z\u00fcrich','ZRH',11),'Z\u00dcRICH');assert.equal(boardCity('S\u00e3o Paulo','GRU',11),'S\u00c3O PAULO');
  assert.equal(boardCity('\u0627\u0644\u0642\u0627\u0647\u0631\u0629','CAI',11),'CAI');assert.equal(boardCity('\u05ea\u05dc \u05d0\u05d1\u05d9\u05d1','TLV',11),'TLV');
  assert.equal(boardCity('\u6771\u4eac','HND',11),'HND');assert.equal(boardCity('Indianapolis','IND',11),'IND');
});
test('Atlas photo: the picture block, its credit and QR stay invisible until the picture has loaded (a picture that never comes leaves no credit beside an empty frame)',()=>{
  const src=readFileSync(new URL('../web/layouts/atlas.mjs',import.meta.url),'utf8'),css=readFileSync(new URL('../web/layouts/atlas.css',import.meta.url),'utf8');
  assert.match(src,/\$\.pic\.classList\.add\('loading'\)/,'a new hero\'s block starts invisible');
  assert.match(src,/\$\.img\.onload=\(\)=>\{if\(picHex===hex\)\$\.pic\.classList\.remove\('loading'\);\};/,'and shows once its picture loads');
  assert.ok(src.indexOf("$.img.onload=")<src.indexOf("photo=p;$.img.src=p.src"),'the handler is set before the picture is asked for');
  assert.match(css,/\.L-atlas \.at-pic\.loading,\.L-atlas \.at-pic\.loading~\.at-credit\{visibility:hidden\}/);
});
test('Atlas Farthest: the route\'s place name is bidi-isolated, so a right-to-left name can\'t pull the distance into its run',()=>{
  const src=readFileSync(new URL('../web/layouts/atlas.mjs',import.meta.url),'utf8');
  const line=src.split('\n').find(l=>l.includes("cell('Farthest'"));
  assert.ok(line&&!line.includes('${far.from}')&&!line.includes('${far.code||far.from}'),'no bare route name in the Farthest line');
  assert.ok(src.includes('iso=t=>`\\u2068${t}\\u2069`'),'isolated with FSI...PDI');
});
test('photos: every lookup passes the app bridge\'s allow-list; a registration it refuses (over 10 characters) is not asked for',async()=>{
  const {photoFor,setPhotoGate}=await import('../web/photos.mjs');
  const rule=readFileSync(new URL('../src/App.tsx',import.meta.url),'utf8').split('\n').find(l=>l.includes('api\\.planespotters')).trim().replace(/,$/,'');
  const allowed=new RegExp(rule.slice(1,-1));
  const real={fetch:globalThis.fetch,now:performance.now};let t=1e9;
  performance.now=()=>(t+=2000); // no 1.5 s gap between lookups in the test
  setPhotoGate(()=>Promise.resolve(true));
  try{
    for(let n=2;n<=12;n++){
      const asked=[];
      globalThis.fetch=async url=>{asked.push(String(url));return /\/hex\//.test(url)?new Response('{"photos":[]}',{status:200}):new Response('',{status:404});};
      const reg='N'+'1234567890A'.slice(0,n-1),hex=(0xa10000+n).toString(16);
      await photoFor({hex,registration:reg});
      assert.ok(asked.every(u=>allowed.test(u)),`${n} characters: ${asked}`);
      assert.equal(asked.length,n<=10?2:1,`${n} characters: ${asked}`);
    }
  }finally{globalThis.fetch=real.fetch;performance.now=real.now;}
});
test('model photos: bundled per ICAO type with author and license, files present',async()=>{
  const {MODELS,modelPhoto}=await import('../web/models.mjs');
  const {existsSync}=await import('node:fs');
  assert.ok(Object.keys(MODELS).length>=90);
  for(const [t,m] of Object.entries(MODELS)){
    assert.ok(m.author&&m.license&&!/SA/i.test(m.license),t);
    assert.ok(existsSync(new URL(`../web/models/${t}.jpg`,import.meta.url)),t);
  }
  assert.equal(modelPhoto({aircraft_type:'b763'}).src,'models/B763.jpg');
  assert.equal(modelPhoto({aircraft_type:'ZZZZ'}),null);
});
test('model photos: every key is a type code the feed sends; KC-46 only for military B762s',async()=>{
  const {MODELS,MILITARY_MODELS,modelPhoto}=await import('../web/models.mjs');
  const {AIRCRAFT_TYPES}=await import('../web/aircraft-types.mjs');
  const {existsSync}=await import('node:fs');
  for(const t of [...Object.keys(MODELS),...Object.keys(MILITARY_MODELS)])assert.ok(t in AIRCRAFT_TYPES,`${t} is not a type code`);
  for(const [t,m] of Object.entries(MILITARY_MODELS)){
    assert.ok(m.author&&m.license&&!/SA/i.test(m.license),t);
    assert.ok(existsSync(new URL(`../web/models/${m.file}.jpg`,import.meta.url)),t);
  }
  assert.equal(modelPhoto({aircraft_type:'P28A'}).src,'models/P28A.jpg');
  assert.equal(modelPhoto({aircraft_type:'H60'}).src,'models/H60.jpg');
  assert.equal(modelPhoto({aircraft_type:'B762',military:true}).src,'models/KC46.jpg');
  assert.equal(modelPhoto({aircraft_type:'B762',military:true}).model,'Boeing KC-46 Pegasus');
  assert.equal(modelPhoto({aircraft_type:'B762'}),null);
});
test('logbook: Rarest and Farthest follow the map radius; Seen stays local',async()=>{
  const {updateLog,logSummary,setLogRadius,pickRarest,pickFarthest}=await import('../web/model.mjs');
  const p=(hex,type,mi,from)=>({hex,aircraft_type:type,distance_mi:mi,flight:hex.toUpperCase(),altitude_ft:30000,speed_kt:400,
    route:from?{origin:from.code,from:{city:from.city,lat:from.lat,lon:from.lon}}:null});
  const now=Date.UTC(2026,9,28,12),day=new Date(now).toLocaleDateString('en-CA',{timeZone:'UTC'});
  let log=updateLog({day,seen:[],highest:null,fastest:null,typesToday:[],typesAll:{A124:5,C172:9,B77W:0},cargo:{night:null,seen:{}}},
    [p('aaa001','C172',5,{code:'LUK',city:'Near',lat:.1,lon:.1}),p('aaa002','B77W',40,{code:'NGO',city:'Tokoname',lat:34.86,lon:136.8})],now);
  log=updateLog(log,[p('aaa002','B77W',30)],now); // closer later: closest approach kept, origin kept
  assert.equal(log.planes.xaaa002.d,30);assert.equal(log.planes.xaaa002.o.code,'NGO');
  assert.equal(pickRarest(log,15).code,'C172');assert.equal(pickRarest(log,50).code,'B77W');
  assert.equal(pickFarthest(log,15).name,'AAA001');assert.equal(pickFarthest(log,30).from,'Tokoname');
  let r=15;setLogRadius(()=>r);const s=logSummary(log);
  assert.equal(s.today,1,'Seen: only the local plane');
  assert.equal(s.rarest.code,'C172');r=50;assert.equal(s.rarest.code,'B77W','the summary follows a zoom at once');
  assert.equal(updateLog({day,seen:[],typesToday:['A388'],typesAll:{A388:1},cargo:{night:null,seen:{}}},[],now).planes['old-A388'].t,'A388','old logs keep today\'s types');
});
test('alert chime: first entry after a quiet minute only; no ring at launch, while occupied, on flicker or stale data',async()=>{
  const {chimeGate}=await import('../web/core.mjs');
  let s=null,r;const step=(n,t,fresh=true)=>{({state:s,ring:r}=chimeGate(s,n,t,fresh));return r;};
  assert.equal(step(1,0),false,'already occupied at launch');
  assert.equal(step(2,5000),false,'still occupied');
  assert.equal(step(0,10000),false);
  assert.equal(step(1,30000),false,'back after 20 s: flicker, no ring');
  assert.equal(step(0,40000),false);
  assert.equal(step(0,90000,false),false,'stale data changes nothing');
  assert.equal(step(1,101000),true,'first plane after 61 s empty');
  assert.equal(step(2,106000),false,'a second plane while one is inside');
  s=null;assert.equal(step(0,0),false);assert.equal(step(1,61000),true,'empty at launch, then a plane a minute later');
});
test('every built layout script and module parses (a syntax error silently keeps the old layout)',async()=>{
  const {execFileSync}=await import('node:child_process');
  const {readdirSync,readFileSync}=await import('node:fs');
  const vm=await import('node:vm');
  execFileSync(process.execPath,[new URL('../scripts/build-web.mjs',import.meta.url).pathname],{env:{...process.env,WHATSUP_OUT:'/tmp/whatsup-check'}});
  for(const f of readdirSync('/tmp/whatsup-check/layouts').filter(f=>f.endsWith('.js')))
    assert.doesNotThrow(()=>new vm.Script(readFileSync(`/tmp/whatsup-check/layouts/${f}`,'utf8'),{filename:f}),f);
  assert.doesNotThrow(()=>new vm.Script(readFileSync('/tmp/whatsup-check/whatsup.js','utf8')));
});
test('the page names an empty icon, so no web view asks for /favicon.ico (a 404 in the TV\'s log at every launch)',()=>{
  const s=readFileSync(new URL('../web/index.html',import.meta.url),'utf8');
  const head=s.slice(0,s.indexOf('</head>'));
  assert.match(head,/<link rel="icon" href="data:,">/);
  // The policy has to let it load: an icon is an image.
  assert.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(head)[1],/img-src [^;]*\bdata:/);
});
test('every screen sits inside the themed stage (so layouts can style it)',()=>{
  const s=readFileSync(new URL('../web/index.html',import.meta.url),'utf8');
  const i=s.indexOf('<div class="stage" id="stage">');let depth=0,end=-1;
  for(const m of s.slice(i).matchAll(/<div\b|<\/div>/g)){depth+=m[0]==='<div'?1:-1;if(!depth){end=i+m.index+m[0].length;break;}}
  const outside=s.slice(end);
  for(const id of ['settings','about','locate','confirm','picker','welcome','adjust-panel','toast','credit-flash'])
    assert.ok(!outside.includes(`id="${id}"`),`#${id} is outside the stage`);
});
test('layout stylesheets never style the shared screens by accident (generic class names scoped to .layout)',()=>{
  const dir=new URL('../web/layouts/',import.meta.url),{readdirSync}=require_fs();
  const shared=['keys','title','row','card','results','entry','note','label','buttons','btn','cols','col','msg','caret'];
  for(const f of readdirSync(dir).filter(f=>f.endsWith('.css'))){
    const css=readFileSync(new URL(f,dir),'utf8');
    for(const c of shared){
      const bad=new RegExp(`\\.L-[a-z-]+ \\.${c}(?![\\w-])`).exec(css.replace(/\\.L-[a-z-]+ \\.layout [^,{]*/g,''));
      assert.ok(!bad,`${f}: ".${c}" must be scoped as .L-x .layout .${c}`);
    }
  }
});
function require_fs(){return {readdirSync:(u)=>globalThis.__fs.readdirSync(u)};}

// The feed etiquette test (adsb.fi back-off, pause and resume) is in test-backup.mjs: since the
// adsb.lol backup, adsb.fi's retries after the second failure are its once-a-minute checks.

test('clock skew: a TV clock a minute, or days, off the feed still shows the planes',async()=>{
  const {startLive,resetOutage}=await import('../web/live.mjs');
  for(const off of [-60000,60000,-3*86400000,3*86400000,-25*3600000]){
    resetOutage(); // each a launch of its own: a clock a day behind the last good reply's would be a cached reply
    globalThis.fetch=async url=>({status:200,headers:{get:()=>null},url,
      text:async()=>JSON.stringify({now:Date.now()+off,ac:[{hex:'abc123',lat:39.05,lon:-84.67,alt_baro:3000,seen_pos:0.5,flight:'TST1'}]})});
    const got=await new Promise(resolve=>{
      const live=startLive((states,ok)=>{if(ok){live?.stop?.();resolve(states);}},{latitude:39.05,longitude:-84.67,radiusMiles:3,pollSeconds:5,searchNm:15});
    });
    assert.ok(Math.abs(got.skew*1000-off)<2000,`skew measured (${got.skew})`);
    assert.equal(got['sensor.aircraft_candidate']?.state??got[Object.keys(got).find(k=>/candidate/.test(k))].state,'abc123',`plane kept with the feed ${off>0?'ahead':'behind'}`);
  }
  delete globalThis.fetch;
});

test('logbook: the 4000-plane cap drops the oldest, all-digit hexes included',async()=>{
  const {updateLog}=await import('../web/model.mjs');
  const now=Date.UTC(2026,9,28,12),day=new Date(now).toLocaleDateString('en-CA',{timeZone:'UTC'});
  let log=updateLog({day,seen:[],highest:null,fastest:null,typesToday:[],typesAll:{},cargo:{night:null,seen:{}}},[{hex:'123456',distance_mi:5,aircraft_type:'B738'}],now);
  for(let i=0;i<4000;i++)log=updateLog(log,[{hex:(0xa00000+i).toString(16),distance_mi:5}],now);
  assert.ok(!log.planes.x123456,'the first plane (all digits) was the one dropped');
  assert.ok(log.planes['xa00f9f'],'the newest kept');
  log=updateLog(log,[{hex:'654321',distance_mi:5,aircraft_type:'B738'}],now);
  assert.equal(log.typesAll.B738,2,'a new plane counts once');
  log=updateLog(log,[{hex:'654321',distance_mi:5,aircraft_type:'B738'}],now);
  assert.equal(log.typesAll.B738,2,'and is not counted again while kept');
});

test('route lookups: text cleaned, codes checked, cached a day, capped', async () => {
  const {Ledger,text}=await import('../web/live.mjs');
  assert.equal(text('Cin‮cy​ \u0007Nor\nthern﻿',80),'Cincy Northern');
  assert.equal(text('x'.repeat(200),60).length,60);
  const L=new Ledger();
  for(let i=0;i<900;i++)L.put('lol:C'+i,{},1000+i,0);
  L.pruned=-100;L.put('x',1,5000,0);
  assert.equal([...L.rows.keys()].filter(k=>k.startsWith('lol:')).length,800);
  assert.equal(L.get('lol:C899',0)!==undefined,true); // the latest-expiring are kept
});

test('map tiles: at most 4 requests at once, and a 429 pauses them all', async () => {
  const {getBytes,tileStats}=await import('../web/live.mjs');
  const real=globalThis.fetch;let now=0,peak=0,calls=0,status=200;
  globalThis.fetch=async()=>{calls++;now++;peak=Math.max(peak,now);await new Promise(r=>setTimeout(r,20));now--;
    return {status,arrayBuffer:async()=>new ArrayBuffer(8)};};
  try{
    const got=await Promise.all(Array.from({length:12},(_,i)=>getBytes('https://tiles.openfreemap.org/planet/x/1/1/'+i+'.pbf')));
    assert.equal(peak,4);assert.ok(got.every(b=>b&&b.length===8));assert.ok(tileStats.peak<=4);
    status=429;assert.equal(await getBytes('https://tiles.openfreemap.org/planet/x/1/1/1.pbf'),null);
    const before=calls;status=200;
    assert.equal(await getBytes('https://tiles.openfreemap.org/planet/x/1/1/2.pbf'),null); // cooling down
    assert.equal(calls,before);
  }finally{globalThis.fetch=real;}
});

test('airspace keeps the heading (a comment once swallowed it)', async () => {
  const {airspace,IDS}=await import('../web/core.mjs');
  const now=1700000000;
  const states={[IDS.feed]:{state:String(now),attributes:{ac:[{hex:'abc123',lat:39.06,lon:-84.65,alt_baro:5000,seen_pos:0,gs:200,track:450}]}},
    [IDS.home]:{attributes:{latitude:39.05,longitude:-84.65}},[IDS.radius]:{state:'3'}};
  const [a]=airspace(states,now*1000,true).all;
  assert.equal(a.heading,90);assert.equal(a.speed_kt,200);
});

test('military: dbFlags bit 1, counted once a day in the local area, by type, count first', async () => {
  const {isMilitary,shortType,updateLog,logSummary}=await import('../web/model.mjs');
  const {militaryAlts}=await import('../web/kit.mjs');
  assert.equal(isMilitary({dbFlags:1}),true);assert.equal(isMilitary({dbFlags:3}),true);
  assert.equal(isMilitary({dbFlags:2}),false);assert.equal(isMilitary({}),false);assert.equal(isMilitary(null),false);
  assert.equal(shortType('C17'),'C-17');assert.equal(shortType('K35R'),'KC-135');
  const now=new Date(2026,9,29,15).getTime();
  const p=(hex,t,mi)=>({hex,aircraft_type:t,military:true,distance_mi:mi,flight:'RCH1',altitude_ft:10000,speed_kt:300});
  let log=updateLog(null,[p('ae0001','C17',3),p('ae0002','C17',5),p('ae0003','K35R',9),p('ae0004','C17',40)],now);
  log=updateLog(log,[p('ae0001','C17',2)],now+60000); // the same aircraft again: once
  let L=logSummary(log);
  assert.equal(L.militaryToday,3);assert.deepEqual(L.militaryTypes,[['C-17',2],['KC-135',1]]);
  assert.deepEqual(militaryAlts(L),['2 C-17 · 1 KC-135','2 C-17']);
  assert.deepEqual(militaryAlts({militaryTypes:[]}),['none yet']);
  log=updateLog(log,[],new Date(2026,9,30,0,5).getTime()); // after midnight: a new day
  assert.equal(logSummary(log).militaryToday,0);
});
test('satellite credit: US imagery is credited as the USGS service asks, on screen and on the credits page',async()=>{
  const {readFileSync}=await import('node:fs');
  const app=readFileSync(new URL('../web/app.mjs',import.meta.url),'utf8'),credits=readFileSync(new URL('../scripts/build-credits.mjs',import.meta.url),'utf8');
  assert.match(app,/'Imagery: USDA, USGS The National Map'/);
  assert.match(credits,/USDA, USGS The National Map/);
  assert.doesNotMatch(app,/'Imagery: USGS'/);
});
test('credits: About & credits lists each app framework package once, none of the build and test tools (Babel, the Metro bundler, Jest, TypeScript, type definitions, the CLI, dev server and debugger), and still what the app runs',async()=>{
  const {readFileSync}=await import('node:fs');
  const text=readFileSync(new URL('../web/licenses.txt',import.meta.url),'utf8'),section=text.slice(text.indexOf('## App framework'),text.indexOf('## MIT License'));
  const rows=section.split('\n').filter(l=>/^[@a-z0-9][^ ]* \d[^:]*: /.test(l)),names=rows.map(l=>l.split(':')[0]);
  assert.equal(new Set(names).size,names.length,`listed twice: ${[...new Set(names.filter((n,i)=>names.indexOf(n)!==i))].join(', ')}`);
  assert.match(section,new RegExp(`It includes these packages \\(${rows.length}\\)`));
  const tools=names.filter(n=>/^(jest|jest-\S+|@jest\/\S+|babel-jest|@types\/\S+|typescript|fsevents|metro|metro-(?!runtime )\S+|@babel\/(?!runtime )\S+|@react-native\/(codegen|community-cli-plugin|dev-middleware|debugger-\S+|gradle-plugin)|chrome-launcher|caniuse-lite) /.test(n));
  assert.deepEqual(tools,[],'build and test tools');
  for(const n of ['react ','react-native ','scheduler ','metro-runtime ','@babel/runtime ','regenerator-runtime ','@react-native/js-polyfills ','@react-native/virtualized-lists ','@amazon-devices/react-native-kepler ','@amazon-devices/webview '])
    assert.ok(names.some(x=>x.startsWith(n)),`${n.trim()} is credited`);
});
test('styles: the busy cog\'s rules target the cog only, so the search screen\'s "Searching for …" message (class "msg busy") stays in its column',async()=>{
  const {readFileSync}=await import('node:fs');
  const css=readFileSync(new URL('../web/whatsup.css',import.meta.url),'utf8');
  assert.doesNotMatch(css,/(^|\})\s*\.busy(\{|\s|\.on|\s+svg)/m,'no bare .busy rule');
  assert.match(css,/#busy\{position:absolute/);
});
test('ledger: damaged saved rows are ignored, so the feed still starts',async()=>{
  const {Ledger}=await import('../web/live.mjs');
  // A good row expires within the day (a row years ahead counts as damaged: test-saved-times.mjs).
  const now=Date.now()/1000;
  for(const saved of [{'route:abc':null,'lol:UAL1':{expires:'never',value:5},'route:ok':{expires:now+3600,value:{origin:'CVG'}}},[1,2],'x',null,{'route:x':7}]){
    const l=new Ledger(saved);
    assert.doesNotThrow(()=>l.routes(now),JSON.stringify(saved));
    assert.doesNotThrow(()=>l.put('route:new',{origin:'ORD'},now+3600,now),JSON.stringify(saved));
  }
  assert.deepEqual(new Ledger({'route:abc':null,'route:ok':{expires:now+3600,value:{origin:'CVG'}}}).routes(now),[{origin:'CVG'}]);
});
test('map cache list: a damaged "recent maps" value counts as none (no rebuild loop)',async()=>{
  const {readFileSync}=await import('node:fs');
  const src=readFileSync(new URL('../web/mapgen.mjs',import.meta.url),'utf8');
  assert.doesNotMatch(src,/store\.get\(RECENT_KEY\)\|\|\[\]/,'every read goes through recentMaps()');
  assert.match(src,/Array\.isArray\(r\)\?r:\[\]/);
});
test('map: when every tile comes back empty (a 200 with nothing), the build fails instead of saving a blank map',async()=>{
  const {buildMap,buildDetail}=await import('../web/mapgen.mjs');
  const {VectorTile}=await import('../vendor/node_modules/@mapbox/vector-tile/index.js');
  const {default:Pbf}=await import('../vendor/node_modules/pbf/index.js');
  const net={getJson:async()=>({status:200,payload:{tiles:['https://tiles.openfreemap.org/planet/20260101_001001_pt/{z}/{x}/{y}.pbf']}}),getBytes:async()=>new Uint8Array(0)};
  await assert.rejects(buildMap({latitude:39.10,longitude:-84.41},10,{net,MVT:{VectorTile,Pbf}}),/map tiles empty/);
  await assert.rejects(buildDetail({latitude:39.10,longitude:-84.41},{net,MVT:{VectorTile,Pbf}}),/map tiles empty/);
});
test('map: far north or south (Alert, 82.5 N) the wide radii ask only tile rows that exist, so the map is built',async()=>{
  const tile=readFileSync(new URL('./fixtures/cincinnati-10-271-391.pbf',import.meta.url));
  const {VectorTile}=await import('../vendor/node_modules/@mapbox/vector-tile/index.js');
  const {default:Pbf}=await import('../vendor/node_modules/pbf/index.js');
  const {buildMap}=await import('../web/mapgen.mjs');
  for(const latitude of [82.5,-82.5])for(const range of [150,250]){
    const asked=[];
    const net={getJson:async()=>({status:200,payload:{tiles:['https://tiles.openfreemap.org/planet/test/{z}/{x}/{y}.pbf']}}),
      getBytes:async url=>{asked.push(url);return new Uint8Array(tile);}};
    await buildMap({latitude,longitude:-62.35},range,{net,MVT:{VectorTile,Pbf}});
    for(const u of asked){const [z,x,y]=u.split('/').slice(-3).map(v=>parseInt(v));assert.ok(x>=0&&x<2**z&&y>=0&&y<2**z,`${latitude} ${range} mi: ${u}`);}
  }
});
test('map: a home on the date line (180 or -179.9995) gets its base and street maps, and a saved one is found from either side',async()=>{
  const tile=readFileSync(new URL('./fixtures/cincinnati-10-271-391.pbf',import.meta.url));
  const {VectorTile}=await import('../vendor/node_modules/@mapbox/vector-tile/index.js');
  const {default:Pbf}=await import('../vendor/node_modules/pbf/index.js');
  const {buildMap,saveMap,savedMap,buildDetail,saveDetail,savedDetail,detailSpec}=await import('../web/mapgen.mjs');
  const net={getJson:async()=>({status:200,payload:{tiles:['https://tiles.openfreemap.org/planet/test/{z}/{x}/{y}.pbf']}}),getBytes:async()=>new Uint8Array(tile)};
  const east={latitude:39.10,longitude:180},west={latitude:39.10,longitude:-179.9995},spec=detailSpec(2),built={};
  for(const home of [east,west]){
    const m=built[home.longitude]=await buildMap(home,10,{net,MVT:{VectorTile,Pbf}});
    assert.ok(m.roads.length&&m.water.length&&m.places.length,`${home.longitude}: base map drawn`);
    const d=await buildDetail(home,{net,MVT:{VectorTile,Pbf},range:3,buildings:0,key:spec.key});
    assert.ok(d.roads.length&&d.water.length,`${home.longitude}: street map drawn`);
    if(home===east)built.detail={...d,range:spec.range,zoom:spec.zoom};
  }
  // The same tiles, measured from homes 0.0005° apart: the same map.
  assert.equal(built[180].roads.length,built[-179.9995].roads.length);
  const data=new Map();
  globalThis.localStorage={getItem:k=>data.has(k)?data.get(k):null,setItem:(k,v)=>data.set(k,String(v)),removeItem:k=>data.delete(k)};
  try{
    saveMap(built[180]);saveDetail(built.detail);
    assert.equal(savedMap(west,10)?.longitude,180,'the base map saved at 180 serves -179.9995');
    assert.equal(savedDetail(west,spec)?.longitude,180,'the street map too');
    assert.equal(savedMap({...west,longitude:-179.95},10),null,'not one 0.05° away');
  }finally{delete globalThis.localStorage;}
});
test('styles: a very long one-word place name wraps on the welcome and confirm cards instead of running off the screen',async()=>{
  const {readFileSync}=await import('node:fs');
  assert.match(readFileSync(new URL('../web/whatsup.css',import.meta.url),'utf8'),/\.big-city\{[^}]*overflow-wrap:anywhere/);
});
// Contrast as the stylesheets state it (WCAG 2.x): a rule's value is the last one a layout's sheets give it
// (variants layer their sheets in app.mjs's VARIANTS order), var(--x) comes from the last layout block
// (.L-<id>{…}) or :root that sets it, and an alpha colour is laid over the opaque one under it.
const SHEETS={'atlas-dark':['atlas','atlas-dark'],'atlas-satellite':['atlas','atlas-dark','atlas-satellite']};
test('styles: the cascade the contrast tests layer (SHEETS) is app.mjs\'s VARIANTS, so a changed cascade fails here instead of being checked as it was',async()=>{
  const vm=await import('node:vm'),app=readFileSync(new URL('../web/app.mjs',import.meta.url),'utf8');
  assert.deepEqual(JSON.parse(vm.runInNewContext(/^const VARIANTS=.*$/m.exec(app)[0]+'JSON.stringify(VARIANTS)')),SHEETS);
});
const layoutCss=id=>readFileSync(new URL(`../web/layouts/${id}.css`,import.meta.url),'utf8');
const block=(css,sel)=>new RegExp(`(?:^|\\})\\s*${sel.replace(/[.()]/g,'\\$&')}\\{([^}]*)\\}`,'m').exec(css)?.[1]||'';
const prop=(blk,name)=>[...blk.matchAll(new RegExp(`(?:^|;)\\s*${name}:([^;]+)`,'g'))].pop()?.[1].trim()||'';
const vars=blk=>Object.fromEntries([...blk.matchAll(/(--[\w-]+):([^;]+)/g)].map(m=>[m[1],m[2].trim()]));
const resolve=(v,map)=>v.replace(/var\((--[\w-]+)\)/g,(_,n)=>map[n]??_);
const srgb=s=>{const m=/^#([0-9a-f]{3,6})$/i.exec(s=s.trim());if(m){const h=m[1].length===3?[...m[1]].map(c=>c+c).join(''):m[1];return [0,2,4].map(i=>parseInt(h.slice(i,i+2),16)).concat(1);}
  const p=/^rgba?\(([^)]+)\)$/.exec(s)[1].split(/[\s,/]+/).map(Number);return [p[0],p[1],p[2],p[3]??1];};
const lum=c=>c.slice(0,3).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);
const contrast=(fg,bg)=>{const f=srgb(fg),b=srgb(bg),l1=lum(f.map((v,i)=>v*f[3]+b[i]*(1-f[3]))),l2=lum(b);return (Math.max(l1,l2)+.05)/(Math.min(l1,l2)+.05);};
test('styles: the Atlas emergency banner keeps its white text at 4.5:1 or better on the fill in every variant and both phases of its blink (Dark and Satellite\'s --at-red is a text colour, too light under white)',()=>{
  for(const id of ['atlas','atlas-dark','atlas-satellite']){
    const sheets=(SHEETS[id]||[id]).map(s=>[s,layoutCss(s)]),map=Object.assign({},...sheets.map(([s,css])=>vars(block(css,`.L-${s}`))));
    const fill=resolve(sheets.map(([s,css])=>prop(block(css,`.L-${s} .at-alert`),'background')).filter(Boolean).pop(),map);
    const flash=prop(block(sheets[0][1],'.L-atlas .at-alert::before'),'background');assert.ok(flash,'the flash layer\'s colour');
    for(const [phase,c] of [['base',fill],['flash',flash]])assert.ok(contrast('#fff',c)>=4.5,`${id} ${phase}: #fff on ${c} is ${contrast('#fff',c).toFixed(2)}:1`);
  }
});
test('styles: the Adjust position privacy note is at least 13 px and its colour reaches 4.5:1 on the panel\'s background in every layout',async()=>{
  const {readdirSync}=await import('node:fs');
  const ui=readFileSync(new URL('../web/whatsup.css',import.meta.url),'utf8');
  const note=p=>prop(block(ui,'.adjust-panel .note.small'),p)||prop(block(ui,'.note.small'),p)||prop(block(ui,'.note'),p); // the more specific rule wins
  assert.ok(parseFloat(note('font-size'))>=13,`font-size ${note('font-size')}`);
  for(const f of readdirSync(new URL('../web/layouts/',import.meta.url)).filter(f=>f.endsWith('.css'))){
    const id=f.slice(0,-4),map=Object.assign(vars(block(ui,':root')),...(SHEETS[id]||[id]).map(s=>vars(block(layoutCss(s),`.L-${s}`))));
    const fg=resolve(note('color'),map),bg=resolve(prop(block(ui,'.stage.adjusting'),'background'),map),r=contrast(fg,bg);
    assert.ok(r>=4.5,`${id}: ${fg} on ${bg} is ${r.toFixed(2)}:1`);
  }
});
test('styles: no @keyframes block of the Synthwave sheet animates box-shadow or filter (either re-rasters its layer every frame: 16 fps idle at 1x); the hero\'s pulse (sw-pulse) breathes through the opacity of a static glow layer, and the sun, whose glow its stripe mask clips away, is not animated at all',()=>{
  const css=layoutCss('synthwave'),blocks=[...css.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)];
  assert.ok(blocks.some(b=>b[1]==='sw-pulse'),'@keyframes sw-pulse');assert.match(css,/\.pulse\{[^}]*animation:sw-pulse\b/,'the pulse layer breathes');
  assert.doesNotMatch(css,/\.sun\{[^}]*animation:/,'the sun does not animate');
  for(const [,name,body] of blocks)assert.ok(!/(?:^|[;{\s])(?:box-shadow|filter)\s*:/.test(body),`@keyframes ${name} animates ${body.trim()}`);
});
test('styles: every endless animation, in every layout sheet and the app\'s own, animates only opacity or transform: anything else (a box-shadow glow, a flashing background or border colour, even in steps) restyles, lays out or repaints on the main thread every frame, 60-70% of a TV-speed core for the Glass emergency banner',async()=>{
  const {readdirSync}=await import('node:fs');
  const sheets=[['whatsup',readFileSync(new URL('../web/whatsup.css',import.meta.url),'utf8')],
    ...readdirSync(new URL('../web/layouts/',import.meta.url)).filter(f=>f.endsWith('.css')).map(f=>[f.slice(0,-4),layoutCss(f.slice(0,-4))])];
  const frames={};
  for(const [,css] of sheets)for(const [,name,body] of css.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g))frames[name]=body;
  let endless=0;
  for(const [id,css] of sheets)for(const [,decl] of css.matchAll(/animation:([^;}]*\binfinite\b[^;}]*)/g)){
    const name=decl.trim().split(/\s+/)[0];endless++;
    assert.ok(frames[name]!==undefined,`${id}: @keyframes ${name}`);
    for(const [,props] of frames[name].matchAll(/\{([^{}]*)\}/g))for(const [,p] of props.matchAll(/(?:^|;)\s*([\w-]+)\s*:/g))
      assert.ok(p==='opacity'||p==='transform',`${id}: @keyframes ${name} animates ${p}`);
  }
  assert.ok(endless>=20,`${endless} endless animations found`);
});
test('Atlas ring: the featured plane\'s ring beats three times when a plane takes it over, then holds still. An endless pulse repaints the map every frame: 30.9% of a TCL Google TV core in the app and 10.8% in the renderer, against 1.6% and 2.6% for the same ring held still (stepped, 5.4%; on its own layer, 29%; measured 2026-12-09)',async()=>{
  const {beatAge}=await import('../web/kit.mjs');
  const st={key:'',since:0};
  assert.equal(beatAge(st,'a1',1000),0,'a plane that takes the ring starts on the first beat');
  assert.equal(beatAge(st,'a1',3500),2500,'and carries on from one tick to the next');
  assert.equal(beatAge(st,'b2',4000),0,'another plane starts over');
  assert.equal(beatAge(st,'',5000),0,'a tick without the ring');
  assert.equal(beatAge(st,'b2',6000),0,'so the ring that comes back starts over');
  assert.equal(beatAge(st,'b2',5000),0,'a clock set back gives no negative age');
  const css=layoutCss('atlas'),src=readFileSync(new URL('../web/layouts/atlas.mjs',import.meta.url),'utf8');
  const [name,dur,,count]=prop(block(css,'.L-atlas .at-target'),'animation').split(/\s+/);
  assert.equal(name,'at-pulse');
  assert.equal(prop(block(css,'.L-atlas .at-target.still'),'animation'),'none','held still after its beats');
  const beat=Number(/RING_BEAT_MS=(\d+)/.exec(src)?.[1]),beats=Number(/RING_BEATS=(\d+)/.exec(src)?.[1]);
  assert.equal(parseFloat(dur)*1000,beat,'one beat in the stylesheet is RING_BEAT_MS');
  assert.equal(Number(count),beats,'the stylesheet beats RING_BEATS times, not endlessly');
  assert.match(src,/beating=age<RING_BEAT_MS\*RING_BEATS/,'the beats end where the stylesheet\'s do');
  assert.match(src,/class:beating\?'at-target':'at-target still'/,'then the ring is drawn still');
  assert.match(src,/animation-delay:\$\{-Math\.round\(age\)\}ms/,'a ring drawn afresh carries its beat on');
  assert.match(src,/if\(!ringed\)beatAge\(ring,'',now\);/,'a tick without the ring starts the next one over');
  for(const id of ['atlas-dark','atlas-satellite'])assert.ok(!/at-target[^{]*\{[^}]*animation/.test(layoutCss(id)),`${id} doesn't bring an endless pulse back`);
});
test('styles: Cockpit\'s master warning keeps its WARNING word readable in both states of a true two-state blink (red on red hid it a quarter of each cycle); the dark word is the template\'s',async()=>{
  const css=layoutCss('cockpit'),map=vars(block(css,'.L-cockpit')),get=(sel,p)=>resolve(prop(block(css,sel),p),map);
  for(const [state,fg,bg] of [['dark',get('.L-cockpit .warn-a','color'),get('.L-cockpit .warn','background')],['lit',get('.L-cockpit .warn-a::after','color'),get('.L-cockpit .warn::before','background')]])
    assert.ok(contrast(fg,bg)>=4.5,`${state}: ${fg} on ${bg} is ${contrast(fg,bg).toFixed(2)}:1`);
  for(const sel of ['.L-cockpit .warn::before','.L-cockpit .warn-a::after'])assert.match(get(sel,'animation'),/^ck-warn 1\.2s steps\(1,\s*end\) infinite$/,sel);
  const word=/content:'([^']+)'/.exec(block(css,'.L-cockpit .warn-a::after'))?.[1];
  const tpl=readFileSync(new URL('../web/layouts/cockpit.mjs',import.meta.url),'utf8');
  assert.match(tpl,new RegExp(`<div class="warn-a">${word}</div>`),`the template's word is ${word}`);
});
test('speed: a draw reads the logbook\'s Rarest and Farthest once each (getters that go through the whole day\'s log: at a hub the top cost of a draw)',async()=>{
  const {readdirSync}=await import('node:fs');
  for(const f of readdirSync(new URL('../web/layouts/',import.meta.url)).filter(f=>f.endsWith('.mjs'))){
    const src=readFileSync(new URL(`../web/layouts/${f}`,import.meta.url),'utf8');
    for(const g of ['rarest','farthest']){const n=(src.match(new RegExp(`\\bL\\.${g}\\b`,'g'))||[]).length;assert.ok(n<=1,`${f}: L.${g} read ${n} times`);}
  }
});
test('speed: the logbook\'s day and the counts format as before through kept formatters (one per time zone; a new one each call cost 56-92 µs on the TV)',async()=>{
  const vm=await import('node:vm'),{fmt}=await import('../web/kit.mjs'),{number}=await import('../web/core.mjs');
  const src=readFileSync(new URL('../web/model.mjs',import.meta.url),'utf8');
  const code=/^const dayFormats=.*\n^const localDay=.*$/m.exec(src)?.[0];assert.ok(code,'localDay in model.mjs');
  const ctx=vm.createContext({TZ:'UTC'});vm.runInContext(code,ctx);
  const times=[Date.UTC(2026,10,17,4,59,59),Date.UTC(2026,10,17,5,0,0),Date.UTC(2026,2,8,7,59),Date.UTC(2026,2,8,8,1),Date.UTC(2026,11,31,23,59,59),Date.UTC(2027,0,1,0,0),0,-1,1.5e12+0.7];
  for(const tz of ['UTC','America/Chicago','America/New_York','Asia/Kolkata','Pacific/Chatham','Australia/Lord_Howe','America/St_Johns','Pacific/Kiritimati','Etc/GMT+12','Asia/Kathmandu'])
    for(const t of times){ctx.TZ=tz;assert.equal(vm.runInContext(`localDay(${t})`,ctx),new Date(t).toLocaleDateString('en-CA',{timeZone:tz}),`${tz} ${new Date(t).toISOString()}`);}
  ctx.TZ='America/Chicago';assert.equal(vm.runInContext('localDay(new Date(Date.UTC(2026,10,17,5)))',ctx),'2026-11-16','a Date too');
  assert.equal(vm.runInContext('localDay(NaN)',ctx),'Invalid Date');
  for(const v of [0,-0,.4,-.4,.5,-.5,1,999,1000,-1000,1234567.5,-2500.4,1e21,2**53,NaN,Infinity,-Infinity,null,undefined,'12',{}])
    assert.equal(fmt.int(v),number(v)?(Math.round(v)||0).toLocaleString('en-US'):'—',String(v));
});
test('styles: no text under the app\'s 9 px floor in any stylesheet (Glass\'s Today, Cargo and Military labels were 8.5 px)',async()=>{
  const {readdirSync}=await import('node:fs');
  const sheets=[['whatsup',readFileSync(new URL('../web/whatsup.css',import.meta.url),'utf8')],...readdirSync(new URL('../web/layouts/',import.meta.url)).filter(f=>f.endsWith('.css')).map(f=>[f,layoutCss(f.slice(0,-4))])];
  for(const [id,css] of sheets)for(const m of [...css.matchAll(/font-size:\s*([\d.]+)px/g),...css.matchAll(/font:[^;}]*?(?<![\w.-])([\d.]+)px/g)])
    assert.ok(+m[1]>=9,`${id}: ${m[0]}`);
});
test('styles: long unbroken words wrap instead of running off the screen (the typed entry, "No places match …", the Adjust position place name), and the shared map note sits on the layout\'s own background instead of printing over its text',()=>{
  const ui=readFileSync(new URL('../web/whatsup.css',import.meta.url),'utf8');
  for(const sel of ['.entry','.results .msg,#locate .card>.msg','.adjust-where'])assert.equal(prop(block(ui,sel),'overflow-wrap'),'anywhere',sel);
  const note=block(ui,'.layout-note');
  assert.equal(prop(note,'background'),'var(--ui-bg)');assert.equal(prop(note,'width'),'fit-content');
});
test('styles: Swiss and Night Sky keep the place name\'s descenders (g, y, the comma) inside the box that clips a long name',()=>{
  for(const id of ['swiss','night-sky']){
    const blk=block(layoutCss(id),`.L-${id} .city`);
    assert.equal(prop(blk,'overflow'),'hidden',id);
    const pad=prop(blk,'padding-bottom');assert.match(pad,/^\.2\d?em$/,`${id}: room below`);assert.equal(prop(blk,'margin-bottom'),'-'+pad,`${id}: taken back, the layout doesn't move`);
  }
});
test('place time zone refresh: both paths (pick and launch) go through one helper that restarts a street map in progress',async()=>{
  const {readFileSync}=await import('node:fs');
  const app=readFileSync(new URL('../web/app.mjs',import.meta.url),'utf8');
  const helper=/function adoptRefined\(p\)\{[\s\S]*?\n\}/.exec(app)?.[0]||'';
  assert.match(helper,/if\(detailBusy\)\{detailToken\+\+;detailBusy=false;ensureDetail\(\);\}/);
  assert.equal((app.match(/adoptRefined\(p\)/g)||[]).length,3,'defined once, used by choosePlace and at launch');
});
test('ledger: a saved route, lookup or sighting row whose value is missing or not an object is dropped; route lookup skips a bad row',async()=>{
  const {Ledger}=await import('../web/live.mjs');
  const {RouteLookup}=await import('../web/routes.mjs');
  const now=Date.now()/1000,row=value=>({expires:now+3600,value});
  const good={origin:'ORD',destination:'ATL',flight:'UAL202',hex:'a10101',callsign:'UAL202',registration:'N1101',valid_from:now-60,valid_until:now+60,expires:now+3600};
  const l=new Ledger({'route:a10101:UAL202':row(null),'past-route:a10101:UAL202':row(5),'route:a20202:DAL5':row('x'),'route:a20203:DAL6':row([]),
    'lol:UAL202':row(null),'sighting:a10101:UAL202':row(7),'route:a30303:UAL3':row(good),'lol:UAL3':row({}),'cooldown:adsblol':row(true),'cooldown:adsblol-positions':row(now+60)});
  assert.deepEqual(l.routes(now),[good]);
  assert.deepEqual([...l.rows.keys()].sort(),['cooldown:adsblol','cooldown:adsblol-positions','lol:UAL3','route:a30303:UAL3']);
  const r=new RouteLookup();r.update([null,7,'x',undefined,good]);
  assert.deepEqual(r.get({hex:'a10101',callsign:'UAL202',registration:'N1101',position_timestamp:now},now*1000),good);
  assert.equal(r.get({hex:'a10101',callsign:'UAL202',registration:'N1101',last_seen:now},now*1000),good,'a recent sighting too');
});
test('type codes: a designator is read in capitals; ZZZZ ("none assigned") or anything not shaped like one is no type, never shown or Rarest',async()=>{
  const {airspace,recentSightings,IDS}=await import('../web/core.mjs');
  const {pickRarest,updateLog}=await import('../web/model.mjs');
  const now=1700000000,ts=['b738','ZZZZ','zzzz','</section>','B738 ','B7378','A','A20N'];
  const states={[IDS.feed]:{state:String(now),attributes:{ac:ts.map((t,i)=>({hex:'abc12'+i,t,lat:39.06,lon:-84.65,alt_baro:5000,seen_pos:0}))}},
    [IDS.home]:{attributes:{latitude:39.05,longitude:-84.65}},[IDS.radius]:{state:'3'},
    [IDS.candidate]:{attributes:{history:ts.map((t,i)=>({hex:'def12'+i,aircraft_type:t,last_seen:now-60*(i+1)}))}}};
  const all=airspace(states,now*1000,true).all.sort((a,b)=>a.hex.localeCompare(b.hex));
  assert.deepEqual(all.map(a=>a.aircraft_type),['B738','','','','B738','','','A20N']);
  assert.deepEqual(recentSightings(states,[],now*1000).map(a=>a.aircraft_type),['B738','','','','B738'],'recently above (the newest 5)');
  const day=new Date(now*1000).toLocaleDateString('en-CA',{timeZone:'UTC'});
  const log=updateLog({day,seen:[],highest:null,fastest:null,typesToday:[],typesAll:{B738:4,A20N:9},cargo:{night:null,seen:{}}},all,now*1000);
  assert.deepEqual(Object.values(log.planes).map(p=>p.t).filter(Boolean),['B738','B738','A20N']);
  assert.deepEqual(log.typesAll,{B738:6,A20N:10});
  assert.equal(pickRarest(log,15).code,'B738');
  // A saved log with an untallied code (an older build, or a type first seen later) doesn't win with 0.
  log.planes.xabc999={d:1,t:'b738'};log.planes.xabc998={d:1,t:'ZZZZ'};log.planes.xabc997={d:1,t:'constructor'};
  assert.equal(pickRarest(log,15).code,'B738');
  log.planes.xabc996={d:1,t:'A124'};
  assert.deepEqual(pickRarest(log,15),{code:'A124',name:'Antonov An-124 Ruslan',count:0},'a designator no longer tallied (past the 600 kept) is still the rarest');
});
test('consent: a new record holds the policy version agreed to (the "Version N" on top of the store policy); a record from Version 2 on is still valid',async()=>{
  const {readFileSync}=await import('node:fs');const vm=await import('node:vm');
  const app=readFileSync(new URL('../web/app.mjs',import.meta.url),'utf8'),policy=f=>readFileSync(new URL(`../web/${f}`,import.meta.url),'utf8');
  const src=/^const CONSENT_KEY=.*$/m.exec(app)[0]+/^function hasConsent\(\).*$/m.exec(app)[0];
  // Each store's edition: Fire TV (vega) and Google TV (android).
  for(const [PLATFORM,f] of [['vega','privacy-store.txt'],['android','privacy-store-googletv.txt']])
    assert.equal(vm.runInNewContext(src+'CONSENT_VERSION',{PLATFORM}),Number(/^Version (\d+)/m.exec(policy(f))?.[1]),PLATFORM);
  const valid=raw=>vm.runInNewContext(src+'hasConsent()',{PLATFORM:'vega',localStorage:{getItem:()=>raw}});
  for(const v of [2,3,4])assert.equal(valid(JSON.stringify({v,at:'2026-11-01'})),true,`v ${v}`);
  for(const raw of ['{"v":1}','{"v":"3"}','{"v":',null,'[]'])assert.equal(valid(raw),false,raw);
});

// Google TV, 2026-11-17: Android's web view widens innerWidth/innerHeight to whatever sticks out of the page,
// so a stage sized from them and drawn too big once went on measuring the screen as big as itself.
test('the stage is sized from the root element, never innerWidth/innerHeight',async()=>{
  const {screenSize,pixelRatio}=await import('../web/kit.mjs');
  const saved={document:globalThis.document,innerWidth:globalThis.innerWidth,innerHeight:globalThis.innerHeight,devicePixelRatio:globalThis.devicePixelRatio};
  try{
    Object.assign(globalThis,{innerWidth:1440,innerHeight:810,devicePixelRatio:2,document:{documentElement:{clientWidth:960,clientHeight:540}}});
    assert.deepEqual(screenSize(),[960,540]);
    assert.equal(pixelRatio(),2);
    Object.assign(globalThis,{document:undefined}); // no page (tests): innerWidth/innerHeight
    assert.deepEqual(screenSize(),[1440,810]);
  }finally{Object.assign(globalThis,saved);}
  const code=f=>readFileSync(new URL(`../web/${f}`,import.meta.url),'utf8').replace(/^\s*\/\/.*$/gm,''); // without comment lines
  const app=code('app.mjs'),kit=code('kit.mjs');
  assert.ok(!/\binner(Width|Height)\b/.test(app),'app.mjs sizes from screenSize()');
  assert.equal(kit.match(/\binner(Width|Height)\b/g).length,2,'kit.mjs reads innerWidth/innerHeight only as screenSize\'s fallback');
  // Centred before the first fit(), so it never sticks out of a 960x540 screen.
  assert.match(readFileSync(new URL('../web/whatsup.css',import.meta.url),'utf8'),/\.stage\{[^}]*transform:translate\(-50%,-50%\)/);
});

test('the busy cog turns only while it is shown (an endless invisible animation keeps the TV drawing)',()=>{
  const css=readFileSync(new URL('../web/whatsup.css',import.meta.url),'utf8');
  const rule=sel=>css.match(new RegExp(sel.replace(/[.#]/g,m=>'\\'+m)+'\\{([^}]*)\\}'))?.[1]||'';
  assert.ok(!/animation/.test(rule('#busy svg')),'#busy svg has no animation of its own');
  assert.match(rule('#busy.on svg'),/animation:busy-spin/);
});

test('build 3: the store build fills the screen, as the personal build does (no 90% stage and no frame round it)',async()=>{
  const {profileFor,STORE_STAGE_SCALE}=await import('../web/profile.mjs');
  assert.equal(STORE_STAGE_SCALE,1);
  assert.equal(profileFor('store').stageScale,1);
  assert.equal(profileFor('store').stageScale,profileFor('personal').stageScale);
});

test('build 3: the layouts in Settings order start Atlas Satellite, Atlas Light, Atlas Dark, then the other nine as before; the first is the default',()=>{
  const src=readFileSync(new URL('../web/app.mjs',import.meta.url),'utf8');
  const list=/const LAYOUTS=(\[[\s\S]*?\]\]);/.exec(src)?.[1];
  const ids=JSON.parse(list.replace(/'/g,'"')).map(([id])=>id);
  assert.deepEqual(ids,['atlas-satellite','atlas','atlas-dark','radar','glass','departures','blueprint','swiss','synthwave','sectional','cockpit','night-sky']);
  assert.match(readFileSync(new URL('../web/place.mjs',import.meta.url),'utf8'),/s\.layout:'atlas-satellite'\}/,'loadSettings falls back to the first layout');
});
