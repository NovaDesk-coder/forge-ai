require('dotenv').config();
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const OpenAI = require('openai');
const Stripe = require('stripe');
const { Resend } = require('resend');
const twilio = require('twilio');
const { google } = require('googleapis');
const Database = require('better-sqlite3');
const path = require('path');
const crypto = require('crypto');

const app = express();
app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(rateLimit({ windowMs: 60_000, limit: 90, standardHeaders: true, legacyHeaders: false }));
// Stripe requires raw webhook body; mount this route before JSON parser.
app.post('/api/stripe/webhook', express.raw({type:'application/json'}), async (req,res)=>{
  if (!process.env.STRIPE_SECRET_KEY || !process.env.STRIPE_WEBHOOK_SECRET) return res.status(503).send('Stripe not configured');
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
  let event;
  try { event = stripe.webhooks.constructEvent(req.body, req.headers['stripe-signature'], process.env.STRIPE_WEBHOOK_SECRET); }
  catch(e){ return res.status(400).send(`Webhook signature error: ${e.message}`); }
  if (event.type === 'checkout.session.completed') {
    const s = event.data.object;
    db.prepare('INSERT OR REPLACE INTO subscriptions(stripe_customer_id,email,plan,status,updated_at) VALUES(?,?,?,?,?)').run(s.customer,s.customer_details?.email||s.customer_email,s.metadata?.plan||'unknown','active',new Date().toISOString());
  }
  if (['customer.subscription.deleted','customer.subscription.updated'].includes(event.type)) {
    const sub = event.data.object;
    db.prepare('UPDATE subscriptions SET status=?,updated_at=? WHERE stripe_customer_id=?').run(sub.status,new Date().toISOString(),sub.customer);
  }
  res.json({received:true});
});
app.use(express.urlencoded({extended:true}));
app.use(express.json({limit:'1mb'}));
app.use(express.static(path.join(__dirname,'public')));
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/styles.css', (req, res) => {
  res.sendFile(path.join(__dirname, 'styles.css'));
});

app.get('/script.js', (req, res) => {
  res.sendFile(path.join(__dirname, 'script.js'));
});

const db = new Database(process.env.DB_PATH || path.join(__dirname,'forge.sqlite'));
db.exec(`CREATE TABLE IF NOT EXISTS leads(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT,business TEXT,email TEXT,phone TEXT,trade TEXT,message TEXT,source TEXT,status TEXT DEFAULT 'new',created_at TEXT);
CREATE TABLE IF NOT EXISTS bookings(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT,email TEXT,phone TEXT,trade TEXT,service TEXT,requested_at TEXT,notes TEXT,status TEXT DEFAULT 'requested',created_at TEXT);
CREATE TABLE IF NOT EXISTS subscriptions(stripe_customer_id TEXT PRIMARY KEY,email TEXT,plan TEXT,status TEXT,updated_at TEXT);
CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY AUTOINCREMENT,channel TEXT,from_value TEXT,body TEXT,lead_id INTEGER,created_at TEXT);`);
const openai = process.env.OPENAI_API_KEY ? new OpenAI({apiKey:process.env.OPENAI_API_KEY}) : null;
const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null;
const stripe = process.env.STRIPE_SECRET_KEY ? new Stripe(process.env.STRIPE_SECRET_KEY) : null;
const calendarAuth = (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_REFRESH_TOKEN) ? new google.auth.OAuth2(process.env.GOOGLE_CLIENT_ID,process.env.GOOGLE_CLIENT_SECRET) : null;
if(calendarAuth) calendarAuth.setCredentials({refresh_token:process.env.GOOGLE_REFRESH_TOKEN});
const nowISO = () => new Date().toISOString();
const safeStr = (v,max=500)=>String(v||'').trim().slice(0,max);
async function notifyAdmin(subject, textBody){
  if(!resend || !process.env.ADMIN_NOTIFY_EMAIL || !process.env.FROM_EMAIL) return;
  await resend.emails.send({from:process.env.FROM_EMAIL,to:process.env.ADMIN_NOTIFY_EMAIL,subject,text:textBody});
}
async function sendEmail(to,subject,textBody){
  if(!resend || !process.env.FROM_EMAIL) return false;
  await resend.emails.send({from:process.env.FROM_EMAIL,to,subject,text:textBody}); return true;
}
async function createCalendarEvent(booking){
  if(!calendarAuth) return null;
  const cal=google.calendar({version:'v3',auth:calendarAuth});
  const start=new Date(booking.requested_at);
  const end=new Date(start.getTime()+60*60000);
  const r=await cal.events.insert({calendarId:process.env.GOOGLE_CALENDAR_ID||'primary',requestBody:{summary:`${booking.service} — ${booking.name}`,description:`Trade: ${booking.trade}\nPhone: ${booking.phone}\nNotes: ${booking.notes||''}`,start:{dateTime:start.toISOString()},end:{dateTime:end.toISOString()},attendees:booking.email?[{email:booking.email}]:[]}});
  return r.data.htmlLink;
}

// Public enquiry form endpoint
app.post('/api/leads', async (req,res)=>{
  const {name,business,email,phone,trade,message}=req.body||{};
  if(!name||!email||!trade) return res.status(400).json({error:'Name, email and trade are required.'});
  const info={name:safeStr(name,100),business:safeStr(business,120),email:safeStr(email,200),phone:safeStr(phone,40),trade:safeStr(trade,80),message:safeStr(message,1500)};
  const result=db.prepare('INSERT INTO leads(name,business,email,phone,trade,message,source,status,created_at) VALUES(?,?,?,?,?,?,?,?,?)').run(info.name,info.business,info.email,info.phone,info.trade,info.message,'website','new',nowISO());
  await notifyAdmin('New FORGE AI demo enquiry',Object.entries(info).map(([k,v])=>`${k}: ${v}`).join('\n'));
  if(resend) await sendEmail(info.email,'We received your FORGE AI enquiry',`Hi ${info.name},\n\nThanks for requesting a FORGE AI walkthrough. We'll get back to you shortly.\n\nFORGE AI`);
  res.json({ok:true,id:result.lastInsertRowid,message:'Enquiry received.'});
});
// Website chat: OpenAI-powered only when an API key is configured
app.post('/api/chat', async (req,res)=>{
  const message=safeStr(req.body?.message,1000);
  if(!message) return res.status(400).json({error:'Message required'});
  if(!openai) return res.status(503).json({reply:'The live AI chat is not configured yet. Please use the demo request form and our team will contact you.'});
  try{
    const response=await openai.chat.completions.create({model:process.env.OPENAI_MODEL||'gpt-4.1-mini',messages:[{role:'system',content:'You are FORGE AI, friendly concise assistant for a UK automation company helping trades (plumbers, electricians, cleaners, roofers). Explain AI call answering, lead capture, appointment requests, email follow-ups and subscription plans. Do not claim live integrations are active unless configured. Collect name, trade and contact details only when the visitor asks for a demo. Avoid giving legal, medical, or safety advice.'},{role:'user',content:message}],max_tokens:220});
    res.json({reply:response.choices[0].message.content||'Could you tell me a little more?'});
  }catch(e){console.error('OpenAI chat:',e.message);res.status(502).json({reply:'Sorry, the assistant is temporarily unavailable. Please try the enquiry form.'});}
});
// Booking requests, optionally synced to Google Calendar
app.post('/api/bookings', async (req,res)=>{
  const {name,email,phone,trade,service,requested_at,notes}=req.body||{};
  if(!name||!phone||!requested_at||!service) return res.status(400).json({error:'Name, phone, requested date and service are required.'});
  const booking={name:safeStr(name,100),email:safeStr(email,200),phone:safeStr(phone,50),trade:safeStr(trade,80),service:safeStr(service,160),requested_at:new Date(requested_at).toISOString(),notes:safeStr(notes,1000)};
  const r=db.prepare('INSERT INTO bookings(name,email,phone,trade,service,requested_at,notes,status,created_at) VALUES(?,?,?,?,?,?,?,?,?)').run(booking.name,booking.email,booking.phone,booking.trade,booking.service,booking.requested_at,booking.notes,'requested',nowISO());
  booking.id=r.lastInsertRowid;
  let calendarLink=null; try{calendarLink=await createCalendarEvent(booking);}catch(e){console.warn('Calendar sync failed:',e.message);}
  await notifyAdmin('New appointment request',JSON.stringify(booking,null,2));
  if(booking.email) await sendEmail(booking.email,'Appointment request received',`Hi ${booking.name},\n\nWe've received your request for ${booking.service} at ${booking.requested_at}. This is a request, not a confirmed appointment. We'll contact you to confirm.\n\nFORGE AI`);
  res.json({ok:true,id:booking.id,calendarLink,status:'requested',message:'Appointment request submitted; confirmation is pending.'});
});
// Stripe hosted checkout for three plans. Price IDs are set in .env.
app.post('/api/checkout',async(req,res)=>{
  if(!stripe) return res.status(503).json({error:'Payments are not configured yet.'});
  const plan=safeStr(req.body?.plan,20).toLowerCase();
  const priceMap={starter:process.env.STRIPE_PRICE_STARTER,growth:process.env.STRIPE_PRICE_GROWTH,pro:process.env.STRIPE_PRICE_PRO};
  if(!priceMap[plan]) return res.status(400).json({error:'Unknown plan or missing Stripe price ID.'});
  try{const session=await stripe.checkout.sessions.create({mode:'subscription',line_items:[{price:priceMap[plan],quantity:1}],success_url:`${process.env.PUBLIC_URL}/?payment=success`,cancel_url:`${process.env.PUBLIC_URL}/#pricing`,metadata:{plan},subscription_data:{metadata:{plan}}});res.json({url:session.url});}
  catch(e){res.status(500).json({error:'Could not create checkout session.'});}
});
// Twilio incoming phone call webhook. Configure your Twilio number to POST here.
app.post('/api/voice/incoming',async(req,res)=>{
  const twiml=new twilio.twiml.VoiceResponse();
  const gather=twiml.gather({input:'speech',action:'/api/voice/respond',method:'POST',speechTimeout:'auto',timeout:7});
  gather.say({voice:'Polly.Amy',language:'en-GB'},'Hello, thanks for calling. You have reached the automated assistant. Please tell me what service you need and how I can help.');
  twiml.redirect({method:'POST'},'/api/voice/incoming');
  res.type('text/xml').send(twiml.toString());
});
app.post('/api/voice/respond',async(req,res)=>{
  const speech=safeStr(req.body?.SpeechResult,1000); const phone=safeStr(req.body?.From,60);
  const twiml=new twilio.twiml.VoiceResponse();
  let answer='Thanks, I have noted that. Please leave your name and postcode after the tone, and the team will get back to you.';
  if(openai && speech){try{const c=await openai.chat.completions.create({model:process.env.OPENAI_MODEL||'gpt-4.1-mini',messages:[{role:'system',content:'You are a phone receptionist for a UK trades business. Keep replies natural, short enough for speech, gather service type, location/postcode, urgency, caller name, and preferred callback/appointment time. Do not promise a confirmed booking or invent business details. End with one simple question.'},{role:'user',content:speech}],max_tokens:120});answer=c.choices[0].message.content||answer;}catch(e){console.error('Voice AI error',e.message);}}
  db.prepare('INSERT INTO messages(channel,from_value,body,created_at) VALUES(?,?,?,?)').run('phone',phone,speech,nowISO());
  twiml.say({voice:'Polly.Amy',language:'en-GB'},answer);
  twiml.gather({input:'speech',action:'/api/voice/respond',method:'POST',speechTimeout:'auto',timeout:5}).say({voice:'Polly.Amy',language:'en-GB'},'Anything else I can help with?');
  twiml.say({voice:'Polly.Amy',language:'en-GB'},'Thanks for calling. Goodbye.'); twiml.hangup();
  res.type('text/xml').send(twiml.toString());
});
// Resend inbound email webhook: verify/configure webhook in Resend dashboard before production.
app.post('/api/email/inbound',async(req,res)=>{
  const payload=req.body||{}; const from=safeStr(payload.from||payload.sender,200); const body=safeStr(payload.text||payload.subject||JSON.stringify(payload),3000);
  db.prepare('INSERT INTO messages(channel,from_value,body,created_at) VALUES(?,?,?,?)').run('email',from,body,nowISO());
  await notifyAdmin('New inbound FORGE email',`From: ${from}\n\n${body}`);
  res.json({ok:true});
});
// Lightweight admin dashboard (password-based Basic Auth). Replace before public deployment.
function adminAuth(req,res,next){const expected=process.env.ADMIN_PASSWORD;if(!expected)return res.status(503).send('Set ADMIN_PASSWORD in environment.');const h=req.headers.authorization||'';const [scheme,encoded]=h.split(' ');if(scheme!=='Basic'||!encoded){res.set('WWW-Authenticate','Basic realm="FORGE Admin"');return res.status(401).send('Authentication required.');}const decoded=Buffer.from(encoded,'base64').toString();const [user,password]=decoded.split(':');if(user!==process.env.ADMIN_EMAIL||password!==expected){res.set('WWW-Authenticate','Basic realm="FORGE Admin"');return res.status(401).send('Invalid login.');}next();}
app.get('/admin',adminAuth,(req,res)=>{
 const leads=db.prepare('SELECT * FROM leads ORDER BY id DESC LIMIT 100').all();const bookings=db.prepare('SELECT * FROM bookings ORDER BY id DESC LIMIT 100').all();const messages=db.prepare('SELECT * FROM messages ORDER BY id DESC LIMIT 100').all();const subs=db.prepare('SELECT * FROM subscriptions ORDER BY updated_at DESC LIMIT 100').all();
 res.type('html').send(`<html><head><meta name="viewport" content="width=device-width"><title>FORGE Admin</title><style>body{font:16px system-ui;background:#101310;color:#eee;padding:24px}h1,h2{color:#c9ff57}section{margin:25px 0;padding:16px;background:#1b201b;border-radius:12px;overflow:auto}table{border-collapse:collapse;width:100%}td,th{padding:9px;border-bottom:1px solid #394039;text-align:left;vertical-align:top}th{color:#c9ff57}small{color:#9fa99f}</style></head><body><h1>FORGE AI Admin</h1><small>Secure this page behind a stronger identity provider before production.</small>${[['Leads',leads],['Booking requests',bookings],['Recent call/email logs',messages],['Subscriptions',subs]].map(([title,rows])=>`<section><h2>${title} (${rows.length})</h2><table><tr>${Object.keys(rows[0]||{No:'records yet'}).map(k=>`<th>${k}</th>`).join('')}</tr>${rows.map(row=>`<tr>${Object.values(row).map(v=>`<td>${String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;')}</td>`).join('')}</tr>`).join('')}</table></section>`).join('')}</body></html>`);
});
app.get('/api/health',(req,res)=>res.json({ok:true,services:{openai:!!openai,email:!!resend,stripe:!!stripe,googleCalendar:!!calendarAuth,twilio:!!(process.env.TWILIO_ACCOUNT_SID&&process.env.TWILIO_AUTH_TOKEN)}}));
const port=process.env.PORT||3000;app.get('/dashboard', (req, res) => {
  res.sendFile(path.join(__dirname, 'dashboard.html'));
  app.get('/dashboard', (req, res) => {
});app.listen(port,()=>console.log(`FORGE AI server listening on ${port}`));
