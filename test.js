const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const P = require('./pickup');
const create = require('./server');

test('collect fields, correct details and cancel',()=>{
 const jobs=P.board(), say=P.call(jobs);
 assert.match(say('North'),/boxes/);
 assert.match(say('two'),/four PM/);
 assert.match(say('two'),/Maple/);
 assert.match(say('Actually four boxes at 4 p.m.'),/Oak/);
 assert.match(say('do not confirm'),/Say confirm/);
 assert.match(say('stop'),/No assignment/);
 say('yes');
 assert.ok(jobs.every(j=>!j.claimed));
});
test('capacity and race for last pickup',()=>{
 const jobs=P.board(), a=P.call(jobs), b=P.call(jobs);
 assert.match(a('south one box at four PM'),/No open/);
 for(const say of [a,b]) assert.match(say('three boxes in south at 4 pm'),/Elm/);
 assert.match(a('Yes!'),/24/);
 assert.match(b('confirm'),/Another/);
 assert.equal(jobs.filter(j=>j.claimed).length,1);
});
test('offline page scripts parse',()=>{
 const html=require('node:fs').readFileSync(__dirname+'/index.html','utf8');
 new Function(html.split('<script>')[1].split('</script>')[0]);
 assert.doesNotMatch(html,/https?:|fetch\(|getUserMedia/);
});
test('signed inbound flow, refusal, handshake and final turns',{timeout:4000},async t=>{
 const origin='https://example.invalid', key='mock-only', jobs=P.board();
 const server=create(origin,key,jobs,()=>{});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const port=server.address().port;
 t.after(()=>server.close());
 const sign=data=>crypto.createHmac('sha1',key).update(data).digest('base64');
 async function post(path,digit='',bad=false){
   const response=await fetch('http://127.0.0.1:'+port+path,{method:'POST',
     headers:{'X-Twilio-Signature':bad?'invalid':sign(origin+path+'CallSidCA123'+(digit?'Digits'+digit:''))},
     body:'CallSid=CA123'+(digit?'&Digits='+digit:'')});
   assert.equal(response.status,bad?403:200);
   return response.text();
 }
 await post('/voice','',true);
 assert.match(await post('/voice'),/Gather/);
 assert.doesNotMatch(await post('/consent','2'),/ConversationRelay/);
 const xml=await post('/consent','1');
 const url=xml.match(/url="([^"]+)"/)[1];
 function upgrade(signature){
  return new Promise((resolve,reject)=>{
   http.get({host:'127.0.0.1',port,path:new URL(url).pathname,headers:{
    Connection:'Upgrade',Upgrade:'websocket','Sec-WebSocket-Key':Buffer.alloc(16).toString('base64'),
    'Sec-WebSocket-Version':'13','X-Twilio-Signature':signature}})
    .on('upgrade',(_,s)=>resolve(s)).on('response',r=>{r.resume();resolve(r.statusCode)}).on('error',reject);
  });
 }
 assert.equal(await upgrade('bad'),403);
 const socket=await upgrade(sign(url));
 t.after(()=>socket.destroy());
 assert.equal(await upgrade(sign(url)),403);
 function frame(msg){
   const b=Buffer.from(JSON.stringify(msg)), mask=Buffer.from('abcd');
   for(let i=0;i<b.length;i++)b[i]^=mask[i%4];
   return Buffer.concat([Buffer.from([129,128+b.length]),mask,b]);
 }
 async function read(){
   let b=Buffer.alloc(0);
   do {b=Buffer.concat([b,await new Promise(resolve=>socket.once('data',resolve))]);}
   while(b.length<2 || (b[1]===126 ? b.length<4 || b.length<4+b.readUInt16BE(2):b.length<2+b[1]));
   const m=JSON.parse(b.subarray(b[1]===126?4:2));
   assert.equal(m.type,'text');assert.equal(m.last,true);return m.token;
 }
 const prompt=(voicePrompt,last=true)=>frame({type:'prompt',voicePrompt,last});
 socket.write(Buffer.concat([frame({type:'setup',callSid:'CA123'}),prompt('stop',false),prompt('North two boxes at 2 PM')]));
 assert.match(await read(),/Maple/);
 assert.equal(jobs[0].claimed,false);
 socket.write(prompt('confirm'));
 assert.match(await read(),/Confirmed/);
 assert.equal(jobs[0].claimed,true);
});
