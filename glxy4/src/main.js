import { generateGalaxyMap } from './utils/mapGenerator.js';
import { renderGalaxy } from './ui/GalaxyView.js';
import { renderStarSystem } from './ui/StarSystemView.js?v=orbits-r9';
import { gameConfig } from './config/gameConfig.js';
import { SectorEngine } from './core/sectors.js';
import { startClock } from './core/clock.js?v=orbits-r4';
import { loadSave, saveGame } from './core/save.js';
import { createSectorPanel } from './ui/SectorPanel.js?v=orbits-r4';
import { renderPlanetScreen, renderMoonScreen } from './ui/PlanetView.js?v=orbits-r9';
import { clearPlanetTextureCache } from './utils/proceduralTextures.js?v=orbits-r4';
import { updateBreadcrumbs } from './ui/Breadcrumbs.js';
import { initSpeedControls } from './ui/SpeedControls.js?v=orbits-r4';


const canvas = document.getElementById('galaxy');
// Measure before the first WebGL context and camera are created.
canvas.width = Math.max(1, window.innerWidth);
canvas.height = Math.max(1, window.innerHeight);
async function loadWorld(){
  if(typeof Worker==='undefined')return generateGalaxyMap();
  try{
    return await new Promise((resolve,reject)=>{
      const worker=new Worker(new URL('./core/worldWorker.js',import.meta.url),{type:'module'});
      worker.onmessage=({data})=>{worker.terminate();if(data.error)reject(new Error(data.error));else resolve(data.stars);};
      worker.onerror=e=>{worker.terminate();reject(new Error(e.message||'World worker failed'));};
    });
  }catch(e){console.warn('World worker unavailable; using main thread',e);return generateGalaxyMap();}
}
const stars = await loadWorld();
gameConfig.player.startingSystemId=0;
document.getElementById('world-loading')?.remove();
const stress = new URLSearchParams(location.search).has('stress');
const engine = new SectorEngine(stars, undefined, stress ? null : loadSave());
if(stress)engine.fillForTest();
const persist = () => !stress && saveGame(engine);
let selectedId=0;
let activeSystem=null;
let panel;
let stopGalaxyRender = null;
let stopSystemRender = null;
let stopPlanetRender = null;
let stopMoonRender = null;

// Legacy per-ship timers are deliberately not started in the sector prototype.
const clock = startClock(engine, () => {
  panel?.refresh();
  if(activeSystem){const status=engine.status(selectedId);
    if((status===2)!==(activeSystem.owner===0)||(status>0)!==activeSystem.explored)refreshView();}
});
window.glxyClock = clock;
window.addEventListener('pagehide',()=>{clock.tick();persist();});
if(!stress)setInterval(persist,15000);

// Set initial camera position after galaxy generation and fleet initialization
// Zoom 300% and center on player's starting system
try {
  gameConfig.ui.galaxyCamera.scale = 3.0;
  const startId = (gameConfig.player?.startingSystemId ?? 0);
  const startStar = stars[startId];
  setGalaxyCamMiddle(startStar);
} catch (e) {
  console.warn('Failed to set initial galaxy camera:', e);
  setGalaxyCamMiddle();
}

function clearUI() {
  window.actionButtons = [];
}

function setGalaxyCamMiddle(focusStar = null) {
    const scale = gameConfig.ui.galaxyCamera.scale || 1;

    // If a specific star is provided, center on it
    if (focusStar && typeof focusStar.x === 'number' && typeof focusStar.y === 'number') {
        gameConfig.ui.galaxyCamera.offsetX = window.innerWidth/2 - focusStar.x * scale;
        gameConfig.ui.galaxyCamera.offsetY = window.innerHeight/2 - focusStar.y * scale;
        return;
    }

    // If we have a remembered current star id, try centering on it
    if (gameConfig.ui.currentStarId !== null) {
        const currentStar = stars[gameConfig.ui.currentStarId];
        if (currentStar) {
            gameConfig.ui.galaxyCamera.offsetX = window.innerWidth/2 - currentStar.x * scale;
            gameConfig.ui.galaxyCamera.offsetY = window.innerHeight/2 - currentStar.y * scale;
            return;
        }
    }

    // Center camera on player's starting system if available and exists
    if (gameConfig.player.startingSystemId !== null) {
        const playerStar = stars[gameConfig.player.startingSystemId];
        if (playerStar) {
            gameConfig.ui.galaxyCamera.offsetX = window.innerWidth/2 - playerStar.x * scale;
            gameConfig.ui.galaxyCamera.offsetY = window.innerHeight/2 - playerStar.y * scale;
            return;
        }
    }
    
    // Fallback to galaxy center - ensure we have valid mapSize
    const mapWidth = gameConfig.galaxy.mapSize?.width || 1000;
    const mapHeight = gameConfig.galaxy.mapSize?.height || 1000;
    
    gameConfig.ui.galaxyCamera.offsetX = window.innerWidth/2 - mapWidth/2 * scale;
    gameConfig.ui.galaxyCamera.offsetY = window.innerHeight/2 - mapHeight/2 * scale;
}

function setStarsystemCamMiddle() {
    gameConfig.ui.starsystemCamera.offsetX = window.innerWidth/2 - canvas.width/2 * gameConfig.ui.starsystemCamera.scale;
    gameConfig.ui.starsystemCamera.offsetY =  window.innerHeight/2 - canvas.height/2 * gameConfig.ui.starsystemCamera.scale;
}

function setPlanetCamMiddle() {
    gameConfig.ui.planetCamera.offsetX = window.innerWidth/2 - canvas.width/2 * gameConfig.ui.planetCamera.scale;
    gameConfig.ui.planetCamera.offsetY =  window.innerHeight/2 - canvas.height/2 * gameConfig.ui.planetCamera.scale;
}

function setSatelliteCamMiddle() {
    gameConfig.ui.satelliteCamera.offsetX = window.innerWidth/2 - canvas.width/2 * gameConfig.ui.satelliteCamera.scale;
    gameConfig.ui.satelliteCamera.offsetY =  window.innerHeight/2 - canvas.height/2 * gameConfig.ui.satelliteCamera.scale;
}

// Disable pinch-zoom gestures
document.addEventListener('gesturestart', e => e.preventDefault());
document.addEventListener('gesturechange', e => e.preventDefault());
document.addEventListener('gestureend', e => e.preventDefault());

document.addEventListener('touchmove', function (e) {
  if (e.scale !== undefined && e.scale !== 1) {
    e.preventDefault();
  }
}, { passive: false });

function cleanupAllRenders() {
  if (stopGalaxyRender) { stopGalaxyRender(); stopGalaxyRender = null; }
  if (stopSystemRender) { stopSystemRender(); stopSystemRender = null; }
  if (stopPlanetRender) { stopPlanetRender(); stopPlanetRender = null; }
  if (stopMoonRender) { stopMoonRender(); stopMoonRender = null; }
}

function showGalaxy(focusStar = null) {
  if(focusStar)selectedId=focusStar.id;
  focusStar=stars[selectedId];
  cleanupAllRenders();
  activeSystem=null;
  clearUI();
  gameConfig.ui.currentView = 'galaxy';
  gameConfig.ui.currentStarId = null;
  gameConfig.ui.currentPlanetIndex = null;
  gameConfig.ui.currentMoonIndex = null;
  // Update breadcrumbs: only Galaxy is active
  updateBreadcrumbs({ onGalaxy: () => showGalaxy() });
  initSpeedControls();
  
  // Stop other render loops
  cleanupAllRenders();

  // Clear procedural planet texture cache when returning to galaxy
  try { clearPlanetTextureCache(); } catch (e) { console.error('Error clearing planet texture cache:', e); }
  
  // Clear canvas using WebGL renderer
  try {
    const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
    if (gl) {
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    }
  } catch (e) {
    console.error('Error clearing canvas:', e);
  }
  
  // Fit the selected sector's footprint, not just the selected star.
  const meta=engine.preview(selectedId);
  if(meta){
    const xs=meta.ids.map(id=>stars[id].x),ys=meta.ids.map(id=>stars[id].y);
    const left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys);
    const vw=Math.max(180,innerWidth-60),vh=Math.max(180,innerHeight*(innerWidth<600?.48:.76));
    const scale=Math.max(gameConfig.ui.zoomLimits.min,Math.min(3,vw/(right-left+120),vh/(bottom-top+120)));
    gameConfig.ui.galaxyCamera.scale=scale;
    setGalaxyCamMiddle({x:(left+right)/2,y:(top+bottom)/2});
    if(innerWidth<600)gameConfig.ui.galaxyCamera.offsetY-=innerHeight*.16;
  }else setGalaxyCamMiddle(focusStar);
  panel?.select(selectedId,'galaxy');
  const galaxyRenderResult = renderGalaxy(canvas, stars, engine, star=>{selectedId=star.id;panel?.select(selectedId,'galaxy');},selectedId);
  if (typeof galaxyRenderResult === 'function') {
    stopGalaxyRender = galaxyRenderResult;
  } else if (galaxyRenderResult && typeof galaxyRenderResult.cleanup === 'function') {
    stopGalaxyRender = galaxyRenderResult.cleanup;
  } else {
    stopGalaxyRender = null;
    console.warn('renderGalaxy did not return a cleanup function');
  }
}

function showStarSystem(star) {
  cleanupAllRenders();
  clearPlanetTextureCache();
  selectedId=star.id;
  star=engine.materialize(star.id);
  activeSystem=star;
  panel?.select(selectedId,'starsystem');
  clearUI();
  gameConfig.ui.currentView = 'starsystem';
  gameConfig.ui.currentStarId = star?.id ?? null;
  gameConfig.ui.currentPlanetIndex = null;
  gameConfig.ui.currentMoonIndex = null;
  setStarsystemCamMiddle();

  // Update breadcrumbs: Galaxy > Star
  updateBreadcrumbs({
    star,
    onGalaxy: () => showGalaxy(star),
    onStar: () => showStarSystem(star),
    // Allow selecting planets from star dropdown
    onPlanetIndex: (pIndex) => {
      const p = star?.planets?.planets?.[pIndex];
      if (!p) return;
      showPlanet(star, p, pIndex);
    }
  });
  initSpeedControls();

  cleanupAllRenders();

  // Clear canvas using WebGL renderer
  try {
    const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
    if (gl) {
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    }
  } catch (e) {
    console.error('Error clearing canvas:', e);
  }
  
  // Planet data lives only in this materialized view.

  const returnToGalaxy = () => showGalaxy(star);
  stopSystemRender = renderStarSystem(
    canvas,
    star,
    null,
    returnToGalaxy,
    // onPlanetClick
    (planet, planetIndex) => showPlanet(star, planet, planetIndex),
    // onMoonClick
    (planet, planetIndex, moon, moonIndex) => showSatellite(star, planet, planetIndex, moon, moonIndex)
  );
}

function showPlanet(star, planet, planetIndex) {
  panel?.setView('planet');
  clearUI();
  gameConfig.ui.currentView = 'planet';
  gameConfig.ui.currentStarId = star?.id ?? null;
  gameConfig.ui.currentPlanetIndex = planetIndex ?? null;
  gameConfig.ui.currentMoonIndex = null;
  setPlanetCamMiddle();

  // Update breadcrumbs: Galaxy > Star > Planet
  updateBreadcrumbs({
    star,
    planetIndex,
    onGalaxy: () => showGalaxy(star),
    onStar: () => showStarSystem(star),
    onPlanet: () => showPlanet(star, planet, planetIndex),
    // Allow selecting planets from star dropdown
    onPlanetIndex: (pIndex) => {
      const p = star?.planets?.planets?.[pIndex];
      if (!p) return;
      showPlanet(star, p, pIndex);
    },
    // Allow selecting moons from planet dropdown
    onMoonIndex: (mIndex) => {
      const m = planet?.moons?.[mIndex];
      if (!m) return;
      showSatellite(star, planet, planetIndex, m, mIndex);
    }
  });
  initSpeedControls();

  cleanupAllRenders();

  stopPlanetRender = renderPlanetScreen(
    canvas,
    star,
    planet,
    planetIndex, // Передаем planetIndex
    // onGalaxy
    () => showGalaxy(star),
    // onSystem
    () => showStarSystem(star),
    // onPlanet self
    () => showPlanet(star, planet, planetIndex),
    // onOpenMoon
    (moon, moonIndex) => showSatellite(star, planet, planetIndex, moon, moonIndex)
  );
}

function showSatellite(star, planet, planetIndex, moon, moonIndex) {
  panel?.setView('satellite');
  clearUI();
  gameConfig.ui.currentView = 'satellite';
  gameConfig.ui.currentStarId = star?.id ?? null;
  gameConfig.ui.currentPlanetIndex = planetIndex ?? null;
  gameConfig.ui.currentMoonIndex = moonIndex ?? null;
  setSatelliteCamMiddle();

  // Update breadcrumbs: Galaxy > Star > Planet > Moon
  updateBreadcrumbs({
    star,
    planetIndex,
    moonIndex,
    onGalaxy: () => showGalaxy(star),
    onStar: () => showStarSystem(star),
    onPlanet: () => showPlanet(star, planet, planetIndex),
    onMoon: () => showSatellite(star, planet, planetIndex, moon, moonIndex),
    // Allow selecting planets from star dropdown
    onPlanetIndex: (pIndex) => {
      const p = star?.planets?.planets?.[pIndex];
      if (!p) return;
      showPlanet(star, p, pIndex);
    },
    // Allow selecting moons from planet dropdown
    onMoonIndex: (mIndex) => {
      const m = planet?.moons?.[mIndex];
      if (!m) return;
      showSatellite(star, planet, planetIndex, m, mIndex);
    }
  });
  initSpeedControls();

  cleanupAllRenders();

  stopMoonRender = renderMoonScreen(
    canvas,
    star,
    planet,
    planetIndex, // Передаем planetIndex
    moon,
    moonIndex, // Передаем moonIndex
    // onGalaxy
    () => showGalaxy(star),
    // onSystem
    () => showStarSystem(star),
    // onPlanet
    () => showPlanet(star, planet, planetIndex)
  );
}

function refreshView() {
  const view=gameConfig.ui.currentView, p=gameConfig.ui.currentPlanetIndex, m=gameConfig.ui.currentMoonIndex;
  if(view==='galaxy')return; // Galaxy renderer observes engine.revision.
  showStarSystem(stars[selectedId]);
  const star=activeSystem;
  if((view==='planet'||view==='satellite')&&star.planets.planets[p]){
    const planet=star.planets.planets[p];
    if(view==='satellite'&&planet.moons[m])showSatellite(star,planet,p,planet.moons[m],m);
    else showPlanet(star,planet,p);
  }
}
function goHome(){
  showStarSystem(stars[0]);
  showPlanet(activeSystem,activeSystem.planets.planets[activeSystem.homePlanet],activeSystem.homePlanet);
}
panel=createSectorPanel(engine,{onChange:refreshView,onSave:persist,onGalaxy:id=>showGalaxy(stars[id]),
  onOpen:id=>showStarSystem(stars[id]),onHome:goHome,onFrontier:id=>showGalaxy(stars[id]),stress});
if(stress)showGalaxy(stars[0]);else goHome();
