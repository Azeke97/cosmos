// Кинематографичная постобработка на библиотеке postprocessing (pmndrs):
// свечение → блик объектива → тонмаппинг ACES → виньетка и плёночное зерно → SMAA → хроматическая аберрация.
// Эффекты внутри одного EffectPass склеиваются в один шейдер, поэтому проходов мало.
import * as THREE from 'three';
import {
  EffectComposer, RenderPass, EffectPass, Effect, BlendFunction,
  BloomEffect, ToneMappingEffect, ToneMappingMode, VignetteEffect, NoiseEffect,
  SMAAEffect, SMAAPreset, ChromaticAberrationEffect,
} from 'postprocessing';

// Блик объектива от звезды: анаморфная полоса, ореол и «зайчики» на линии через центр кадра
const FLARE_FRAG = /* glsl */ `
uniform vec2 uSun;uniform float uVis,uAspect,uGlass;uniform vec3 uTint;
float h21(vec2 p){return fract(sin(dot(p,vec2(41.37,289.13)))*43758.5453);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
// пыль на стекле: редкие мягкие точки разного размера
float dust(vec2 p){
  vec2 g=p*55.,id=floor(g),f=fract(g)-.5;float h=h21(id);
  if(h<.86)return 0.;
  vec2 o=vec2(h21(id+3.1),h21(id+7.7))-.5;float r=.06+.22*h21(id+1.3);
  return smoothstep(r,r*.2,length(f-o*.6))*(h-.86)*7.;
}
// микроцарапины: на стекле они всегда выглядят дугами вокруг источника света
float scratches(vec2 d){
  float r=length(d),a=atan(d.y,d.x);
  float ring=vn(vec2(r*700.,a*2.));
  float broken=smoothstep(.55,.8,vn(vec2(a*14.,r*40.)));
  return smoothstep(.93,.99,ring)*broken;
}
vec3 ghost(vec2 p,vec2 c,float r,vec3 col){float d=length(p-c);return col*smoothstep(r,r*.55,d)*(.6+.4*smoothstep(r*.55,r,d));}
void mainImage(const in vec4 inputColor,const in vec2 uv,out vec4 outputColor){
  if(uVis<.001){outputColor=vec4(0.);return;}
  vec2 asp=vec2(uAspect,1.);
  vec2 p=(uv-.5)*asp,s=(uSun-.5)*asp,d=p-s;
  vec3 c=vec3(0.);
  // анаморфная полоса
  c+=uTint*vec3(.55,.75,1.)*exp(-abs(d.y)*140.)*exp(-abs(d.x)*1.2)*.5;
  c+=uTint*exp(-length(d)*9.)*.35;
  // зайчики: отражения линз на линии звезда—центр
  c+=ghost(p,-s*.35,.03,vec3(.35,.6,1.))*.18;
  c+=ghost(p,-s*.62,.07,vec3(.5,1.,.6))*.045;
  c+=ghost(p,-s*1.05,.12,vec3(1.,.55,.3))*.028;
  c+=ghost(p,s*.45,.018,vec3(1.,.8,.5))*.2;
  c+=ghost(p,-s*1.6,.2,vec3(.4,.5,1.))*.018;
  // стекло кабины: пыль и царапины вспыхивают рядом со звездой
  float near=exp(-length(d)*2.6);
  c+=uTint*(dust(p)*1.4+scratches(d)*.5)*near*uGlass;
  outputColor=vec4(c*uVis,1.);
}`;

class FlareEffect extends Effect {
  constructor() {
    super('FlareEffect', FLARE_FRAG, {
      blendFunction: BlendFunction.ADD,
      uniforms: new Map([
        ['uSun', new THREE.Uniform(new THREE.Vector2(0.5, 0.5))],
        ['uVis', new THREE.Uniform(0)],
        ['uAspect', new THREE.Uniform(1)],
        ['uTint', new THREE.Uniform(new THREE.Color(1, 0.85, 0.65))],
        ['uGlass', new THREE.Uniform(0.5)],
      ]),
    });
  }
}

export function createPost(renderer, scene, cam, { mobile }) {
  const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType });
  composer.addPass(new RenderPass(scene, cam));

  const bloom = new BloomEffect({ intensity: 0.9, luminanceThreshold: 0.9, luminanceSmoothing: 0.35, mipmapBlur: true, radius: 0.72, levels: mobile ? 6 : 8 });
  const flare = new FlareEffect();
  const tone = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
  const vignette = new VignetteEffect({ offset: 0.32, darkness: 0.55 });
  const grain = new NoiseEffect({ premultiply: true });
  grain.blendMode.opacity.value = 0.35;
  composer.addPass(new EffectPass(cam, bloom, flare, tone, vignette, grain));

  let chroma = null;
  if (!mobile) {
    // SMAA и хроматическая аберрация обе читают соседние пиксели, поэтому каждая в своём проходе
    composer.addPass(new EffectPass(cam, new SMAAEffect({ preset: SMAAPreset.MEDIUM })));
    chroma = new ChromaticAberrationEffect({ offset: new THREE.Vector2(0.0006, 0.0004), radialModulation: true, modulationOffset: 0.25 });
    composer.addPass(new EffectPass(cam, chroma));
  }

  const flareU = flare.uniforms;
  return {
    composer, bloom, flare, chroma,
    setSize(w, h) { composer.setSize(w, h); flareU.get('uAspect').value = w / h; },
    setFlare(x, y, vis, tint) {
      flareU.get('uSun').value.set(x, y);
      flareU.get('uVis').value = vis;
      if (tint) flareU.get('uTint').value.copy(tint);
    },
    setGlass(k) { flareU.get('uGlass').value = k; },
    setAberration(k) { chroma?.offset.set(0.0006 * k, 0.0004 * k); },
    render(dt) { composer.render(dt); },
  };
}
