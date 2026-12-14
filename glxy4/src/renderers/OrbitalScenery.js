// Orbital scenery shares StarSystemView's coordinates and clock. No per-rock
// simulation state, geometry allocations or GPU uploads in the frame loop.
const TAU = Math.PI * 2;
const BELT_POINTS = 360;
const RING_PROFILE_SIZE = 256;
const VERTEX_HEADER = 'attribute vec4 aData; uniform mat4 uProj,uView;';
const RING_VERT = VERTEX_HEADER + 
  'uniform vec2 uCenter; uniform float uRadius,uOuter; varying mediump vec2 vP;'+
  'void main(){vP=aData.xy*uOuter;gl_Position=uProj*uView*vec4(uCenter+vP*uRadius,0.,1.);}';
const RING_FRAG = [
  '#ifdef GL_FRAGMENT_PRECISION_HIGH',
  'precision highp float;',
  '#else',
  'precision mediump float;',
  '#endif',
  'uniform sampler2D uProfile; uniform vec2 uBounds; uniform vec3 uLight;',
  'uniform float uTilt,uAspect,uFade,uPixel; varying mediump vec2 vP;',
  'void main(){',
  ' float c=cos(uTilt),s=sin(uTilt);',
  ' vec2 q=vec2(c*vP.x+s*vP.y,-s*vP.x+c*vP.y);',
  ' float planeY=q.y/uAspect;',
  ' float dist=length(vec2(q.x,planeY));',
  ' float t=(dist-uBounds.x)/(uBounds.y-uBounds.x);',
  ' vec4 band=texture2D(uProfile,vec2(t,.5));',
  ' float footprint=uPixel*length(vec2(q.x,planeY/uAspect))/max(.001,dist);',
  ' float edge=smoothstep(-footprint,footprint,dist-uBounds.x)*(1.-smoothstep(-footprint,footprint,dist-uBounds.y));',
  ' float z=-planeY*sqrt(1.-uAspect*uAspect);',
  ' float limb=z<0.?smoothstep(1.-uPixel,1.+uPixel,length(vP)):1.;',
  ' if(edge*limb<.004)discard;',
  ' vec3 ringPos=vec3(vP,z);',
  ' float along=dot(ringPos,uLight);',
  ' float ray=length(ringPos-along*uLight);',
  ' float shadow=along<0.?mix(.12,1.,smoothstep(.88,1.08,ray)):1.;',
  ' gl_FragColor=vec4(band.rgb*shadow*.77,band.a*uFade*edge*limb);',
  '}'
].join('\n');
const BELT_VERT = VERTEX_HEADER + [
  'uniform vec2 uCenter,uRadii; uniform vec4 uPhase;',
  'uniform float uZoom; varying float vTone;',
  'void main(){',
  ' float group=aData.z;',
  ' float phase=group<.5?uPhase.x:group<1.5?uPhase.y:group<2.5?uPhase.z:uPhase.w;',
  ' float angle=aData.y+phase;',
  ' float r=mix(uRadii.x,uRadii.y,aData.x);',
  ' vec2 p=uCenter+vec2(cos(angle),sin(angle)*.5)*r;',
  ' gl_Position=uProj*uView*vec4(p,0.,1.);',
  ' vTone=aData.w;',
  ' gl_PointSize=clamp(.65+aData.w*1.35+uZoom*.55,1.,4.);',
  '}'
].join('\n');
const BELT_FRAG = [
  'precision mediump float; varying float vTone; uniform float uOpacity;',
  'void main(){',
  ' vec2 p=gl_PointCoord*2.-1.;',
  ' vec2 q=vec2(p.x*.96+p.y*.23,p.y*1.15);',
  ' float a=1.-smoothstep(.26,1.,dot(q,q));',
  ' float shade=mix(.55,1.,smoothstep(-.75,.65,-p.x-.45*p.y));',
  ' vec3 color=mix(vec3(.29,.29,.30),vec3(.60,.57,.53),vTone)*shade;',
  ' gl_FragColor=vec4(color,a*(.31+vTone*.23)*uOpacity);',
  '}'
].join('\n');
// Pixel coverage matters more than raw camera scale: the same system
// can fit into a much smaller map on a phone. Keep its unresolved belt soft.
const DUST_VERT = VERTEX_HEADER + [
  'uniform vec2 uCenter; uniform float uRadius;',
  'varying vec2 vP;',
  'void main(){vP=aData.xy*1.14;',
  ' gl_Position=uProj*uView*vec4(uCenter+vP*vec2(uRadius,uRadius*.5),0.,1.);}',
].join('\n');
const DUST_FRAG = [
  'precision mediump float; varying vec2 vP; uniform float uWidth,uOpacity;',
  'void main(){',
  ' float d=abs(length(vP)-1.);',
  ' if(d>uWidth)discard;',
  ' float grain=.8+.13*sin(vP.x*17.+vP.y*9.)+.07*sin(vP.y*31.-vP.x*14.);',
  ' float dust=(1.-smoothstep(uWidth*.19,uWidth,d))*grain;',
  ' gl_FragColor=vec4(.53,.56,.58,.40*dust*uOpacity);',
  '}'
].join('\n');
const RATE = [1.24, 1.07, .94, .81];
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const rng = seed => () => ((seed = (Math.imul(seed,1664525) + 1013904223) >>> 0) / 4294967296);

function buildProgram(gl, vs, fs, names) {
  const compiled = [];
  const program = gl.createProgram();
  try {
    for (const [type, source] of [[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]]) {
      const shader = gl.createShader(type);
      compiled.push(shader);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    return {program, attribute:gl.getAttribLocation(program,'aData'), u:Object.fromEntries(names.map(k=>[k,gl.getUniformLocation(program,k)]))};
  } catch (e) {
    gl.deleteProgram(program);
    throw e;
  } finally {
    for (const shader of compiled) gl.deleteShader(shader);
  }
}
function geometry(gl,data) {
  const buffer=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
  return buffer;
}
function makeProfile(gl,ring) {
  const rgba = new Uint8Array(RING_PROFILE_SIZE * 4);
  const stripes = ring.ringData || [];
  const broadGap = .60+(ring.innerRadius-1.2)*.13;
  for(let i=0;i<RING_PROFILE_SIZE;i++) {
    const t=i/(RING_PROFILE_SIZE-1);
    const S=stripes[Math.min(stripes.length-1,Math.floor(t*stripes.length))];
    const bands=clamp(.48+.19*Math.sin(t*46)+.085*Math.sin(t*131)+.08*Math.sin(t*260)+(S?.alpha??.15)*.64+(S?.lightStripe ? .1 : 0)-(S?.darkStripe ? .1 : 0),.08,.96);
    const main=1-.96*Math.exp(-((t-broadGap)**2)/.00019);
    const secondary=1-.87*Math.exp(-((t-.895)**2)/.000062);
    const edge=clamp(t*22,0,1)*clamp((1-t)*28,0,1);
    const k=4*i;
    rgba[k]=163+77*bands;rgba[k+1]=146+71*bands;rgba[k+2]=129+62*bands;
    rgba[k+3]=255*clamp((.26+.78*bands)*main*secondary*edge,0,.91);
  }
  const tex=gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D,tex);
  for(const param of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,param,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,RING_PROFILE_SIZE,1,0,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
  gl.generateMipmap(gl.TEXTURE_2D);
  return tex;
}
function beltPoints(seed) {
  const rand=rng(seed);
  const out=new Float32Array(BELT_POINTS*4);
  for(let i=0;i<BELT_POINTS;i++){
    const row=i*4;
    let r=(rand()+rand())*.5;
    if(r>.49&&r<.56)r += .07;
    out[row]=r;out[row+1]=TAU*rand();out[row+2]=Math.min(3,Math.floor(r*4));out[row+3]=rand();
  }
  return out;
}
export function createOrbitalScenery(renderer, planets, belts, orbitScale) {
  const gl=renderer.gl, programs=[], buffers=[], textures=[], ringTextures=new Map();
  let ringProgram, beltProgram, dustProgram, quad, beltBuffers=[];
  const cleanup=()=>{
    for(const p of programs)gl.deleteProgram(p.program);
    for(const b of buffers)gl.deleteBuffer(b);
    for(const t of textures)gl.deleteTexture(t);
  };
  try {
    if(belts.length || planets.some(p=>p.rings)) {
      quad=geometry(gl,new Float32Array([-1,-1,1,-1,-1,1,1,1]));buffers.push(quad);
    }
    if(planets.some(p=>p.rings)){
      ringProgram=buildProgram(gl,RING_VERT,RING_FRAG,['uProj','uView','uCenter','uRadius','uOuter','uProfile','uBounds','uLight','uTilt','uAspect','uFade','uPixel']);
      programs.push(ringProgram);
      for(const planet of planets)if(planet.rings){const t=makeProfile(gl,planet.rings);textures.push(t);ringTextures.set(planet,t);}
    }
    if(belts.length){
      beltProgram=buildProgram(gl,BELT_VERT,BELT_FRAG,['uProj','uView','uCenter','uRadii','uPhase','uZoom','uOpacity']);
      programs.push(beltProgram);
      dustProgram=buildProgram(gl,DUST_VERT,DUST_FRAG,['uProj','uView','uCenter','uRadius','uWidth','uOpacity']);
      programs.push(dustProgram);
      beltBuffers=belts.map(b=>{const buffer=geometry(gl,beltPoints(b.seed));buffers.push(buffer);return {belt:b,buffer};});
    }
  } catch(e) {cleanup();throw e;}
  function start(prog,buffer,stride){
    gl.useProgram(prog.program);
    gl.uniformMatrix4fv(prog.u.uProj,false,renderer.projectionMatrix);
    gl.uniformMatrix4fv(prog.u.uView,false,renderer.viewMatrix);
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    gl.enableVertexAttribArray(prog.attribute);
    gl.vertexAttribPointer(prog.attribute,stride,gl.FLOAT,false,0,0);
  }
  return {
    cleanup,
    drawBelts(x,y,hours,zoom){
      if(!beltProgram)return;
      const prog=beltProgram,u=prog.u;
      for(const {belt,buffer} of beltBuffers){
        const radius=(belt.innerRadius+belt.outerRadius)*orbitScale/2;
        const pxRadius=radius*zoom;
        // A wide arc may already span the viewport while its band is still
        // only a few pixels thick. Resolve rocks by the band's screen thickness,
        // not the orbit's apparent radius.
        const pxBandWidth=(belt.outerRadius-belt.innerRadius)*orbitScale*zoom*.5;
        const blend=clamp((pxBandWidth-22)/42,0,1);
        const details=blend*blend*(3-2*blend);
        // Keep a visible diffuse belt even in the rock detail view.
        {
          const d=dustProgram,du=d.u;
          start(d,quad,2);
          gl.uniform2f(du.uCenter,x,y);
          gl.uniform1f(du.uRadius,radius);
          const geoWidth=(belt.outerRadius-belt.innerRadius)*orbitScale/(2*radius);
          gl.uniform1f(du.uWidth,clamp(Math.max(geoWidth*1.22,6.4/Math.max(1,pxRadius)),.024,.14));
          gl.uniform1f(du.uOpacity,1-.42*details);
          gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
          gl.disableVertexAttribArray(d.attribute);
        }
        if(!details)continue;
        start(prog,buffer,4);
        gl.uniform2f(u.uCenter,x,y);
        gl.uniform2f(u.uRadii,belt.innerRadius*orbitScale,belt.outerRadius*orbitScale);
        const t=hours*belt.orbitSpeed;
        gl.uniform4f(u.uPhase,(t*RATE[0])%TAU,(t*RATE[1])%TAU,(t*RATE[2])%TAU,(t*RATE[3])%TAU);
        gl.uniform1f(u.uZoom,zoom);
        gl.uniform1f(u.uOpacity,details);
        gl.drawArrays(gl.POINTS,0,zoom<.18?250:BELT_POINTS);
        gl.disableVertexAttribArray(prog.attribute);
      }
    },
    drawRing(planet,x,y,radius,starX,starY,lightZ,zoom){
      const texture=ringTextures.get(planet);
      if(!texture)return;
      const prog=ringProgram,u=prog.u,ring=planet.rings,dx=starX-x,dy=starY-y;
      const lightLen=Math.hypot(dx,dy)||1;
      const norm=Math.hypot(1,lightZ);
      start(prog,quad,2);
      gl.uniform2f(u.uCenter,x,y);
      gl.uniform1f(u.uRadius,radius);
      const pixel=1/Math.max(1,radius*zoom);
      gl.uniform1f(u.uPixel,pixel);
      gl.uniform1f(u.uOuter,ring.outerRadius+pixel*2.7);
      gl.uniform2f(u.uBounds,ring.innerRadius,ring.outerRadius);
      gl.uniform3f(u.uLight,dx/lightLen/norm,dy/lightLen/norm,lightZ/norm);
      gl.uniform1f(u.uTilt,(ring.tilt||0)+.16);
      gl.uniform1f(u.uAspect,.48+Math.abs(ring.tilt||0)*.62);
      // When the whole ring spans a few dozen CSS pixels, suppress the
      // luminous halo even if its narrow bands merge into one texel.
      const screenDiameter=2*ring.outerRadius*radius*zoom;
      const detail=clamp((screenDiameter-24)/86,0,1);
      gl.uniform1f(u.uFade,.24+.48*detail*detail*(3-2*detail));
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D,texture);
      gl.uniform1i(u.uProfile,0);
      gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
      gl.disableVertexAttribArray(prog.attribute);
    }
  };
}

