'use strict';
const http = require('node:http');
const crypto = require('node:crypto');
const P = require('./pickup');

function valid(req, url, form, key) {
  let data = url;
  for (const k of [...new Set(form.keys())].sort())
    for (const v of [...new Set(form.getAll(k))].sort()) data += k+v;
  const expected = crypto.createHmac('sha1',key).update(data).digest();
  const got = Buffer.from(req.headers['x-twilio-signature'] || '', 'base64');
  return expected.length === got.length && crypto.timingSafeEqual(expected,got);
}

function relay(socket, head, turn, sid) {
  let buf = Buffer.alloc(0), ready = false, interrupted = false, fragments = null;
  function send(op, body) {
    const b = Buffer.from(body);
    socket.write(Buffer.concat([Buffer.from(b.length<126 ? [128+op,b.length] :
      [128+op,126,b.length>>8,b.length&255]),b]));
  }
  function receive(chunk) {
    buf = Buffer.concat([buf,chunk]);
    while (buf.length>=2) {
      const a = buf[0], op = a&15, fin = a&128;
      let len = buf[1]&127, pos = 2;
      if (!(buf[1]&128) || (a&112) || len===127 || (op>=8 && (!fin || len>125))) return socket.destroy();
      if (len===126) {
        if (buf.length<4) return;
        len = buf.readUInt16BE(2);
        pos = 4;
      }
      if (buf.length<pos+4+len) return;
      let body = buf.subarray(pos+4,pos+4+len);
      for (let i=0;i<len;i++) body[i] ^= buf[pos+i%4];
      buf = buf.subarray(pos+4+len);
      if (op===8) { send(8,body); return socket.end(); }
      if (op===9) { send(10,body); continue; }
      if (op===10) continue;
      if (op !== (fragments ? 0 : 1)) return socket.destroy();
      if (fragments) body = Buffer.concat([fragments,body]);
      if (body.length>65535) return socket.destroy();
      fragments = fin ? null : body;
      if (!fin) continue;
      let msg;
      try { msg = JSON.parse(body.toString()); } catch { return socket.destroy(); }
      if (msg?.type==='setup') {
        if (msg.callSid!==sid || ready) return socket.destroy();
        ready = true;
      } else if (ready && msg?.type==='interrupt') {
        interrupted = true;
      } else if (ready && msg?.type==='prompt' && msg.last===true && typeof msg.voicePrompt==='string') {
        send(1,JSON.stringify({type:'text',token:turn(msg.voicePrompt,interrupted),last:true}));
        interrupted = false;
      } else if (msg?.type==='error') return socket.destroy();
    }
  }
  socket.on('data',receive);
  receive(head);
}

function create(origin,key, jobs=P.board(), report=j=>console.log('Assigned',j.id,j.from,j.to,j.hour)) {
  if (!/^https:\/\/[a-z0-9.-]+$/.test(origin) || !key) throw Error('Set PUBLIC_ORIGIN and TWILIO_AUTH_TOKEN');
  const ws = origin.replace('https:', 'wss:');
  const tickets = new Map();
  const server = http.createServer(async (req,res)=>{
    if (req.method!=='POST' || !['/voice','/consent'].includes(req.url)) return res.writeHead(404).end();
    let raw = '';
    try {
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length>32768) return res.writeHead(413).end();
      }
    } catch { return res.destroy(); }
    const form = new URLSearchParams(raw);
    if (!valid(req,origin+req.url,form,key) || !form.get('CallSid')) return res.writeHead(403).end();
    let xml = '';
    if (req.url==='/voice') {
      xml = '<Gather input="dtmf" numDigits="1" action="/consent" method="POST"><Say>'+P.consent+'</Say></Gather>';
    } else if (form.get('Digits')==='1') {
      const path = '/relay/'+crypto.randomUUID();
      tickets.set(path,form.get('CallSid'));
      setTimeout(()=>tickets.delete(path),60000).unref();
      xml = '<Connect><ConversationRelay interruptible="speech" reportInputDuringAgentSpeech="speech" url="'+ws+path+'" welcomeGreeting="'+P.greeting+'"/></Connect>';
    }
    res.writeHead(200,{'Content-Type':'text/xml'}).end('<Response>'+xml+'<Hangup/></Response>');
  });
  server.on('upgrade',(req,socket,head)=>{
    socket.on('error',()=>socket.destroy());
    socket.setTimeout(180000,()=>socket.destroy());
    const sid = tickets.get(req.url);
    const nonce = req.headers['sec-websocket-key'];
    if (!sid || !nonce || req.headers.upgrade?.toLowerCase()!=='websocket' ||
      ![ws,origin].some(base=>valid(req,base+req.url,new URLSearchParams(),key)))
      return socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    tickets.delete(req.url);
    const accept = crypto.createHash('sha1').update(nonce+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+accept+'\r\n\r\n');
    relay(socket,head,P.call(jobs,report),sid);
  });
  return server;
}
module.exports = create;
if (require.main===module) create(process.env.PUBLIC_ORIGIN,process.env.TWILIO_AUTH_TOKEN).listen(8080,'127.0.0.1');
