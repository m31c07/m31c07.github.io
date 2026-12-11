import { gameConfig } from '../config/gameConfig.js';
import { CanvasControls } from './CanvasControls.js';
import WebGLRenderer from '../renderers/WebGLRenderer.js';

// A spatial lookup is derived once per generated galaxy, not saved.
const indexes=new WeakMap();
function indexFor(stars){
  if(indexes.has(stars))return indexes.get(stars);
  const cell=512,buckets=new Map();
  for(const s of stars){
    const key=Math.floor(s.x/cell)+':'+Math.floor(s.y/cell);
    if(!buckets.has(key))buckets.set(key,[]);
    buckets.get(key).push(s);
  }
  const query=(l,t,r,b)=>{
    const x0=Math.floor(l/cell),x1=Math.floor(r/cell),y0=Math.floor(t/cell),y1=Math.floor(b/cell);
    if((x1-x0+1)*(y1-y0+1)>buckets.size*2)return stars;
    const list=[];
    for(let x=x0;x<=x1;x++)for(let y=y0;y<=y1;y++){
      const group=buckets.get(x+':'+y);if(group)list.push(...group);
    }
    return list;
  };
  indexes.set(stars,query);return query;
}
const colors={owned:[.35,.83,1,1],surveyed:[.52,.70,.91,1],planned:[.76,.59,.28,1],neutral:[.36,.40,.46,1],capital:[.98,.85,.48,1]};
export function renderGalaxy(canvas,stars,engine,onStarClick,initialId=0){
  const renderer=new WebGLRenderer(canvas),query=indexFor(stars);
  let selected=initialId,dirty=true,revision=-1,last=null,frame=0,closed=false;
  const overlay=document.createElement('canvas');
  overlay.id='labels-overlay';overlay.style.cssText='position:fixed;inset:0;pointer-events:none';
  document.body.append(overlay);const ctx=overlay.getContext('2d');
  const {width,height}=gameConfig.galaxy.mapSize;
  const controls=new CanvasControls(canvas,stars,{
    renderer,width,height,cameraKey:'galaxyCamera',
    panBounds:{centerX:width/2,centerY:height/2,limit:gameConfig.galaxy.outerRadius},
    zoomLimits:gameConfig.ui.zoomLimits,
    onStarClick:star=>{selected=star.id;dirty=true;onStarClick?.(star);},
    onEmptySpaceClick:()=>{}
  });
  // CanvasControls uses its own star hit test. Replace the full scan with
  // a local query and nearest selection in a 12px tap radius.
  controls._checkStarHit=(x,y)=>{
    const scale=controls.getCameraState().scale;
    const radius=Math.min(200,12/scale);
    let best=null,d2=radius*radius;
    for(const s of query(x-radius,y-radius,x+radius,y+radius)){
      const d=(s.x-x)**2+(s.y-y)**2;if(d<d2){best=s;d2=d;}
    }
    return best;
  };
  function resize(){
    canvas.width=innerWidth;canvas.height=innerHeight;renderer.setSize(canvas.width,canvas.height);
    overlay.width=canvas.width;overlay.height=canvas.height;dirty=true;
  }
  function draw(){
    const {offsetX,offsetY,scale}=controls.getCameraState();
    if(engine.revision!==revision){revision=engine.revision;dirty=true;}
    if(!last||last.offsetX!==offsetX||last.offsetY!==offsetY||last.scale!==scale){dirty=true;last={offsetX,offsetY,scale};}
    if(!dirty)return;dirty=false;
    const w=canvas.width,h=canvas.height;
    const l=-offsetX/scale,t=-offsetY/scale,r=l+w/scale,b=t+h/scale;
    const margin=220;
    const visible=query(l-margin,t-margin,r+margin,b+margin).filter(s=>s.x>=l-margin&&s.x<=r+margin&&s.y>=t-margin&&s.y<=b+margin);
    const meta=engine.preview(selected), selectedIds=meta?.distances;
    const lines=[],sectorLines=[],verts=[],cols=[],sizes=[];
    const linkZoom=scale>gameConfig.ui.hyperlaneZoomHideThreshold;
    for(const s of visible){
      const inSelection=selectedIds?.has(s.id);
      if(linkZoom||inSelection){
        for(const n of s.connections){
          if(n<=s.id)continue;const other=stars[n];if(!other)continue;
          if(inSelection&&selectedIds.has(n))sectorLines.push(s.x,s.y,other.x,other.y);
          else if(linkZoom)lines.push(s.x,s.y,other.x,other.y);
        }
      }
      const st=engine.status(s.id),assigned=engine.meta(s.id);
      const capital=meta?.capital===s.id||(scale>=.2&&assigned?.capital===s.id);
      const color=capital?colors.capital:st===2?colors.owned:st===1?colors.surveyed:inSelection?colors.planned:assigned?[.29,.40,.48,1]:colors.neutral;
      verts.push(s.x,s.y);cols.push(...color);
      sizes.push(capital?Math.max(4,Math.min(16,7*scale)):Math.max(inSelection?3:1,Math.min(10,4*scale)));
    }
    const scene={objects:[]};
    function lineBatch(vertices,color){if(vertices.length)scene.objects.push({type:'lineBatch',vertices,vertexCount:vertices.length/2,drawMode:renderer.gl.LINES,color});}
    lineBatch(lines,[.20,.24,.31,1]);lineBatch(sectorLines,[.86,.64,.27,1]);
    if(verts.length)scene.objects.push({type:'pointBatch',vertices:verts,colors:cols,sizes,vertexCount:verts.length/2});
    const s=stars[selected];if(s){
      const ring=[],rad=12/scale;
      for(let i=0;i<32;i++){
        const a=i/32*Math.PI*2,c=(i+1)/32*Math.PI*2;
        ring.push(s.x+Math.cos(a)*rad,s.y+Math.sin(a)*rad,s.x+Math.cos(c)*rad,s.y+Math.sin(c)*rad);
      }
      lineBatch(ring,[1,1,1,1]);
    }
    renderer.setCamera(new Float32Array([2/w,0,0,0,0,-2/h,0,0,0,0,1,0,-1,1,0,1]),new Float32Array([scale,0,0,0,0,scale,0,0,0,0,1,0,offsetX,offsetY,0,1]));
    renderer.render(scene);
    ctx.clearRect(0,0,w,h);ctx.font='12px Arial';ctx.textBaseline='middle';
    let count=0;
    for(const star of visible){
      const isCapital=meta?.capital===star.id||(scale>=.2&&engine.meta(star.id)?.capital===star.id);
      const selectedLabel=star.id===selected||meta?.capital===star.id;
      if(!selectedLabel&&(!gameConfig.ui.showStarLabels||scale<1.6||count>=400))continue;
      const x=star.x*scale+offsetX,y=star.y*scale+offsetY;
      if(x<0||x>w||y<0||y>h)continue;
      const label=(isCapital?'★ ':'')+star.name+(selectedLabel&&star.id===meta?.capital?' · столица':'');
      ctx.fillStyle='#06101b';ctx.fillText(label,x+10,y-9);
      ctx.fillStyle=isCapital?'#f9da7a':star.id===selected?'#fff':'#c6d1e0';ctx.fillText(label,x+9,y-10);count++;
    }
  }
  function loop(){if(closed)return;draw();frame=requestAnimationFrame(loop);}
  resize();window.addEventListener('resize',resize);frame=requestAnimationFrame(loop);
  return {draw,cleanup(){closed=true;cancelAnimationFrame(frame);window.removeEventListener('resize',resize);controls.destroy();renderer.cleanup();overlay.remove();window.actionButtons=[];}};
}
