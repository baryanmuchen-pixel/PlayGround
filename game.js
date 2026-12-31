(() => {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const $ = id => document.getElementById(id);
  const shell = document.querySelector('.game-shell');
  const input = { keys: new Set(), touch: new Set() };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const mix = (a, b, t) => a + (b - a) * t;
  const rand = (seed) => { const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  let W = 0, H = 0, dpr = 1, last = performance.now(), toastTimer;
  const weatherModes = [
    { label: 'RAIN / HEAVY', grip: 62, rain: 1, road: 'WET SURFACE' },
    { label: 'RAIN / LIGHT', grip: 78, rain: .48, road: 'DAMP SURFACE' },
    { label: 'CLEAR / NIGHT', grip: 94, rain: 0, road: 'DRY ASPHALT' }
  ];
  const s = { running: true, speed: 142, x: 0, steer: 0, world: 0, score: 0, heat: 0, boost: 100, weather: 0, drift: 0, bestDrift: 0, driftStreak: 0, cop: 0, cops: false, shake: 0, near: 0, traffic: [], rain: [], time: 0, runTime: 0 };
  function resize() {
    const r = canvas.getBoundingClientRect(); W = r.width; H = r.height; dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    s.rain = Array.from({ length: Math.floor(W * (weatherModes[s.weather].rain ? .23 : .035)) }, () => ({ x: Math.random() * W, y: Math.random() * H, len: 8 + Math.random() * 18, v: .6 + Math.random() }));
  }
  window.addEventListener('resize', resize); resize();
  function active(name) { return input.keys.has(name) || input.touch.has(name); }
  function setWeather() {
    s.weather = (s.weather + 1) % weatherModes.length;
    const m = weatherModes[s.weather]; $('weatherLabel').textContent = m.label; $('roadState').textContent = m.road;
    document.querySelector('.bottom-left').lastElementChild.textContent = `GRIP ${m.grip}%`;
    shell.classList.toggle('dry', s.weather === 2); resize(); notify(`${m.label} · GRIP ${m.grip}%`);
  }
  $('weatherBtn').addEventListener('click', setWeather);
  window.addEventListener('keydown', e => {
    const k = e.key.toLowerCase();
    if (['arrowup','arrowdown','arrowleft','arrowright',' '].includes(k)) e.preventDefault();
    input.keys.add(k);
    if (k === 'enter' && !s.running) restart();
    if (k === 'escape' && s.running) { s.running = false; notify('RUN PAUSED · PRESS ENTER TO RESUME'); }
    if (k === 'escape' && !s.running && !$('pauseOverlay').classList.contains('show')) s.running = true;
  });
  window.addEventListener('keyup', e => input.keys.delete(e.key.toLowerCase()));
  window.addEventListener('blur', () => input.keys.clear());
  document.querySelectorAll('[data-control]').forEach(btn => {
    const name = btn.dataset.control;
    btn.addEventListener('pointerdown', e => { e.preventDefault(); btn.setPointerCapture(e.pointerId); input.touch.add(name); });
    ['pointerup','pointercancel','lostpointercapture'].forEach(ev => btn.addEventListener(ev, () => input.touch.delete(name)));
  });
  function notify(text) { const el = $('toast'); el.textContent = text; el.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 1700); }
  function restart() {
    Object.assign(s, { running:true, speed:142, x:0, steer:0, world:0, score:0, heat:0, boost:100, drift:0, bestDrift:0, driftStreak:0, cop:0, cops:false, shake:0, near:0, traffic:[], runTime:0 });
    $('pauseOverlay').classList.remove('show'); $('status').textContent = 'FULL THROTTLE · STAY SHARP'; last = performance.now(); spawnTraffic(); notify('BAYSIDE LOOP · GO!');
  }
  $('restartBtn').addEventListener('click', restart);
  function endRun(reason) {
    s.running = false; $('endMessage').textContent = reason; $('finalScore').textContent = Math.floor(s.score).toLocaleString('en-US').padStart(6,'0'); $('bestDrift').textContent = `${Math.floor(s.bestDrift)} m`;
    $('pauseOverlay').classList.add('show');
  }
  function spawnTraffic() {
    if (s.traffic.length < 7) {
      const lane = [-.67, -.23, .23, .67][Math.floor(Math.random()*4)];
      s.traffic.push({ z: 440 + Math.random()*1050, lane, color: ['#9eaeb0','#d5536e','#596d8e','#d1b582','#55bbb5'][Math.floor(Math.random()*5)], type: Math.random() < .35 ? 1 : 0, speed: 35 + Math.random()*65, passed:false });
    }
  }
  function curve(d) { return Math.sin(d * .00044) * .65 + Math.sin(d * .00019 + 1.4) * .33 + Math.sin(d * .00009 + 2.5) * .25; }
  function roadAt(p) {
    const horizon = H * .36;
    const y = horizon + Math.pow(p, 1.43) * (H - horizon);
    const roadHalf = W * (.055 + p * .41);
    const shift = (curve(s.world + (1-p)*930) - curve(s.world)) * W * .28 * (.2 + p*.8);
    return { y, cx: W*.5 + shift, half: roadHalf };
  }
  function polygon(points, color) { ctx.fillStyle = color; ctx.beginPath(); points.forEach((v,i) => i ? ctx.lineTo(v[0],v[1]) : ctx.moveTo(v[0],v[1])); ctx.closePath(); ctx.fill(); }
  function drawSky() {
    const g = ctx.createLinearGradient(0,0,0,H*.5); g.addColorStop(0,'#080d15'); g.addColorStop(.57,'#15222d'); g.addColorStop(1,'#67434f'); ctx.fillStyle=g;ctx.fillRect(0,0,W,H*.48);
    // Dense, deterministic skyline silhouettes with tiny lit windows.
    const base=H*.37, unit=Math.max(24,W/35); let x=-10, i=0;
    while(x<W+unit){const bw=unit*(.45+rand(i+9)*.8),bh=H*(.035+rand(i+44)*.19);ctx.fillStyle=rand(i+75)>.56?'#0c141c':'#101821';ctx.fillRect(x,base-bh,bw,bh+7);
      if(rand(i+6)>.3){ctx.fillStyle=rand(i+88)>.45?'rgba(75,222,228,.48)':'rgba(255,111,125,.42)';for(let wy=base-bh+7;wy<base-4;wy+=7)for(let wx=x+4;wx<x+bw-3;wx+=7)if(rand(i*13+wx*2+wy)>.67)ctx.fillRect(wx,wy,2,3);}
      if(i%8===2){ctx.fillStyle='rgba(77,222,229,.48)';ctx.fillRect(x+bw*.48,base-bh-12,2,12);} x+=bw+2;i++;
    }
    const haze=ctx.createLinearGradient(0,H*.24,0,H*.48);haze.addColorStop(0,'rgba(49,72,82,0)');haze.addColorStop(1,'rgba(111,82,91,.38)');ctx.fillStyle=haze;ctx.fillRect(0,H*.24,W,H*.25);
  }
  function drawRoad() {
    const horizon=H*.36;
    const ground=ctx.createLinearGradient(0,horizon,0,H);ground.addColorStop(0,'#18262b');ground.addColorStop(.25,'#101719');ground.addColorStop(1,'#070a0c');ctx.fillStyle=ground;ctx.fillRect(0,horizon,W,H-horizon);
    const n=64;
    for(let i=0;i<n;i++){
      const p1=i/n,p2=(i+1)/n,a=roadAt(p1),b=roadAt(p2);const stripe=(Math.floor((s.world/32)+(1-p1)*20)%2===0);
      polygon([[a.cx-a.half,a.y],[a.cx+a.half,a.y],[b.cx+b.half,b.y],[b.cx-b.half,b.y]], stripe?'#20252a':'#1b2025');
      const curbW=3+p2*7;const curb=(Math.floor((s.world/25)+(1-p1)*15)%2===0)?'#df3e60':'#ddd8d0';
      polygon([[a.cx-a.half,a.y],[a.cx-a.half+curbW,a.y],[b.cx-b.half+curbW,b.y],[b.cx-b.half,b.y]],curb);
      polygon([[a.cx+a.half-curbW,a.y],[a.cx+a.half,a.y],[b.cx+b.half,b.y],[b.cx+b.half-curbW,b.y]],curb);
      if(i%2===0){for(let lane=-1;lane<=1;lane++){const aw=1+p1*2.7,bw=1+p2*2.7;const ax=a.cx+lane*a.half*.5,bx=b.cx+lane*b.half*.5;polygon([[ax-aw,a.y],[ax+aw,a.y],[bx+bw,b.y],[bx-bw,b.y]],`rgba(211,226,228,${.33+p2*.36})`);}}
      // wet-road colored light streaks
      if(s.weather<2 && i%5===1){const gl=ctx.createLinearGradient(0,a.y,0,b.y);gl.addColorStop(0,'rgba(72,214,220,0)');gl.addColorStop(1,`rgba(${i%10===1?'75,215,221':'220,70,102'},${.025+p2*.085})`);polygon([[a.cx-a.half*.92,a.y],[a.cx+a.half*.92,a.y],[b.cx+b.half*.92,b.y],[b.cx-b.half*.92,b.y]],gl);}
    }
    // Shoulder barriers and reflective lamps
    for(let side of [-1,1]){
      for(let j=0;j<13;j++){const p=((j/13 + (s.world/260)%1)%1);if(p<.08)continue;const r=roadAt(p),edge=r.cx+side*(r.half+11+p*13),h=18+p*70;ctx.strokeStyle=`rgba(103,173,177,${.13+p*.5})`;ctx.lineWidth=1+p*1.3;ctx.beginPath();ctx.moveTo(edge,r.y);ctx.lineTo(edge,r.y-h);ctx.lineTo(edge-side*(8+p*13),r.y-h);ctx.stroke();ctx.fillStyle=`rgba(105,239,237,${.18+p*.45})`;ctx.fillRect(edge-side*(9+p*13),r.y-h,2+p*2,2+p*2);}
      for(let j=0;j<6;j++){const p=((j/6+(s.world/470)%1)%1);if(p<.2)continue;const r=roadAt(p),x=r.cx+side*(r.half+38+p*180),y=r.y;const bh=18+p*126,bw=9+p*52;ctx.fillStyle=j%3===0?'#142029':'#11191f';ctx.fillRect(x-bw/2,y-bh,bw,bh);for(let wy=y-bh+5;wy<y-4;wy+=9){ctx.fillStyle=j%2?'rgba(243,79,115,.53)':'rgba(71,220,226,.49)';if(rand(j*19+Math.floor(p*99)+wy)>.42)ctx.fillRect(x-bw*.28,wy,2+p,3+p*1.5);}}
    }
  }
  function drawCar(x,y,scale,color,player=false,police=false) {
    const w=30*scale,h=52*scale;ctx.save();ctx.translate(x,y);ctx.rotate(player?s.steer*.065:0);
    // wet tire shadow and glow
    ctx.fillStyle='rgba(0,0,0,.62)';ctx.beginPath();ctx.ellipse(0,h*.32,w*.75,h*.23,0,0,Math.PI*2);ctx.fill();
    if(player){ctx.shadowBlur=18*scale;ctx.shadowColor=s.weather===2?'rgba(255,170,75,.7)':'rgba(73,228,233,.8)';ctx.fillStyle='rgba(72,222,227,.18)';ctx.fillRect(-w*.8,h*.1,w*1.6,h*.5);ctx.shadowBlur=0;}
    ctx.fillStyle='#080b0f';ctx.fillRect(-w*.57,-h*.13,w*.16,h*.64);ctx.fillRect(w*.41,-h*.13,w*.16,h*.64);
    ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(-w*.36,-h*.5);ctx.lineTo(w*.36,-h*.5);ctx.quadraticCurveTo(w*.53,-h*.41,w*.52,-h*.15);ctx.lineTo(w*.43,h*.43);ctx.quadraticCurveTo(0,h*.55,-w*.43,h*.43);ctx.lineTo(-w*.52,-h*.15);ctx.quadraticCurveTo(-w*.53,-h*.41,-w*.36,-h*.5);ctx.fill();
    ctx.fillStyle=player?'#13262b':'#1c2931';ctx.beginPath();ctx.moveTo(-w*.3,-h*.23);ctx.lineTo(w*.3,-h*.23);ctx.lineTo(w*.25,h*.12);ctx.lineTo(-w*.25,h*.12);ctx.closePath();ctx.fill();
    ctx.fillStyle='rgba(174,227,229,.2)';ctx.fillRect(-w*.24,-h*.2,w*.48,h*.05);
    ctx.fillStyle=police?'#fe314f':'#ff5166';ctx.shadowBlur=police?14*scale:5*scale;ctx.shadowColor=police?'#ff2045':'#ff405c';ctx.fillRect(-w*.42,h*.34,w*.23,h*.08);ctx.fillRect(w*.19,h*.34,w*.23,h*.08);ctx.shadowBlur=0;
    if(police){ctx.fillStyle='#f83850';ctx.shadowBlur=12*scale;ctx.shadowColor='#ff3654';ctx.fillRect(-w*.18,-h*.25,w*.36,h*.07);ctx.fillStyle='#72edf2';ctx.fillRect(-w*.18,-h*.25,w*.14,h*.07);ctx.shadowBlur=0;}
    if(player){ctx.fillStyle='#d5ffff';ctx.shadowBlur=11*scale;ctx.shadowColor='#caffff';ctx.fillRect(-w*.33,-h*.44,w*.2,h*.055);ctx.fillRect(w*.13,-h*.44,w*.2,h*.055);ctx.shadowBlur=0;}
    ctx.restore();
  }
  function drawEntities() {
    for(const car of s.traffic){const p=clamp(1-car.z/1100,.03,.94),r=roadAt(p),x=r.cx+car.lane*r.half*.72,y=r.y-10*p,scale=.24+p*.86;drawCar(x,y,scale,car.color,false,false);}
    if(s.heat>22){const strength=clamp((s.heat-22)/65,0,1);const p=.48+strength*.38;const r=roadAt(p);const side=(Math.sin(s.time*1.6)>0?1:-1);drawCar(r.cx+side*r.half*.38,r.y-7*p,.3+p*.8,'#18232b',false,true);}
    const pcar=roadAt(.83);const carX=pcar.cx+s.x*pcar.half*.68;const carY=H*.855;
    // drift smoke wisps
    if(s.driftStreak>0){for(let i=0;i<8;i++){const a=s.time*4+i*2.4;const x=carX+Math.cos(a)*25+(Math.random()-.5)*8,y=carY+14+(i*5);ctx.fillStyle=`rgba(194,207,207,${Math.max(0,.1-i*.012)})`;ctx.beginPath();ctx.ellipse(x,y,10+i*2,4+i,0,0,Math.PI*2);ctx.fill();}}
    drawCar(carX,carY,1.3,'#33474a',true,false);
  }
  function drawRain(dt) {
    const amount=weatherModes[s.weather].rain; if(!amount)return;
    ctx.strokeStyle=`rgba(191,224,234,${.22*amount})`;ctx.lineWidth=.8;
    for(const p of s.rain){p.x-=190*dt;p.y+=(540+p.v*200)*dt;if(p.y>H||p.x<0){p.y=-20-Math.random()*100;p.x=Math.random()*W;}ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(p.x-5*amount,p.y+p.len*amount);ctx.stroke();}
    const sheen=ctx.createLinearGradient(0,H*.65,0,H);sheen.addColorStop(0,'rgba(113,200,209,0)');sheen.addColorStop(1,`rgba(91,161,173,${.07*amount})`);ctx.fillStyle=sheen;ctx.fillRect(0,H*.65,W,H*.35);
  }
  function draw(dt) {
    ctx.save();if(s.shake>0){ctx.translate((Math.random()-.5)*s.shake,(Math.random()-.5)*s.shake);s.shake*=.88;}
    ctx.clearRect(0,0,W,H);drawSky();drawRoad();drawEntities();drawRain(dt);
    const wet=weatherModes[s.weather].rain;if(wet){const r=ctx.createRadialGradient(W*.5,H*.83,0,W*.5,H*.83,W*.65);r.addColorStop(0,'rgba(63,210,218,.08)');r.addColorStop(1,'rgba(63,210,218,0)');ctx.fillStyle=r;ctx.fillRect(0,H*.5,W,H*.5);}
    ctx.restore();
  }
  function update(dt) {
    if(!s.running)return;
    s.time+=dt;s.runTime+=dt;
    const gas=active('w')||active('arrowup')||active('throttle'),brake=active('s')||active('arrowdown')||active('brake');
    const left=active('a')||active('arrowleft')||active('left'),right=active('d')||active('arrowright')||active('right'),hand=active(' ')||active('space')||active('drift');
    const boosting=(active('shift')||active('boost'))&&s.boost>1&&s.speed>45;
    const grip=weatherModes[s.weather].grip/100;
    s.speed += (gas?48: -7)*dt; if(brake)s.speed-=88*dt; if(boosting){s.speed+=38*dt;s.boost-=25*dt;}else s.boost=Math.min(100,s.boost+8*dt);
    s.speed=clamp(s.speed,0,boosting?330:290);
    const steerInput=(right?1:0)-(left?1:0);s.steer=mix(s.steer,steerInput,.17);
    const steerPower=(.16+s.speed/230)*dt*(hand?1.8:1);s.x+=s.steer*steerPower;
    const drifting=hand&&Math.abs(s.steer)>.02&&s.speed>75;
    if(drifting){s.driftStreak+=dt;s.x+=s.steer*dt*(1.15*(1-grip*.25));s.speed-=dt*(4+grip*3);s.drift+=Math.abs(s.steer)*s.speed*dt*.08;s.score+=Math.abs(s.steer)*s.speed*dt*1.55;s.heat+=dt*(1.9+s.speed/120);}
    else {s.driftStreak=Math.max(0,s.driftStreak-dt*1.6);if(s.drift>0){s.bestDrift=Math.max(s.bestDrift,s.drift);if(s.drift>25){s.score+=s.drift*1.8;notify(`CLEAN DRIFT · +${Math.floor(s.drift*1.8)}`);}s.drift=0;}s.heat-=dt*(s.cops?1.3:.55);}
    if(boosting)s.heat+=dt*.32;
    s.x*=1-dt*(hand?.15:.52);s.world+=s.speed*dt*.92;
    if(Math.abs(s.x)>.84){s.speed-=dt*48;s.heat+=dt*1.1;s.x=clamp(s.x,-1.2,1.2);}
    s.score+=s.speed*dt*.12;s.heat=clamp(s.heat,0,100);
    if(s.heat>37&&!s.cops){s.cops=true;notify('PURSUIT RESPONSE · UNITS DISPATCHED');$('status').textContent='PURSUIT ACTIVE · BREAK LINE OF SIGHT';}
    if(s.heat<20&&s.cops){s.cops=false;notify('PURSUIT LOST · KEEP MOVING');$('status').textContent='FULL THROTTLE · STAY SHARP';}
    if(s.cops&&s.heat>58)s.cop+=dt*(.24+(s.heat-58)*.018);else s.cop=Math.max(0,s.cop-dt*.3);
    if(s.cop>13){endRun('A unit boxed you in. The night is not over.');return;}
    if(Math.random()<dt*.55)spawnTraffic();
    for(const car of s.traffic){car.z-=(s.speed-car.speed)*dt*.95;if(car.z<48&&!car.passed){car.passed=true;if(Math.abs(car.lane-s.x*.62)<.29){s.speed*=.68;s.heat=clamp(s.heat+9,0,100);s.shake=8;notify('CONTACT · WATCH YOUR LINE');}else if(car.z>0){s.near++;s.score+=350;s.heat+=1.2;notify('NEAR MISS · +350');}}}
    s.traffic=s.traffic.filter(c=>c.z>-80);if(s.traffic.length>9)s.traffic.length=9;
    $('speed').textContent=String(Math.round(s.speed)).padStart(3,'0');$('speedFill').style.width=`${s.speed/330*100}%`;
    $('gear').textContent=String(Math.min(6,Math.max(1,Math.floor(s.speed/48)+1)));
    $('score').textContent=Math.floor(s.score).toLocaleString('en-US').padStart(6,'0');
    $('heatFill').style.width=`${s.heat}%`;$('heatLabel').textContent=s.heat>75?'CRITICAL':s.heat>45?'ACTIVE':s.heat>20?'WARM':'LOW';$('heatLabel').style.color=s.heat>45?'#ff536b':'';
    $('multiplier').innerHTML=`${(1+Math.min(4,s.driftStreak*.14)).toFixed(1)}x&nbsp; STYLE MULTIPLIER`;
    const read=$('driftReadout');read.classList.toggle('active',drifting);$('driftPoints').textContent=`+${Math.floor(s.drift*10).toString().padStart(3,'0')}`;
  }
  function frame(now) { const dt=Math.min(.04,(now-last)/1000);last=now;update(dt);draw(dt);requestAnimationFrame(frame); }
  spawnTraffic(); requestAnimationFrame(frame);
})();
