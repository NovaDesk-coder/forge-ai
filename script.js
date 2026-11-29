// FORGE AI demo interactions — no external JS dependencies
const revealItems = document.querySelectorAll('.reveal');
const revealObserver = new IntersectionObserver(entries => {
  entries.forEach(entry => {
    if(entry.isIntersecting){ entry.target.classList.add('visible'); revealObserver.unobserve(entry.target); }
  });
},{threshold:0.12});
revealItems.forEach(el => revealObserver.observe(el));

// Responsive navigation
const menuButton = document.querySelector('.menu-toggle');
const nav = document.querySelector('.desktop-nav');
menuButton?.addEventListener('click', () => {
  const open = nav.classList.toggle('open');
  menuButton.setAttribute('aria-expanded', String(open));
});
nav?.querySelectorAll('a').forEach(a => a.addEventListener('click', () => {
  nav.classList.remove('open'); menuButton?.setAttribute('aria-expanded','false');
}));

// Interactive AI phone demo with paced transcript and progress indicators
const demoButton = document.getElementById('playDemo');
const transcript = document.getElementById('transcript');
const demoButtonText = document.getElementById('demoButtonText');
const demoSteps = [
  {role:'ai', label:'FORGE AI', text:'Hi, thanks for calling. You’ve reached the plumbing team. How can I help today?', status:1, delay:800},
  {role:'customer', label:'CUSTOMER', text:'Hi, I have a leaking pipe under my kitchen sink. Can someone take a look?', status:1, delay:2100},
  {role:'ai', label:'FORGE AI', text:'Absolutely. I can get that logged for you. What’s your postcode, and is this something urgent?', status:2, delay:3900},
  {role:'customer', label:'CUSTOMER', text:'DY1 4AB. It’s dripping pretty badly, so today would be great.', status:2, delay:5900},
  {role:'ai', label:'FORGE AI', text:'Thanks, Jamie. I’ve captured the leak and your postcode, and requested an afternoon visit. The plumber will confirm availability shortly.', status:3, delay:8000}
];
let demoRunning = false;
function markStep(n){ for(let i=1;i<=3;i++){const el=document.getElementById('step'+i);el?.classList.toggle('active',i<=n);} }
function appendBubble(role,label,text){const b=document.createElement('div');b.className='bubble '+role;b.innerHTML=`<small>${label}</small>`;const content=document.createElement('span');content.textContent=text;b.appendChild(content);transcript.appendChild(b);transcript.scrollTop=transcript.scrollHeight;}
demoButton?.addEventListener('click',()=>{
 if(demoRunning)return;demoRunning=true;demoButton.disabled=true;demoButtonText.textContent='Call in progress…';transcript.innerHTML='';markStep(1);
 demoSteps.forEach(item=>setTimeout(()=>{appendBubble(item.role,item.label,item.text);markStep(item.status);},item.delay));
 setTimeout(()=>{demoButton.disabled=false;demoRunning=false;demoButtonText.textContent='Replay call demo';},9500);
});

// ROI estimate: calls/week × average value × conversion × 4.33 weeks
const missedCalls = document.getElementById('missedCalls');
const jobValue = document.getElementById('jobValue');
const conversion = document.getElementById('conversion');
const money = n => new Intl.NumberFormat('en-GB',{style:'currency',currency:'GBP',maximumFractionDigits:0}).format(n);
function updateCalc(){
 const calls=Number(missedCalls.value), value=Number(jobValue.value), rate=Number(conversion.value);
 document.getElementById('callsValue').textContent=calls;
 document.getElementById('jobValueText').textContent=money(value);
 document.getElementById('conversionText').textContent=rate+'%';
 const estimate=Math.round(calls*value*(rate/100)*4.33);
 document.getElementById('calcTotal').textContent=money(estimate);
}
[missedCalls,jobValue,conversion].forEach(el=>el?.addEventListener('input',updateCalc));updateCalc();

// Animated counters in the dashboard
const counters=document.querySelectorAll('.count');let countersDone=false;
const counterObserver=new IntersectionObserver(entries=>{
 if(entries.some(e=>e.isIntersecting)&&!countersDone){countersDone=true;counters.forEach(el=>{const target=Number(el.dataset.target||0);const start=performance.now();const duration=900;function tick(now){const p=Math.min((now-start)/duration,1);el.textContent=Math.round(target*(1-Math.pow(1-p,3)));if(p<1)requestAnimationFrame(tick);}requestAnimationFrame(tick);});counterObserver.disconnect();}
},{threshold:.35});
const dashboard=document.querySelector('.dashboard-mock');if(dashboard)counterObserver.observe(dashboard);

// Small pointer-reactive hero glow on desktop, kept subtle
const heroVisual=document.querySelector('.hero-visual');const orb=document.querySelector('.glow-ball');
if(heroVisual&&orb&&!matchMedia('(prefers-reduced-motion: reduce)').matches){heroVisual.addEventListener('mousemove',e=>{const r=heroVisual.getBoundingClientRect();const x=(e.clientX-r.left)/r.width-.5;const y=(e.clientY-r.top)/r.height-.5;orb.style.transform=`translate(${x*18}px,${y*18}px)`;});heroVisual.addEventListener('mouseleave',()=>orb.style.transform='translate(0,0)');}

// Connected enquiry form: submits to the backend and stores the lead in SQLite.
const leadForm=document.getElementById('leadForm');
leadForm?.addEventListener('submit',async e=>{
 e.preventDefault();const data=new FormData(leadForm);const note=document.getElementById('formNote');const button=leadForm.querySelector('button[type="submit"]');if(button)button.disabled=true;if(note)note.textContent='Sending your enquiry…';
 try{const response=await fetch('/api/leads',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:data.get('name'),business:data.get('business'),email:data.get('email'),trade:data.get('trade'),message:data.get('needs')})});const result=await response.json();if(!response.ok)throw new Error(result.error||'Could not submit');if(note)note.textContent='Thanks — your enquiry has been received. We’ll be in touch soon.';leadForm.reset();}
 catch(err){if(note)note.textContent='Could not send just now. Please try again or email hello@yourdomain.co.uk.';}finally{if(button)button.disabled=false;}
});

// Chat widget is a front-end demonstration, not a live connected AI service.
const chatLaunch=document.getElementById('chatLaunch'),chatPanel=document.getElementById('chatPanel'),chatClose=document.getElementById('chatClose'),chatMessages=document.getElementById('chatMessages'),chatForm=document.getElementById('chatForm'),chatText=document.getElementById('chatText');
function setChatOpen(open){chatPanel?.classList.toggle('open',open);chatPanel?.setAttribute('aria-hidden',String(!open));chatLaunch?.setAttribute('aria-expanded',String(open));if(open)chatText?.focus();}
chatLaunch?.addEventListener('click',()=>setChatOpen(!chatPanel?.classList.contains('open')));chatClose?.addEventListener('click',()=>setChatOpen(false));
function addChatBubble(text,type){const el=document.createElement('div');el.className='chat-message '+type;el.textContent=text;chatMessages?.appendChild(el);chatMessages.scrollTop=chatMessages.scrollHeight;}
async function forgeReply(message){try{const r=await fetch('/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message})});const d=await r.json();return d.reply||d.error||'Sorry, I could not respond right now.';}catch{return 'The live assistant is currently unavailable. Please use the enquiry form.';}}
chatForm?.addEventListener('submit',async e=>{e.preventDefault();const message=chatText.value.trim();if(!message)return;addChatBubble(message,'user');chatText.value='';const loading=addChatBubble('Thinking…','bot');try{loading.textContent=await forgeReply(message);}catch{loading.textContent='Sorry, I could not respond right now.';}});
// Stripe plan checkout: backend creates the secure Stripe Checkout session.
document.querySelectorAll('[data-plan]').forEach(link=>link.addEventListener('click',async e=>{e.preventDefault();const plan=link.dataset.plan;const oldText=link.textContent;link.textContent='Loading checkout…';try{const r=await fetch('/api/checkout',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({plan})});const d=await r.json();if(!r.ok)throw new Error(d.error||'Checkout is not configured');window.location.href=d.url;}catch(err){alert(err.message+' — you can request a setup walkthrough below.');link.textContent=oldText;}}));
