/* Anchor bridge connects the hub to the sandboxed prototype iframe.

   Prototypes render in an iframe without allow-same-origin, so the hub can
   never touch their DOM. But the hub composes the srcDoc, so it appends this
   script, and the two sides speak postMessage:

   hub → prototype
     { eon:1, type:"eon-anchor-mode", on }        toggle pin-placement mode
     { eon:1, type:"eon-anchor-query", targets }   pins to track: [{ key, selector, rel_x, rel_y, text?, heading?, quote?,
                                                   edited? (the prototype changed since), placing? }]
     { eon:1, type:"eon-anchor-deselect" }         drop the text selection (a copy suggestion was sent or cancelled)
     { eon:1, type:"eon-anchor-reveal", id, steps?, ...pin } show + scroll a pin into view
     { eon:1, type:"eon-pin-seek", steps, target }  hidden copies only: does this path reach the pin? (pinPath.js)
     { eon:1, type:"eon-shot", code, scale }         render the viewport to a PNG (code is html-to-image)
     { eon:1, type:"eon-sync", on }                 report what the user does (phone mirror)
     { eon:1, type:"eon-sync-apply", event }        replay what the other screen reported
   prototype → hub
     { eon:1, type:"eon-anchor-ready" }            bridge is live (iframe mounted)
     { eon:1, type:"eon-anchor-click", selector, text, heading, quote?, rel_x, rel_y, x_pct, y_pct, doc_x, doc_y }
     { eon:1, type:"eon-anchor-select", quote, rect, ...the click fields }  text selected outside pin mode ("" when cleared)
     { eon:1, type:"eon-anchor-cancel" }           Esc pressed inside the iframe
     { eon:1, type:"eon-anchor-rects", rects, scroll } key → {x,y,w,h,marks?} | {hidden} | null
     { eon:1, type:"eon-anchor-zoom", delta }      trackpad pinch over the prototype
     { eon:1, type:"eon-shot-result", blob | error }
     { eon:1, type:"eon-sync-event", event }        a tap, typed value, or scroll: { kind, selector, ... }
     { eon:1, type:"eon-frame-pointer" }            any press inside (split view makes this pane active)
     { eon:1, type:"eon-anchor-found" | "eon-anchor-lost" | "eon-anchor-reload", id }  how a reveal went:
                                                   on screen, not reachable, or needs a fresh frame first
     { eon:1, type:"eon-pin-seek-result", found, guess, options }  guess: something like it is there;
                                                   options: what else could be clicked, likeliest first
   click and select carry trail: [{ kind:"click"|"value"|"key", selector, name, value?, key? }], empty when
   the pin is on the page as it opens

   Multi-screen prototypes (stepped flows toggling [hidden] or display:none)
   report anchors on inactive screens as {hidden:true}. The hub draws no pin
   for them. Reveal switches the screen before scrolling.

   A pin belongs to the variation it was placed on, not just the DOM node. A
   stepped popup reuses one title node and swaps its text, so each pin carries
   a fingerprint: the element's own text and the nearest visible heading. When
   the node at the selector no longer matches, the bridge looks for the same
   tag with the same fingerprint elsewhere (edits and reorders move things),
   and otherwise reports {hidden:true}. Pins saved before fingerprints track
   the selector alone, as they always did. Rects are re-sent on DOM changes,
   so a step change needs no scroll to move or hide its pins.

   Copy suggestions pin to selected text. In pin mode a drag
   over text sends the selection as the click's quote; outside pin mode a
   selection is reported so the hub can offer "Suggest copy" next to it. A pin
   with a quote also gets marks: the boxes of that text inside its element,
   which the hub paints as a highlight.

   Rects are iframe CSS pixels (the viewport space); the hub scales them by the
   canvas frame scale. The script is inert until the hub speaks to it.

   Sync only reports trusted events, and replays are synthetic, so a replayed
   tap never echoes back. Scrolls fired by a replay are muted for a moment.

   Trail: the taps and typed values that got the prototype where it is now. A
   pin on something only an interaction opens (a popup, a sheet, a later step)
   carries it, so opening the comment can get back there. Going somewhere and
   back (a popup opened and closed) drops out of the trail. A step finds its
   control by path and name, so it survives edits that move things around.
   Values typed into password fields are never kept.

   Reveal: a pin that is on screen is scrolled to. Otherwise a frame nobody has
   touched replays the steps, and a used one asks to be reloaded first. A pin
   that still isn't there is reported lost, and the hub looks for another way
   to it in a hidden copy (pinPath.js).

   A pin under something else (a page behind an open popup) is hidden too. */

const BRIDGE_SCRIPT = `<script>(function(){
var mode=false,watched=[],queued=false,hl=null,lastSent="",moTimer=0,swallow=false,down=false,downX=0,downY=0,hadSel=false,selTimer=0,selStyle=null;
var trail=[],places={},touched=false,TRAIL_MAX=30,replaying=false,lastLabel=null;
function post(m){
  m.eon=1;
  if(m.type==="eon-anchor-click"||(m.type==="eon-anchor-select"&&m.quote)){prune();m.trail=trail.slice();}
  parent.postMessage(m,"*");
}
/* The page as it stands: its text, what is switched on, and what is filled in.
   Only a checksum is kept. */
var STATES=["class","open","data-state","aria-pressed","aria-selected","aria-checked","aria-expanded"];
function look(){
  var all=document.body.getElementsByTagName("*"),s=document.body.innerText,h=0;
  for(var i=0;i<all.length;i++){
    for(var k=0;k<STATES.length;k++)s+=all[i].getAttribute(STATES[k])||"";
    s+="\\n"+(all[i].type==="checkbox"||all[i].type==="radio"?all[i].checked:typeof all[i].value==="string"?all[i].value:"");
  }
  for(var c=0;c<s.length;c++)h=(h*31+s.charCodeAt(c))|0;
  return s.length+":"+h;
}
/* Back on a page just as it was before (a popup opened and closed): the steps in
   between led nowhere. Runs as a press starts, since a tick box has already
   changed by the time its click arrives. */
function prune(){
  var key=look(),was=places[key];
  if(was&&was.length<=trail.length)trail=was.slice();
  else places[key]=trail.slice();
}
/* One step on the way here. Typing into the same field again replaces its last
   value instead of adding a step per keystroke. */
function record(s){
  var last=trail[trail.length-1];
  touched=true;
  if(s.kind==="value"&&last&&last.kind==="value"&&last.selector===s.selector){last.value=s.value;return;}
  trail.push(s);
  if(trail.length>TRAIL_MAX)trail.shift();
}
function selectorFor(el){
  var parts=[];
  while(el&&el.nodeType===1&&el.tagName!=="BODY"&&el.tagName!=="HTML"){
    var tag=el.tagName.toLowerCase(),i=1,sib=el;
    while((sib=sib.previousElementSibling))if(sib.tagName===el.tagName)i++;
    parts.unshift(tag+":nth-of-type("+i+")");
    el=el.parentElement;
  }
  return parts.join(" > ");
}
/* Paths from selectorFor start at a child of body. Rooting them there keeps the
   path to something that isn't on the page now (a closed popup) from matching
   a lookalike further in. */
function resolve(sel){try{return sel?document.querySelector(sel.indexOf(":nth-of-type")>0?"body > "+sel:sel):null;}catch(e){return null;}}
function norm(s){return String(s||"").slice(0,2000).replace(/\\s+/g," ").trim().slice(0,120);}
var HEAD="h1,h2,h3,h4,h5,h6,[role=heading],[class*=title i],[class*=heading i],[class*=headline i]";
function headingOf(el){
  for(var a=el;a&&a.nodeType===1&&a.tagName!=="HTML";a=a.parentElement){
    try{
      if(a.matches(HEAD)&&shown(a)){var own=norm(a.textContent);if(own)return own;}
      var hs=a.querySelectorAll(HEAD);
      for(var i=0;i<hs.length&&i<40;i++)if(shown(hs[i])){var t=norm(hs[i].textContent);if(t)return t;}
    }catch(e){return "";}
  }
  return "";
}
function matches(el,t){return norm(el.textContent)===t.text&&headingOf(el)===(t.heading||"");}
/* The element a pin belongs to right now. Fingerprinted pins must match the
   variation they were placed on: the node at the selector, else the same tag
   with the same text and heading somewhere else, else nothing. */
function locate(t){
  var el=resolve(t.selector);
  if(typeof t.text!=="string")return el;
  if(el&&matches(el,t))return el;
  if(!t.text)return null;
  var tag=String(t.selector||"").split(" > ").pop().split(":")[0];
  if(!tag)return null;
  var all=document.getElementsByTagName(tag);
  for(var i=0;i<all.length&&i<600;i++)if(all[i]!==el&&shown(all[i])&&matches(all[i],t))return all[i];
  return null;
}
function words(s){return norm(s).replace(/([\\p{Ll}\\p{N}.%)])(?=\\p{Lu})/gu,"$1 ").toLowerCase().replace(/\\p{N}+/gu,"0").split(/[^\\p{L}\\p{N}]+/u).filter(Boolean);}
/* Words two labels share. Numbers count as equal, "invite" as "invites". */
function shared(x,y){
  var left=y.slice(),hits=0;
  x.forEach(function(w){
    for(var i=0;i<left.length;i++)if(left[i]===w||(w.length>3&&left[i].length>3&&(left[i].indexOf(w)===0||w.indexOf(left[i])===0))){hits++;left.splice(i,1);return;}
  });
  return hits;
}
/* Once a prototype was edited, a pin's exact text may be gone (often because the
   comment asked for that). The same place with most of its words left still is
   the pin's place. */
function samePlace(t){
  var want=words(t.text),el=resolve(t.selector);
  if(!el||!want.length||!shown(el))return null;
  var now=words(el.textContent),least=Math.min(now.length,want.length);
  if(!least||shared(want,now)/(least>2?least:Math.max(now.length,want.length))<.75)return null;
  return want.length>4||headingOf(el)===t.heading?el:null;
}
/* Failing that, the same words somewhere else. Only a few of them, under another
   heading, are a guess and not a sure thing. */
function closest(t){
  var el=samePlace(t),want=words(t.text);
  if(el)return{el:el,sure:true};
  if(want.length<2)return null;
  var all=document.getElementsByTagName(t.selector.split(" > ").pop().split(":")[0]),key=want.join(" ");
  for(var i=0;i<all.length&&i<600;i++)if(shown(all[i])&&words(all[i].textContent).join(" ")===key)return{el:all[i],sure:want.length>4};
  return null;
}
/* Where a tracked pin is now. One that was opened after such an edit stays on
   the element it landed on. */
var moved={};
function track(t){
  var el=locate(t)||(t.edited?samePlace(t):null),was=moved[t.key];
  if(el||!was)return el;
  if(!was.isConnected){var c=closest(t);was=c&&(moved[t.key]=c.el);}
  return was;
}
function squash(s){return String(s||"").replace(/\\s+/g," ").trim();}
/* The range of a quote inside an element, matched with whitespace collapsed
   the same way the quote was when it was selected. */
function findQuote(el,quote){
  if(!quote||(el.textContent||"").length>20000)return null;
  var w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT,null),n,chars=[],map=[],gap=true;
  while((n=w.nextNode())){
    var d=n.data;
    for(var i=0;i<d.length;i++){
      var ch=d.charAt(i),sp=/\\s/.test(ch);
      if(sp){if(gap)continue;ch=" ";}
      gap=sp;chars.push(ch);map.push([n,i]);
    }
  }
  var at=chars.join("").indexOf(quote);
  if(at<0)return null;
  var r=document.createRange(),a=map[at],b=map[at+quote.length-1];
  r.setStart(a[0],a[1]);r.setEnd(b[0],b[1]+1);
  return r;
}
function marksOf(el,quote){
  var r=findQuote(el,quote),out=[];
  if(!r)return out;
  var list=r.getClientRects();
  for(var i=0;i<list.length&&out.length<12;i++)if(list[i].width>0&&list[i].height>0)out.push({x:list[i].left,y:list[i].top,w:list[i].width,h:list[i].height});
  return out;
}
/* The selected text as a pin: its smallest containing element, the quote, and
   where the selection starts inside that element. */
function selInfo(){
  var s=window.getSelection&&getSelection();
  if(!s||!s.rangeCount||s.isCollapsed)return null;
  var r=s.getRangeAt(0),q=squash(r.toString());
  if(!q||q.length>400)return null;
  var n=r.commonAncestorContainer,el=n.nodeType===1?n:n.parentElement;
  if(!el||(el.closest&&el.closest("[data-eon-overlay]")))return null;
  var sel=selectorFor(el);
  if(!sel)return null;
  var b=r.getBoundingClientRect(),first=r.getClientRects()[0]||b,er=el.getBoundingClientRect();
  return{selector:sel,text:norm(el.textContent),heading:headingOf(el),quote:q,
    rel_x:er.width?(first.left-er.left)/er.width:.5,rel_y:er.height?(first.top-er.top)/er.height:.5,
    x_pct:innerWidth?first.left/innerWidth*100:0,y_pct:innerHeight?first.top/innerHeight*100:0,
    doc_x:first.left+pageXOffset,doc_y:first.top+pageYOffset,
    rect:{x:b.left,y:b.top,w:b.width,h:b.height}};
}
function reportSelection(){
  selTimer=0;
  if(mode||down)return;
  var info=selInfo();
  if(info){info.type="eon-anchor-select";post(info);}
  else if(hadSel)post({type:"eon-anchor-select",quote:""});
  hadSel=!!info;
}
function queueSelection(){clearTimeout(selTimer);selTimer=setTimeout(reportSelection,180);}
function rectOf(el){var r=el.getBoundingClientRect();return{x:r.left,y:r.top,w:r.width,h:r.height};}
function shown(el){return el.getClientRects().length>0;}
/* Laid out is not the same as seen: a closed modal can sit at opacity 0 or
   visibility hidden, a closed sheet can slide out of a fixed layer, and a
   carousel or list clips what is outside its box. */
function visible(el){
  if(!shown(el))return false;
  try{
    if(getComputedStyle(el).visibility==="hidden")return false;
    var r=el.getBoundingClientRect(),fixed=false;
    for(var a=el;a&&a.nodeType===1&&a!==document.documentElement;a=a.parentElement){
      var s=getComputedStyle(a);
      if(parseFloat(s.opacity)<0.05)return false;
      if(s.position==="fixed")fixed=true;
      if(a!==el&&a!==document.body&&/hidden|clip|auto|scroll/.test(s.overflowX+s.overflowY)){
        var c=a.getBoundingClientRect();
        if(r.right<=c.left||r.left>=c.right||r.bottom<=c.top||r.top>=c.bottom)return false;
      }
    }
    if(fixed&&(r.right<=0||r.bottom<=0||r.left>=innerWidth||r.top>=innerHeight))return false;
  }catch(e){}
  return true;
}
/* Draws something of its own: a fill you can't see through, an image, a blur. */
function paints(el){
  var s=getComputedStyle(el),c=s.backgroundColor,a=/^rgba|\\//.test(c)?parseFloat(c.split(/[,\\/]/).pop()):1;
  return a>.05||s.backgroundImage!=="none"||(s.backdropFilter||"none")!=="none"||/^(IMG|VIDEO|CANVAS|IFRAME)$/.test(el.tagName);
}
/* Where the pin itself sits, not its element, which can be taller than the screen. */
function spotOf(el,t){
  var r=el.getBoundingClientRect(),m=t.quote&&marksOf(el,t.quote)[0];
  return m?{x:m.x+2,y:m.y+m.h/2}:{x:r.left+r.width*(t.rel_x==null?.5:t.rel_x),y:r.top+r.height*(t.rel_y==null?.5:t.rel_y)};
}
/* Something else is drawn over the pin's spot: a popup, its backdrop. */
function covered(el,t){
  var p=spotOf(el,t);
  if(p.x<0||p.y<0||p.x>=innerWidth||p.y>=innerHeight)return false;
  var top=document.elementFromPoint(p.x,p.y);
  if(!top||el.contains(top)||top.contains(el))return false;
  for(var a=top;a&&!a.contains(el);a=a.parentElement)if(paints(a))return true;
  return false;
}
function onScreen(el,t){return visible(el)&&!covered(el,t);}
/* Scroll the boxes around a pin, then the page, until its spot can be seen.
   What is already in view stays where it is. */
function bringIntoView(el,t){
  var off=function(at,from,to){var edge=Math.min(48,(to-from)/4);return at<from+edge||at>to-edge?at-(from+to)/2:0;};
  var fixed=getComputedStyle(el).position==="fixed",p;
  for(var a=el.parentElement;a&&a!==document.body&&a!==document.documentElement;a=a.parentElement){
    var s=getComputedStyle(a),c=a.getBoundingClientRect();
    if(/auto|scroll/.test(s.overflowX+s.overflowY)){p=spotOf(el,t);a.scrollTop+=off(p.y,c.top,c.bottom);a.scrollLeft+=off(p.x,c.left,c.right);}
    if(s.position==="fixed")fixed=true;
  }
  p=spotOf(el,t);
  if(!fixed)scrollBy(off(p.x,0,innerWidth),off(p.y,0,innerHeight));
}
function sendRects(force){
  queued=false;
  var rects={};
  watched.forEach(function(t){
    var el=track(t);
    /* The pin being placed stays put whatever happens around it. */
    var rect=el?((t.placing?shown(el):onScreen(el,t))?rectOf(el):{hidden:true}):(typeof t.text==="string"?{hidden:true}:null);
    if(rect&&!rect.hidden&&t.quote){var marks=marksOf(el,t.quote);if(marks.length)rect.marks=marks;}
    rects[t.key]=rect;
  });
  var scroll={x:pageXOffset,y:pageYOffset},sig=JSON.stringify([rects,scroll]);
  if(!force&&sig===lastSent)return;
  lastSent=sig;
  post({type:"eon-anchor-rects",rects:rects,scroll:scroll});
}
/* Walk hidden ancestors and show them, hiding whichever sibling "screen" was
   visible instead. This supports stepped flows that switch screens with [hidden]
   or inline display:none. */
function forceShow(el){
  for(var a=el;a&&a.nodeType===1;a=a.parentElement){
    if(a.hasAttribute("hidden")){
      var cls=a.classList[0],sibs=a.parentElement?a.parentElement.children:[];
      for(var i=0;i<sibs.length;i++){
        var s=sibs[i];
        if(s===a||s.hasAttribute("hidden"))continue;
        if(cls?s.classList.contains(cls):s.tagName===a.tagName)s.setAttribute("hidden","");
      }
      a.removeAttribute("hidden");
    }else if(a.style.display==="none"){
      a.style.display="";
    }
  }
}
function queueRects(){if(queued||!watched.length)return;queued=true;requestAnimationFrame(function(){sendRects(false);});}
function highlight(el){
  if(!hl){hl=document.createElement("div");hl.setAttribute("data-eon-overlay","");hl.style.cssText="position:fixed;pointer-events:none;z-index:2147483646;border:1.5px solid #7C5CFF;border-radius:4px;background:rgba(124,92,255,.08);transition:all 60ms linear";document.documentElement.appendChild(hl);}
  if(!el){hl.style.display="none";return;}
  var r=el.getBoundingClientRect();
  hl.style.display="block";hl.style.left=r.left+"px";hl.style.top=r.top+"px";hl.style.width=r.width+"px";hl.style.height=r.height+"px";
}
function onMove(e){if(!mode)return;highlight(e.target===document.documentElement||e.target===document.body?null:e.target);}
/* Pin mode: releasing after a drag over text pins the selection, and the click
   that follows the release is not a second pin. A press that barely moved is
   a plain pin, even if it caught a character on the way. */
function onUp(e){
  if(!mode||replaying)return;
  if(Math.abs(e.clientX-downX)+Math.abs(e.clientY-downY)<8){
    var s=window.getSelection&&getSelection();
    if(s&&!s.isCollapsed)s.removeAllRanges();
    return;
  }
  var info=selInfo();
  if(!info)return;
  swallow=true;
  info.type="eon-anchor-click";delete info.rect;
  post(info);
}
function onClick(e){
  if(!mode||replaying)return;
  e.preventDefault();e.stopPropagation();
  if(swallow){swallow=false;return;}
  var el=e.target===document.documentElement?document.body:e.target;
  var r=el.getBoundingClientRect();
  post({type:"eon-anchor-click",selector:selectorFor(el),text:norm(el.textContent),heading:headingOf(el),
    rel_x:r.width?(e.clientX-r.left)/r.width:.5,rel_y:r.height?(e.clientY-r.top)/r.height:.5,
    x_pct:innerWidth?e.clientX/innerWidth*100:0,y_pct:innerHeight?e.clientY/innerHeight*100:0,
    doc_x:e.pageX,doc_y:e.pageY});
}
function onKey(e){if(mode&&e.key==="Escape")post({type:"eon-anchor-cancel"});}
function setMode(on){
  mode=on;
  document.documentElement.style.cursor=on?"crosshair":"";
  /* Text stays selectable while pinning, even where the prototype turns it off. */
  if(on&&!selStyle){selStyle=document.createElement("style");selStyle.setAttribute("data-eon-overlay","");selStyle.textContent="*{-webkit-user-select:text!important;user-select:text!important}";document.documentElement.appendChild(selStyle);}
  else if(!on&&selStyle){selStyle.remove();selStyle=null;}
  if(!on)highlight(null);
}
/* Last resort for a pin no click leads to: show its hidden screen by hand. */
function force(m){
  var el=locate(m)||resolve(m.selector);
  if(!el)return null;
  if(!shown(el))forceShow(el);
  el=locate(m);
  return el&&shown(el)?el:null;
}
/* "ready" is posted before the prototype's own load handlers run. */
function whenLoaded(cb){
  var done=false;
  function go(){if(!done){done=true;setTimeout(cb,60);}}
  if(document.readyState==="complete")go();else{addEventListener("load",go);setTimeout(go,2500);}
}
/* Calls back once the page has stopped changing for a moment. */
function settle(cb){
  var quiet=setTimeout(end,70),cap=setTimeout(end,500),mo=new MutationObserver(function(){clearTimeout(quiet);quiet=setTimeout(end,70);});
  function end(){clearTimeout(quiet);clearTimeout(cap);mo.disconnect();cb();}
  mo.observe(document.documentElement,{subtree:true,childList:true,attributes:true,characterData:true});
}
/* Calls back with the pin's element once it is on screen. After ms without it,
   calls back with nothing but a guess, if there is one. */
function find(t,ms,cb){
  var end=Date.now()+ms;
  (function look(){
    var near=null,el=locate(t);
    if(!el&&(near=closest(t))&&(near.sure||t.guess))el=near.el;
    if(el&&shown(el)&&!onScreen(el,t))bringIntoView(el,t);
    if(el&&onScreen(el,t))cb(el);
    else if(Date.now()<end)setTimeout(look,50);
    else cb(null,near&&!near.sure&&onScreen(near.el,t)?near.el:null);
  })();
}
var CONTROL="a,button,summary,select,input,textarea,label,[role=button],[role=link],[role=tab],[role=menuitem],[role=option],[role=switch],[role=checkbox],[role=radio],[onclick]";
var PRESS="button,a[href],summary,label,input[type=checkbox],input[type=radio],[role=button],[role=link],[role=tab],[role=menuitem],[role=option],[role=switch],[role=checkbox],[role=radio],[onclick]";
/* What a control is called: its label, text, or placeholder. */
function nameOf(el){
  var c=el.closest&&el.closest(CONTROL)||el,get=function(k){return c.getAttribute&&c.getAttribute(k);};
  return norm(get("aria-label")||c.textContent||(c.labels&&c.labels[0]&&c.labels[0].textContent)||get("title")||get("placeholder")||get("name")||"").slice(0,80);
}
/* Everything that can be clicked right now and stays inside the prototype. With
   something open over the page, what is further down the page is behind it too. */
function controls(){
  var all=document.body.getElementsByTagName("*"),out=[],label=null,behind=false;
  for(var i=0;i<all.length&&out.length<200;i++){
    var el=all[i];
    if(el.disabled||(label&&label.contains(el)))continue;
    /* Cards and rows with a click handler: the outermost thing with a hand cursor. */
    if(!el.matches(PRESS)&&(getComputedStyle(el).cursor!=="pointer"||getComputedStyle(el.parentElement).cursor==="pointer"))continue;
    if(/^(?!javascript:)([a-z][a-z+.-]*:|\\/\\/)/i.test(el.getAttribute("href")||"")||!visible(el))continue;
    if(covered(el,{})){behind=true;continue;}
    if(el.tagName==="LABEL")label=el;
    out.push(el);
  }
  return behind?out.filter(function(el){var r=el.getBoundingClientRect();return r.top<innerHeight&&r.bottom>0;}):out;
}
/* The control a step means: the one at its path if it is still called the same,
   else another with that name, else whatever is at the path. */
function stepTarget(s){
  if(s.selector==="body")return document.body;
  var el=resolve(s.selector);
  if(!s.name||(el&&shown(el)&&nameOf(el)===s.name))return el;
  var list=controls();
  for(var i=0;i<list.length;i++)if(nameOf(list[i])===s.name)return list[i];
  return el;
}
/* Replays steps one at a time. Each control gets about a second to appear. */
function runSteps(steps,done){
  var i=0;
  (function next(){
    var s=steps[i++],tries=0;
    replaying=!!s;
    if(!s){done();return;}
    (function attempt(){
      var el=stepTarget(s);
      if(!el&&tries++<25){setTimeout(attempt,40);return;}
      if(el){prune();record(s);press(el,s);}
      settle(next);
    })();
  })();
}
/* How much two labels have in common, 0 to 1. */
function alike(a,b){
  var x=words(a),y=words(b);
  return x.length&&y.length?2*shared(x,y)/(x.length+y.length):0;
}
/* How much of path b path a follows from the top, 0 to 1. */
function near(a,b){
  var x=a.split(" > "),y=b.split(" > "),n=0;
  while(n<x.length&&x[n]===y[n])n++;
  return n/y.length;
}
/* Clicks that might lead to a pin, likeliest first: a control named like the
   pin's heading or text, then one of each kind, those close to the pin ahead. */
function options(t){
  var kinds={};
  return controls().map(function(el){
    var name=nameOf(el),kind=el.tagName+(el.getAttribute("class")||"")+Array.prototype.map.call(el.attributes,function(a){return a.name;});
    var nth=kinds[kind]=(kinds[kind]||0)+1,opens=el.hasAttribute("aria-haspopup")||el.getAttribute("aria-expanded")==="false";
    var at=stepSelector(el),score=Math.max(alike(name,t.heading),alike(name,t.text)*.6,.3/nth);
    return{kind:"click",selector:at,name:name,score:score+near(at,t.selector)*.2+(opens?.1:0)};
  }).sort(function(a,b){return b.score-a.score;}).slice(0,40);
}
function stepSelector(t){return t===document.body||t===document.documentElement?"body":selectorFor(t);}
/* The trail records what a person does: trusted taps, typed values, and
   Enter or Escape. A label tap also clicks its control; that echo is skipped,
   since replaying the label click produces it again. */
function onTrailClick(e){
  var t=e.target;
  if(mode||replaying||!e.isTrusted||!t||t.nodeType!==1||(t.closest&&t.closest("[data-eon-overlay]")))return;
  if(lastLabel&&lastLabel.control===t&&Date.now()-lastLabel.at<100){lastLabel=null;return;}
  var lab=t.closest&&t.closest("label");
  lastLabel=lab&&lab.control?{control:lab.control,at:Date.now()}:null;
  record({kind:"click",selector:stepSelector(t),name:nameOf(t)});
}
function onTrailValue(e){
  var el=e.target;
  if(mode||replaying||!e.isTrusted||!el||el.nodeType!==1||el.type==="checkbox"||el.type==="radio"||!("value" in el))return;
  if(e.type==="change"&&el.tagName!=="SELECT")return;
  /* Never keep a secret: a stand-in is enough to get past the field. */
  var secret=el.type==="password"||/password|one-time-code|^cc-/.test(el.getAttribute("autocomplete")||"");
  record({kind:"value",selector:selectorFor(el),name:nameOf(el),value:secret?"placeholder":String(el.value).slice(0,200)});
}
function onTrailKey(e){
  if(mode||replaying||!e.isTrusted||(e.key!=="Enter"&&e.key!=="Escape"&&e.key!==" "))return;
  var t=e.target&&e.target.nodeType===1?e.target:document.body;
  prune();
  /* Space presses a control, which arrives as its own click. */
  if(e.key!==" ")record({kind:"key",selector:stepSelector(t),key:e.key});
}
addEventListener("message",function(e){
  var m=e.data;
  if(!m||m.eon!==1)return;
  if(m.type==="eon-anchor-mode")setMode(!!m.on);
  else if(m.type==="eon-anchor-query"){watched=Array.isArray(m.targets)?m.targets.filter(function(t){return t&&t.key&&t.selector;}):[];sendRects(true);}
  else if(m.type==="eon-anchor-deselect"){var s=window.getSelection&&getSelection();if(s)s.removeAllRanges();}
  else if(m.type==="eon-anchor-reveal"){
    var tell=function(type){post({type:type,id:m.id});};
    var arrive=function(el){
      if(!el){tell("eon-anchor-lost");return;}
      if(locate(m)!==el)moved[m.id]=el;
      bringIntoView(el,m);tell("eon-anchor-found");queueRects();
    };
    if(!m.selector){
      /* Nothing to find, only a spot on the page as it opens. */
      if(m.steps&&touched){tell("eon-anchor-reload");return;}
      if(typeof m.doc_x==="number")scrollTo(m.doc_x-innerWidth/2,m.doc_y-innerHeight/2);
      tell("eon-anchor-found");return;
    }
    if(m.force){arrive(force(m));return;}
    find(m,0,function(el){
      if(el)arrive(el);
      else if(!m.steps)whenLoaded(function(){find(m,250,arrive);});
      else if(touched)tell("eon-anchor-reload");
      else whenLoaded(function(){runSteps(m.steps,function(){find(m,900,arrive);});});
    });
  }
  else if(m.type==="eon-pin-seek")whenLoaded(function(){
    runSteps(m.steps,function(){find(m.target,m.ms,function(el,guess){
      post({type:"eon-pin-seek-result",found:!!el,guess:!!guess,options:el?[]:options(m.target)});
    });});
  });
  else if(m.type==="eon-shot"){
    var fail=function(err){post({type:"eon-shot-result",error:String(err&&err.message||err)});};
    try{
      if(!window.htmlToImage)(new Function(m.code))();
      window.htmlToImage.toBlob(document.documentElement,{width:innerWidth,height:innerHeight,pixelRatio:m.scale||2,
        filter:function(n){return !(n.hasAttribute&&n.hasAttribute("data-eon-overlay"));}})
        .then(function(blob){if(blob)post({type:"eon-shot-result",blob:blob});else fail("empty image");},fail);
    }catch(err){fail(err);}
  }
  else if(m.type==="eon-sync")sync=!!m.on;
  else if(m.type==="eon-sync-apply"){
    /* Taps mirrored from the phone count toward the trail too. */
    var ev=m.event,on=ev&&ev.kind!=="scroll"&&resolve(ev.selector);
    if(on&&!mode){prune();record({kind:ev.kind,selector:ev.selector,name:nameOf(on),value:on.type==="password"?"placeholder":ev.value});}
    replay(ev);
  }
});
var sync=false,quiet={},scrollTimers={};
function report(ev){if(sync)post({type:"eon-sync-event",event:ev});}
function onSyncClick(e){
  if(!sync||mode||!e.isTrusted||!e.target||e.target.nodeType!==1)return;
  report({kind:"click",selector:selectorFor(e.target)});
}
function onSyncValue(e){
  var el=e.target;
  if(!sync||!e.isTrusted||!el||el.type==="checkbox"||el.type==="radio")return;
  if(e.type==="change"&&el.tagName!=="SELECT")return;
  report({kind:"value",selector:selectorFor(el),value:el.value});
}
function onSyncScroll(e){
  if(!sync)return;
  var root=document.scrollingElement||document.documentElement;
  var el=e.target===document?root:e.target,key=el===root?"":selectorFor(el);
  if((quiet[key]||0)>Date.now())return;
  clearTimeout(scrollTimers[key]);
  scrollTimers[key]=setTimeout(function(){report({kind:"scroll",selector:key,x:el.scrollLeft,y:el.scrollTop});},60);
}
function replay(ev){
  if(!ev)return;
  if(ev.kind==="scroll"){
    var target=ev.selector?resolve(ev.selector):(document.scrollingElement||document.documentElement);
    if(target){quiet[ev.selector]=Date.now()+300;target.scrollTo(ev.x||0,ev.y||0);}
    return;
  }
  var el=resolve(ev.selector);
  if(el)press(el,ev);
}
/* What a person would have done to el: typed, pressed a key, or tapped. */
function press(el,ev){
  if(ev.kind==="key"){
    var k={key:ev.key,code:ev.key,bubbles:true,cancelable:true};
    el.dispatchEvent(new KeyboardEvent("keydown",k));
    el.dispatchEvent(new KeyboardEvent("keyup",k));
    return;
  }
  if(ev.kind==="value"){
    el.value=ev.value;
    el.dispatchEvent(new Event("input",{bubbles:true}));
    el.dispatchEvent(new Event("change",{bubbles:true}));
    return;
  }
  var r=el.getBoundingClientRect(),o={bubbles:true,cancelable:true,view:window,clientX:r.left+r.width/2,clientY:r.top+r.height/2};
  try{el.dispatchEvent(new PointerEvent("pointerdown",o));}catch(err){}
  el.dispatchEvent(new MouseEvent("mousedown",o));
  try{el.dispatchEvent(new PointerEvent("pointerup",o));}catch(err){}
  el.dispatchEvent(new MouseEvent("mouseup",o));
  el.dispatchEvent(new MouseEvent("click",o));
}
function onWheel(e){
  if(!e.ctrlKey&&!e.metaKey)return;
  e.preventDefault();
  post({type:"eon-anchor-zoom",delta:e.deltaY});
}
addEventListener("wheel",onWheel,{passive:false,capture:true});
addEventListener("pointerdown",function(e){if(e.isTrusted&&!mode&&!replaying)prune();down=true;swallow=false;downX=e.clientX;downY=e.clientY;post({type:"eon-frame-pointer"});},true);
addEventListener("pointerup",function(){down=false;if(!mode)queueSelection();},true);
addEventListener("pointercancel",function(){down=false;},true);
addEventListener("mouseup",onUp,true);
document.addEventListener("selectionchange",function(){if(!mode)queueSelection();});
addEventListener("scroll",function(){if(hadSel)queueSelection();},true);
addEventListener("click",onClick,true);
addEventListener("click",onSyncClick,true);
addEventListener("click",onTrailClick,true);
addEventListener("input",onTrailValue,true);
addEventListener("change",onTrailValue,true);
addEventListener("keydown",onTrailKey,true);
addEventListener("input",onSyncValue,true);
addEventListener("change",onSyncValue,true);
addEventListener("scroll",onSyncScroll,true);
addEventListener("mousemove",onMove,true);
addEventListener("keydown",onKey,true);
addEventListener("scroll",queueRects,true);
addEventListener("resize",queueRects);
addEventListener("load",queueRects);
addEventListener("transitionend",queueRects,true);
addEventListener("animationend",queueRects,true);
/* A step change swaps text or nodes without scrolling, so DOM changes re-check
   the pins too. Batched, and the hub's own overlays don't count. */
if(window.MutationObserver)new MutationObserver(function(list){
  if(moTimer||!watched.length)return;
  for(var i=0;i<list.length;i++){
    var n=list[i].target;
    if(n.nodeType===1&&n.hasAttribute("data-eon-overlay"))continue;
    moTimer=setTimeout(function(){moTimer=0;queueRects();},80);
    return;
  }
}).observe(document.documentElement,{subtree:true,childList:true,characterData:true,attributes:true});
post({type:"eon-anchor-ready"});
})();</script>`;

/* Full view on touch: a quick double-tap on anything that isn't a control asks
   the hub to leave. Taps on buttons, links, and fields are the prototype's own,
   so tapping a control twice fast never exits. manipulation keeps the browser
   from zooming on the same gesture. */
const FULL_EXIT_SCRIPT = `<script>(function(){
var last=0,lx=0,ly=0,CONTROLS="a,button,input,select,textarea,label,summary,[role=button],[role=link],[role=tab],[role=switch],[role=checkbox],[role=radio],[role=slider],[onclick],[contenteditable=true]";
document.documentElement.style.touchAction="manipulation";
addEventListener("pointerup",function(e){
  if(e.target&&e.target.closest&&e.target.closest(CONTROLS)){last=0;return;}
  var now=Date.now();
  if(now-last<350&&Math.abs(e.clientX-lx)<40&&Math.abs(e.clientY-ly)<40){last=0;parent.postMessage({eon:1,type:"eon-full-exit"},"*");return;}
  last=now;lx=e.clientX;ly=e.clientY;
},true);
})();</script>`;

export function injectFullViewExit(html) {
  if (!html) return html;
  if (/<\/body>/i.test(html)) return html.replace(/<\/body>/i, () => `${FULL_EXIT_SCRIPT}</body>`);
  return html + FULL_EXIT_SCRIPT;
}

export function injectAnchorBridge(html) {
  if (!html) return html;
  if (/<\/body>/i.test(html)) return html.replace(/<\/body>/i, () => `${BRIDGE_SCRIPT}</body>`);
  return html + BRIDGE_SCRIPT;
}

// A message really coming from our bridge inside the given iframe.
export function isBridgeMessage(event, iframe) {
  return Boolean(event.data && event.data.eon === 1 && iframe && event.source === iframe.contentWindow);
}

// Does an anchor belong to the canvas state currently on screen?
export function anchorMatchesState(anchor, viewport, args, theme) {
  if (!anchor) return false;
  if (anchor.viewport !== viewport || anchor.theme !== theme) return false;
  const a = anchor.args || {};
  const b = args || {};
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((key) => String(a[key]) === String(b[key]));
}

// Pin position in iframe CSS pixels: the pin's tracked rect + stored offset,
// else the stored document point shifted by the prototype's current scroll,
// else the stored viewport percentages (pre-scroll-capture pins).
// An anchor on a hidden screen with {hidden:true} gets no pin. Jumping
// to its comment switches the prototype to that screen first.
export function anchorPoint(anchor, tracked, vpWidth, vpHeight, scroll) {
  const rect = anchor?.selector ? tracked : null;
  if (rect?.hidden) return null;
  // A pin on selected text sits at the start of that text.
  if (rect?.marks?.length) return { x: rect.marks[0].x + 2, y: rect.marks[0].y, tracked: true };
  if (rect) return { x: rect.x + rect.w * (anchor.rel_x ?? 0.5), y: rect.y + rect.h * (anchor.rel_y ?? 0.5), tracked: true };
  if (Number.isFinite(anchor?.doc_x) && Number.isFinite(anchor?.doc_y) && scroll) {
    return { x: anchor.doc_x - scroll.x, y: anchor.doc_y - scroll.y, tracked: false };
  }
  if (Number.isFinite(anchor?.x_pct)) return { x: (anchor.x_pct / 100) * vpWidth, y: (anchor.y_pct / 100) * vpHeight, tracked: false };
  return null;
}

// Human label for the state a pin was placed in, e.g. "Mobile · empty · light".
// What the bridge needs to track one pin. `key` names its rect in the reply.
// Pins saved before fingerprints carry no text and track the selector alone.
export function anchorTarget(key, anchor) {
  if (!anchor?.selector) return null;
  return {
    key, selector: anchor.selector, rel_x: anchor.rel_x, rel_y: anchor.rel_y,
    ...(typeof anchor.text === "string" ? { text: anchor.text, heading: anchor.heading || "" } : {}),
    ...(anchor.quote ? { quote: anchor.quote } : {}),
  };
}

// The taps and typed values that led to a pin, as { trail } to spread into an
// anchor. They come from inside the prototype, so only the known fields are kept.
export function trailOf(source) {
  if (!Array.isArray(source?.trail)) return {};
  const trail = source.trail
    .filter((step) => step && typeof step.selector === "string" && ["click", "value", "key"].includes(step.kind))
    .slice(-30)
    .map((step) => ({
      kind: step.kind, selector: step.selector.slice(0, 600),
      ...(step.name ? { name: String(step.name).slice(0, 80) } : {}),
      ...(step.kind === "value" ? { value: String(step.value ?? "").slice(0, 200) } : {}),
      ...(step.kind === "key" ? { key: step.key === "Escape" ? "Escape" : "Enter" } : {}),
    }));
  return { trail };
}

// A reply is anchored to a comment instead of the prototype: { reply_to, via }.
// Groups replies under their comment, so only comments are listed, numbered, and
// pinned. One whose comment was deleted stands on its own.
export function threadComments(comments) {
  const ids = new Set(comments.map((comment) => comment.id));
  const replies = {};
  const threads = comments.flatMap((comment) => {
    const { reply_to: parent, via } = comment.anchor || {};
    if (!parent) return [comment];
    const reply = { ...comment, anchor: null, via };
    if (!ids.has(parent)) return [reply];
    (replies[parent] ||= []).push(reply);
    return [];
  });
  return threads.map((comment) => (replies[comment.id] ? { ...comment, replies: replies[comment.id] } : comment));
}

// The comment text a copy suggestion carries when it has no note of its own.
export function suggestionBody(anchor) {
  return `“${anchor.quote}” → “${anchor.suggestion}”`;
}

export function anchorStateLabel(anchor) {
  if (!anchor) return "";
  const parts = [anchor.viewport && anchor.viewport[0].toUpperCase() + anchor.viewport.slice(1)];
  Object.values(anchor.args || {}).forEach((value) => parts.push(String(value)));
  if (anchor.theme) parts.push(anchor.theme);
  return parts.filter(Boolean).join(" · ");
}
