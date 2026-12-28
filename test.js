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
async function mockRelay(t){
 const origin='https://example.invalid', key='mock-only', jobs=P.board();
 const reports=[];
 const server=create(origin,key,jobs,j=>reports.push(j.id));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const port=server.address().port;
 t.after(()=>server.close());
 const sign=data=>crypto.createHmac('sha1',key).update(data).digest('base64');
 async function post(path,digit='',bad=false,sid='CA123'){
   const response=await fetch('http://127.0.0.1:'+port+path,{method:'POST',
     headers:{'X-Twilio-Signature':bad?'invalid':sign(origin+path+'CallSid'+sid+(digit?'Digits'+digit:''))},
     body:'CallSid='+sid+(digit?'&Digits='+digit:'')});
   assert.equal(response.status,bad?403:200);
   return response.text();
 }
 await post('/voice','',true);
 assert.match(await post('/voice'),/Gather/);
 assert.doesNotMatch(await post('/consent','2'),/ConversationRelay/);
 async function caller(sid){
  const xml=await post('/consent','1',false,sid);
  assert.match(xml,/interruptible="speech"/);
  assert.match(xml,/reportInputDuringAgentSpeech="speech"/);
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
    const header=b.length<126?[129,128+b.length]:[129,254,b.length>>8,b.length&255];
    return Buffer.concat([Buffer.from(header),mask,b]);
  }
  async function read(){
    let b=Buffer.alloc(0);
    do {b=Buffer.concat([b,await new Promise(resolve=>socket.once('data',resolve))]);}
    while(b.length<2 || (b[1]===126 ? b.length<4 || b.length<4+b.readUInt16BE(2):b.length<2+b[1]));
    const m=JSON.parse(b.subarray(b[1]===126?4:2));
    assert.equal(m.type,'text');assert.equal(m.last,true);return m.token;
  }
  const prompt=(voicePrompt,last=true)=>frame({type:'prompt',voicePrompt,last,lang:'en-US'});
  socket.write(frame({type:'setup',callSid:sid}));
  return async function ask(words,interruptedText,partial){
   const frames=[];
   if(interruptedText!==undefined) frames.push(frame({type:'interrupt',
     utteranceUntilInterrupt:interruptedText,durationUntilInterruptMs:460}));
   if(partial) frames.push(prompt(partial,false));
   socket.write(Buffer.concat([...frames,prompt(words)]));
   return read();
  };
 }
 return {jobs,reports,caller};
}

test('signed inbound flow, refusal, handshake and final turns',{timeout:4000},async t=>{
 const {jobs,caller}=await mockRelay(t);
 const ask=await caller('CA123');
 assert.match(await ask('North two boxes at 2 PM',undefined,'stop'),/Maple/);
 assert.equal(jobs[0].claimed,false);
 assert.match(await ask('confirm'),/Confirmed/);
 assert.equal(jobs[0].claimed,true);
});

test('interrupted offer needs a fresh confirmation, even after partial speech',{timeout:4000},async t=>{
 const {jobs,reports,caller}=await mockRelay(t);
 const ask=await caller('CA111');
 const offer=await ask('North two boxes at 2 PM');
 assert.match(offer,/Maple.*Hill Pantry.*confirm/);
 assert.equal(await ask('yes','Maple','confirm'),offer);
 assert.equal(await ask('confirm','Maple Bakery'),offer);
 assert.deepEqual(reports,[]);
 assert.equal(jobs[0].claimed,false);
 assert.match(await ask('actually four boxes at 4 PM','Maple'),/Oak/);
 assert.match(await ask('stop','Oak'),/No assignment/);
 assert.ok(jobs.every(j=>!j.claimed));
});

test('interrupted confirmation replays the same receipt without dispatching twice',{timeout:4000},async t=>{
 const {reports,caller}=await mockRelay(t);
 const ask=await caller('CA222');
 await ask('North two boxes at 2 PM');
 assert.match(await ask('confirm','Maple'),/Maple.*Say confirm/);
 const receipt=await ask('confirm');
 assert.match(receipt,/Confirmed.*21.*Maple.*Hill Pantry/);
 assert.equal(await ask('what was that','Confirmed'),receipt);
 assert.equal(await ask('repeat'),receipt);
 await ask('confirm');
 assert.doesNotMatch(await ask('stop','Confirmed'),/Confirmed/);
 assert.doesNotMatch(await ask('repeat'),/Confirmed/);
 assert.deepEqual(reports,[21]);
});

test('two signed sockets race for one pickup and only the winner can replay it',{timeout:4000},async t=>{
 const {reports,jobs,caller}=await mockRelay(t);
 const calls=await Promise.all([caller('CA333'),caller('CA444')]);
 const offers=await Promise.all(calls.map(ask=>ask('South three boxes at 4 PM')));
 for(const offer of offers) assert.match(offer,/Elm/);
 const replies=await Promise.all(calls.map(ask=>ask('confirm')));
 const winner=replies.findIndex(r=>r.startsWith('Confirmed'));
 assert.ok(winner>=0);
 assert.match(replies[1-winner],/Another volunteer/);
 assert.equal(await calls[winner]('repeat','Confirmed'),replies[winner]);
 assert.doesNotMatch(await calls[1-winner]('repeat'),/Confirmed/);
 assert.deepEqual(jobs.filter(j=>j.claimed).map(j=>j.id),[24]);
 assert.deepEqual(reports,[24]);
});
