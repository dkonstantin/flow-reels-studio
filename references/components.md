# Engine + component API (assets/template/src)

## engine.js (`window.E`)
| API | Purpose |
|---|---|
| `E.FPS, E.W, E.H` | 30, 1080, 1920 |
| `E.sec(s)` | seconds -> frames |
| `E.clamp(v,a=0,b=1)`, `E.lerp(a,b,t)` | math |
| `E.ease.{linear,inCubic,outCubic,inOutCubic,outExpo,inExpo,outQuart,outBack}` | easings (outBack = cubic-bezier(.34,1.56,.64,1)) |
| `E.interp(f,[f0,f1..],[v0,v1..],ease)` | piecewise clamped keyframes. Use for paths, counters, draw progress |
| `E.spring(framesSince, cfg)` | 0 -> 1 with overshoot; `f<=0` returns 0. cfg = `E.SPR.snappy/pop/slam/soft/wobble/dock` or `{stiffness,damping,mass}` |
| `E.inOut(f,a,b,cfg,outDur)` | spring in at a, ease-in out at b |
| `E.rng(seed)` | deterministic random generator |
| `E.noise(seed,t)` | smooth value noise [-1,1] |
| `E.idle(f,seed,amp,speed)` | `{x,y,r}` idle drift; add to any resting object |
| `E.shake(framesSinceImpact,amp,dur,seed)` | decaying shake `{x,y}` |
| `E.el(parent,tag,cls,html,style)` / `E.svg(parent,markup,attrs)` / `E.box(...)` | DOM builders |
| `E.tf(node,{x,y,s,sx,sy,r,o,blur,lift})` | the ONLY way to animate: transform + opacity + blur + elevation shadow |
| `E.show(node,bool)` | display toggle |
| `E.scene({id,start,end,build(root,S),update(lf,f,S)})` | register a scene (frames, end exclusive) |
| `E.global(fn(f))` | per-frame global updater (header, captions, halftone) |
| `E.sfx(absFrame,name,gain)` | register a sound cue (exported to out/cues.json) |
| `E.cam(root,'bg-paper'|'bg-cork')` (scenes_a.js) | background + camera layer; build content inside |
| `E.camShake(cam,lf,[impactLocalFrames],amp)` | apply decaying shake for slams |
| `window.seek(f)` | renderer entry: shows active scenes, calls updates + globals |

## components.js (`window.C`)
All builders run once in `build`; animate inside `update(lf)`. Coordinates = CENTER of the object.

| Builder | Returns | Animate with | Choreography defaults |
|---|---|---|---|
| `C.anchor(parent,x,y,z)` | 0x0 positioned div | `tf(a,...)` | base of every object |
| `C.centered(anchor,w,h,cls,html)` | centered child | - | |
| `C.toss(lf,{fromX,fromY,rot0,rot1,s0,cfg})` | `{x,y,r,s,o,lift}` | `tf(a, C.toss(lf-start,{...}))` | throw onto the desk: fromY 300-900, rot0 = rest +/- 8-14 |
| `C.slam(lf,from=2.3,cfg)` | `{s,o,blur}` | stamps, HUD words, big numbers | add `E.camShake` on lf=0 |
| `C.pop(lf,cfg)` | `{s,o}` | icons, checks, chips | |
| `C.typed(text,lf,cpf)` / `C.caret(f)` | substring / caret html | typing fields | cpf .75 prompts, .45 names, 1.6 comments |
| `C.header(stage,sections,kpi)` | node | auto (global) | sections `[{f,label,dark}]`, kpi `{label,digits,values:[{f,v,dur}]}` |
| `C.captions(stage,phrases,end)` | node | auto (global) | phrase `{f,text,gap=6,times?,end?,dark?}`; `*word*` = keyword |
| `C.hud(parent,x,y,{comment,words,size,align,gap})` | `{a,update(lf)}` | `hud.update(lf-start)` | words `[{t,red}]` |
| `C.odo(parent,{digits,h,lead})` | `{node,set(v)}` | `odo.set(E.interp(...))` | h = font line height |
| `C.badge(parent,x,y,num,total=6)` + `C.badgeUpdate(B,lf,{dockAt,dx,dy,ds})` | badge parts | | center (540,980) -> dock dx 410 dy -390 ds .32 |
| `C.stamp(parent,x,y,html,{size,rot,z})` | `{a,update(lf)}` | `stamp.update(lf-impact)` | size 96-210, rot -3...-8 |
| `C.pipe(parent,d,{width,z})` | `{svg,update({draw,fillP,pulseP})}` | interp each 0..1 | draw 30 f, fill 48 f, pulse linear slightly ahead |
| `C.draw(path,p)` | - | stroke-dashoffset draw-on | any svg annotation |
| `C.cursor(parent)` | `{a,update(lf,path,clicks)}` | path `[{f,x,y}]`, clicks `[lf]` | curved arcs, press .82, ripple 16 f |
| `C.press(lf,clickFrame)` | scale | button feedback | .92 |
| `C.brackets(parent,x,y,w,h)` | `{a,update(lf)}` | viewfinder snap | |
| `C.halftone(stage,[{f,ox,oy,inDur=9,hold=2,outDur=8}])` | canvas | auto (global) | origin = focal object |
| `C.win(parent,x,y,w,h,{title,dark,z})` | `{a,n,body}` | `tf(win.a,...)` | macOS window, body is relative |
| `C.phone(parent,x,y,w,h,z)` | `{a,n,scr}` | | 400x790 |
| `C.folderSVG(label,w)` / `C.fileSVG(name,color)` / `C.checkSVG(size,color)` | svg markup | | check path class `ck` for draw-on |
| `C.stepCard(parent,x,y,n,title,sub,{w,h})` | `{a,c,tile,num,ck,path}` | flip tile scaleX via cos, swap num/check at half | 400x150 |
| `C.confetti(parent,x,y,n,seed,colors)` | `{a,update(lf)}` | once, at the payoff | |
| `C.wave(parent,w,h,bars,color)` | `{n,update(f,amp)}` | every frame | |
| `C.tornClip(teeth,depth,seed)` | clip-path string | receipts | |
| `C.mix(hexA,hexB,t)` | rgb string | color tweens | |

## Recipes

### A step section (badge -> HUD -> hero -> interaction -> confirm -> exit)
```js
E.scene({ id:'stepN', start:S0, end:S0+150, build(root,S){
  root.style.zIndex = 3; S.cam = E.cam(root);
  S.badge = C.badge(S.cam,540,980,N);
  S.hud = C.hud(S.cam,132,545,{comment:'// you need',words:[{t:'GET'},{t:'THE'},{t:'THING',red:true}],size:120});
  S.win = C.win(S.cam,540,1120,860,600,{title:'App'});
  S.stamp = C.stamp(S.cam,760,1420,'DONE',{size:100,rot:-7});
  E.sfx(S0,'pop',.9); E.sfx(S0+1,'ring',.5); E.sfx(S0+120,'stamp',1);
}, update(lf,f,S){
  C.badgeUpdate(S.badge,lf,{dockAt:26,dx:410,dy:-390,ds:.32});
  S.hud.update(lf-28);
  const w = C.toss(lf-14,{fromY:800,rot0:-6,rot1:0});
  tf(S.win.a,{...w, y:w.y+E.idle(lf,4,3).y});
  S.stamp.update(lf-120); E.camShake(S.cam,lf,[120],11);
  const ex = E.ease.inCubic(E.clamp((lf-142)/8)); tf(S.cam,{y:-ex*500,o:1-ex,blur:ex*8});
}});
```
(If you use camShake and an exit on the same layer, put the exit on an inner `S.out` layer.)

### Fan-out from a container
```js
cards.forEach((c,i)=>{ const L=lf-46-i*2, p=E.spring(L,E.SPR.snappy);
  const ox=originX-g[i].x, oy=originY-g[i].y, arc=Math.sin(E.clamp(p)*Math.PI)*-120;
  tf(c.a,{x:ox*(1-p), y:oy*(1-p)+arc, r:E.lerp(i%2?22:-22,0,p), s:E.lerp(.3,1,p), o:L<0?0:1, lift:E.clamp(1-p)*1.4}); });
```

### Object permanence handoff between scenes
End of scene A: `tf(win.a,{x:lerp(0,250,m), s:lerp(1,.52,m)})` with `m=spring(lf-150,SPR.dock)`.
Start of scene B: build the successor at exactly that position/size and continue (morph height with
`style.height` + `style.top=-h/2`).
