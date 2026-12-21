(globalThis.TURBOPACK||(globalThis.TURBOPACK=[])).push(["object"==typeof document?document.currentScript:void 0,48992,e=>{"use strict";var t=e.i(90072),a=e.i(8560),o=e.i(7665),r=e.i(59266),i=e.i(8276),l=e.i(9213),s=e.i(42538),n=e.i(33030),u=e.i(97373);let c=(e,t)=>1-Math.pow(1-e,60*Math.max(0,t)),h=12.5;var d=e.i(52260),p=t;let m=new p.Vector3;function f(e,t,a,o,r,i){let l=2*Math.PI*r/4,s=Math.max(i-2*r,0),n=Math.PI/4;m.copy(t),m[o]=0,m.normalize();let u=.5*l/(l+s),c=1-m.angleTo(e)/n;return 1===Math.sign(m[a])?c*u:s/(l+s)+u+u*(1-c)}class v extends p.BoxGeometry{constructor(e=1,t=1,a=1,o=2,r=.1){const i=2*o+1;if(r=Math.min(e/2,t/2,a/2,r),super(1,1,1,i,i,i),this.type="RoundedBoxGeometry",this.parameters={width:e,height:t,depth:a,segments:o,radius:r},1===i)return;const l=this.toNonIndexed();this.index=null,this.attributes.position=l.attributes.position,this.attributes.normal=l.attributes.normal,this.attributes.uv=l.attributes.uv;const s=new p.Vector3,n=new p.Vector3,u=new p.Vector3(e,t,a).divideScalar(2).subScalar(r),c=this.attributes.position.array,h=this.attributes.normal.array,d=this.attributes.uv.array,m=c.length/6,v=new p.Vector3,g=.5/i;for(let o=0,i=0;o<c.length;o+=3,i+=2)switch(s.fromArray(c,o),n.copy(s),n.x-=Math.sign(n.x)*g,n.y-=Math.sign(n.y)*g,n.z-=Math.sign(n.z)*g,n.normalize(),c[o+0]=u.x*Math.sign(s.x)+n.x*r,c[o+1]=u.y*Math.sign(s.y)+n.y*r,c[o+2]=u.z*Math.sign(s.z)+n.z*r,h[o+0]=n.x,h[o+1]=n.y,h[o+2]=n.z,Math.floor(o/m)){case 0:v.set(1,0,0),d[i+0]=f(v,n,"z","y",r,a),d[i+1]=1-f(v,n,"y","z",r,t);break;case 1:v.set(-1,0,0),d[i+0]=1-f(v,n,"z","y",r,a),d[i+1]=1-f(v,n,"y","z",r,t);break;case 2:v.set(0,1,0),d[i+0]=1-f(v,n,"x","z",r,e),d[i+1]=f(v,n,"z","x",r,a);break;case 3:v.set(0,-1,0),d[i+0]=1-f(v,n,"x","z",r,e),d[i+1]=1-f(v,n,"z","x",r,a);break;case 4:v.set(0,0,1),d[i+0]=1-f(v,n,"x","y",r,e),d[i+1]=1-f(v,n,"y","x",r,t);break;case 5:v.set(0,0,-1),d[i+0]=f(v,n,"x","y",r,e),d[i+1]=1-f(v,n,"y","x",r,t)}}static fromJSON(e){return new v(e.width,e.height,e.depth,e.segments,e.radius)}}let g={x:97.39,y:4},x=r.FEATURES.map((e,t)=>1-(45.5+19.4*t+4.35)/154.61),w=async e=>{try{let t=await fetch(e);if(!t.ok)return null;return await createImageBitmap(await t.blob())}catch{return null}},y=(e,a,o)=>{let r=new t.Color(a);if(!e){let e=r.clone().convertLinearToSRGB(),a=new t.DataTexture(new Uint8Array([255*e.r,255*e.g,255*e.b,255]),1,1);return a.colorSpace=t.SRGBColorSpace,a.needsUpdate=!0,{texture:a,field:r}}let i=new t.Texture(e);i.flipY=!1,i.colorSpace=t.SRGBColorSpace,i.wrapS=t.RepeatWrapping,i.anisotropy=o,i.needsUpdate=!0;let l=document.createElement("canvas");l.width=1,l.height=1;let s=l.getContext("2d",{willReadFrequently:!0});return s?{texture:i,field:((e,a,o)=>{let r=Math.round(o.x/194.78*a.width)-2,i=Math.round(o.y/154.61*a.height)-2;e.drawImage(a,r,i,4,4,0,0,1,1);let[l,s,n]=e.getImageData(0,0,1,1).data;return new t.Color().setRGB(l/255,s/255,n/255,t.SRGBColorSpace)})(s,e,g)}:{texture:i,field:r}};var b=e.i(49453);let M={stiffness:210,damping:24},S={stiffness:120,damping:20},A={stiffness:90,damping:17},C={stiffness:60,damping:14},T={stiffness:140,damping:24},z={stiffness:70,damping:16},F={stiffness:42,damping:10},R={stiffness:64,damping:16},P={stiffness:26,damping:10.2},k=1/240;class E{value;velocity=0;target;config;constructor(e,t){this.value=e,this.target=e,this.config=t}set(e,t){this.target=e,t&&(this.config=t)}snap(e){this.value=e,this.target=e,this.velocity=0}update(e){let t=Math.min(e,.1),{stiffness:a,damping:o}=this.config;for(;t>1e-6;){let e=Math.min(k,t),r=-a*(this.value-this.target)-o*this.velocity;this.velocity+=r*e,this.value+=this.velocity*e,t-=e}return 1e-4>Math.abs(this.velocity)&&1e-4>Math.abs(this.value-this.target)&&(this.value=this.target,this.velocity=0),this.value}get resting(){return 0===this.velocity&&this.value===this.target}}let U={stiffness:300,damping:14},D=(b.CAN.height/2).toFixed(4),L=`
  uniform vec3 uWarp;
  uniform float uTwist;
  vec3 kovaWring(vec3 v, float y) {
    float a = uTwist * y / ${D};
    float c = cos(a);
    float s = sin(a);
    return vec3(c * v.x + s * v.z, v.y, c * v.z - s * v.x);
  }
  vec3 kovaWarp(vec3 p) {
    float y = p.y / ${D};
    vec3 q = kovaWring(p, p.y);
    float l = length(uWarp);
    if (l > 1e-4) {
      vec3 d = uWarp / l;
      float along = dot(q, d);
      // Longer along the motion, slimmer across it.
      q = mix(q, d * along, l * 0.45) + d * along * l * 0.9;
    }
    // The middle leads, the rims trail.
    return q + uWarp * (0.4 - y * y);
  }
  vec3 kovaWarpNormal(vec3 n, float py) {
    vec3 m = kovaWring(n, py);
    m.y += 2.0 * py / (${D} * ${D}) * dot(uWarp, m);
    return normalize(m);
  }
`;class O{uniforms;x;y;z;turn;want;inv;constructor(e){this.uniforms=e,this.x=new E(0,U),this.y=new E(0,U),this.z=new E(0,U),this.turn=new E(0,U),this.want=new t.Vector3,this.inv=new t.Quaternion}get reach(){return .6*this.uniforms.uWarp.value.length()}update(e,a,o,r,i){this.want.set(e,a,o).multiplyScalar(.05).clampLength(0,.3),this.x.set(this.want.x),this.y.set(this.want.y),this.z.set(this.want.z),this.turn.set(t.MathUtils.clamp(.16*e,-.85,.85)),this.uniforms.uWarp.value.set(this.x.update(i),this.y.update(i),this.z.update(i)).applyQuaternion(this.inv.copy(r).invert()),this.uniforms.uTwist.value=this.turn.update(i)}reset(){[this.x,this.y,this.z,this.turn].forEach(e=>e.snap(0)),this.uniforms.uWarp.value.set(0,0,0),this.uniforms.uTwist.value=0}}let _=async e=>{let a=[],o=t.Vector3,r="desktop"===e?2:1;function i(e,r=0){e.index&&(e=e.toNonIndexed());let l=e.getAttribute("position"),s=e.getAttribute("normal"),n=[],u=[];for(let e=0;e<l.count;e++){let a=l.getX(e),i=l.getY(e),c=l.getZ(e),h=s.getX(e),d=s.getY(e),p=s.getZ(e),m=new o(h,d,p).cross(Math.abs(d)>.9?new o(0,0,1):new o(0,-1,0)).normalize();u.push(m.x,m.y,m.z,1);let f=.5+a/.69*.25;Math.abs(h)>Math.abs(p)?f=h>0?.75-c/.54*.25:.25+c/.54*.25:p<0&&(f=-a/.69*.25),Math.abs(d)>.75&&(f=.25+.25*a),n.push(r?.5:f,r||t.MathUtils.clamp((.368-i)/1.025,.005,.995))}e.setAttribute("uv",new t.Float32BufferAttribute(n,2)),e.setAttribute("tangent",new t.Float32BufferAttribute(u,4)),e.clearGroups(),a.push(e)}function l(e,t,a,o,s,n,u,c=0){i(new v(e,t,a,r,u).translate(o,s,n),c)}function s(e,a,l,n=!1){let u=[],c=[],h=18*r+12;for(let t=0;t<=h;t++){let r=t/h,i=e.getPointAt(r),s=e.getTangentAt(r),d=(n?new o(0,0,1):new o(0,-.24,1)).cross(s).normalize().cross(s).normalize();d.applyAxisAngle(s,l*(n?.32-.38*r:.48*Math.sin(r*Math.PI*2)));let p=s.clone().cross(d).normalize();for(let e=0;e<=8;e++){let o=2*e/8-1,l=i.clone().addScaledVector(d,o*a*(.71+.32*Math.sin(r*Math.PI))).addScaledVector(p,.009*(1-o*o)+.003*Math.cos(6*o));if(n&&t===h&&(l.y+=.055*(1-Math.abs(o))),u.push(l.x,l.y,l.z),e&&t){let a=9*t+e;c.push(a-8-2,a-1,a,a-8-2,a,a-8-1)}}}let d=new t.BufferGeometry;d.setAttribute("position",new t.Float32BufferAttribute(u,3)),d.setIndex(c),d.computeVertexNormals(),i(d,2)}for(let e of(l(.686,.856,.53,0,-.229,0,.016),l(.711,.184,.551,0,.275,0,.012),l(.714,.012,.553,0,.201,0,.004,2),l(.689,.009,.533,0,-.626,0,.003,2),l(.682,.014,.522,0,.18,0,.005,3),l(.694,.853,.103,0,-.228,0,.009,2),l(.72,.19,.108,0,.277,0,.01,2),l(.102,.013,.555,0,.372,0,.005,2),l(.711,.017,.104,0,.373,0,.006,2),[-1,1])){let a=a=>new t.CatmullRomCurve3(a.map(([t,a,r])=>new o(t*e,a,r)));s(a([[.006,.419,0],[.176,.595,-.009],[.298,.576,-.026],[.329,.499,-.027],[.268,.433,0],[.106,.412,.023],[.009,.431,0]]),.096,e),s(a([[.02,.42,0],[.18,.395,.048],[.332,.401,.07],[.39,.36,.064],[.4,.249,.088],[.431,.107+.045*e,.12]]),.071,e,!0),s(a([[.02,.414,.01],[.114,.489,.096],[.195,.456,.121],[.157,.409,.116],[.022,.414,.025]]),.046,e)}for(let e of(l(.141,.13,.193,0,.447,.033,.058,2),[-.054,.054]))l(.009,.126,.193,e,.448,.033,.004,2);let n=(0,d.mergeGeometries)(a,!1);return a.forEach(e=>e.dispose()),n.computeBoundingSphere(),n},V=.28,B=.45,W=.26,I=.02,N=.52,G=.16,q=.3,K=.3,j=.56,H=.12,X=.35,Y=.22,Q=(e,a,o)=>{let r={uLit:{value:0},uRim:{value:new t.Color(a)},uField:{value:o.clone()},uDusk:{value:0},uAim:{value:.5},uOpen:{value:0},uSweep:{value:-2},uSweepAmt:{value:0},uDefocus:{value:0},uHaze:{value:new t.Color},uHazeAmt:{value:0},uWarp:{value:new t.Vector3},uTwist:{value:0}},i=new t.MeshPhysicalMaterial({map:e,side:t.DoubleSide,color:0xffffff,metalness:1,roughness:V,clearcoat:1,clearcoatRoughness:K,anisotropy:B,anisotropyRotation:Math.PI/2,envMapIntensity:1});return i.customProgramCacheKey=()=>"kova-can-26",i.onBeforeCompile=e=>{Object.assign(e.uniforms,r),e.vertexShader=e.vertexShader.replace("#include <common>",`#include <common>
varying vec3 vKovaObj;
${L}`).replace("#include <beginnormal_vertex>",`#include <beginnormal_vertex>
        objectNormal = kovaWarpNormal(objectNormal, position.y);
        #ifdef USE_TANGENT
          objectTangent = kovaWring(objectTangent, position.y);
        #endif`).replace("#include <begin_vertex>","#include <begin_vertex>\nvKovaObj = position;\ntransformed = kovaWarp(transformed);"),e.fragmentShader=e.fragmentShader.replace("#include <common>",`#include <common>
        varying vec3 vKovaObj;
        uniform float uSweep;
        uniform float uSweepAmt;
        uniform float uDefocus;
        uniform vec3 uHaze;
        uniform float uHazeAmt;
        uniform float uLit;
        uniform vec3 uRim;
        uniform vec3 uField;
        uniform float uDusk;
        uniform float uAim;
        const vec4 SPOT = vec4(16.000, 5.500, 32.000, 13.000);
        uniform float uOpen;`).replace("#include <map_fragment>",`
        // v runs down the can: 0–1 the print, 2 the dome, 3 the lid.
        float inLabel = step(vMapUv.y, 1.5);
        float inLid = step(2.5, vMapUv.y);
        vec3 labelCol = texture2D(map, vMapUv, uDefocus).rgb;
        // Field (gloss lacquer) vs the art's shapes (matte ink).
        float shape = smoothstep(0.035, 0.12, distance(labelCol, uField));
        vec3 metalCol = mix(vec3(1.0, 0.55, 0.17), vec3(${I.toFixed(3)}), inLid);
        diffuseColor.rgb = mix(metalCol, labelCol, inLabel);
        `).replace("#include <roughnessmap_fragment>",`
        float printRough = mix(${N.toFixed(3)}, ${j.toFixed(3)}, shape);
        float metalRough = mix(${V.toFixed(3)}, ${W.toFixed(3)}, inLid);
        float roughnessFactor = mix(metalRough, printRough, inLabel);`).replace("#include <metalnessmap_fragment>",`
        float printMetal = mix(${G.toFixed(3)}, ${H.toFixed(3)}, shape);
        float metalnessFactor = mix(0.68, printMetal, inLabel);`).replace("#include <lights_physical_fragment>",`#include <lights_physical_fragment>
        {
          // Brushing only on the bare metal; the print is isotropic.
          material.anisotropy *= 1.0 - inLabel;
          material.alphaT = mix(pow2(material.roughness), 1.0, pow2(material.anisotropy));
          float coat = mix(${q.toFixed(3)}, ${X.toFixed(3)}, shape);
          material.clearcoat = mix(0.0, coat, inLabel);
          material.clearcoatRoughness = max(mix(${K.toFixed(3)}, ${Y.toFixed(3)}, shape), 0.045) + geometryRoughness;
        }`).replace("#include <lights_fragment_end>",`#include <lights_fragment_end>
        {
          // The punctual plot (key, rims, kicker, the rig's lights) is a
          // point-like source: on polished metal and the hard clear coat its
          // specular peak runs far past the bloom threshold and flares.
          // Soft-cap it (a knee, no plateau): the lights give form and a
          // glint; the softbox environment carries the big reflections.
          vec3 ds = reflectedLight.directSpecular;
          reflectedLight.directSpecular = 0.32 * (1.0 - exp(-ds / 0.32));
          #ifdef USE_CLEARCOAT
            clearcoatSpecularDirect = 0.22 * (1.0 - exp(-clearcoatSpecularDirect / 0.22));
          #endif
        }`).replace("#include <opaque_fragment>",`
        {
          float fres = 1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
          // The light sweep: a soft bar of reflected light crossing the can.
          // Reflected, so it is strong on the lacquer and bare metal and
          // weak on the matte ink (roughness), and tinted by metal.
          if (uSweepAmt > 0.001) {
            float sw = vKovaObj.y * 0.8 + vKovaObj.x * 1.1;
            float d0 = (sw - uSweep) / 0.085;
            float d1 = (sw - uSweep + 0.2) / 0.05;
            float bar = exp(-d0 * d0) + 0.35 * exp(-d1 * d1);
            float sm = 1.0 - clamp(roughnessFactor, 0.0, 1.0);
            float gloss = mix(0.12, 1.0, sm * sm);
            vec3 tint = mix(vec3(1.0, 0.98, 0.95), diffuseColor.rgb * 1.6 + 0.2, metalnessFactor * 0.45);
            outgoingLight += tint * bar * gloss * uSweepAmt * (0.55 + 0.6 * fres);
          }
          // The dusk: one soft light on a block of the back plate (millimetres on
          // the print), a neutral shade on every side of it.
          vec2 at = vec2((fract(vMapUv.x + 0.5) - 0.5) * 194.780, (1.0 - vMapUv.y - uAim) * 154.610);
          float off = length(max(abs(at) - SPOT.xy * uOpen, 0.0) / SPOT.zw);
          float inLight = (1.0 - smoothstep(0.0, 1.0, off)) * uOpen * inLabel;
          outgoingLight *= mix(1.0, mix(0.15, 1.2, inLight * sqrt(inLight)), uDusk);
          // A defocused rim spreads wider and dimmer. (exp/log, not pow():
          // fres reaches 0 facing the camera.)
          float rimExp = 3.5 - 1.6 * clamp(uDefocus * 0.25, 0.0, 1.0);
          float rimPow = exp(log(max(fres, 1e-4)) * rimExp);
          // A rim is a light behind the can, not a neon outline (iteration
          // 6): it rides the edges that face the stage's back light (up and
          // a little to the right) and fades on the far side; its colour is
          // the scene's light (set per frame), only tinted by the can's own.
          vec3 nv = normalize(normal);
          float side = smoothstep(-0.55, 0.85, dot(nv, vec3(0.38, 0.92, 0.0)));
          vec3 rimCol = uRim * rimPow * (0.18 + 0.82 * side) * mix(1.0, 0.7, clamp(uDefocus * 0.25, 0.0, 1.0));
          // Iteration 8: 0.045 → 0.1 of the lit can. At 4.5 % the
          // neighbours read as black cylinders (label and colour gone); at
          // 10 % the line-up reads in low key, still well behind the hero.
          vec3 dim = outgoingLight * 0.1 + rimCol;
          // In the dusk the glow behind the can draws a hairline round it.
          outgoingLight += rimCol * fres * fres * 0.9 * uDusk;
          outgoingLight = mix(dim, outgoingLight, uLit);
          outgoingLight = mix(outgoingLight, uHaze, uHazeAmt);
        }
        #include <opaque_fragment>`)},{material:i,uniforms:r}},Z=()=>({center:new t.Vector3,quat:new t.Quaternion,radius:0,half:0,vel:new t.Vector3,on:!1}),$=(e,t,a,o,r)=>{let i=t.visible&&o>.05;J.set(0,(a.from+a.to)/2*o,0).applyQuaternion(t.quaternion).add(t.position),i&&e.on&&r>1e-4?(e.vel.subVectors(J,e.center).divideScalar(r),e.vel.lengthSq()>196&&e.vel.set(0,0,0)):e.vel.set(0,0,0),e.center.copy(J),e.quat.copy(t.quaternion),e.radius=a.radius*o,e.half=(a.to-a.from)/2*o,e.on=i},J=new t.Vector3,ee=new t.Quaternion,et=new t.Vector3,ea=(e,t)=>{let a,o=J.subVectors(t,e.center).applyQuaternion(ee.copy(e.quat).invert()),r=Math.hypot(o.x,o.z),i=r-e.radius,l=Math.abs(o.y)-e.half,s=o.y<0?-1:1,n=r>1e-5?o.x/r:0,u=r>1e-5?o.z/r:1;return i>0&&l>0?(a=Math.hypot(i,l),et.set(n*i/a,s*l/a,u*i/a)):i>l?(a=i,et.set(n,0,u)):(a=l,et.set(0,s,0)),et.applyQuaternion(e.quat),a},eo=(e,t,a,o)=>{for(let r=0;r<3;r+=1){let r=!1;for(let i of e){if(!i.on)continue;let e=i.radius+i.half+a;if(t.distanceToSquared(i.center)>e*e)continue;let l=a-ea(i,t);if(!(l<=1e-5)&&(r=!0,t.addScaledVector(et,l),o)){let e=o.dot(et)-i.vel.dot(et);e<0&&o.addScaledVector(et,-e)}}if(!r)return}},er=new t.Vector3,ei=(e,t,a,o,r,i=0)=>{er.subVectors(t,e);let l=er.lengthSq();if(l>=a*a)return!1;let s=Math.sqrt(l);s>1e-5?er.divideScalar(s):er.set(0,1,0);let n=(a-s)/2;if(e.addScaledVector(er,-n),t.addScaledVector(er,n),o&&r){let e=o.dot(er)-r.dot(er);if(e>0){let t=e*(1+i)/2;o.addScaledVector(er,-t),r.addScaledVector(er,t)}}return!0},el={transparent:!0,depthWrite:!1,blending:t.AdditiveBlending},es=(e,a,o)=>{let r=e+a,i=new Float32Array(4*r),l=new Float32Array(3*r),s=1234567,n=()=>(s=16807*s%0x7fffffff)/0x7fffffff;for(let t=0;t<r;t+=1){let a=t>=e,o=n()*Math.PI*2,r=a?0:.3+2.6*Math.pow(n(),1.4);i[4*t]=a?(n()-.5)*7:Math.cos(o)*r*1.3,i[4*t+1]=a?3.6+2.6*n():-1.8+Math.sin(o)*r*.8,i[4*t+2]=a?.05+.08*n():.12+.38*n(),i[4*t+3]=a?1+n():.999*n(),l[3*t+1]=4.2*n()}let u=new t.BufferGeometry;u.setAttribute("position",new t.BufferAttribute(l,3)),u.setAttribute("seed",new t.BufferAttribute(i,4));let c={uTime:{value:0},uColor:{value:new t.Color},uFocus:{value:9},uScale:{value:1e3},uAmount:{value:1},uFloorY:{value:o},uRow:{value:0},uTopFade:{value:new t.Vector2(.6,.86)}},h=new t.ShaderMaterial({...el,uniforms:c,vertexShader:`
      attribute vec4 seed;
      uniform float uTime;
      uniform float uFocus;
      uniform float uScale;
      uniform float uFloorY;
      uniform vec2 uTopFade;
      uniform float uRow;
      varying float vBlur;
      varying float vAlpha;
      varying float vFore;
      void main() {
        float fore = step(1.0, seed.w);
        float span = mix(4.6, 3.4, fore);
        // Rise (bubbles) or a slow float (the foreground discs).
        float y = mod(position.y + uTime * seed.z, span);
        vec3 p = vec3(seed.x, uFloorY + 0.15 + y, seed.y);
        p.x += sin(uTime * (0.6 + seed.w) + seed.y * 3.0) * mix(0.05, 0.3, fore);
        p.y += fore * 1.2;
        p.x *= 1.0 + 0.35 * uRow * (1.0 - fore);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float dist = -mv.z;
        // Circle of confusion from the focus distance: out-of-focus points
        // grow and fade (the energy spreads over the disc).
        float coc = abs(dist - uFocus) / max(dist, 0.1);
        float size = mix((0.008 + 0.018 * seed.w) * (1.0 + 1.4 * uRow * seed.w), 0.16, fore);
        float px = size * uScale / dist + coc * mix(22.0, 64.0, fore);
        vBlur = clamp(coc * mix(5.0, 2.5, fore), 0.0, 1.0);
        float sharpPx = size * uScale / dist;
        vAlpha = clamp((sharpPx * sharpPx) / (px * px), 0.04, 1.0);
        // Fade in at the bottom, out at the top of the rise.
        vAlpha *= smoothstep(0.0, 0.5, y) * smoothstep(span, span - 1.2, y);
        vFore = fore;
        gl_PointSize = clamp(px, 1.0, 96.0);
        gl_Position = projectionMatrix * mv;
        // Clear of the header: fade out toward the top of the frame.
        float ny = gl_Position.y / gl_Position.w;
        vAlpha *= 1.0 - smoothstep(uTopFade.x, uTopFade.y, ny);
      }
    `,fragmentShader:`
      uniform vec3 uColor;
      uniform float uAmount;
      varying float vBlur;
      varying float vAlpha;
      varying float vFore;
      void main() {
        vec2 q = gl_PointCoord * 2.0 - 1.0;
        float r = length(q);
        if (r > 1.0) discard;
        // In focus: a bubble (bright rim, a glint). Defocused: a soft disc.
        float rim = smoothstep(0.62, 0.92, r) * smoothstep(1.0, 0.92, r);
        float glint = smoothstep(0.32, 0.0, length(q - vec2(-0.35, 0.35)));
        float sharp = rim * 0.9 + glint * 0.8 + 0.08;
        float soft = smoothstep(1.0, 0.55, r) * 0.55 + rim * 0.12;
        float shape = mix(sharp, soft, vBlur);
        float a = shape * vAlpha * uAmount * mix(0.5, 0.16, vFore);
        gl_FragColor = vec4(uColor * a, 1.0);
      }
    `});h.customProgramCacheKey=()=>"kova-fizz-3";let d=new t.Points(u,h);return d.frustumCulled=!1,d.renderOrder=4,{mesh:d,uniforms:c,dispose(){u.dispose(),h.dispose()}}},en=`
  #ifndef USE_INSTANCING
  ${L}
  #endif
  uniform float uFocus;
  uniform float uAperture;
  uniform float uMax;
  uniform vec2 uSize;
  uniform vec4 uSharp;
  varying float vCoc;
  void main() {
    #ifdef USE_INSTANCING
      vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      // Outward from the centre: the pieces have hard edges (split normals),
      // and inflating along those would tear the proxy open.
      vec3 nrm = mat3(instanceMatrix) * position;
    #else
      vec4 mv = modelViewMatrix * vec4(kovaWarp(position), 1.0);
      vec3 nrm = kovaWarpNormal(normal, position.y);
    #endif
    float d = max(-mv.z, 0.1);
    float coc = min(uAperture * max(abs(d - uFocus) / d - 0.030, 0.0), uMax);
    #ifdef USE_INSTANCING
      // An instance standing in the sharp sphere (the order's big drum,
      // under the subject can) stays as sharp as the can.
      vec3 at = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
      if (uSharp.w > 0.0 && distance(at, uSharp.xyz) < uSharp.w) coc = 0.0;
    #endif
    vec4 clip = projectionMatrix * mv;
    // Inflate the silhouette by the CoC (screen space, along the normal).
    vec2 n = (normalMatrix * nrm).xy;
    float l = length(n);
    if (l > 1e-4) clip.xy += (n / l) * coc * 2.0 / uSize * clip.w;
    gl_Position = clip;
    vCoc = coc;
  }
`,eu=`
  varying float vCoc;
  void main() {
    gl_FragColor = vec4(vCoc, 0.0, 0.0, 1.0);
  }
`,ec={desktop:14,mobile:8,grow:1.4,stiffness:8,damping:3.4,gather:[.1,.6],air:4,drag:.12,speed:[4.5,9.5],spin:[9,20],idleSpin:.45,radius:[.85,1.5],height:[-.35,.75],orbit:.26,tilt:.9,back:.1,gap:.05,skin:.015,space:.06,bounce:.35,band:[-1,.85],reach:1.3,wall:70,wallBrake:16,shutter:1/40,unwind:[4.5,8.5]},eh={citrus:.36,leaf:.45,berry:.28,dry:.66},ed=Array.from(new Map(Object.values(r.INGREDIENTS).flat().map(e=>[e.asset,e])).values()),ep=(e,t,a,o)=>{let r=Math.max(1e-4,Math.min(o,(a-t)/2));return e>a-r?a-r*Math.exp(-(e-(a-r))/r):e<t+r?t+r*Math.exp(-(t+r-e)/r):e},em=1/120,ef=(e,a,o,r)=>{let i=new t.MeshStandardMaterial({color:0xffffff,roughness:eh[e],metalness:0,envMapIntensity:.85,side:t.DoubleSide,transparent:o,forceSinglePass:!0,map:r});return i.customProgramCacheKey=()=>`kova-piece-${o?"soft":"hard"}-5`,i.onBeforeCompile=e=>{Object.assign(e.uniforms,a),o&&(e.defines={...e.defines,SOFT:""}),e.vertexShader=e.vertexShader.replace("#include <common>",`#include <common>
        attribute vec3 aVel;
        uniform float uShutter;
        uniform float uFocus;
        uniform float uAperture;
        uniform float uTop;
        varying float vCoc;`).replace("#include <project_vertex>",`vec4 mvPosition = vec4(transformed, 1.0);
        vCoc = 0.0;
        #ifdef USE_INSTANCING
          mvPosition = instanceMatrix * mvPosition;
          vec3 pc = instanceMatrix[3].xyz;
          // Velocity stretch: the half facing the motion moves forward, the
          // other half back, over the shutter (world units; the mesh has an
          // identity model matrix).
          float sp = length(aVel);
          if (sp > 1e-3) {
            vec3 vd = aVel / sp;
            float side = dot(mvPosition.xyz - pc, vd) >= 0.0 ? 0.5 : -0.5;
            mvPosition.xyz += vd * side * sp * uShutter;
          }
          // The header guard: a piece whose centre reaches uTop (NDC y)
          // shrinks away instead of crossing the wordmark.
          vec4 cc = projectionMatrix * modelViewMatrix * vec4(pc, 1.0);
          float ny = cc.y / max(cc.w, 1e-3);
          float keep = 1.0 - smoothstep(uTop - 0.08, uTop + 0.02, ny);
          mvPosition.xyz = pc + (mvPosition.xyz - pc) * keep;
          // Circle of confusion of the piece (0–1 of the largest), as dof.ts.
          float d = max(cc.w, 0.1);
          vCoc = clamp(uAperture * max(abs(d - uFocus) / d - 0.030, 0.0) / 14.0, 0.0, 1.0);
        #endif
        mvPosition = modelViewMatrix * mvPosition;
        gl_Position = projectionMatrix * mvPosition;`),e.fragmentShader=e.fragmentShader.replace("#include <common>",`#include <common>
        varying float vCoc;`).replace("#include <emissivemap_fragment>",`#include <emissivemap_fragment>
        // A breath of its own colour, so a piece in shadow never goes flat black.
        totalEmissiveRadiance += diffuseColor.rgb * 0.035;`).replace("#include <opaque_fragment>",`#ifdef SOFT
          // Phones: a defocused piece loses its hard silhouette and some of
          // its weight, like a bokeh disc (desktop: the real CoC gather).
          float fres = abs(dot(normal, normalize(vViewPosition)));
          diffuseColor.a *= mix(1.0, smoothstep(0.0, 0.75, fres), vCoc) * (1.0 - 0.4 * vCoc);
        #endif
        // A wet face turned square to a rim light keeps its highlight, but
        // under the bloom: it would go off like a flash.
        outgoingLight /= max(1.0, max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b)));
        #include <opaque_fragment>`)},i};var ev=e.i(56542);let eg=2*Math.PI/24,ex=-.485,ew=.10699999999999998,ey={stiffness:34,damping:10.5},eb={name:"CopyShader",uniforms:{tDiffuse:{value:null},opacity:{value:1}},vertexShader:`

		varying vec2 vUv;

		void main() {

			vUv = uv;
			gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );

		}`,fragmentShader:`

		uniform float opacity;

		uniform sampler2D tDiffuse;

		varying vec2 vUv;

		void main() {

			vec4 texel = texture2D( tDiffuse, vUv );
			gl_FragColor = opacity * texel;


		}`};var eM=t;class eS{constructor(){this.isPass=!0,this.enabled=!0,this.needsSwap=!0,this.clear=!1,this.renderToScreen=!1}setSize(){}render(){console.error("THREE.Pass: .render() must be implemented in derived pass.")}dispose(){}}let eA=new eM.OrthographicCamera(-1,1,1,-1,0,1);class eC extends eM.BufferGeometry{constructor(){super(),this.setAttribute("position",new eM.Float32BufferAttribute([-1,3,0,-1,-1,0,3,-1,0],3)),this.setAttribute("uv",new eM.Float32BufferAttribute([0,2,0,0,2,0],2))}}let eT=new eC;class ez{constructor(e){this._mesh=new eM.Mesh(eT,e)}dispose(){this._mesh.geometry.dispose()}render(e){e.render(this._mesh,eA)}get material(){return this._mesh.material}set material(e){this._mesh.material=e}}class eF extends eS{constructor(e,a="tDiffuse"){super(),this.textureID=a,this.uniforms=null,this.material=null,e instanceof t.ShaderMaterial?(this.uniforms=e.uniforms,this.material=e):e&&(this.uniforms=t.UniformsUtils.clone(e.uniforms),this.material=new t.ShaderMaterial({name:void 0!==e.name?e.name:"unspecified",defines:Object.assign({},e.defines),uniforms:this.uniforms,vertexShader:e.vertexShader,fragmentShader:e.fragmentShader})),this._fsQuad=new ez(this.material)}render(e,t,a){this.uniforms[this.textureID]&&(this.uniforms[this.textureID].value=a.texture),this._fsQuad.material=this.material,this.renderToScreen?e.setRenderTarget(null):(e.setRenderTarget(t),this.clear&&e.clear(e.autoClearColor,e.autoClearDepth,e.autoClearStencil)),this._fsQuad.render(e)}dispose(){this.material.dispose(),this._fsQuad.dispose()}}class eR extends eS{constructor(e,t){super(),this.scene=e,this.camera=t,this.clear=!0,this.needsSwap=!1,this.inverse=!1}render(e,t,a){let o,r,i=e.getContext(),l=e.state;l.buffers.color.setMask(!1),l.buffers.depth.setMask(!1),l.buffers.color.setLocked(!0),l.buffers.depth.setLocked(!0),this.inverse?(o=0,r=1):(o=1,r=0),l.buffers.stencil.setTest(!0),l.buffers.stencil.setOp(i.REPLACE,i.REPLACE,i.REPLACE),l.buffers.stencil.setFunc(i.ALWAYS,o,0xffffffff),l.buffers.stencil.setClear(r),l.buffers.stencil.setLocked(!0),e.setRenderTarget(a),this.clear&&e.clear(),e.render(this.scene,this.camera),e.setRenderTarget(t),this.clear&&e.clear(),e.render(this.scene,this.camera),l.buffers.color.setLocked(!1),l.buffers.depth.setLocked(!1),l.buffers.color.setMask(!0),l.buffers.depth.setMask(!0),l.buffers.stencil.setLocked(!1),l.buffers.stencil.setFunc(i.EQUAL,1,0xffffffff),l.buffers.stencil.setOp(i.KEEP,i.KEEP,i.KEEP),l.buffers.stencil.setLocked(!0)}}class eP extends eS{constructor(){super(),this.needsSwap=!1}render(e){e.state.buffers.stencil.setLocked(!1),e.state.buffers.stencil.setTest(!1)}}class ek{constructor(e,a){if(this.renderer=e,this._pixelRatio=e.getPixelRatio(),void 0===a){const o=e.getSize(new t.Vector2);this._width=o.width,this._height=o.height,(a=new t.WebGLRenderTarget(this._width*this._pixelRatio,this._height*this._pixelRatio,{type:t.HalfFloatType})).texture.name="EffectComposer.rt1"}else this._width=a.width,this._height=a.height;this.renderTarget1=a,this.renderTarget2=a.clone(),this.renderTarget2.texture.name="EffectComposer.rt2",this.writeBuffer=this.renderTarget1,this.readBuffer=this.renderTarget2,this.renderToScreen=!0,this.passes=[],this.copyPass=new eF(eb),this.copyPass.material.blending=t.NoBlending,this.timer=new t.Timer}swapBuffers(){let e=this.readBuffer;this.readBuffer=this.writeBuffer,this.writeBuffer=e}addPass(e){this.passes.push(e),e.setSize(this._width*this._pixelRatio,this._height*this._pixelRatio)}insertPass(e,t){this.passes.splice(t,0,e),e.setSize(this._width*this._pixelRatio,this._height*this._pixelRatio)}removePass(e){let t=this.passes.indexOf(e);-1!==t&&this.passes.splice(t,1)}isLastEnabledPass(e){for(let t=e+1;t<this.passes.length;t++)if(this.passes[t].enabled)return!1;return!0}render(e){this.timer.update(),void 0===e&&(e=this.timer.getDelta());let t=this.renderer.getRenderTarget(),a=!1;for(let t=0,o=this.passes.length;t<o;t++){let o=this.passes[t];if(!1!==o.enabled){if(o.renderToScreen=this.renderToScreen&&this.isLastEnabledPass(t),o.render(this.renderer,this.writeBuffer,this.readBuffer,e,a),o.needsSwap){if(a){let t=this.renderer.getContext(),a=this.renderer.state.buffers.stencil;a.setFunc(t.NOTEQUAL,1,0xffffffff),this.copyPass.render(this.renderer,this.writeBuffer,this.readBuffer,e),a.setFunc(t.EQUAL,1,0xffffffff)}this.swapBuffers()}void 0!==eR&&(o instanceof eR?a=!0:o instanceof eP&&(a=!1))}}this.renderer.setRenderTarget(t)}reset(e){if(void 0===e){let a=this.renderer.getSize(new t.Vector2);this._pixelRatio=this.renderer.getPixelRatio(),this._width=a.width,this._height=a.height,(e=this.renderTarget1.clone()).setSize(this._width*this._pixelRatio,this._height*this._pixelRatio)}this.renderTarget1.dispose(),this.renderTarget2.dispose(),this.renderTarget1=e,this.renderTarget2=e.clone(),this.writeBuffer=this.renderTarget1,this.readBuffer=this.renderTarget2}setSize(e,t){this._width=e,this._height=t;let a=this._width*this._pixelRatio,o=this._height*this._pixelRatio;this.renderTarget1.setSize(a,o),this.renderTarget2.setSize(a,o);for(let e=0;e<this.passes.length;e++)this.passes[e].setSize(a,o)}setPixelRatio(e){this._pixelRatio=e,this.setSize(this._width,this._height)}dispose(){this.renderTarget1.dispose(),this.renderTarget2.dispose(),this.copyPass.dispose()}}let eE={name:"FXAAShader",uniforms:{tDiffuse:{value:null},resolution:{value:new t.Vector2(1/1024,1/512)}},vertexShader:`

		varying vec2 vUv;

		void main() {

			vUv = uv;
			gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );

		}`,fragmentShader:`

		uniform sampler2D tDiffuse;
		uniform vec2 resolution;
		varying vec2 vUv;

		#define EDGE_STEP_COUNT 6
		#define EDGE_GUESS 8.0
		#define EDGE_STEPS 1.0, 1.5, 2.0, 2.0, 2.0, 4.0
		const float edgeSteps[EDGE_STEP_COUNT] = float[EDGE_STEP_COUNT]( EDGE_STEPS );

		float _ContrastThreshold = 0.0312;
		float _RelativeThreshold = 0.063;
		float _SubpixelBlending = 1.0;

		vec4 Sample( sampler2D  tex2D, vec2 uv ) {

			return texture( tex2D, uv );

		}

		float SampleLuminance( sampler2D tex2D, vec2 uv ) {

			return dot( Sample( tex2D, uv ).rgb, vec3( 0.3, 0.59, 0.11 ) );

		}

		float SampleLuminance( sampler2D tex2D, vec2 texSize, vec2 uv, float uOffset, float vOffset ) {

			uv += texSize * vec2(uOffset, vOffset);
			return SampleLuminance(tex2D, uv);

		}

		struct LuminanceData {

			float m, n, e, s, w;
			float ne, nw, se, sw;
			float highest, lowest, contrast;

		};

		LuminanceData SampleLuminanceNeighborhood( sampler2D tex2D, vec2 texSize, vec2 uv ) {

			LuminanceData l;
			l.m = SampleLuminance( tex2D, uv );
			l.n = SampleLuminance( tex2D, texSize, uv,  0.0,  1.0 );
			l.e = SampleLuminance( tex2D, texSize, uv,  1.0,  0.0 );
			l.s = SampleLuminance( tex2D, texSize, uv,  0.0, -1.0 );
			l.w = SampleLuminance( tex2D, texSize, uv, -1.0,  0.0 );

			l.ne = SampleLuminance( tex2D, texSize, uv,  1.0,  1.0 );
			l.nw = SampleLuminance( tex2D, texSize, uv, -1.0,  1.0 );
			l.se = SampleLuminance( tex2D, texSize, uv,  1.0, -1.0 );
			l.sw = SampleLuminance( tex2D, texSize, uv, -1.0, -1.0 );

			l.highest = max( max( max( max( l.n, l.e ), l.s ), l.w ), l.m );
			l.lowest = min( min( min( min( l.n, l.e ), l.s ), l.w ), l.m );
			l.contrast = l.highest - l.lowest;
			return l;

		}

		bool ShouldSkipPixel( LuminanceData l ) {

			float threshold = max( _ContrastThreshold, _RelativeThreshold * l.highest );
			return l.contrast < threshold;

		}

		float DeterminePixelBlendFactor( LuminanceData l ) {

			float f = 2.0 * ( l.n + l.e + l.s + l.w );
			f += l.ne + l.nw + l.se + l.sw;
			f *= 1.0 / 12.0;
			f = abs( f - l.m );
			f = clamp( f / l.contrast, 0.0, 1.0 );

			float blendFactor = smoothstep( 0.0, 1.0, f );
			return blendFactor * blendFactor * _SubpixelBlending;

		}

		struct EdgeData {

			bool isHorizontal;
			float pixelStep;
			float oppositeLuminance, gradient;

		};

		EdgeData DetermineEdge( vec2 texSize, LuminanceData l ) {

			EdgeData e;
			float horizontal =
				abs( l.n + l.s - 2.0 * l.m ) * 2.0 +
				abs( l.ne + l.se - 2.0 * l.e ) +
				abs( l.nw + l.sw - 2.0 * l.w );
			float vertical =
				abs( l.e + l.w - 2.0 * l.m ) * 2.0 +
				abs( l.ne + l.nw - 2.0 * l.n ) +
				abs( l.se + l.sw - 2.0 * l.s );
			e.isHorizontal = horizontal >= vertical;

			float pLuminance = e.isHorizontal ? l.n : l.e;
			float nLuminance = e.isHorizontal ? l.s : l.w;
			float pGradient = abs( pLuminance - l.m );
			float nGradient = abs( nLuminance - l.m );

			e.pixelStep = e.isHorizontal ? texSize.y : texSize.x;

			if (pGradient < nGradient) {

				e.pixelStep = -e.pixelStep;
				e.oppositeLuminance = nLuminance;
				e.gradient = nGradient;

			} else {

				e.oppositeLuminance = pLuminance;
				e.gradient = pGradient;

			}

			return e;

		}

		float DetermineEdgeBlendFactor( sampler2D  tex2D, vec2 texSize, LuminanceData l, EdgeData e, vec2 uv ) {

			vec2 uvEdge = uv;
			vec2 edgeStep;
			if (e.isHorizontal) {

				uvEdge.y += e.pixelStep * 0.5;
				edgeStep = vec2( texSize.x, 0.0 );

			} else {

				uvEdge.x += e.pixelStep * 0.5;
				edgeStep = vec2( 0.0, texSize.y );

			}

			float edgeLuminance = ( l.m + e.oppositeLuminance ) * 0.5;
			float gradientThreshold = e.gradient * 0.25;

			vec2 puv = uvEdge + edgeStep * edgeSteps[0];
			float pLuminanceDelta = SampleLuminance( tex2D, puv ) - edgeLuminance;
			bool pAtEnd = abs( pLuminanceDelta ) >= gradientThreshold;

			for ( int i = 1; i < EDGE_STEP_COUNT && !pAtEnd; i++ ) {

				puv += edgeStep * edgeSteps[i];
				pLuminanceDelta = SampleLuminance( tex2D, puv ) - edgeLuminance;
				pAtEnd = abs( pLuminanceDelta ) >= gradientThreshold;

			}

			if ( !pAtEnd ) {

				puv += edgeStep * EDGE_GUESS;

			}

			vec2 nuv = uvEdge - edgeStep * edgeSteps[0];
			float nLuminanceDelta = SampleLuminance( tex2D, nuv ) - edgeLuminance;
			bool nAtEnd = abs( nLuminanceDelta ) >= gradientThreshold;

			for ( int i = 1; i < EDGE_STEP_COUNT && !nAtEnd; i++ ) {

				nuv -= edgeStep * edgeSteps[i];
				nLuminanceDelta = SampleLuminance( tex2D, nuv ) - edgeLuminance;
				nAtEnd = abs( nLuminanceDelta ) >= gradientThreshold;

			}

			if ( !nAtEnd ) {

				nuv -= edgeStep * EDGE_GUESS;

			}

			float pDistance, nDistance;
			if ( e.isHorizontal ) {

				pDistance = puv.x - uv.x;
				nDistance = uv.x - nuv.x;

			} else {

				pDistance = puv.y - uv.y;
				nDistance = uv.y - nuv.y;

			}

			float shortestDistance;
			bool deltaSign;
			if ( pDistance <= nDistance ) {

				shortestDistance = pDistance;
				deltaSign = pLuminanceDelta >= 0.0;

			} else {

				shortestDistance = nDistance;
				deltaSign = nLuminanceDelta >= 0.0;

			}

			if ( deltaSign == ( l.m - edgeLuminance >= 0.0 ) ) {

				return 0.0;

			}

			return 0.5 - shortestDistance / ( pDistance + nDistance );

		}

		vec4 ApplyFXAA( sampler2D  tex2D, vec2 texSize, vec2 uv ) {

			LuminanceData luminance = SampleLuminanceNeighborhood( tex2D, texSize, uv );
			if ( ShouldSkipPixel( luminance ) ) {

				return Sample( tex2D, uv );

			}

			float pixelBlend = DeterminePixelBlendFactor( luminance );
			EdgeData edge = DetermineEdge( texSize, luminance );
			float edgeBlend = DetermineEdgeBlendFactor( tex2D, texSize, luminance, edge, uv );
			float finalBlend = max( pixelBlend, edgeBlend );

			if (edge.isHorizontal) {

				uv.y += edge.pixelStep * finalBlend;

			} else {

				uv.x += edge.pixelStep * finalBlend;

			}

			return Sample( tex2D, uv );

		}

		void main() {

			gl_FragColor = ApplyFXAA( tDiffuse, resolution.xy, vUv );

		}`};class eU extends eF{constructor(){super(eE)}setSize(e,t){this.material.uniforms.resolution.value.set(1/e,1/t)}}class eD extends eS{constructor(e,a,o=null,r=null,i=null){super(),this.scene=e,this.camera=a,this.overrideMaterial=o,this.clearColor=r,this.clearAlpha=i,this.clear=!0,this.clearDepth=!1,this.needsSwap=!1,this.isRenderPass=!0,this._oldClearColor=new t.Color}render(e,t,a){let o,r,i=e.autoClear;e.autoClear=!1,null!==this.overrideMaterial&&(r=this.scene.overrideMaterial,this.scene.overrideMaterial=this.overrideMaterial),null!==this.clearColor&&(e.getClearColor(this._oldClearColor),e.setClearColor(this.clearColor,e.getClearAlpha())),null!==this.clearAlpha&&(o=e.getClearAlpha(),e.setClearAlpha(this.clearAlpha)),!0==this.clearDepth&&e.clearDepth(),e.setRenderTarget(this.renderToScreen?null:a),!0===this.clear&&e.clear(e.autoClearColor,e.autoClearDepth,e.autoClearStencil),e.render(this.scene,this.camera),null!==this.clearColor&&e.setClearColor(this._oldClearColor),null!==this.clearAlpha&&e.setClearAlpha(o),null!==this.overrideMaterial&&(this.scene.overrideMaterial=r),e.autoClear=i}}let eL={name:"LuminosityHighPassShader",uniforms:{tDiffuse:{value:null},luminosityThreshold:{value:1},smoothWidth:{value:1},defaultColor:{value:new t.Color(0)},defaultOpacity:{value:0}},vertexShader:`

		varying vec2 vUv;

		void main() {

			vUv = uv;

			gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );

		}`,fragmentShader:`

		uniform sampler2D tDiffuse;
		uniform vec3 defaultColor;
		uniform float defaultOpacity;
		uniform float luminosityThreshold;
		uniform float smoothWidth;

		varying vec2 vUv;

		void main() {

			vec4 texel = texture2D( tDiffuse, vUv );

			float v = luminance( texel.xyz );

			vec4 outputColor = vec4( defaultColor.rgb, defaultOpacity );

			float alpha = smoothstep( luminosityThreshold, luminosityThreshold + smoothWidth, v );

			gl_FragColor = mix( outputColor, texel, alpha );

		}`};class eO extends eS{constructor(e,a=1,o,r){super(),this.strength=a,this.radius=o,this.threshold=r,this.resolution=void 0!==e?new t.Vector2(e.x,e.y):new t.Vector2(256,256),this.clearColor=new t.Color(0,0,0),this.needsSwap=!1,this.renderTargetsHorizontal=[],this.renderTargetsVertical=[],this.nMips=5;let i=Math.round(this.resolution.x/2),l=Math.round(this.resolution.y/2);this.renderTargetBright=new t.WebGLRenderTarget(i,l,{type:t.HalfFloatType,depthBuffer:!1}),this.renderTargetBright.texture.name="UnrealBloomPass.bright",this.renderTargetBright.texture.generateMipmaps=!1;for(let e=0;e<this.nMips;e++){const a=new t.WebGLRenderTarget(i,l,{type:t.HalfFloatType,depthBuffer:!1});a.texture.name="UnrealBloomPass.h"+e,a.texture.generateMipmaps=!1,this.renderTargetsHorizontal.push(a);const o=new t.WebGLRenderTarget(i,l,{type:t.HalfFloatType,depthBuffer:!1});o.texture.name="UnrealBloomPass.v"+e,o.texture.generateMipmaps=!1,this.renderTargetsVertical.push(o),i=Math.round(i/2),l=Math.round(l/2)}this.highPassUniforms=t.UniformsUtils.clone(eL.uniforms),this.highPassUniforms.luminosityThreshold.value=r,this.highPassUniforms.smoothWidth.value=.01,this.materialHighPassFilter=new t.ShaderMaterial({uniforms:this.highPassUniforms,vertexShader:eL.vertexShader,fragmentShader:eL.fragmentShader}),this.separableBlurMaterials=[];const s=[6,10,14,18,22];i=Math.round(this.resolution.x/2),l=Math.round(this.resolution.y/2);for(let e=0;e<this.nMips;e++)this.separableBlurMaterials.push(this._getSeparableBlurMaterial(s[e])),this.separableBlurMaterials[e].uniforms.invSize.value=new t.Vector2(1/i,1/l),i=Math.round(i/2),l=Math.round(l/2);this.compositeMaterial=this._getCompositeMaterial(this.nMips),this.compositeMaterial.uniforms.blurTexture1.value=this.renderTargetsVertical[0].texture,this.compositeMaterial.uniforms.blurTexture2.value=this.renderTargetsVertical[1].texture,this.compositeMaterial.uniforms.blurTexture3.value=this.renderTargetsVertical[2].texture,this.compositeMaterial.uniforms.blurTexture4.value=this.renderTargetsVertical[3].texture,this.compositeMaterial.uniforms.blurTexture5.value=this.renderTargetsVertical[4].texture,this.compositeMaterial.uniforms.bloomStrength.value=a,this.compositeMaterial.uniforms.bloomRadius.value=.1,this.compositeMaterial.uniforms.bloomFactors.value=[1,.8,.6,.4,.2],this.bloomTintColors=[new t.Vector3(1,1,1),new t.Vector3(1,1,1),new t.Vector3(1,1,1),new t.Vector3(1,1,1),new t.Vector3(1,1,1)],this.compositeMaterial.uniforms.bloomTintColors.value=this.bloomTintColors,this.copyUniforms=t.UniformsUtils.clone(eb.uniforms),this.blendMaterial=new t.ShaderMaterial({uniforms:this.copyUniforms,vertexShader:eb.vertexShader,fragmentShader:eb.fragmentShader,premultipliedAlpha:!0,blending:t.AdditiveBlending,depthTest:!1,depthWrite:!1,transparent:!0}),this._oldClearColor=new t.Color,this._oldClearAlpha=1,this._basic=new t.MeshBasicMaterial,this._fsQuad=new ez(null)}dispose(){for(let e=0;e<this.renderTargetsHorizontal.length;e++)this.renderTargetsHorizontal[e].dispose();for(let e=0;e<this.renderTargetsVertical.length;e++)this.renderTargetsVertical[e].dispose();this.renderTargetBright.dispose();for(let e=0;e<this.separableBlurMaterials.length;e++)this.separableBlurMaterials[e].dispose();this.compositeMaterial.dispose(),this.blendMaterial.dispose(),this._basic.dispose(),this._fsQuad.dispose()}setSize(e,a){let o=Math.round(e/2),r=Math.round(a/2);this.renderTargetBright.setSize(o,r);for(let e=0;e<this.nMips;e++)this.renderTargetsHorizontal[e].setSize(o,r),this.renderTargetsVertical[e].setSize(o,r),this.separableBlurMaterials[e].uniforms.invSize.value=new t.Vector2(1/o,1/r),o=Math.round(o/2),r=Math.round(r/2)}render(e,t,a,o,r){e.getClearColor(this._oldClearColor),this._oldClearAlpha=e.getClearAlpha();let i=e.autoClear;e.autoClear=!1,e.setClearColor(this.clearColor,0),r&&e.state.buffers.stencil.setTest(!1),this.renderToScreen&&(this._fsQuad.material=this._basic,this._basic.map=a.texture,e.setRenderTarget(null),e.clear(),this._fsQuad.render(e)),this.highPassUniforms.tDiffuse.value=a.texture,this.highPassUniforms.luminosityThreshold.value=this.threshold,this._fsQuad.material=this.materialHighPassFilter,e.setRenderTarget(this.renderTargetBright),e.clear(),this._fsQuad.render(e);let l=this.renderTargetBright;for(let t=0;t<this.nMips;t++)this._fsQuad.material=this.separableBlurMaterials[t],this.separableBlurMaterials[t].uniforms.colorTexture.value=l.texture,this.separableBlurMaterials[t].uniforms.direction.value=eO.BlurDirectionX,e.setRenderTarget(this.renderTargetsHorizontal[t]),e.clear(),this._fsQuad.render(e),this.separableBlurMaterials[t].uniforms.colorTexture.value=this.renderTargetsHorizontal[t].texture,this.separableBlurMaterials[t].uniforms.direction.value=eO.BlurDirectionY,e.setRenderTarget(this.renderTargetsVertical[t]),e.clear(),this._fsQuad.render(e),l=this.renderTargetsVertical[t];this._fsQuad.material=this.compositeMaterial,this.compositeMaterial.uniforms.bloomStrength.value=this.strength,this.compositeMaterial.uniforms.bloomRadius.value=this.radius,this.compositeMaterial.uniforms.bloomTintColors.value=this.bloomTintColors,e.setRenderTarget(this.renderTargetsHorizontal[0]),e.clear(),this._fsQuad.render(e),this._fsQuad.material=this.blendMaterial,this.copyUniforms.tDiffuse.value=this.renderTargetsHorizontal[0].texture,r&&e.state.buffers.stencil.setTest(!0),this.renderToScreen?e.setRenderTarget(null):e.setRenderTarget(a),this._fsQuad.render(e),e.setClearColor(this._oldClearColor,this._oldClearAlpha),e.autoClear=i}_getSeparableBlurMaterial(e){let a=[],o=e/3;for(let t=0;t<e;t++)a.push(.39894*Math.exp(-.5*t*t/(o*o))/o);let r=[],i=[];for(let t=1;t<e;t+=2){let o=a[t],l=t+1<e?a[t+1]:0,s=o+l;r.push((t*o+(t+1)*l)/s),i.push(s)}return new t.ShaderMaterial({defines:{KERNEL_PAIRS:r.length},uniforms:{colorTexture:{value:null},invSize:{value:new t.Vector2(.5,.5)},direction:{value:new t.Vector2(.5,.5)},centerWeight:{value:a[0]},gaussianOffsets:{value:r},gaussianWeights:{value:i}},vertexShader:`

				varying vec2 vUv;

				void main() {

					vUv = uv;
					gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );

				}`,fragmentShader:`

				#include <common>

				varying vec2 vUv;

				uniform sampler2D colorTexture;
				uniform vec2 invSize;
				uniform vec2 direction;
				uniform float centerWeight;
				uniform float gaussianOffsets[KERNEL_PAIRS];
				uniform float gaussianWeights[KERNEL_PAIRS];

				void main() {

					vec3 diffuseSum = texture2D( colorTexture, vUv ).rgb * centerWeight;

					for ( int i = 0; i < KERNEL_PAIRS; i ++ ) {

						vec2 uvOffset = direction * invSize * gaussianOffsets[ i ];
						vec3 sample1 = texture2D( colorTexture, vUv + uvOffset ).rgb;
						vec3 sample2 = texture2D( colorTexture, vUv - uvOffset ).rgb;
						diffuseSum += ( sample1 + sample2 ) * gaussianWeights[ i ];

					}

					gl_FragColor = vec4( diffuseSum, 1.0 );

				}`})}_getCompositeMaterial(e){return new t.ShaderMaterial({defines:{NUM_MIPS:e},uniforms:{blurTexture1:{value:null},blurTexture2:{value:null},blurTexture3:{value:null},blurTexture4:{value:null},blurTexture5:{value:null},bloomStrength:{value:1},bloomFactors:{value:null},bloomTintColors:{value:null},bloomRadius:{value:0}},vertexShader:`

				varying vec2 vUv;

				void main() {

					vUv = uv;
					gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );

				}`,fragmentShader:`

				varying vec2 vUv;

				uniform sampler2D blurTexture1;
				uniform sampler2D blurTexture2;
				uniform sampler2D blurTexture3;
				uniform sampler2D blurTexture4;
				uniform sampler2D blurTexture5;
				uniform float bloomStrength;
				uniform float bloomRadius;
				uniform float bloomFactors[NUM_MIPS];
				uniform vec3 bloomTintColors[NUM_MIPS];

				float lerpBloomFactor( const in float factor ) {

					float mirrorFactor = 1.2 - factor;
					return mix( factor, mirrorFactor, bloomRadius );

				}

				void main() {

					// 3.0 for backwards compatibility with previous alpha-based intensity
					vec3 bloom = 3.0 * bloomStrength * (
						lerpBloomFactor( bloomFactors[ 0 ] ) * bloomTintColors[ 0 ] * texture2D( blurTexture1, vUv ).rgb +
						lerpBloomFactor( bloomFactors[ 1 ] ) * bloomTintColors[ 1 ] * texture2D( blurTexture2, vUv ).rgb +
						lerpBloomFactor( bloomFactors[ 2 ] ) * bloomTintColors[ 2 ] * texture2D( blurTexture3, vUv ).rgb +
						lerpBloomFactor( bloomFactors[ 3 ] ) * bloomTintColors[ 3 ] * texture2D( blurTexture4, vUv ).rgb +
						lerpBloomFactor( bloomFactors[ 4 ] ) * bloomTintColors[ 4 ] * texture2D( blurTexture5, vUv ).rgb
					);

					float bloomAlpha = max( bloom.r, max( bloom.g, bloom.b ) );
					gl_FragColor = vec4( bloom, bloomAlpha );

				}`})}}eO.BlurDirectionX=new t.Vector2(1,0),eO.BlurDirectionY=new t.Vector2(0,1);let e_=[0,0,0],eV=[.012,.006,-.008],eB=e=>{let a=e=>(e*(e+.0245786)-90537e-9)/(e*(.983729*e+.432951)+.238081),o=1.05/.6,r=a((.59719*e.r+.35458*e.g+.04823*e.b)*o),i=a((.076*e.r+.90834*e.g+.01566*e.b)*o),l=a((.0284*e.r+.13383*e.g+.83777*e.b)*o),s=new t.Color(1.60475*r-.53108*i-.07367*l,-.10208*r+1.10813*i-.00605*l,-.00327*r-.07276*i+1.07602*l),n=e=>{let t=Math.min(1,Math.max(0,e)),a=t<=.0031308?12.92*t:1.055*t**(1/2.4)-.055;return a+(a*a*(3-2*a)-a)*.2};return s.setRGB(n(s.r),n(s.g),n(s.b),t.LinearSRGBColorSpace)},eW=(e,a)=>{let o=new t.Color().setStyle(e,t.LinearSRGBColorSpace),r=new t.Color(e),i=(e,t,o)=>Math.min(a,Math.max(1e-4,e*Math.min(2,Math.max(.5,(o+.004)/(t+.004)))));for(let e=0;e<40;e+=1){let e=eB(r);r.setRGB(i(r.r,e.r,o.r),i(r.g,e.g,o.g),i(r.b,e.b,o.b))}return r};class eI extends eS{a;b;quad;material=new t.ShaderMaterial({uniforms:{tMap:{value:null},tCoc:{value:null},uTexel:{value:new t.Vector2},uStep:{value:.5},uMask:{value:0}},vertexShader:`
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,fragmentShader:`
      uniform sampler2D tMap;
      uniform sampler2D tCoc;
      uniform vec2 uTexel;
      uniform float uStep;
      uniform float uMask;
      varying vec2 vUv;
      // First step: the frame premultiplied by "is this blurred?" — the
      // backdrop (nothing drawn: CoC alpha 0) or a CoC past a pixel. Sharp
      // things (the type, the subject can) stay out of the soft copy.
      vec4 take(vec2 at) {
        if (uMask < 0.5) return texture2D(tMap, at);
        vec4 tc = texture2D(tCoc, at);
        float m = mix(1.0, smoothstep(0.75, 2.5, tc.r), tc.a);
        return vec4(texture2D(tMap, at).rgb * m, m);
      }
      void main() {
        vec2 o = uTexel * (uStep + 0.5);
        vec4 c = take(vUv + vec2(-o.x, -o.y));
        c += take(vUv + vec2(o.x, -o.y));
        c += take(vUv + vec2(-o.x, o.y));
        c += take(vUv + vec2(o.x, o.y));
        gl_FragColor = c * 0.25;
      }
    `,depthTest:!1,depthWrite:!1});constructor(){super(),this.needsSwap=!1,this.enabled=!1;const e={type:t.HalfFloatType,depthBuffer:!1};this.a=new t.WebGLRenderTarget(1,1,e),this.b=new t.WebGLRenderTarget(1,1,e),this.quad=new ez(this.material)}setSize(e,t){let a=Math.max(1,Math.round(e/2)),o=Math.max(1,Math.round(t/2));this.a.setSize(a,o),this.b.setSize(a,o)}step(e,t,a,o,r,i,l=!1){let s=this.material.uniforms;s.tMap.value=t,s.uMask.value=+!!l,s.uTexel.value.set(1/o,1/r),s.uStep.value=i,e.setRenderTarget(a),this.quad.render(e)}render(e,t,a){let{width:o,height:r}=this.a;this.step(e,a.texture,this.a,a.width,a.height,.5,!0),this.step(e,this.a.texture,this.b,o,r,1),this.step(e,this.b.texture,this.a,o,r,2)}dispose(){this.a.dispose(),this.b.dispose(),this.material.dispose(),this.quad.dispose()}}class eN extends eD{stats={calls:0,triangles:0};render(e,t,a,o,r){let i={calls:e.info.render.calls,triangles:e.info.render.triangles};super.render(e,t,a,o,r),this.stats={calls:e.info.render.calls-i.calls,triangles:e.info.render.triangles-i.triangles}}}let eG=12.2,eq=Math.PI/2*2.6,eK={z:-3.25,halfLength:3.4},ej={w:1.5,h:8.5,x:-4.1,y:.6,z:4,power:2.3},eH={w:1.1,h:8,x:4.5,y:.4,z:3.3,power:1.25},eX={w:.45,h:8,x:-4.8,y:.6,z:-3.6,power:1.35},eY={w:.45,h:8,x:4.8,y:.6,z:-3.6,power:1.35},eQ={w:6,h:4,x:0,y:5,z:.8,power:1.7},eZ={w:4.5,h:.9,x:0,y:-2.4,z:4.4,power:.45},e$=async e=>{let o=new t.Scene,r=new t.Mesh(new t.SphereGeometry(20,32,16),new t.ShaderMaterial({side:t.BackSide,vertexShader:`
        varying vec3 vDir;
        void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
      `,fragmentShader:`
        varying vec3 vDir;
        void main() {
          float y = vDir.y;
          vec3 floorCol = vec3(0.30, 0.25, 0.21);
          vec3 horizon = vec3(0.07, 0.065, 0.06);
          vec3 ceil = vec3(0.006, 0.006, 0.007);
          vec3 c = mix(floorCol, horizon, smoothstep(-0.65, -0.05, y));
          c = mix(c, ceil, smoothstep(-0.05, 0.35, y));
          gl_FragColor = vec4(c, 1.0);
        }
      `}));o.add(r);let i=(e,a,r)=>{let i,l,s=new t.Mesh(new t.PlaneGeometry(e.w,e.h),(i=e.power,l=e.h/e.w,new t.ShaderMaterial({side:t.DoubleSide,uniforms:{uColor:{value:new t.Color(1,1-.06*a,1-.14*a).multiplyScalar(i)},uAspect:{value:l}},vertexShader:`
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,fragmentShader:`
      uniform vec3 uColor;
      uniform float uAspect;
      varying vec2 vUv;
      void main() {
        vec2 p = abs(vUv - 0.5) * 2.0;
        // Edge falloff in absolute units, so thin strips keep a crisp body.
        vec2 soft = vec2(0.22, 0.22 / uAspect);
        float box = (1.0 - smoothstep(1.0 - soft.x, 1.0, p.x)) * (1.0 - smoothstep(1.0 - soft.y, 1.0, p.y));
        // A diffuser is hotter in the middle and falls off toward its frame.
        float hot = 0.72 + 0.28 * (1.0 - p.x * p.x) * (1.0 - 0.5 * p.y * p.y);
        gl_FragColor = vec4(uColor * box * hot, 1.0);
      }
    `})));s.position.set(e.x,e.y,e.z),s.lookAt(0,r??e.y,0),o.add(s)};i(ej,.2),i(eH,.5),i(eX,0),i(eY,0),i(eQ,.1,0),i(eZ,.8,0);let l=new t.WebGLRenderTarget(1,1,{type:t.HalfFloatType}),s=e.getRenderTarget();e.setRenderTarget(l);let n=e.compileAsync(o,new t.PerspectiveCamera(90,1,.1,100));e.setRenderTarget(s),await n,l.dispose(),await new Promise(e=>setTimeout(e,0));let u=new a.PMREMGenerator(e);u.compileCubemapShader(),await new Promise(e=>setTimeout(e,0));let c=u.fromScene(o,.015);return u.dispose(),o.traverse(e=>{e instanceof t.Mesh&&(e.geometry.dispose(),e.material.dispose())}),c},eJ={top:{radius:.3952,from:-.1612,to:-.02*.52},base:{radius:.4992,from:-.3432,to:-.1508},emitter:{radius:.8,from:-.06,to:.2}},e0=(e,a)=>new t.LatheGeometry(e.map(([e,a])=>new t.Vector2(e,a)),a),e1=(e,t,a,o,r)=>{let i=e.getAttribute("position");for(let e=0;e<i.count;e+=1){let l=i.getY(e);if(l<t||l>a)continue;let s=i.getX(e),n=i.getZ(e),u=Math.hypot(s,n);if(u<o)continue;let c=((Math.atan2(s,n)/(2*Math.PI)*24+100)%1-.5)/.4,h=(u-r*(1>Math.abs(c)?Math.sqrt(1-c*c):0))/u;i.setXYZ(e,s*h,l,n*h)}},e2=(e,t)=>{let a=e.onBeforeCompile.bind(e);return e.onBeforeCompile=(e,t)=>{a(e,t),e.fragmentShader=e.fragmentShader.replace("#include <opaque_fragment>",`{
          float hot = max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b));
          const float FROM = 0.620;
          const float OVER = 0.300;
          if (hot > FROM) outgoingLight *= (FROM + OVER * (1.0 - exp((FROM - hot) / OVER))) / hot;
        }
        #include <opaque_fragment>`)},e.customProgramCacheKey=()=>`${t}-calm-1`,e},e5=b.CAN.height/2,e3={stiffness:260,damping:13},e4={stiffness:170,damping:18},e6=[[0,-.62],[.9,-.62],[.965,-.595],[.99,-.53],[.99,-.36],[.975,-.345],[.975,-.315],[.99,-.3],[1,-.1],[.985,-.03],[.94,.03]],e9=[[.976,-.35],[.992,-.345],[.992,-.315],[.976,-.31]],e8=[[.93,.02],[.94,.07],[.9,.105],[.84,.105],[.8,.08],[.79,.03]],e7=[[.79,.045],[.782,.058],[.77,.058],[.762,.045]],te=[[.762,.05],[.6,.02],[.3,0],[0,-.006]],tt=(e,a)=>{let o=new t.LatheGeometry(e.map(([e,a])=>new t.Vector2(e,a)),a);return o.rotateX(Math.PI/2),o},ta=.21,to=`
  attribute vec2 aHome;
  attribute float aAcross;
  attribute float aNote;
  uniform float uPhase;
  uniform float uAway;
  varying vec2 vUv;
  varying float vFacing;
  varying float vNote;
  const float SLANT = ${ta.toFixed(3)};
  const float SPREAD = 0.520;

  float turn(float amount, float delay) {
    return clamp((amount - delay * SPREAD) / (1.0 - SPREAD), 0.0, 1.0);
  }

  void main() {
    vUv = uv;
    vNote = aNote;
    // The front: from the right when the cans come from the right, and back.
    float u = clamp(aAcross * 0.5 + 0.5, 0.0, 1.0);
    float order = u * 0.8 + 0.2 * (1.0 - aNote);
    float p = uPhase > 0.0 ? turn(uPhase, order) : -turn(-uPhase, 1.0 - order);
    // Opening the room or leaving: the letters beside the can go first.
    float side = aAcross < 0.0 ? -1.0 : 1.0;
    // (Only the ones that stand: added to a letter that is already turned
    // away the other way, it would bring that one back.)
    if (abs(p) < 0.5) p += side * turn(uAway, abs(aAcross) * 0.8 + 0.2 * aNote);
    float angle = p * 3.14159265;
    float c = cos(angle);
    float s = sin(angle);
    vFacing = c;
    vec2 q = position.xy;
    vec3 local = aNote > 0.5
      ? vec3(q.x + q.y * c * SLANT, q.y * c, q.y * s)
      : vec3(q.x * c + q.y * SLANT, q.y, -q.x * s);
    // It is carried along a little, and swings out toward the lens.
    local.x += p * (aNote > 0.5 ? 26.0 : 74.0);
    local.z += abs(s) * 46.0;
    // Past edge-on the other name has taken its place.
    if (abs(p) >= 0.5) local = vec3(0.0);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(vec3(aHome, 0.0) + local, 1.0);
  }
`,tr=`
  uniform sampler2D uMap;
  uniform vec3 uInk;
  uniform vec3 uAccent;
  varying vec2 vUv;
  varying float vFacing;
  varying float vNote;
  void main() {
    float a = texture2D(uMap, vUv).r;
    if (a < 0.004) discard;
    // Turning, the white catches the flavour's light. (No glint on top: anything
    // past the resting white blooms and fogs that side of the screen.)
    vec3 face = mix(uInk, uAccent, vNote);
    float lit = smoothstep(0.2, 0.94, vFacing);
    vec3 col = mix(uAccent * 0.75, face, lit);
    gl_FragColor = vec4(col, a);
  }
`,ti=`
  uniform sampler2D uMap;
  varying vec2 vUv;
  void main() {
    if (texture2D(uMap, vUv).r < 0.5) discard;
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
  }
`,tl=({glyphs:e,pair:t},a,o,r)=>{let i=[...a],l=e.get(i[0]),s=-(l?.left??0)*o,n=0;return{at:i.map((a,l)=>{let u=e.get(a),c=s+((u?.left??0)+(u?.right??0))/2*o;n=s+(u?.right??0)*o;let h=i[l+1];return s+=((h?t.get(a+h):u?.advance)??0)*o+r*o,{char:a,x:c}}),width:n}},ts=(e,a)=>{let o=new t.Group,{map:r,glyphs:i,cap:l}=a,s=Math.max(...e.flatMap(e=>[e.title.left,e.title.right]).map(e=>tl(a,e,1,-.02).width),.001),n=eW("#fff1d9",1.3),u=e.map(e=>{let a={uMap:{value:r},uPhase:{value:1},uAway:{value:0},uInk:{value:n},uAccent:{value:eW(e.accent,1.6)}},i=new t.ShaderMaterial({uniforms:a,vertexShader:to,fragmentShader:tr,transparent:!0,depthWrite:!1,side:t.DoubleSide}),l=new t.ShaderMaterial({uniforms:a,vertexShader:to,fragmentShader:ti,side:t.DoubleSide});i.forceSinglePass=!0,i.customProgramCacheKey=()=>"kova-title-5",l.customProgramCacheKey=()=>"kova-title-flat-5";let s=new t.BufferGeometry,u=new t.Mesh(s,i);return u.frustumCulled=!1,o.add(u),{entry:e,uniforms:a,material:i,flat:l,geometry:s,mesh:u}}),c="",h=(e,o,r)=>{let n=Math.min(33,.085*e),h=Math.min(1,(e-o-n)/((s+l*ta/2)*230)),d=`${e.toFixed(1)}/${h.toFixed(4)}/${o.toFixed(1)}`;return d!==c&&(c=d,u.forEach(s=>{var n,u;let c,d,p,m,f,v;return n=s.geometry,u=((e,t,o,r)=>{let i=[],s=(e,t,o,r,l,s,n=ta)=>{let{at:u,width:c}=tl(a,e,t,o?-.015:-.02),h="left"===l?s:"right"===l?s-c:s-c/2;return u.forEach(e=>i.push({char:e.char,x:h+e.x+r*n,y:r,size:t,note:o})),[h,h+c]},{left:n,right:u,notes:c}=e.title,h=230*t,d=65*t,p=l*(h+d)/2+20*t,[m]=s(n,h,0,0,"right",-o),[,f]=s(u,h,0,0,"left",o);return c.forEach(e=>{let t="above"===e.row?p:-p,i="left"===e.side,l=o+r*("above"===e.row===i?-.3:2.4);if("inner"===e.align)return void s(e.text,d,1,t,i?"right":"left",i?-l:l,r>0?ta:.04);let n=r>0?tl(a,e.text,d,-.015).width+l-(i?-m:f):0;s(e.text,d,1,t,e.side,(i?m:f)+Math.max(0,n)*(i?-1:1))}),i})(s.entry,h,o,r),c=[],d=[],p=[],m=[],f=[],v=[],void(u.forEach((a,o)=>{let r=i.get(a.char);if(!r)return;let l=1.25*a.size/2,s=.9090909090909091*a.size/2,[n,u,h,g]=r.uv;c.push(-l,-s,0,l,-s,0,l,s,0,-l,s,0),d.push(n,h,u,h,u,g,n,g);for(let o=0;o<4;o+=1)p.push(a.x,a.y),m.push(t.MathUtils.clamp(a.x/e,-1,1)),f.push(a.note);let x=4*o;v.push(x,x+1,x+2,x,x+2,x+3)}),n.setAttribute("position",new t.Float32BufferAttribute(c,3)),n.setAttribute("uv",new t.Float32BufferAttribute(d,2)),n.setAttribute("aHome",new t.Float32BufferAttribute(p,2)),n.setAttribute("aAcross",new t.Float32BufferAttribute(m,1)),n.setAttribute("aNote",new t.Float32BufferAttribute(f,1)),n.setIndex(v))})),h},d=(e,a)=>2*a*Math.tan(t.MathUtils.degToRad(e.fov)/2)/900,p=(e,a,o)=>{let r=u[e];r.uniforms.uPhase.value=t.MathUtils.clamp(a,-1,1),r.uniforms.uAway.value=t.MathUtils.clamp(o,0,1),r.mesh.visible=.999>Math.abs(a)&&o<.999},m=e.length,f=new t.Vector3,v=new t.Vector3;return{group:o,flats:u.map(e=>({src:e.mesh,material:e.flat})),layout({camera:e,y:t,z:a,gap:r}){e.updateMatrixWorld(),e.getWorldDirection(f),v.set(0,t,a).sub(e.position);let i=d(e,v.dot(f));o.position.set(0,t,a),o.quaternion.copy(e.quaternion),o.scale.setScalar(i),o.updateMatrixWorld(!0);let s=h(900*e.aspect/2,r/i+230*l*ta*.25,0),n=v.set(0,t,a).project(e).y,u=(s*(180*l+20)+45)/450;return[n-u,n+u]},update(e,t){u.forEach((a,o)=>p(o,((o-e+m/2)%m+m)%m-m/2,t))},set(e,t,a){h(900*e/2,t,a)},follow({camera:e,depth:t,y:a}){let r=d(e,t);o.quaternion.copy(e.quaternion),o.position.set(0,900*a*r/2,-t).applyQuaternion(e.quaternion).add(e.position),o.scale.setScalar(r),o.updateMatrixWorld(!0)},show:p,tint(e,t){u[e].uniforms.uAccent.value.copy(eW(t,1.6))},dispose(){u.forEach(e=>{e.geometry.dispose(),e.material.dispose(),e.flat.dispose()})}}},tn={far:3.42,near:1.66,tall:4.4},tu={far:3.5,near:1.45,tall:4.4},tc=[1.45,1],th={stiffness:70,damping:16.5},td={stiffness:260,damping:32},tp=`
  attribute float aFar;
  attribute float aOrder;
  attribute float aRow;
  uniform float uOn;
  varying vec2 vUv;
  varying float vRow;
  varying float vOn;
  varying vec3 vWorld;
  void main() {
    vUv = uv;
    vRow = aRow;
    float p = clamp((uOn - aOrder * 0.45) / 0.55, 0.0, 1.0);
    vOn = p;
    vec3 at = position;
    at.z = mix(aFar, at.z, p);
    vWorld = (modelMatrix * vec4(at, 1.0)).xyz;
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
  }
`,tm=`
  uniform sampler2D uMap;
  uniform vec3 uInk;
  uniform vec3 uAccent;
  varying vec2 vUv;
  varying float vRow;
  varying float vOn;
  varying vec3 vWorld;
  uniform sampler2D uRefl;
  uniform mat4 uReflMatrix;
  uniform float uReflAmt;
  uniform vec2 uReflTexel;
  void main() {
    float a = texture2D(uMap, vUv).r * smoothstep(0.0, 0.25, vOn);
    if (a < 0.004) discard;
    vec3 col = mix(uInk, uAccent, vRow);
    if (uReflAmt > 0.001) {
      vec4 rp = uReflMatrix * vec4(vWorld, 1.0);
      vec2 ruv = rp.xy / rp.w;
      vec2 off = uReflTexel * 5.0;
      vec4 refl = 0.25 * (texture2D(uRefl, ruv + off) + texture2D(uRefl, ruv - off) +
        texture2D(uRefl, ruv + off * vec2(1.0, -1.0)) + texture2D(uRefl, ruv - off * vec2(1.0, -1.0)));
      col = mix(col, refl.rgb, clamp(refl.a * uReflAmt * 0.30, 0.0, 1.0));
    }
    gl_FragColor = vec4(col, a);
  }
`,tf=1/45,tv=`
  ${L}
  uniform mat4 uPrevMVP;
  uniform float uScale;
  uniform float uMax;
  varying vec2 vVel;
  void main() {
    vec3 p = kovaWarp(position);
    vec4 curr = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    vec4 prev = uPrevMVP * vec4(p, 1.0);
    // NDC motion over the shutter, clamped.
    vec2 v = (curr.xy / curr.w - prev.xy / prev.w) * uScale;
    float len = length(v * 0.5);
    if (len > uMax) v *= uMax / len;
    // Stretch: leading faces forward, trailing faces back, by half each.
    vec3 n = normalize(normalMatrix * normal);
    float lead = dot(n.xy, v) >= 0.0 ? 0.5 : -0.5;
    gl_Position = curr;
    gl_Position.xy += v * lead * curr.w;
    vVel = v * 0.5;
  }
`,tg=`
  varying vec2 vVel;
  void main() { gl_FragColor = vec4(vVel, 0.0, 1.0); }
`,tx=e=>{let a=new t.Matrix4().lookAt(e.camPos,e.camAt,new t.Vector3(0,1,0)),o=new t.Quaternion().setFromRotationMatrix(a),r=Math.tan(t.MathUtils.degToRad(e.fov)/2);return{quaternion:o,px:e=>2*e*r/900,put:(t,a)=>{t.position.set(0,0,-a).applyQuaternion(o).add(e.camPos),t.quaternion.copy(o),t.updateMatrixWorld(!0)}}},tw=[{at:[172,246],phone:[64,264],size:[168,104],pose:[-26,22,96],depth:7.4},{at:[72,512],phone:[40,600],size:[122,84],pose:[30,-24,8],depth:7},{at:[1374,604],phone:[378,610],size:[134,92],pose:[-24,-26,-74],depth:6.8},{at:[1262,318],phone:[364,298],size:[128,80],pose:[26,30,168],depth:7.2},{at:[1410,160],phone:[408,160],size:[320,196],pose:[-24,30,140],depth:4.2},{at:[58,850],phone:[-18,712],size:[290,170],pose:[-28,20,-30],depth:3.8}];var ty=e.i(61521);let tb=[160,96];var tM=e.i(43700);let tS=(e,a,o,r,i)=>new t.TorusGeometry(e,a,o,r).rotateX(Math.PI/2).translate(0,i,0),tA=.026,tC=1.95,tT=.025,tz=2.7,tF=(e,t,a)=>e.copy(t).multiplyScalar(a),tR=r.FLAVOURS.length,tP=new t.Color(1,1,1),tk=new t.Color(0,0,0),tE=new t.Vector3(0,1,0),tU=new t.Color(0xdfe8ff),tD=[-.95,.95,-.6,.64],tL=[-.58,.58,-.86,.66],tO=[-.92,.92,-.48,.58],t_=[-.9,.9,-.3,.46],tV=[0,.25,1.1],tB=[0,.48,.6],tW={stiffness:46,damping:12.8};class tI{dusk=0;aim=x[0];open=0;ember=1;start=-1;to=-1;from={dusk:0,aim:this.aim,open:0,ember:1};update(e,a){a!==this.to&&(this.start=e,this.to=a,this.from={dusk:this.dusk,aim:this.aim,open:this.open,ember:this.ember});let{lerp:o,smoothstep:r}=t.MathUtils,{from:i}=this,l=a-this.start,s=.001>Math.abs(l)?1:(e-this.start)/l,n=r(s,0,.45),u=r(s,.4,.97);if(a<0){this.open=o(i.open,0,n),this.dusk=o(i.dusk,0,u),this.ember=o(o(i.ember,.35,n),1,u);return}let c=x[Math.min(a,x.length-1)];this.aim=o(i.open<.05?c:i.aim,c,r(s,0,.95)),this.dusk=o(i.dusk,1,n),this.open=o(i.open,1,u),this.ember=o(o(i.ember,i.open<.05?.35:1,n),1,u)}}let tN=[0,-.62,4.6],tG=[0,.14,0],tq=.25,tK=3.4,tj=1.95,tH=.76,tX=[.3,.2],tY=[.24,.2],tQ=[{x:1.34,z:-1.4,y:[.66,-.02],lean:[-.2,.46],pitch:.24,lit:.36},{x:1.7,z:-1.6,y:[-.05,.85],lean:[.5,-.16],pitch:.34,lit:.32}],tZ={stiffness:46,damping:12.5},t$={stiffness:120,damping:18},tJ={stiffness:62,damping:12.6},t0={stiffness:74,damping:16},t1={stiffness:260,damping:30},t2={stiffness:14,damping:7.4},t5={stiffness:120,damping:18.5},t3=e=>{let t=tR/2;return((e+t)%tR+tR)%tR-t},t4=(e,t)=>{let a=Math.min(e.r,e.g,e.b)-Math.min(t.r,t.g,t.b);a>0&&e.setRGB(e.r-a,e.g-a,e.b-a)},t6=async(e,p)=>{var m,f,v,g,x,k,U,D,L,V,B,W,I,N;let G,q,K,j,H,X,Y,J,ee,et,er,eh,eb,eM,eS,eA,eC,eT,ez,eR,eP,eE,eD,eL,eB,ej,eH,eX,eY,eQ,eZ,ta,to,tr,ti,t6,t9,t8,t7,ae,at,aa,ao,ar,ai,al,as,an,au,ac,ah,ad,ap,am,af,av,ag,ax,aw,ay,ab,aM,aS,aA,aC,aT,az,aF,aR,aP,ak,aE,aU,aD,aL,aO,a_,aV,aB,aW,aI,aN,aG,aq,aK,aj,aH,aX,aY,aQ,aZ,a$,aJ,a0,a1,a2,a5,a3,a4,a6,a9,a8,a7,oe,ot,oa,oo,or,oi,ol,os,on,ou,oc,oh,od,op,om,of,ov,og,ox,ow,oy,ob,oM,oS,oA,oC,oT,oz,oF,oR,oP,ok,oE,oU,oD,oL,oO,o_,oV,oB,oW,oI,oN,oG,oq,oK,oj,oH,oX,oY,oQ,oZ,o$,oJ,o0,o1,o2,o5,o3,o4,o6,o9,o8,o7,re,rt,ra,ro,rr,ri,rl,rs,rn,ru,rc,rh,rd,rp,rm,rf,rv,rg,rx,rw,ry,rb,rM,rS,rA,rC,rT,rz,rF,rR,rP,rk,rE,rU,rD,rL,rO,r_,rV,rB,rW=e=>new Promise(t=>{p.onProgress?.(e),requestAnimationFrame(()=>t())}),rI=()=>new Promise(e=>setTimeout(e,0)),rN=0,rG=async()=>{let e=rY.info.programs??[];for(let t=rN;t<e.length;t+=1)e[t].getUniforms(),e[t].getAttributes(),t%4==3&&await rI();rN=e.length,await rI()},rq=performance.now(),rK=(0,l.readTier)(),rj=_(rK.tier);rj.catch(()=>void 0);let rH=Promise.all(r.FLAVOURS.map(e=>{let t,a;return w((t=e.id,a=rK.labelSize,`/assets/labels/${t}${a<=1024?"-1k":""}.webp`))})),rX=w(rK.labelSize<=1024?"/assets/zero/smoke-1k.webp":"/assets/zero/smoke.webp");await rW(.2);let rY=new a.WebGLRenderer({antialias:!1,powerPreference:"high-performance",alpha:!1,stencil:!1});rY.toneMapping=t.NoToneMapping,rY.localClippingEnabled=!0,rY.setClearColor(0,1);let rQ=rY.domElement;rQ.className="block size-full select-none outline-none",rQ.style.touchAction="pan-y",rQ.setAttribute("aria-hidden","true"),e.appendChild(rQ);let rZ=new t.Scene,r$=new t.PerspectiveCamera(28,1,.1,60);await rI();let rJ=await e$(rY);rZ.environment=rJ.texture,await rW(.32);let r0=rY.capabilities.getMaxAnisotropy(),r1=await rj,r2=await rH,r5=[];for(let e=0;e<tR;e+=1){let a=r.FLAVOURS[e],o=r2[e],{texture:i,field:l}=y(o,a.color,r0),{material:s,uniforms:n}=Q(i,a.color,l),u=new t.Plane(new t.Vector3(0,1,0),1e4);s.clippingPlanes=[u];let c=new t.Mesh(r1,s);c.userData.index=e,rZ.add(c);let h=(e,t=M)=>new E(e,t);r5.push({index:e,mesh:c,uniforms:n,warp:new O(n),staged:!1,aloft:!1,wound:null,cut:u,label:i,print:o,follow:{mode:"carousel",pending:"carousel",switchAt:0},sweep:{spring:new E(1,P),dir:1,at:-1},s:{x:h(0),y:h(0),z:h(0),rx:h(0),ry:h(0),rz:h(0),scale:h(0),lit:h(0,z)}}),await rW(.32+.36*(e+1)/tR)}await rW(.7);let r3=.22+e5+.2,r4=new t.Vector3(1,0,0),r6=.22-e5-.13,r9=r6-.3432,r8=(B=rK.rigSegments,W=r9,H=[new t.Plane(new t.Vector3(0,1,0),-W)],X=new t.MeshPhysicalMaterial({color:1381914,metalness:.88,roughness:.3,clearcoat:.7,clearcoatRoughness:.14,clippingPlanes:H}),Y=new t.MeshStandardMaterial({color:0xd8d6d2,metalness:1,roughness:.12}),J=new t.MeshStandardMaterial({color:0xd8d6d2,metalness:1,roughness:.16,clippingPlanes:H}),ee={uCanXZ:{value:new t.Vector2},uCanShadow:{value:0}},(et=new t.MeshStandardMaterial({color:0xd8d6d2,metalness:1,roughness:.12,clippingPlanes:H})).onBeforeCompile=e=>{Object.assign(e.uniforms,ee),e.vertexShader=e.vertexShader.replace("#include <common>","#include <common>\nvarying vec3 vKovaWorld;").replace("#include <begin_vertex>","#include <begin_vertex>\nvKovaWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;"),e.fragmentShader=e.fragmentShader.replace("#include <common>","#include <common>\nvarying vec3 vKovaWorld;\nuniform vec2 uCanXZ;\nuniform float uCanShadow;").replace("#include <opaque_fragment>",`outgoingLight *= 1.0 - uCanShadow * 0.82 * (1.0 - smoothstep(0.1, 0.34, distance(vKovaWorld.xz, uCanXZ)));
        #include <opaque_fragment>`)},e2(et,"kova-pedestal-top"),e2(X,"kova-rig-dark"),e2(Y,"kova-rig-chrome"),e2(J,"kova-rig-chrome-clipped"),er=new t.MeshBasicMaterial({color:new t.Color(3,3,3),toneMapped:!1,clippingPlanes:H}),eh={uColor:{value:new t.Color}},(eb=new t.ShaderMaterial({uniforms:eh,vertexShader:`
      varying float vFacing;
      varying float vDown;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vec3 n = normalize(normalMatrix * normal);
        vFacing = clamp(dot(n, normalize(-mv.xyz)), 0.0, 1.0);
        // The tube's underside (the light exits downward) is the hot side.
        vDown = clamp(-normalize(mat3(modelMatrix) * normal).y, 0.0, 1.0);
        gl_Position = projectionMatrix * mv;
      }
    `,fragmentShader:`
      uniform vec3 uColor;
      varying float vFacing;
      varying float vDown;
      void main() {
        // Graded core: a narrow hot line in the tube's middle over a softer body.
        float core = vFacing * vFacing * vFacing;
        float body = 0.34 + 0.38 * vFacing + 0.3 * core * core;
        gl_FragColor = vec4(uColor * body * (0.72 + 0.28 * vDown), 1.0);
      }
    `})).customProgramCacheKey=()=>"kova-halo-1",eM={uColor:{value:new t.Color}},(eS=new t.ShaderMaterial({uniforms:eM,transparent:!0,depthWrite:!1,blending:t.AdditiveBlending,side:t.DoubleSide,vertexShader:`
      varying vec2 vP;
      void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,fragmentShader:`
      uniform vec3 uColor;
      varying vec2 vP;
      void main() {
        float r = length(vP);
        // Falloff away from the tube on both sides: steep inward (under
        // the dish), long outward (into the air).
        float d = r - 0.62;
        float w = d < 0.0 ? 0.1 : 0.07;
        float g = exp(-(d * d) / (w * w));
        g += 0.3 * exp(-abs(d) / 0.12) * (1.0 - smoothstep(0.8, 0.92, r));
        gl_FragColor = vec4(uColor * g, 1.0);
      }
    `})).customProgramCacheKey=()=>"kova-halo-air-2",eA=e2(new t.MeshPhysicalMaterial({color:1381914,metalness:.88,roughness:.3,clearcoat:.7,clearcoatRoughness:.14,side:t.DoubleSide}),"kova-hood"),eC=e2(new t.MeshStandardMaterial({color:723725,metalness:.25,roughness:.78,side:t.DoubleSide}),"kova-hood-under"),eT=new t.Group,ez=new t.Mesh((e1(G=e0([[0,-.66],[.92,-.66],[.96,-.63],[.96,-.59],[.96,-.38],[.96,-.34],[.92,-.31],[.78,-.29],[.76,-.27],[.76,-.2],[.72,-.17],[0,-.17]],3*B),-.595,-.375,.95,.013),G.deleteAttribute("normal"),G.deleteAttribute("uv"),(q=(0,d.mergeVertices)(G,1e-4)).computeVertexNormals(),G.dispose(),q),X),(eR=new t.Mesh(new t.TorusGeometry(.935,.011,8,2*B),J)).rotation.x=Math.PI/2,eR.position.y=-.305,eP=new t.Mesh(e0([[0,-.17],[.7,-.17],[.72,-.15],[.72,-.07],[.69,-.05],[.5,-.04],[.48,-.02],[0,-.02]],B),et),(eE=new t.Mesh(new t.TorusGeometry(.6,.012,6,B),er)).rotation.x=Math.PI/2,eE.position.y=-.035,eT.add(ez,eR,eP,eE),eD=new t.Group,eL=new t.Mesh(e0([[.795,-.04],[.77,-.062],[.665,-.062],[.655,-.04],[.585,-.04],[.575,-.062],[.52,-.06],[.4,-.03],[.2,-.008],[0,0]],B),eC),eB=new t.Mesh((e1(K=e0([[0,.2],[.6,.2],[.66,.18],[.69,.145],[.755,.135],[.79,.115],[.8,.09],[.8,.075],[.8,-.01],[.8,-.022],[.796,-.04]],3*B),-.011,.076,.79,.011),K.deleteAttribute("normal"),K.deleteAttribute("uv"),(j=(0,d.mergeVertices)(K,1e-4)).computeVertexNormals(),K.dispose(),j),eA),(ej=new t.Mesh(new t.TorusGeometry(.797,.009,8,2*B),Y)).rotation.x=Math.PI/2,ej.position.y=-.036,(eH=new t.Mesh(new t.TorusGeometry(.62,.015,8,2*B),eb)).rotation.x=Math.PI/2,eH.position.y=-.05,(eX=new t.Mesh(new t.RingGeometry(.3,.92,B,1),eS)).rotation.x=-Math.PI/2,eX.position.y=-.066,eX.renderOrder=2,eD.add(eB,eL,ej,eH,eX),eT.scale.setScalar(.52),eD.scale.setScalar(.56),eY=[new t.Plane(new t.Vector3(0,-1,0),W)],(eQ=(e,t,a)=>{e.transparent=!0,e.depthWrite=!1,e.clippingPlanes=eY,e.customProgramCacheKey=()=>t,e.onBeforeCompile=e=>{e.vertexShader=e.vertexShader.replace("#include <common>","#include <common>\nvarying float vKovaY;").replace("#include <begin_vertex>","#include <begin_vertex>\nvKovaY = (modelMatrix * vec4(transformed, 1.0)).y;"),e.fragmentShader=e.fragmentShader.replace("#include <common>","#include <common>\nvarying float vKovaY;").replace("#include <opaque_fragment>",`diffuseColor.a = ${a.toFixed(3)} * exp(-max(${W.toFixed(4)} - vKovaY, 0.0) * 6.0);
          #include <opaque_fragment>`)}})(eZ=new t.MeshStandardMaterial({color:789518,metalness:.6,roughness:.45}),"kova-refl-dark-1",.3),eQ(ta=new t.MeshStandardMaterial({color:0xd8d6d2,metalness:1,roughness:.2}),"kova-refl-top-1",.16),eQ(to=new t.MeshBasicMaterial({toneMapped:!1}),"kova-refl-glow-1",.2),(tr=new t.Group).add(new t.Mesh(ez.geometry,eZ),new t.Mesh(eP.geometry,ta)),(ti=new t.Mesh(eE.geometry,to)).rotation.x=Math.PI/2,ti.position.y=-.035,tr.add(ti),{pedestal:eT,emitter:eD,reflection:tr,syncReflection(){tr.position.set(eT.position.x,2*W-eT.position.y,eT.position.z),tr.scale.set(.52,-.52,.52),tr.visible=eT.visible,to.color.copy(er.color)},setGlow(e,a){er.color.copy(a).lerp(new t.Color(1,1,1),.65).multiplyScalar(1.45*e),eh.uColor.value.setRGB(1,.97,.93).lerp(a,.12).multiplyScalar(1.7*e),eM.uColor.value.setRGB(1,.95,.88).lerp(a,.72).multiplyScalar(.34*e)},setCanShadow(e,t,a){ee.uCanXZ.value.set(e,t),ee.uCanShadow.value=a},dispose(){[ez,eR,eP,eE,eB,eL,ej,eH,eX].forEach(e=>e.geometry.dispose()),J.dispose(),eS.dispose(),X.dispose(),Y.dispose(),eA.dispose(),eC.dispose(),et.dispose(),er.dispose(),eZ.dispose(),ta.dispose(),to.dispose(),eb.dispose()}});rZ.add(r8.pedestal,r8.emitter);let r7=((e,a)=>{let o=e.length,r=e=>(e-(o-1)/2)*eg,i=[],l=[],s=[],n=[];for(let e=0;e<o;e+=1){let t=i.length/3;for(let t=0;t<=4;t+=1){let a=(t/4-.5)*eg;for(let t of[-.592,-.378])i.push(.9625*Math.sin(r(e)+a),t,.9625*Math.cos(r(e)+a)),l.push(.9625*a,t-ex),s.push(e)}for(let e=0;e<4;e+=1){let a=t+2*e;n.push(a,a+2,a+1,a+1,a+2,a+3)}}let u=new t.BufferGeometry;u.setAttribute("position",new t.Float32BufferAttribute(i,3)),u.setAttribute("aLocal",new t.Float32BufferAttribute(l,2)),u.setAttribute("aLamp",new t.Float32BufferAttribute(s,1)),u.setIndex(n);let c={uLamp:{value:Array.from({length:o},()=>new t.Vector2)},uOwn:{value:e.map(e=>e.clone())},uFloorY:{value:a}},h=new t.ShaderMaterial({uniforms:c,transparent:!0,depthWrite:!1,blending:t.AdditiveBlending,vertexShader:`
      attribute vec2 aLocal;
      attribute float aLamp;
      uniform vec2 uLamp[${o}];
      uniform vec3 uOwn[${o}];
      varying vec3 vOwn;
      varying vec2 vLocal;
      varying vec2 vLamp;
      varying float vWorldY;
      void main() {
        vLocal = aLocal;
        vLamp = uLamp[int(aLamp + 0.5)];
        vOwn = uOwn[int(aLamp + 0.5)];
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorldY = world.y;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,fragmentShader:`
      varying vec3 vOwn;
      uniform float uFloorY;
      varying vec2 vLocal;
      varying vec2 vLamp;
      varying float vWorldY;
      void main() {
        // The pedestal sinks into the floor: nothing shows below it.
        if (vWorldY < uFloorY) discard;
        float lit = vLamp.x;
        // The slit: a capsule that grows from a dash to the flute's height.
        float halfW = mix(0.0055, 0.0085, lit);
        float halfH = mix(0.022, ${(.8*ew).toFixed(4)}, lit);
        vec2 d = vec2(vLocal.x, max(abs(vLocal.y) - (halfH - halfW), 0.0));
        float dist = length(d) - halfW;
        float aa = max(fwidth(dist), 1e-4);
        float core = 1.0 - smoothstep(-aa, aa, dist);
        // Its wash on the metal, gone before the patch's own edges.
        float x = abs(vLocal.x) / ${(eg/2*.9625).toFixed(4)};
        float y = abs(vLocal.y) / ${ew.toFixed(4)};
        float edge = (1.0 - smoothstep(0.55, 1.0, x)) * (1.0 - smoothstep(0.82, 1.0, y));
        float wash = exp(-max(dist, 0.0) / 0.028) * edge;
        vec3 colour = vOwn * mix(0.6, 1.7, lit) * core;
        // Burning, the middle of the slit goes toward white.
        float heart = 1.0 - smoothstep(-halfW, 0.0, dist);
        colour += vec3(0.75) * heart * lit;
        colour += vOwn * wash * lit * 0.6;
        gl_FragColor = vec4(colour * vLamp.y, 1.0);
      }
    `});h.customProgramCacheKey=()=>"kova-lamps-2";let d=new t.Mesh(u,h);d.renderOrder=1;let p=new Float32Array(o),m=new t.Vector3,f=new t.Vector3,v=(e,t,a,o,r)=>(e.set(.9625*Math.sin(t),ex,.9625*Math.cos(t)),d.localToWorld(e).project(r),e.set((.5*e.x+.5)*a,(.5-.5*e.y)*o,0));return{mesh:d,update(e,a,r,i){for(let l=0;l<o;l+=1){let s=((l-e)%o+1.5*o)%o-o/2,n=t.MathUtils.clamp(1-Math.abs(s),0,1);p[l]+=((l===r)-p[l])*i;let u=n*n*(3-2*n),h=l/o*.6;c.uLamp.value[l].set(Math.max(u,.85*p[l]),t.MathUtils.smoothstep(a,h,h+.4))}},pick(e,t,a,i,l){for(let s=0;s<o;s+=1){v(m,r(s),a,i,l),v(f,r(s)+eg/2,a,i,l);let o=Math.max(5,Math.abs(f.x-m.x));if(Math.abs(e-m.x)<=o&&26>=Math.abs(t-m.y))return s}return -1},dispose(){u.dispose(),h.dispose()}}})(r.FLAVOURS.map(e=>{var a;let o,r;return a=e.accent,o=new t.Color(a),r={h:0,s:0,l:0},o.getHSL(r),o.setHSL(r.h,1,.5),o.multiplyScalar(1/Math.max(o.r,o.g,o.b,.001))}),r9);r8.pedestal.add(r7.mesh);let ie=-1,it=(I=r9,t6={uTime:{value:0},uFrame:{value:0},uRes:{value:new t.Vector2(1,1)},uAspect:{value:1},uFloorY:{value:I},uGlow:{value:new t.Color},uRing:{value:new t.Color},uPedestal:{value:0},uFlood:{value:0},uFloodColor:{value:new t.Color},uFloodAt:{value:new t.Vector2(0,0)},uSet:{value:new t.Vector2(0,2.2)},uKeyAt:{value:new t.Vector2(.2,1.1)},uSetOn:{value:1},uDusk:{value:0},uEmber:{value:1},uZero:{value:0},uDark:{value:0},uCasters:{value:Array.from({length:8},()=>new t.Vector4)},uSmoke:{value:null},uHasSmoke:{value:0},uSmokeLit:{value:new t.Color(.62,.6,.55)},uSmokeAsh:{value:new t.Color(.1,.11,.1)},uField:{value:null},uFieldOn:{value:0},uBlast:{value:0},uBlastAt:{value:new t.Vector2(.5,.5)},uWashA:{value:new t.Color(0,0,0)},uWashB:{value:new t.Color(0,0,0)},uWashAmt:{value:0},uAccent:{value:new t.Vector3(0,1.8,1)},uStand:{value:0},uSheet:{value:new t.Vector2},uHits:{value:Array.from({length:8},()=>new t.Vector4)},uHitColours:{value:Array.from({length:8},()=>new t.Color)},uHitMax:{value:0},uRefl:{value:null},uReflMatrix:{value:new t.Matrix4},uReflAmt:{value:0},uReflTexel:{value:new t.Vector2(1,1)}},(t9=new t.ShaderMaterial({uniforms:t6,depthWrite:!1,depthTest:!1,vertexShader:`
      attribute float arc;
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying float vArc;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        vNormal = normal;
        vArc = arc;
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,fragmentShader:`
      uniform float uTime;
      uniform float uFrame;
      uniform vec2 uRes;
      uniform float uAspect;
      uniform float uFloorY;
      uniform vec3 uGlow;
      uniform vec3 uRing;
      uniform float uPedestal;
      uniform float uFlood;
      uniform vec3 uFloodColor;
      uniform vec2 uFloodAt;
      uniform vec2 uSet;
      uniform vec2 uKeyAt;
      uniform float uSetOn;
      uniform float uDusk;
      uniform float uEmber;
      uniform float uZero;
      uniform float uDark;
      uniform vec4 uCasters[8];
      uniform sampler2D uSmoke;
      uniform float uHasSmoke;
      uniform vec3 uSmokeLit;
      uniform vec3 uSmokeAsh;
      uniform sampler2D uField;
      uniform float uFieldOn;
      uniform float uBlast;
      uniform vec2 uBlastAt;
      uniform vec3 uWashA;
      uniform vec3 uWashB;
      uniform float uWashAmt;
      uniform vec3 uAccent;
      uniform float uStand;
      uniform vec2 uSheet;
      uniform vec4 uHits[8];
      uniform vec3 uHitColours[8];
      uniform float uHitMax;
      uniform sampler2D uRefl;
      uniform mat4 uReflMatrix;
      uniform float uReflAmt;
      uniform vec2 uReflTexel;
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying float vArc;

      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p); vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
      }
      float fbm(vec2 p) {
        float a = 0.5, s = 0.0;
        for (int i = 0; i < 5; i++) { s += a * noise(p); p *= 2.03; a *= 0.5; }
        return s;
      }
      float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
      // No pow() on bases that can be negative or zero: undefined in GLSL,
      // NaN on Metal, and bloom spreads one NaN over the whole frame.
      float sq(float x) { return x * x; }
      // A colour's own shadow: the same light after a second pass through the
      // pigment. Darker and purer, never greyer (a plainly dimmed lime is
      // olive, a dimmed orange is brown: both read as dirt).
      vec3 deep(vec3 c) { return c * c / max(max(c.r, max(c.g, c.b)), 1e-4); }

      void main() {
        vec2 uv = gl_FragCoord.xy / uRes;
        float h = max(0.0, vWorld.y - uFloorY);
        // How much this point is floor (1) vs wall (0).
        float floorness = clamp(vNormal.y, 0.0, 1.0);

        /* Stage light (irradiance, linear). */
        // The overhead key: a soft pool on the floor around the rig that
        // climbs the cove and dies off up the wall into the void.
        vec2 kp = vec2(vWorld.x * 0.2, (vWorld.z - 0.4) * 0.26);
        float key = exp(-dot(kp, kp)) * 0.34;
        key *= exp(-h * 0.85);
        // The cove strip grazes the wall above it and spills across the floor.
        float ax = vWorld.x / ${(.82*eK.halfLength).toFixed(3)};
        float along = exp(-ax * ax * ax * ax);
        float dz = vWorld.z - ${eK.z.toFixed(3)};
        float wash = along * (exp(-h * 1.5) * 0.85 * (1.0 - floorness) + exp(-max(dz, 0.0) * 0.75) * 0.3 * floorness);
        wash += along * exp(-abs(dz) * 9.0 - h * 9.0) * 0.35;
        // The pedestal ring throws a coloured pool around its foot.
        float r = length(vWorld.xz);
        float pool = exp(-max(r - 0.5, 0.0) * 2.1) * floorness * uPedestal;

        /* Contact shadows. */
        float occ = 1.0;
        // The pedestal's footprint (ambient occlusion around its base) and
        // the long soft shadow it throws forward, away from the cove strip.
        occ *= 1.0 - uPedestal * 0.78 * exp(-max(r - 0.48, 0.0) * 9.0) * floorness;
        float fwd = smoothstep(0.3, 1.2, vWorld.z) * exp(-max(vWorld.z, 0.0) * 0.32);
        occ *= 1.0 - uPedestal * 0.5 * fwd * exp(-sq(vWorld.x / 0.62)) * floorness;
        // A soft blob under every can: wider and fainter the higher it hovers.
        float shade = 0.0;
        for (int i = 0; i < 8; i++) {
          vec4 c = uCasters[i];
          if (c.w <= 0.0) continue;
          float rad = 0.32 + c.z * 0.32;
          vec2 d = (vWorld.xz - c.xy) / vec2(rad, rad * 0.8);
          shade += c.w * exp(-dot(d, d) * 1.6) / (1.0 + c.z * 0.9);
        }
        occ *= 1.0 - clamp(shade, 0.0, 0.85) * floorness;

        vec3 albedo = vec3(0.55);
        // The neutral key gives way to the world's colour (iteration 9): a
        // beige pool under a lime can read as a tint, not a world.
        vec3 light = vec3(1.0, 0.95, 0.9) * key * (1.0 - uWashAmt) + mix(deep(uGlow), uGlow, clamp(wash, 0.0, 1.0)) * wash + mix(deep(uRing), uRing, 0.4) * pool * 0.45;
        vec3 col = albedo * light * occ;
        /* The world's colour (iteration 9): a saturated wash pooled round
           the rig on the floor and climbing the backdrop behind it, from the
           floor's colour (A) to the backdrop's (B) by height, broken by slow
           noise so it reads as coloured light. The floor toward the lens
           falls to near black: the overlay type sits there. */
        if (uWashAmt > 0.001) {
          /* Pure colour into black (ADR-0050): the field is the colour's own
             shadow (deep()), the frame's edges are black, and the light
             lives in ONE luminous accent on the backdrop. Nothing here is
             mixed toward grey. */
          /* A tall screen (phones, tablets upright) looks down on three
             times as much floor before the stage as a wide one, and with
             the wide screen's fall-off all of it past the pedestal was
             black: a hole under the stage (user, 2026-12-17). There the
             light reaches further toward the lens and dies off slowly, to
             the same near black at the frame's foot. */
          float tall = 1.0 - smoothstep(0.8, 1.2, uAspect);
          vec2 wq = vec2(vWorld.x * 0.2, (vWorld.z + 1.6) * mix(0.34, 0.15, tall));
          float wPool = exp(-dot(wq, wq)) * floorness;
          vec2 ww = vec2(vWorld.x * 0.15, (h - 1.2) * 0.42);
          float wWall = exp(-dot(ww, ww)) * (1.0 - floorness);
          float wNear = 1.0 - smoothstep(0.0, mix(3.6, 9.5, tall), vWorld.z) * 0.96 * floorness;
          vec3 wc = mix(uWashA, uWashB, smoothstep(-0.3, 3.2, h + (1.0 - floorness) * 0.9));
          vec3 field = deep(wc);
          float br = 0.8 + 0.4 * noise(vec2(vWorld.x * 0.45 + uTime * 0.05, h * 0.35 + vWorld.z * 0.3 - uTime * 0.03));
          // The rig's own pool reads hotter in the wash (a light from above).
          float core = exp(-max(r - 0.4, 0.0) * mix(1.1, 0.55, tall)) * floorness * uPedestal;
          // The accent: on the wall (a source behind the subject), and its
          // reflection pooled on the lacquered floor beneath it.
          // (Wider for the line-up, whose wide lens sets the wall further back.)
          float spread = 1.0 + 0.4 * uStand;
          vec2 aq = vec2((vWorld.x - uAccent.x) * 0.55, (h - uAccent.y) * 0.62) / spread;
          float aWall = exp(-dot(aq, aq)) * (1.0 - floorness);
          float aHot = exp(-dot(aq, aq) * 4.0) * (1.0 - floorness);
          vec2 af = vec2((vWorld.x - uAccent.x) * 0.45, (vWorld.z + 2.2) * 0.5);
          float aFloor = exp(-dot(af, af)) * floorness;
          vec3 accent = mix(field, wc, aWall) * aWall * 1.15 + field * aFloor * 0.3
            + wc * (core * 0.6 + aHot * 1.5);
          col += (field * (wPool * mix(0.4, 0.75, tall) + wWall * 0.5) + accent * uAccent.z) * wNear * br * occ;
          // The line-up's floor: the colour pooled under the row of cans.
          if (uStand > 0.001) {
            float lit = exp(-sq(vWorld.x / 2.7)) * exp(-max(vWorld.z - 0.6, 0.0) * 0.42) * floorness;
            col += mix(field, wc, lit) * lit * 0.85 * uStand * occ;
            // And the light behind it: a broad glow standing on the horizon, as in
            // the hero, paler at its heart, its foot spilling over the floor.
            vec2 bq = vec2(vWorld.x * 0.2, (h - 0.7) * 0.3);
            float bd = dot(bq, bq);
            float glow = exp(-bd);
            float heart = exp(-bd * 3.4);
            float spill = exp(-sq(vWorld.x * 0.24)) * exp(-max(vWorld.z + 3.2, 0.0) * 0.5);
            vec3 pale = mix(wc, vec3(max(wc.r, max(wc.g, wc.b))), 0.3);
            col += (mix(field, wc, glow) * glow * 1.9 + pale * heart * 1.5) * (1.0 - floorness) * uStand;
            col += mix(wc, pale, spill) * spill * 1.1 * floorness * uStand * occ;
          }
          // The frame falls away from the light, all the way to black.
          float edge = smoothstep(0.7, 4.0, abs(vWorld.x - uAccent.x * 0.5) / (spread + 0.5 * uStand)) + smoothstep(3.0, 6.0, h) * 0.8 * (1.0 - uStand);
          col *= 1.0 - clamp(edge, 0.0, 1.0) * uWashAmt;
        }
        // A lacquered floor: the cove strip and the lit wall reflect in it as
        // a long soft streak toward the camera, strongest at grazing angles
        // (near the cove), and the pedestal's shadow breaks it.
        float graze = smoothstep(2.0, -3.0, vWorld.z);
        float streak = along * exp(-max(dz, 0.0) * 0.42) * (0.25 + 0.75 * exp(-sq(vWorld.x / 2.2)));
        col += deep(uGlow) * (0.32 * streak + 0.05 * graze * exp(-sq(vWorld.x / 3.0)))
          * floorness * mix(1.0, occ, 0.8);

        /* The flood: the colour rises from under the hero can, along the
           surface (arc length), up the cove and the wall. The front is soft
           and broken by slow noise, so it reads as light pouring in. */
        if (uFlood > 0.001) {
          float sAt = 9.000 - uFloodAt.y;
          vec2 q = vec2((vWorld.x - uFloodAt.x) * 0.7, vArc - sAt);
          float dist = length(q) + (fbm(vWorld.xz * 0.35 + vec2(0.0, vWorld.y * 0.35) + uTime * 0.04) - 0.5) * 2.2;
          float reach = uFlood * 17.0;
          float flood = smoothstep(reach, reach - 3.2, dist);
          // The flooded room is a lit set (iteration 6), not a colour field:
          // its own colour deep in shadow (near black in the corners), a round
          // glow on the cyc behind the can, the key pooling on the floor under
          // it, a brighter line where the light finds the cove, the glow
          // streaked in the lacquered floor. All of it < 1.25 linear: no bloom.
          vec3 fc = uFloodColor;
          /* Like the worlds (ADR-0050): walls and floor take the colour's own
             shadow (deep()), the glow is the one accent, in full colour
             with a little white in it, and the corners are black. */
          vec3 fcG = deep(fc);
          vec3 keyCol = mix(fc * 1.5, vec3(1.0), 0.1);
          vec3 room = fcG * 0.012;
          // (Lab switch: uSetOn 0 = a flat fill, to measure what the set costs.)
          if (uSetOn > 0.5) {
          // The line of sight through the can: the light mirrors about it on
          // screen at every depth, wherever the camera stands.
          float rx = vWorld.x - uKeyAt.x - uSet.x * (vWorld.z - uKeyAt.y);
          /* One source, and everything mirrored about it: a round glow on the
             wall behind the can. Gaussians only, so it has no edge to see. */
          vec2 bp = vec2(rx, h - uSet.y);
          float bd = dot(bp * vec2(0.52, 0.5), bp * vec2(0.52, 0.5));
          float hot = exp(-bd * 2.6);
          float halo = exp(-bd * 0.85);
          float spill = exp(-bd * 0.26);
          float portraitSet = 1.0 - step(0.9, uAspect);
          // (Portrait: the feature row sits on the horizon, so the spill
          // stays on the wall — on the floor it read as a pale band behind
          // the icons, iteration 7.)
          room += (keyCol * hot * 0.42 + mix(fcG, fc, halo) * halo * 0.42 + fcG * spill * 0.4)
            * (1.0 - floorness * mix(0.45, 0.7, portraitSet));
          // The cove catches the light along the horizon: depth.
          float coveLine = exp(-sq((vArc - ${(eG+.3*eq).toFixed(3)}) * 1.3));
          room += keyCol * coveLine * exp(-sq(rx / 3.2)) * mix(0.16, 0.025, portraitSet);
          // The key's pool on the floor under the can, and its wider skirt.
          vec2 kq = vec2(rx, vWorld.z - uKeyAt.y) / vec2(1.9, 1.2);
          float kd = dot(kq, kq);
          // (Portrait: the copy lies on this floor, so the pool is a glint.)
          room += (keyCol * exp(-kd) * 0.4 + fcG * exp(-kd * 0.22) * 0.2) * floorness * mix(1.0, 0.35, portraitSet);
          // The lacquered floor: the glow mirrored as a long streak,
          // strongest at grazing angles near the cove.
          float streakR = exp(-sq(rx / 0.95)) * exp(-max(vWorld.z + 3.2, 0.0) * 0.42);
          room += keyCol * streakR * 0.22 * floorness * mix(1.0, 0.35, portraitSet);
          // The key is above the can: the floor falls off toward the camera
          // (depth, and on portrait the copy sits there: it needs the dark).
          float front = smoothstep(uKeyAt.y + mix(0.6, -0.6, portraitSet), uKeyAt.y + mix(3.2, 2.2, portraitSet), vWorld.z) * floorness;
          room *= 1.0 - front * mix(0.45, 0.72, portraitSet);
          // The frame falls away from the light: darker sides and ceiling.
          float vig = smoothstep(1.2, 4.8, abs(rx)) + smoothstep(3.0, 6.0, h) * (1.0 - floorness) * 0.8;
          room *= 1.0 - clamp(vig, 0.0, 1.0);
          // The dusk: all of it sinks into black but a soft halo round the can.
          room *= mix(1.0, mix(1.05 * exp(-bd * 1.25), 0.22 * exp(-kd * 0.5), floorness) * uEmber, uDusk * 0.86);
          } else { room = fc * 0.5; }
          room *= mix(1.0, occ, 0.85);
          // A little grain: the flood is light on a painted cyc, not a fill.
          float g = ign(gl_FragCoord.xy + mod(uFrame, 61.0) * vec2(7.3, 3.1)) - 0.5;
          room *= 1.0 + g * 0.045;
          // The front edge glows a touch brighter as it passes.
          float edge = flood * (1.0 - flood) * 4.0;
          room += fcG * edge * 0.25;
          col = mix(col, room, flood);
        }

        /* A can slams down: a ring of its own colour runs out over the lacquer
           from its feet, and the reflections ripple as it passes. */
        vec2 ripple = vec2(0.0);
        if (uHitMax > 0.002 && floorness > 0.0) {
          for (int i = 0; i < 8; i++) {
            vec4 hit = uHits[i];
            if (hit.w < 0.002) continue;
            vec2 hv = vWorld.xz - hit.xy;
            float hd = length(hv);
            float hx = (hd - hit.z) / (0.07 + hit.z * 0.07);
            float ring = exp(-hx * hx);
            float pool = exp(-hd * hd * 3.5) * hit.w;
            col += uHitColours[i] * (ring * 1.1 + pool * 1.6) * hit.w * floorness;
            ripple += hv / max(hd, 1e-3) * hx * ring * hit.w;
          }
        }

        /* The planar reflection (desktop): the hero can and the pedestal in
           the lacquer, blurred wider the further it falls from the contact
           (a glossy floor, not a mirror), fading toward the camera. After
           the flood, so the room's sweep reflects the can too. */
        if (uReflAmt > 0.001 && floorness > 0.5) {
          vec4 rp = uReflMatrix * vec4(vWorld, 1.0);
          vec2 ruv = rp.xy / rp.w + ripple * 0.03;
          // (Seen from just over the floor, a little depth is a lot of screen.)
          float away = max(vWorld.z - mix(0.35, 1.0, uStand), 0.0) * mix(1.0, 0.22, uStand);
          float spread = 1.5 + away * 5.0;
          vec4 refl = texture2D(uRefl, ruv) * 0.2;
          refl += texture2D(uRefl, ruv + vec2(spread, 0.0) * uReflTexel) * 0.1;
          refl += texture2D(uRefl, ruv - vec2(spread, 0.0) * uReflTexel) * 0.1;
          refl += texture2D(uRefl, ruv + vec2(0.0, spread * 1.6) * uReflTexel) * 0.1;
          refl += texture2D(uRefl, ruv - vec2(0.0, spread * 1.6) * uReflTexel) * 0.1;
          refl += texture2D(uRefl, ruv + vec2(spread, spread * 1.6) * 0.7 * uReflTexel) * 0.1;
          refl += texture2D(uRefl, ruv - vec2(spread, spread * 1.6) * 0.7 * uReflTexel) * 0.1;
          refl += texture2D(uRefl, ruv + vec2(spread, -spread * 1.6) * 0.7 * uReflTexel) * 0.1;
          refl += texture2D(uRefl, ruv - vec2(spread, -spread * 1.6) * 0.7 * uReflTexel) * 0.1;
          float fade = uReflAmt * exp(-away * 0.3) * smoothstep(-3.4, -1.6, vWorld.z);
          // Over the floor's own light (the flood included): the mirrored
          // object replaces a share of it, as a glossy coat would show it.
          col = mix(col, refl.rgb, clamp(refl.a * fade, 0.0, 1.0));
        }

        /* Zero: a smoke field in the flavour's colour, drifting sideways (screen space).
           Iteration 9: the pointer pushes and swirls it (the velocity
           field's displacement, uField), and the launch blows it apart
           (uBlast): a ragged shock front races out from the Zero can,
           throwing the smoke outward with a twist; inside the front it is
           blown clear down to thin wisps, a dense rim rides the front, and
           the last of it goes as the front leaves the frame. */
        if (uZero > 0.001) {
          vec2 push = vec2(0.0);
          if (uFieldOn > 0.5) push = texture2D(uField, uv).zw * vec2(1.0 / uAspect, 1.0);
          vec2 bd = (uv - uBlastAt) * vec2(uAspect, 1.0);
          float br = length(bd);
          vec2 bn = bd / max(br, 1e-3);
          float rag = noise(vec2(atan(bd.y, bd.x) * 2.4 + 7.0, uBlast * 2.0)) - 0.5;
          float front = uBlast * (2.6 + rag * 1.1);
          float on = smoothstep(0.0, 0.06, uBlast);
          // The flow: thrown outward (hardest near the can) and twisted.
          float throwD = uBlast * (0.3 + 1.1 * uBlast) * exp(-br * 0.45);
          float twist = uBlast * 1.3 * exp(-br * 1.2);
          vec2 sd = bd - bn * throwD;
          float cs = cos(twist);
          float sn = sin(twist);
          sd = vec2(cs * sd.x - sn * sd.y, sn * sd.x + cs * sd.y);
          vec2 suvRaw = uBlastAt + sd * vec2(1.0 / uAspect, 1.0) - push;
          vec2 c = (uv - vec2(0.5, 0.3)) * vec2(uAspect, 1.0);
          vec2 p = vec2(suvRaw.x * uAspect, suvRaw.y) * 2.2;
          float t = uTime * 0.05;
          float s = fbm(p + vec2(t, -t * 0.4) + fbm(p * 0.8 - t) * 0.9);
          float bands = smoothstep(0.25, 0.8, s) * (0.55 + 0.45 * smoothstep(0.0, 0.5, uv.y) * smoothstep(1.0, 0.6, uv.y));
          if (uHasSmoke > 0.5) {
            vec2 suv = vec2((suvRaw.x - 0.5) * uAspect / 1.79 + 0.5, 1.0 - suvRaw.y);
            float a = texture2D(uSmoke, suv * vec2(0.9, 0.95) + vec2(t * 0.18, 0.02)).r;
            float b = texture2D(uSmoke, vec2(1.0 - suv.x, suv.y) * 1.12 + vec2(-t * 0.26, -0.04)).r;
            bands = smoothstep(0.04, 0.85, max(a, b * 0.75));
          }
          // Where the pointer stirred it, the smoke catches a little more light.
          bands = clamp(bands + smoothstep(0.0, 0.2, length(push)) * 0.12, 0.0, 1.0);
          float rim = exp(-sq((br - front) / 0.24)) * on * (1.0 - smoothstep(0.5, 0.95, uBlast));
          vec3 smoke = mix(uSmokeAsh, uSmokeLit, clamp(bands * 0.82 + rim * 0.35, 0.0, 1.0));
          smoke *= 0.12 + 0.88 * exp(-dot(c, c) * 2.0);
          float portrait = 1.0 - step(0.9, uAspect);
          vec2 qc = mix(vec2(0.12, 0.12), vec2(0.5, 0.3), portrait);
          vec2 qq = (uv - qc) * mix(vec2(uAspect * 0.9, 1.6), vec2(0.9, 3.2), portrait);
          smoke *= 1.0 - mix(0.55, 0.62, portrait) * exp(-dot(qq, qq) * 1.6) * (1.0 - on);
          // Blown clear inside the front, down to thin wisps that thin out.
          float clear = (1.0 - smoothstep(front - 0.6, front + 0.04, br)) * on;
          float wisps = bands * 0.42 * (1.0 - smoothstep(0.35, 0.9, uBlast));
          float cover = mix(1.0, wisps, clear);
          cover = max(cover, rim * 0.5 * bands);
          cover *= 1.0 - smoothstep(0.72, 1.0, uBlast);
          col = mix(col, smoke, clamp(cover, 0.0, 1.0) * uZero);
        }
        // The line-up's floor is a sheet: nothing this side of its near edge.
        if (uSheet.y > 0.0 && floorness > 0.5) {
          float past = vWorld.z - uSheet.x;
          float px = clamp(fwidth(past), 1e-4, 0.2);
          col *= 1.0 - smoothstep(-px, 0.0, past) * uSheet.y;
        }
        col *= 1.0 - uDark;
        gl_FragColor = vec4(col, 1.0);
      }
    `})).customProgramCacheKey=()=>"kova-cyc-32",(t8=new t.Mesh((e=>{let a=(()=>{let e=[];for(let t=0;t<=8;t+=1){let a=9-eG*t/8;e.push({z:a,y:0,s:9-a})}for(let t=1;t<=14;t+=1){let a=t/14*(Math.PI/2);e.push({z:-3.2-2.6*Math.sin(a),y:2.6-2.6*Math.cos(a),s:eG+2.6*a})}for(let t=1;t<=6;t+=1){let a=2.6+10.4*t/6;e.push({z:-3.2-2.6,y:a,s:eG+eq+(a-2.6)})}return e})(),o=[],r=[],i=[];a.forEach((t,l)=>{let s=a[Math.max(0,l-1)],n=a[Math.min(a.length-1,l+1)],u=n.z-s.z,c=n.y-s.y,h=Math.hypot(u,c)||1;for(let a=0;a<=10;a+=1){let l=-18+36*a/10;o.push(l,e+t.y,t.z),r.push(t.s),i.push(0,-u/h,c/h)}});let l=[];for(let e=0;e<a.length-1;e+=1)for(let t=0;t<10;t+=1){let a=11*e+t,o=a+10+1;l.push(a,a+1,o,a+1,o+1,o)}let s=new t.BufferGeometry;return s.setAttribute("position",new t.Float32BufferAttribute(o,3)),s.setAttribute("normal",new t.Float32BufferAttribute(i,3)),s.setAttribute("arc",new t.Float32BufferAttribute(r,1)),s.setIndex(l),s})(I),t9)).frustumCulled=!1,t8.renderOrder=-10,{mesh:t8,uniforms:t6,dispose(){t8.geometry.dispose(),t9.dispose()}});rZ.add(it.mesh);let ia=(ah={value:new t.Color},(ad=new t.ShaderMaterial({uniforms:{uColor:ah},depthWrite:!1,transparent:!0,blending:t.AdditiveBlending,vertexShader:`
      varying float vX;
      void main() { vX = position.x; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,fragmentShader:`
      uniform vec3 uColor;
      varying float vX;
      void main() {
        float ends = 1.0 - smoothstep(${(.55*eK.halfLength).toFixed(3)}, ${eK.halfLength.toFixed(3)}, abs(vX));
        gl_FragColor = vec4(uColor * ends, 1.0);
      }
    `})).customProgramCacheKey=()=>"kova-strip-1",ap=new t.BoxGeometry(2*eK.halfLength,.004,.008,24,1,1),(am=new t.Mesh(ap,ad)).position.set(0,r9+.006,eK.z),am.renderOrder=-9,{mesh:am,setColour(e){ah.value.copy(e),am.visible=e.r+e.g+e.b>.004},dispose(){ap.dispose(),ad.dispose()}});rZ.add(ia.mesh);let io=(af=new t.MeshBasicMaterial({color:0,side:t.DoubleSide}),(av=new t.PlaneGeometry(80,40)).rotateX(-Math.PI/2),(ag=new t.Mesh(av,af)).frustumCulled=!1,ag.visible=!1,{mesh:ag,set(e){ag.position.set(0,r9,e-20)},dispose(){av.dispose(),af.dispose()}});rZ.add(io.mesh),rZ.add(r8.reflection);let ir=rK.reflection?(ax=new t.WebGLRenderTarget(1,1,{type:t.HalfFloatType,depthBuffer:!0,stencilBuffer:!1,minFilter:t.LinearFilter,magFilter:t.LinearFilter}),(aw=new t.PerspectiveCamera).layers.set(2),ay=new t.Vector3(0,1,0),ab=new t.Vector3(0,r9,0),aM=new t.Plane,aS=new t.Vector4,aA=new t.Vector4,aC=new t.Vector3,aT=new t.Matrix4,az=new t.Vector3,aF=new t.Vector3,aR=new t.Vector3,aP=new t.Matrix4,ak=new t.Matrix4().set(.5,0,0,.5,0,.5,0,.5,0,0,.5,.5,0,0,0,1),aE=0,{texture:ax.texture,matrix:aP,render(e,t,a){if(aC.setFromMatrixPosition(a.matrixWorld),az.subVectors(ab,aC),az.dot(ay)>0)return;az.reflect(ay).negate().add(ab),aT.extractRotation(a.matrixWorld),aF.set(0,0,-1).applyMatrix4(aT).add(aC),aR.subVectors(ab,aF).reflect(ay).negate().add(ab),aw.position.copy(az),aw.up.set(0,1,0).applyMatrix4(aT).reflect(ay),aw.lookAt(aR),aw.far=a.far,aw.updateMatrixWorld(),aw.projectionMatrix.copy(a.projectionMatrix),aP.copy(ak).multiply(aw.projectionMatrix).multiply(aw.matrixWorldInverse),aM.setFromNormalAndCoplanarPoint(ay,ab),aM.applyMatrix4(aw.matrixWorldInverse),aS.set(aM.normal.x,aM.normal.y,aM.normal.z,aM.constant);let o=aw.projectionMatrix.elements;aA.x=(Math.sign(aS.x)+o[8])/o[0],aA.y=(Math.sign(aS.y)+o[9])/o[5],aA.z=-1,aA.w=(1+o[10])/o[14],aS.multiplyScalar(2/aS.dot(aA)),o[2]=aS.x,o[6]=aS.y,o[10]=aS.z+1,o[14]=aS.w;let r=e.info.render.calls,i=e.getRenderTarget(),l=t.background;t.background=null,e.setRenderTarget(ax),e.setClearColor(0,0),e.clear(!0,!0,!1),e.render(t,aw),e.setRenderTarget(i),e.setClearColor(0,1),t.background=l,aE=e.info.render.calls-r},setSize(e,t){ax.setSize(Math.max(1,Math.round(.25*e)),Math.max(1,Math.round(.25*t)))},calls:()=>aE,dispose(){ax.dispose()}}):null;ir&&(r8.pedestal.traverse(e=>e.layers.enable(2)),it.uniforms.uRefl.value=ir.texture,it.uniforms.uReflMatrix.value=ir.matrix);let ii=(m=rK.tier,f=p.motionOff,v="cheap"===rK.dof,aU="desktop"===m?ec.desktop:ec.mobile,aD={uShutter:{value:ec.shutter},uFocus:{value:9},uAperture:{value:95},uTop:{value:.8}},aL=new t.Group,(aO=new t.DataTexture(new Uint8Array([255,255,255,255]),1,1)).needsUpdate=!0,a_={citrus:ef("citrus",aD,v,aO),leaf:ef("leaf",aD,v,aO),berry:ef("berry",aD,v,aO),dry:ef("dry",aD,v,aO)},aB=(aV=ed.map(({asset:e,kind:a,size:o})=>{let r=new t.PlaneGeometry(.01,.01),i=new t.InstancedMesh(r,a_[a],aU);i.instanceMatrix.setUsage(t.DynamicDrawUsage);let l=new t.InstancedBufferAttribute(new Float32Array(3*aU),3);return l.setUsage(t.DynamicDrawUsage),r.setAttribute("aVel",l),i.count=0,i.frustumCulled=!1,i.renderOrder=1,aL.add(i),{asset:e,mesh:i,size:o*ec.grow,reach:.56,vel:l}})).map(e=>e.mesh),aW=null,aI=0x3ade68b1,aN=()=>(aI=16807*aI%0x7fffffff)/0x7fffffff,aG=([e,t])=>e+(t-e)*aN(),aq=Array.from({length:aU},()=>({entry:null,pos:new t.Vector3,rest:new t.Vector3,vel:new t.Vector3,rot:new t.Quaternion,axis:new t.Vector3(0,1,0),spin:0,size:1,scale:0,scaleVel:0,mesh:-1,slot:0,radius:1,height:0,phase:0,lane:1,age:0})),aK=!1,aj=1,aH=1/0,aX=new t.Vector3,aY=new t.Quaternion,aQ=new t.Matrix4,aZ=new t.Vector3,a$=new t.Vector3,aJ=new t.Vector3,a0=new t.Vector3,a1=new t.Vector3,a2=e=>{let t=aV[e.mesh];return t.reach*t.size*e.size},a5=e=>a2(e)*Math.max(0,e.scale),a3=e=>e.vel.length()*ec.shutter*.5,a4=e=>{for(let t=0;t<aq.length;t+=1)if(!(aq[t].mesh<0))for(let a=t+1;a<aq.length;a+=1)aq[a].mesh>=0&&e(aq[t],aq[a])},a6=e=>{for(let t=0;t<4;t+=1){let t=!1;for(let a of(a4((e,a)=>{let o=a5(e)+a5(a)+a3(e)+a3(a)+ec.skin;ei(e.pos,a.pos,o,e.vel,a.vel,ec.bounce)&&(t=!0)}),aq))a.mesh>=0&&eo(e,a.pos,a2(a)+a3(a),a.vel);if(!t)return}},a9=(e,a,o,r,i)=>{let l=e.phase+(f?0:a)*ec.orbit,s=t.MathUtils.clamp(e.height-Math.sin(l)*ec.tilt,ec.band[0],ec.band[1]),n=f?0:.05*Math.sin(.6*a+e.phase),u=Math.cos(l)*e.radius*r,c=s*r,h=Math.cos(i.roll),d=Math.sin(i.roll);aX.set(o.x+u*h-c*d,o.y+u*d+c*h+n,o.z+(Math.sin(l)*e.radius*.7-ec.back)*r);let p=i.camera;a$.copy(aX).applyMatrix4(p.matrixWorldInverse);let m=Math.max(-a$.z,.5),v=Math.tan(t.MathUtils.degToRad(p.fov)/2),g=v*p.aspect*m,x=v*m,[w,y,b,M]=i.rest;if(a$.x=ep(a$.x,w*g,y*g,.22*g),a$.y=ep(a$.y,b*x,M*x,.22*x),i.clearing>.001){let[t,a]=i.clear,o=e.lane>0?Math.max(a$.y,a*x):Math.min(a$.y,t*x);a$.y+=(o-a$.y)*Math.min(1,i.clearing)}return aX.copy(a$).applyMatrix4(p.matrixWorld)},{group:aL,meshes:aB,burst(e,t,a,o,r,i=1){if(!t.length)return;aK=!0,aj=i,aH=0;let l=t.reduce((e,t)=>e+t.share,0)||1,s=t.map(e=>Math.floor(e.share/l*aU)),n=aU-s.reduce((e,t)=>e+t,0);for(let e=0;n>0;e=(e+1)%t.length,n-=1)s[e]+=1;let u=r?a0.copy(r).normalize():null,c=0;for(t.forEach((t,i)=>{for(let l=0;l<s[i];l+=1,c+=1){let i=aq[c];i.entry=t;let l=(.618034*c+.06*aN())%1*Math.PI*2,s=aG(ec.speed)*a;if(u&&r&&.6>aN())aJ.set(Math.cos(l),aN()-.5,Math.sin(l)).projectOnPlane(u).normalize(),i.pos.copy(e).add(r).addScaledVector(aJ,.6*b.CAN.radius),i.vel.copy(u).addScaledVector(aJ,.25+1.1*aN()).normalize().multiplyScalar(s*(.8+.35*aN()));else{let t=-.35+1.1*aN();i.pos.set(e.x+Math.cos(l)*b.CAN.radius,e.y+(aN()-.5)*.6,e.z+Math.sin(l)*b.CAN.radius),i.vel.set(Math.cos(l)+.5*o,t,.8*Math.sin(l)+.35).normalize().multiplyScalar(s)}i.axis.set(aN()-.5,aN()-.5,aN()-.5).normalize(),i.spin=aG(ec.spin)*(.6+.4*a),i.rot.setFromAxisAngle(i.axis,aN()*Math.PI*2),i.size=.7+.5*aN(),i.scale=f?1:.05,i.scaleVel=0,i.age=0,i.phase=l,i.lane=c%2?-1:1,i.radius=aG(ec.radius),i.height=aG(ec.height)}});c<aq.length;c+=1)aq[c].entry=null;let h=aV.map(()=>0);for(let e of aq){let t=e.entry?.asset;e.mesh=t?aV.findIndex(e=>e.asset===t):-1,e.mesh<0||(e.slot=h[e.mesh],h[e.mesh]+=1)}aV.forEach((e,t)=>{e.mesh.count=h[t]})},update(e,a,o,r,i,l){aH+=e;let s=t.MathUtils.lerp(aj,1,t.MathUtils.smoothstep(aH,ec.unwind[0],ec.unwind[1])),n=e*s;if(!aK){if(!i||!aq.some(e=>e.mesh>=0))return;aK=!0}let u=Math.min(r,ec.reach),c=l.camera;c.updateMatrixWorld(),a1.setFromMatrixColumn(c.matrixWorld,1);let h=Math.tan(t.MathUtils.degToRad(c.fov)/2);aD.uTop.value=l.wallTop+.08;let d=+!!i;for(let e of aq)e.mesh>=0&&e.rest.copy(a9(e,f?0:a,o,u,l));var p=l.bodies;for(let e=0;e<6;e+=1)for(let e of(a4((e,t)=>{ei(e.rest,t.rest,a2(e)+a2(t)+ec.space)}),aq))e.mesh>=0&&eo(p,e.rest,a2(e)+ec.gap);for(let e of aq){if(e.mesh<0)continue;if(f){e.pos.copy(e.rest),e.vel.set(0,0,0),e.scale=d;continue}e.age+=n,a$.copy(e.pos).applyMatrix4(c.matrixWorldInverse);let t=Math.max(-a$.z,.5),a=a$.y-l.wallTop*h*t;if(a>-.05){let t=e.vel.dot(a1);t>0&&e.vel.addScaledVector(a1,-t*(1-Math.exp(-ec.wallBrake*n))),e.vel.addScaledVector(a1,-ec.wall*(a+.05)*n)}e.spin=ec.idleSpin+(e.spin-ec.idleSpin)*Math.exp(-1.4*n),aY.setFromAxisAngle(e.axis,e.spin*n),e.rot.multiply(aY)}let m=f?0:Math.min(n,.1);for(;m>1e-6;){let e=Math.min(em,m);for(let a of aq){if(a.mesh<0)continue;let o=t.MathUtils.smoothstep(a.age,ec.gather[0],ec.gather[1]),r=ec.stiffness*o,i=ec.drag*a.vel.length()+ec.air*(1-o)+ec.damping*o;a.vel.x+=(r*(a.rest.x-a.pos.x)-i*a.vel.x)*e,a.vel.y+=(r*(a.rest.y-a.pos.y)-i*a.vel.y)*e,a.vel.z+=(r*(a.rest.z-a.pos.z)-i*a.vel.z)*e,a.pos.addScaledVector(a.vel,e);let l=e/s;a.scaleVel+=(110*(d-a.scale)-16*a.scaleVel)*l,a.scale+=a.scaleVel*l}a6(l.bodies),m-=e}let v=!1;for(let e of aq){if(e.mesh<0)continue;let t=aV[e.mesh],a=Math.max(0,e.scale)*e.size*t.size;a>.01&&(v=!0),aZ.setScalar(a),aQ.compose(e.pos,e.rot,aZ),t.mesh.setMatrixAt(e.slot,aQ),t.vel.setXYZ(e.slot,e.vel.x*s,e.vel.y*s,e.vel.z*s)}aV.forEach(e=>{e.mesh.instanceMatrix.needsUpdate=!0,e.vel.needsUpdate=!0,e.mesh.visible=null!==aW&&v&&e.mesh.count>0}),v||i||(aK=!1)},spread(e,t){if(!aK||!aW)return 0;let a=0;for(let o of aq){if(o.mesh<0||o.scale<.05)continue;a$.copy(o.pos).applyMatrix4(e.matrixWorldInverse);let r=Math.max(-a$.z,.1);a=Math.max(a,Math.abs(r-t)/r)}return a},clearance:e=>aK&&aW?aq.reduce((t,a)=>{let o,r;return a.mesh<0||a.scale<.05?t:Math.min(t,(o=a.pos,r=a5(a),e.reduce((e,t)=>t.on?Math.min(e,ea(t,o)-r):e,1/0)))},1/0):1/0,spacing(){let e=1/0;return aK&&aW&&a4((t,a)=>{t.scale<.05||a.scale<.05||(e=Math.min(e,t.pos.distanceTo(a.pos)-a5(t)-a5(a)))}),e},setFocus(e,t){aD.uFocus.value=e,aD.uAperture.value=95*t},setPack(e){aW=e.atlas,Object.values(a_).forEach(t=>{t.map=e.atlas}),aV.forEach(t=>{let a=e.geometries.get(t.asset);a&&(a.setAttribute("aVel",t.vel),t.mesh.geometry.dispose(),t.mesh.geometry=a,t.reach=(e=>{let t=e.getAttribute("position"),a=0;for(let e=0;e<t.count;e+=1)a=Math.max(a,Math.hypot(t.getX(e),t.getY(e),t.getZ(e)));return a})(a))}),f||aq.forEach(e=>{e.scale=0,e.scaleVel=0})},warm(e){aB.forEach(t=>{t.count=+!!e,t.visible=e,e&&(t.setMatrixAt(0,aQ.makeScale(.001,.001,.001)),t.instanceMatrix.needsUpdate=!0)})},dispose(){aV.forEach(e=>{e.mesh.geometry.dispose(),e.mesh.dispose()}),Object.values(a_).forEach(e=>e.dispose()),aW?.dispose(),aO.dispose()}});rZ.add(ii.group);let il=(a8=tw.length,(a7=new t.DataTexture(new Uint8Array([255,255,255,255]),1,1)).needsUpdate=!0,(oe=ef("leaf",{uShutter:{value:0},uFocus:{value:9},uAperture:{value:0},uTop:{value:9}},!1,a7)).envMapIntensity=.45,oe.color.set("#ffeac1"),oe.transparent=!0,ot=new t.InstancedBufferAttribute(new Float32Array(3*a8),3),(oa=new t.PlaneGeometry(.01,.01)).setAttribute("aVel",ot),(oo=new t.InstancedMesh(oa,oe,a8)).instanceMatrix.setUsage(t.DynamicDrawUsage),oo.frustumCulled=!1,oo.renderOrder=11,oo.visible=!1,or=!1,oi=tw.map(e=>({leaf:e,x:0,y:0,px:1,long:1,pose:new t.Quaternion().setFromEuler(new t.Euler(...e.pose.map(e=>t.MathUtils.degToRad(e)),"ZYX"))})),ol=new t.Vector3,os=new t.Quaternion,on=new t.Vector3,ou=new t.Quaternion,oc=new t.Euler(0,0,0,"ZYX"),oh=new t.Vector3,od=new t.Matrix4,{mesh:oo,layout(e){let t=tx(e),a=900*e.aspect,o=e.aspect<.9;ol.copy(e.camPos),os.copy(t.quaternion),oi.forEach(e=>{let[r,i]=o?e.leaf.phone:e.leaf.at,l=o?416:1440;e.px=t.px(e.leaf.depth),e.x=r<l/2?r-a/2:a/2-(l-r),e.y=450-i,e.long=e.leaf.size[+!!o]*e.px})},setPack(e){let a=e.geometries.get("star0");if(!a)return;let o=new t.BufferGeometry;for(let e of(o.setIndex(a.index),["position","normal","uv"]))o.setAttribute(e,a.getAttribute(e));o.setAttribute("aVel",ot),oo.geometry.dispose(),oo.geometry=o,oe.map=e.atlas,or=!0},update(e,a,o){oo.visible=or&&a>.01&&o<.95,oo.visible&&(oi.forEach((r,i)=>{let l=t.MathUtils.clamp(1.5*a-.1*i,0,1),s=(1-l)**3,n=Math.sign(r.x),u=e*(.5+i%3*.11)+1.9*i,c=o*o*900+160*o;on.set((r.x+n*(420*s+c)+7*Math.sin(u))*r.px,(r.y+260*s+11*Math.sin(.8*u+1.3)+Math.sign(r.y)*c*.5)*r.px,-r.leaf.depth).applyQuaternion(os).add(ol),oc.set(.34*Math.sin(.7*u)+1.6*s+2*o,.46*Math.sin(.9*u+.6)+n*(2.4*s+3*o),.12*Math.sin(.6*u+2)+n*(s+1.4*o)),ou.setFromEuler(oc).premultiply(os).multiply(r.pose);let h=Math.min(1,3*l)*(1-t.MathUtils.smoothstep(o,.45,.9));oo.setMatrixAt(i,od.compose(on,ou,oh.setScalar(r.long*h)))}),oo.instanceMatrix.needsUpdate=!0)},spread:e=>oo.visible?oi.reduce((t,a)=>Math.max(t,Math.abs(a.leaf.depth-e)/a.leaf.depth),0):0,warm(e){if(oo.visible=e,e){for(let e=0;e<a8;e+=1)oo.setMatrixAt(e,od.makeScale(.001,.001,.001));oo.instanceMatrix.needsUpdate=!0}},dispose(){oo.geometry.dispose(),oo.dispose(),oe.dispose(),a7.dispose()}});rZ.add(il.mesh);let is=!1,iu=[];(0,ev.loadIngredients)(rK.tier).then(e=>{if(is){e.atlas.dispose(),e.geometries.forEach(e=>e.dispose());return}rY.initTexture(e.atlas),ii.setPack(e),il.setPack(e),iu=Array.from(e.geometries.keys())}).catch(()=>void 0);let ic=(op={uColor:{value:new t.Color},uTime:{value:0},uEven:{value:0}},(om=new t.ShaderMaterial({...el,uniforms:op,vertexShader:`
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,fragmentShader:`
      uniform vec3 uColor;
      uniform float uTime;
      uniform float uEven;
      varying vec2 vUv;
      float hash(float n) { return fract(sin(n) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p); vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash(i.x + i.y * 57.0), b = hash(i.x + 1.0 + i.y * 57.0);
        float c = hash(i.x + (i.y + 1.0) * 57.0), d = hash(i.x + 1.0 + (i.y + 1.0) * 57.0);
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }
      void main() {
        // Slanted beams: x shifts with height (light from top-left).
        float x = vUv.x + (1.0 - vUv.y) * 0.16;
        float beams = 0.0;
        beams += smoothstep(0.09, 0.0, abs(x - 0.5)) * 0.9;
        beams += smoothstep(0.05, 0.0, abs(x - 0.36)) * 0.55;
        beams += smoothstep(0.06, 0.0, abs(x - 0.63)) * 0.5;
        beams += smoothstep(0.035, 0.0, abs(x - 0.72)) * 0.35;
        // The room: the same light straight from above, opening evenly.
        float m = abs(vUv.x - 0.5) / (0.55 + (1.0 - vUv.y) * 0.75);
        float fan = smoothstep(0.17, 0.0, m) * 0.8 + smoothstep(0.07, 0.0, abs(m - 0.24)) * 0.4;
        beams = mix(beams, fan, uEven);
        // Dust in the air: slow noise drifting through the beams.
        float dust = 0.55 + 0.45 * noise(vec2(vUv.x * 7.0, vUv.y * 3.0 - uTime * 0.12));
        dust *= 0.7 + 0.3 * noise(vec2(vUv.x * 19.0 + uTime * 0.05, vUv.y * 9.0));
        // Fade in from the top, out toward the floor and the sides.
        float v = smoothstep(1.0, 0.7, vUv.y) * smoothstep(0.0, 0.35, vUv.y);
        float h = smoothstep(0.0, 0.25, vUv.x) * smoothstep(1.0, 0.75, vUv.x);
        gl_FragColor = vec4(uColor * beams * dust * v * h, 1.0);
      }
    `})).customProgramCacheKey=()=>"kova-shafts-2",of=new t.PlaneGeometry(6.5,5.2),(ov=new t.Mesh(of,om)).position.set(0,r9+2.5,-1.6),ov.renderOrder=-8,{mesh:ov,uniforms:op,dispose(){of.dispose(),om.dispose()}}),ih=(og={uColor:{value:new t.Color}},(ox=new t.ShaderMaterial({...el,side:t.DoubleSide,uniforms:og,vertexShader:`
      varying float vFacing;
      varying float vY;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vec3 n = normalize(normalMatrix * normal);
        vFacing = abs(dot(n, normalize(-mv.xyz)));
        vY = uv.y;
        gl_Position = projectionMatrix * mv;
      }
    `,fragmentShader:`
      uniform vec3 uColor;
      varying float vFacing;
      varying float vY;
      void main() {
        // Thickest where the eye looks straight through the cone.
        // No pow(): NaN on Metal at 0, and bloom spreads it frame-wide.
        float f = clamp(vFacing, 0.0, 1.0);
        float through = f * f * sqrt(f);
        float fall = smoothstep(0.0, 0.35, vY) * (0.35 + 0.65 * vY);
        gl_FragColor = vec4(uColor * through * fall, 1.0);
      }
    `})).customProgramCacheKey=()=>"kova-beam-1",(ow=new t.CylinderGeometry(.36,.62,1,48,1,!0)).translate(0,-.5,0),(oy=new t.Mesh(ow,ox)).renderOrder=2,{mesh:oy,uniforms:og,place(e,t){oy.position.y=e,oy.scale.y=Math.max(.01,e-t)},dispose(){ow.dispose(),ox.dispose()}}),id=(N=r9,ar={uColor:{value:new t.Color},uTime:{value:0},uAmount:{value:1}},(ai=new t.ShaderMaterial({...el,uniforms:ar,vertexShader:`
      attribute float layer;
      varying vec2 vUv;
      varying float vLayer;
      void main() { vUv = uv; vLayer = layer; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,fragmentShader:`
      uniform vec3 uColor;
      uniform float uTime;
      uniform float uAmount;
      varying vec2 vUv;
      varying float vLayer;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p); vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
      }
      float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * noise(p); p *= 2.07; a *= 0.5; } return s; }
      void main() {
        float dir = vLayer > 0.5 ? -1.0 : 1.0;
        vec2 p = vec2(vUv.x * 5.0 + uTime * 0.035 * dir, vUv.y * 1.6);
        float m = fbm(p + fbm(p * 0.7 + uTime * 0.02) * 0.8);
        m = smoothstep(0.35, 0.85, m);
        // Hugs the floor, thins out upward and at the sides.
        float v = smoothstep(0.0, 0.12, vUv.y) * (1.0 - vUv.y) * sqrt(max(1.0 - vUv.y, 0.0));
        float h = smoothstep(0.0, 0.2, vUv.x) * smoothstep(1.0, 0.8, vUv.x);
        gl_FragColor = vec4(uColor * m * v * h * uAmount * mix(1.0, 0.7, vLayer), 1.0);
      }
    `})).customProgramCacheKey=()=>"kova-mist-1",(al=new t.PlaneGeometry(16,1.6,1,1)).translate(0,N+.8,-2.2),(as=new t.PlaneGeometry(14,1.2,1,1)).translate(0,N+.6,1.6),(an=(e,a)=>e.setAttribute("layer",new t.Float32BufferAttribute(Array(e.getAttribute("position").count).fill(a),1)))(al,0),an(as,1),au=new t.BufferGeometry,t7=[],ae=[],at=[],aa=[],ao=0,[al,as].forEach(e=>{let t=e.getAttribute("position"),a=e.getAttribute("uv"),o=e.getAttribute("layer");for(let e=0;e<t.count;e+=1)t7.push(t.getX(e),t.getY(e),t.getZ(e)),ae.push(a.getX(e),a.getY(e)),at.push(o.getX(e));let r=e.getIndex();if(r)for(let e=0;e<r.count;e+=1)aa.push(r.getX(e)+ao);ao+=t.count}),au.setAttribute("position",new t.Float32BufferAttribute(t7,3)),au.setAttribute("uv",new t.Float32BufferAttribute(ae,2)),au.setAttribute("layer",new t.Float32BufferAttribute(at,1)),au.setIndex(aa),al.dispose(),as.dispose(),(ac=new t.Mesh(au,ai)).frustumCulled=!1,ac.renderOrder=3,{mesh:ac,uniforms:ar,dispose(){au.dispose(),ai.dispose()}}),ip="desktop"===rK.tier?es(170,7,r9):es(80,3,r9);rZ.add(ic.mesh,ih.mesh,id.mesh,ip.mesh);let im=new t.PointLight(0xfff3e6,0,2.4,2),iv=new t.PointLight(0xffffff,0,1.4,2);rZ.add(im,iv);let ig=new t.DirectionalLight(0xfff0e0,.45);ig.position.set(-3.2,4.2,5);let ix=new t.DirectionalLight(tU,1.6);ix.position.set(-4.5,1.6,-4);let iw=new t.DirectionalLight(0xffffff,1.6);iw.position.set(4.5,2.2,-4);let iy=new t.DirectionalLight(0xffe6cc,.2);iy.position.set(.5,-3,4);let ib=new t.HemisphereLight(0,0xffffff,0);rZ.add(ig,ix,iw,iy,ib);let iM=new E(0,P),iS=-1,iA=await rX,iC=iA?new t.Texture(iA):null;iC&&(iC.colorSpace=t.NoColorSpace,iC.wrapS=t.MirroredRepeatWrapping,iC.wrapT=t.MirroredRepeatWrapping,iC.flipY=!1,iC.needsUpdate=!0,it.uniforms.uSmoke.value=iC,it.uniforms.uHasSmoke.value=1);let iT=getComputedStyle(document.body).getPropertyValue("--font-inter-tight").trim()||"sans-serif",iz=new t.Color(getComputedStyle(document.body).getPropertyValue("--scene-paper").trim()||"black").convertLinearToSRGB(),iF=new t.Color(r.FLAVOURS[r.ZERO_INDEX].color);it.uniforms.uSmokeLit.value.copy(iF).lerp(tP,.02).multiplyScalar(1.2),it.uniforms.uSmokeAsh.value.copy(iF).multiplyScalar(.02);let iR=((e,a,o)=>{let r=Math.round(360*o),i=Math.round(1.36*r),l=Math.round(1.1*r),s=e.map(e=>[...e.toUpperCase()]),n=s.flat(),u=document.createElement("canvas");u.width=5*i,u.height=Math.ceil(n.length/5)*l;let c=u.getContext("2d"),h=[],d=[],p=[],m=[],f=[],v=[],g=424242,x=()=>(g=16807*g%0x7fffffff)/0x7fffffff,w=1;if(c){c.fillStyle="#fff",c.textAlign="center",c.textBaseline="alphabetic",c.font=`italic 900 ${r}px ${a}`;let e=342/r,t=c.measureText("Z").actualBoundingBoxAscent,o=(t*e+36)/2,g=0;s.forEach((a,s)=>{let y=a.map(e=>c.measureText(e)),b=0,M=a.map((e,t)=>{let o,i=b+y[t].width/2,l=a[t+1];return b+=(l?(o=e+l,c.measureText(o).width-c.measureText(l).width):y[t].width)+-.028*r,i}),S=a.length-1,A=M[0]-y[0].actualBoundingBoxLeft,C=M[S]+y[S].actualBoundingBoxRight;w=Math.max(w,(C-A)*e),a.forEach((a,r)=>{let w=g%5*i+i/2,y=Math.floor(g/5)*l+l/2;c.fillText(a,w,y+t/2);let b=i/2*e,S=l/2*e,T=(w-i/2)/u.width,z=(w+i/2)/u.width,F=1-(y+l/2)/u.height,R=1-(y-l/2)/u.height,P=h.length/3;h.push(-b,-S,0,b,-S,0,b,S,0,-b,S,0),d.push(T,F,z,F,z,R,T,R);let k=[2*x()-1,2*x()-1,x()];for(let t=0;t<4;t+=1)p.push((M[r]-(A+C)/2)*e,s?-o:o),m.push(...k),f.push(g/Math.max(1,n.length-1));v.push(P,P+1,P+2,P,P+2,P+3),g+=1})})}let y=new t.BufferGeometry;y.setAttribute("position",new t.Float32BufferAttribute(h,3)),y.setAttribute("uv",new t.Float32BufferAttribute(d,2)),y.setAttribute("aHome",new t.Float32BufferAttribute(p,2)),y.setAttribute("aSeed",new t.Float32BufferAttribute(m,3)),y.setAttribute("aOrder",new t.Float32BufferAttribute(f,1)),y.setIndex(v);let M=new t.CanvasTexture(u);M.colorSpace=t.NoColorSpace,M.generateMipmaps=!0,M.minFilter=t.LinearMipmapLinearFilter,M.anisotropy=4;let S={uMap:{value:M},uOpacity:{value:0},uAssemble:{value:0},uColor:{value:eW("#fff1d9",1.32)},uCan:{value:new t.Vector2(1,1)}},A=new t.ShaderMaterial({uniforms:S,transparent:!0,depthWrite:!1,vertexShader:`
      attribute vec2 aHome;
      attribute vec3 aSeed;
      attribute float aOrder;
      uniform float uAssemble;
      varying vec2 vUv;
      varying vec2 vAt;
      varying float vLand;
      void main() {
        // Each letter lands in reading order, overlapping its neighbours.
        float p = clamp(uAssemble * 1.7 - aOrder * 0.7, 0.0, 1.0);
        float e = 1.0 - (1.0 - p) * (1.0 - p) * (1.0 - p);
        float away = 1.0 - e;
        float ang = aSeed.x * 0.9 * away;
        float c = cos(ang), s = sin(ang);
        vec3 local = position * mix(1.0, 1.5, away * aSeed.z);
        local.xy = mat2(c, s, -s, c) * local.xy;
        // Scattered wide and toward the lens; they fly back into the wall.
        vec3 scatter = vec3(aSeed.x * 760.0, aSeed.y * 400.0, 200.0 + aSeed.z * 540.0) * away;
        vec3 at = vec3(aHome, 0.0) + local + scatter;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(at, 1.0);
        vUv = uv;
        vAt = at.xy;
        vLand = p;
      }
    `,fragmentShader:`
      uniform sampler2D uMap;
      uniform float uOpacity;
      uniform vec3 uColor;
      uniform vec2 uCan;
      varying vec2 vUv;
      varying vec2 vAt;
      varying float vLand;
      void main() {
        // Out of focus in flight, sharp on landing.
        float a = texture2D(uMap, vUv, (1.0 - vLand) * 4.5).a;
        float o = a * uOpacity * smoothstep(0.0, 0.35, vLand);
        if (o < 0.004) discard;
        // The can's shadow: how far it is to the leaning can, a little below it.
        const vec2 axis = vec2(0.1217, 0.9926);
        vec2 q = vAt + vec2(0.0, 20.0);
        float d = length(q - axis * clamp(dot(q, axis), -uCan.x, uCan.x)) - uCan.y;
        float shade = smoothstep(64.0, -14.0, d) * smoothstep(0.75, 1.0, vLand);
        gl_FragColor = vec4(uColor * mix(vec3(1.0), vec3(0.34, 0.16, 0.22), shade * 0.8) * o, o);
      }
    `});A.blending=t.CustomBlending,A.blendSrc=t.OneFactor,A.blendDst=t.OneMinusSrcAlphaFactor,A.customProgramCacheKey=()=>"kova-zero-type-1";let C=new t.Mesh(y,A);return C.renderOrder=-5,C.frustumCulled=!1,{mesh:C,layout(e){let t=900*e.aspect,a=Math.min(1,.92*t/w),o=Math.min(648,.92*t),r=tx(e);C.scale.setScalar(r.px(11.4)*a),r.put(C,11.4);let i=o*b.CAN.radius/b.CAN.height/a;return S.uCan.value.set(o/2/a-i,i),{width:t,type:a,can:o}},setOpacity(e){S.uOpacity.value=e,C.visible=e>.005},setAssemble(e){S.uAssemble.value=e},dispose(){y.dispose(),A.dispose(),M.dispose()}}})(r.copy.zeroGiant,iT,"desktop"===rK.tier?1:.6),iP=(ob={uTime:{value:0},uAspect:{value:1},uTop:{value:.25},uAmount:{value:0},uBlast:{value:0},uField:{value:null},uFieldOn:{value:0},uSmoke:{value:iC},uLit:{value:it.uniforms.uSmokeLit.value.clone()}},(oM=new t.ShaderMaterial({uniforms:ob,transparent:!0,depthTest:!1,depthWrite:!1,vertexShader:`
      varying vec2 vUv;
      void main() {
        vUv = uv * vec2(1.0, 0.6);
        gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0);
      }
    `,fragmentShader:`
      uniform float uTime;
      uniform float uAspect;
      uniform float uTop;
      uniform float uAmount;
      uniform float uBlast;
      uniform sampler2D uField;
      uniform float uFieldOn;
      uniform sampler2D uSmoke;
      uniform vec3 uLit;
      varying vec2 vUv;

      // One bank of billows: how thick it is here (x) and how lit (y).
      vec2 bank(vec2 at, float flip, float drift, float size, float low) {
        vec2 p = vec2(0.5 + flip * (at.x - 0.5) * uAspect / (1.79 * size) + drift, 0.63 + (uTop - at.y - low) / size);
        p += 0.011 * vec2(sin(p.y * 11.0 + uTime * 0.33), cos(p.x * 9.0 - uTime * 0.27));
        float soft = smoothstep(0.02, 0.8, texture2D(uSmoke, p, 2.5).r);
        float fine = smoothstep(0.03, 0.85, texture2D(uSmoke, p).r);
        float h = (p.y - 0.6) * 2.6;
        float body = smoothstep(0.6, 1.0, soft * 0.95 + h - 0.08) * smoothstep(0.1, 0.34, soft) * smoothstep(0.46, 0.6, p.y);
        return vec2(body, fine);
      }

      void main() {
        vec2 at = vUv;
        if (uFieldOn > 0.5) at -= texture2D(uField, vUv).zw * vec2(1.0 / uAspect, 1.0) * 1.25;
        // The launch throws it outward and down.
        at.x -= (vUv.x - 0.5) * uBlast * 0.5;
        at.y += uBlast * 0.4;
        vec2 far = bank(at, -1.0, 0.31 - uTime * 0.0042, 1.15, -0.015);
        vec2 near = bank(at, 1.0, uTime * 0.0065, 0.92, 0.045);
        float a = 1.0 - (1.0 - far.x * 0.9) * (1.0 - near.x);
        float lit = mix(far.y * 0.8, near.y, near.x);
        // The light stands behind the can: it burns through the middle.
        float x = (vUv.x - 0.5) * uAspect;
        float glow = 0.62 + 0.6 * exp(-x * x * 1.3);
        vec3 col = uLit * mix(0.1, 1.15, lit) * glow + vec3(0.05) * lit * lit * glow;
        float foot = 1.0 - smoothstep(-0.06, uTop - 0.03, vUv.y);
        col *= 1.0 - 0.78 * foot;
        a = max(a, foot * 0.8) * uAmount * (1.0 - smoothstep(0.05, 0.6, uBlast));
        if (a < 0.003) discard;
        gl_FragColor = vec4(col * a, a);
      }
    `})).blending=t.CustomBlending,oM.blendSrc=t.OneFactor,oM.blendDst=t.OneMinusSrcAlphaFactor,oM.customProgramCacheKey=()=>"kova-zero-smoke-1",(oS=new t.Mesh(new t.PlaneGeometry(1,1),oM)).frustumCulled=!1,oS.renderOrder=10,oS.visible=!1,{mesh:oS,uniforms:ob,dispose(){oS.geometry.dispose(),oM.dispose()}}),ik=getComputedStyle(document.body).getPropertyValue("--font-special-gothic").trim()||"sans-serif";await Promise.race([document.fonts.load(`100px ${ik}`).catch(()=>void 0),new Promise(e=>setTimeout(e,2500))]);let iE=(g=[...r.FLAVOURS.map(e=>e.title),...r.FEATURES.map(e=>e.split)],x=[...r.copy.rangeFloor,...r.FLAVOURS.flatMap(e=>e.lines)],k="desktop"===rK.tier?1:.6,oC=Math.ceil((oA=Array.from(new Set([...g.flatMap(e=>[e.left,e.right,...e.notes.map(e=>e.text)]),...x.map(e=>e.toUpperCase())].flatMap(e=>[...e])))).length/5),oT=document.createElement("canvas"),oz=Math.round(440*k),oF=Math.round(320*k),oR=352*k,oT.width=5*oz,oT.height=oF*oC,oP=oT.getContext("2d"),ok=new Map,oE=.709,oU=new Map,oP&&(oP.fillStyle="#000",oP.fillRect(0,0,oT.width,oT.height),oP.fillStyle="#fff",oP.textAlign="left",oP.textBaseline="alphabetic",oP.font=`${oR}px ${ik}`,oE=oP.measureText("H").actualBoundingBoxAscent/oR,oA.forEach((e,t)=>{let a=oP.measureText(e),o=-a.actualBoundingBoxLeft,r=a.actualBoundingBoxRight,i=t%5*oz+oz/2,l=Math.floor(t/5)*oF+oF/2;oP.fillText(e,i-(o+r)/2,l+oE*oR/2),ok.set(e,{advance:a.width/oR,left:o/oR,right:r/oR,uv:[(i-oz/2)/oT.width,(i+oz/2)/oT.width,1-(l+oF/2)/oT.height,1-(l-oF/2)/oT.height]}),oA.forEach(t=>{oU.set(e+t,(oP.measureText(e+t).width-oP.measureText(t).width)/oR)})})),(oD=new t.CanvasTexture(oT)).format=t.RedFormat,oD.colorSpace=t.NoColorSpace,oD.generateMipmaps=!0,oD.minFilter=t.LinearMipmapLinearFilter,oD.anisotropy=4,{map:oD,glyphs:ok,pair:oU,cap:oE}),iU=ts(r.FLAVOURS,iE);rZ.add(iU.group);let iD=ts([...r.FLAVOURS,...r.FEATURES.map(e=>({title:e.split,accent:r.FLAVOURS[0].accent}))],iE);rZ.add(iD.group);let iL=(U=[{lines:r.copy.rangeFloor,accent:r.FLAVOURS[n.ROW_REST].accent},...r.FLAVOURS],D=it.uniforms,(oL=new t.Group).position.y=r9+.002,oO=eW("#ffffff",1.3),o_=U.map(e=>{let a={uMap:{value:iE.map},uOn:{value:0},uInk:{value:oO},uAccent:{value:eW(e.accent,1.6)},uRefl:D.uRefl,uReflMatrix:D.uReflMatrix,uReflAmt:D.uReflAmt,uReflTexel:D.uReflTexel},o=new t.ShaderMaterial({uniforms:a,vertexShader:tp,fragmentShader:tm,transparent:!0,depthTest:!1,depthWrite:!1,side:t.DoubleSide});o.forceSinglePass=!0,o.customProgramCacheKey=()=>"kova-floor-type-4";let r=new t.BufferGeometry,i=new t.Mesh(r,o);return i.frustumCulled=!1,i.renderOrder=3,i.visible=!1,oL.add(i),{entry:e,uniforms:a,material:o,geometry:r,mesh:i,on:new E(0,th),leaving:!1}}),{group:oL,layout({portrait:e,aspect:a,fov:o,eye:r,pivot:i}){let{far:l,near:s,tall:n}=e?tu:tn;oL.position.z=i;let u=2*Math.tan(t.MathUtils.degToRad(o/2))*a*.8*s,c=l-s,h=e=>r-i-t.MathUtils.lerp(s,l,e);o_.forEach(({entry:e,geometry:a})=>{let o=[],r=[],i=[],l=[],s=[],d=[],p=e.lines.map(e=>tl(iE,e.toUpperCase(),1,-.02)),m=p.reduce((e,{width:t},a)=>e+tc[a]/t,0),f=Math.min(u,.925*c/(iE.cap*n*m)),v=1;p.forEach(({at:e,width:t},a)=>{let n=f/t,u=.925*tc[a]/t/m,c=v-u/2,p=.625*n,g=.9090909090909091/2*(u/iE.cap),x=h(v);e.forEach(e=>{let u=iE.glyphs.get(e.char);if(!u||" "===e.char)return;let m=(e.x-t/2)*n,[v,w,y,b]=u.uv,M=o.length/3,S=h(c-g),A=h(c+g);o.push(m-p,0,S,m+p,0,S,m+p,0,A,m-p,0,A),r.push(v,y,w,y,w,b,v,b);for(let e=0;e<4;e+=1)i.push(x),l.push(Math.min(1,Math.abs(m)/(f/2))),s.push(a);d.push(M,M+1,M+2,M,M+2,M+3)}),v-=u+.075}),a.setAttribute("position",new t.Float32BufferAttribute(o,3)),a.setAttribute("uv",new t.Float32BufferAttribute(r,2)),a.setAttribute("aFar",new t.Float32BufferAttribute(i,1)),a.setAttribute("aOrder",new t.Float32BufferAttribute(l,1)),a.setAttribute("aRow",new t.Float32BufferAttribute(s,1)),a.setIndex(d)})},face(e,t){oL.position.x=t.x,oL.rotation.y=Math.atan2(e.x-t.x,e.z-t.z)},update(e,a,o){let r=o_.every((t,a)=>a===e||t.on.value<.16);o_.forEach((i,l)=>{let s=l===e;s&&r?i.on.set(1,th):s||i.on.set(0,td),o?i.on.snap(+!!s):i.on.update(a);let n=t.MathUtils.clamp(i.on.value,0,1);i.uniforms.uOn.value=n,i.mesh.visible=n>.004})},warm(e){o_[0].mesh.visible=e},dispose(){o_.forEach(e=>{e.geometry.dispose(),e.material.dispose()})}});rZ.add(iL.group);let iO=0,i_=(L=rK.rigSegments,oV=r9+.13774,oB=[new t.Plane(new t.Vector3(0,1,0),-r9)],oW=new t.MeshPhysicalMaterial({color:1381914,metalness:.88,roughness:.3,clearcoat:.7,clearcoatRoughness:.14,side:t.DoubleSide,clippingPlanes:oB}),oI=new t.MeshStandardMaterial({color:0xd8d6d2,metalness:1,roughness:.16,clippingPlanes:oB}),oN=new t.MeshPhysicalMaterial({color:526346,metalness:.6,roughness:.28,clearcoat:1,clearcoatRoughness:.15,clippingPlanes:oB}),oG=new t.MeshPhysicalMaterial({color:0xf4f2ee,metalness:.15,roughness:.32,clearcoat:1,emissive:0xffffff,emissiveIntensity:.22,clippingPlanes:oB}),e2(oW,"kova-switch-lacquer"),e2(oI,"kova-switch-chrome"),e2(oN,"kova-switch-dark"),e2(oG,"kova-switch-white"),oq=tt(e6,L),oK=tt(e9,L),oj=tt(e8,L),oH=tt(e7,L),oX=tt(te,L),o0=new t.ExtrudeGeometry((oQ=[.105*Math.sin(oY=Math.atan2(.4,.52)),.105*Math.cos(oY)],oZ=new t.Shape,o$=(e,t,a,o,r)=>{for(let i=1;i<=r;i+=1){let l=a+o*i/r;oZ.lineTo(e+.105*Math.cos(l),t+.105*Math.sin(l))}},oJ=Math.atan2(oQ[1],oQ[0]),oZ.moveTo(-.27+oQ[0],.4+oQ[1]),oZ.lineTo(.25+oQ[0],oQ[1]),o$(.25,0,oJ,-2*oJ,12),oZ.lineTo(-.27+oQ[0],-.4-oQ[1]),o$(-.27,-.4,-oJ,-Math.PI,10),oZ.lineTo(.25-.105/Math.sin(oY),0),oZ.lineTo(-.27-oQ[0],.4-oQ[1]),o$(-.27,.4,oJ+Math.PI,-Math.PI,10),oZ),{depth:.16,bevelEnabled:!0,bevelThickness:.07,bevelSize:.05,bevelSegments:6}),o1=new t.Group,o2=.76,o5=[-1,1].map(e=>{let a=new t.Group,o=new t.Group,r=new t.MeshBasicMaterial({toneMapped:!1,clippingPlanes:oB}),i=new t.Mesh(oq,oW);i.layers.enable(2);let l=new t.Mesh(o0,oG);return l.position.z=.05,l.scale.set(.86,.86,1),e<0&&(l.rotation.z=Math.PI),o.add(i,new t.Mesh(oK,oI),new t.Mesh(oj,oI),new t.Mesh(oH,r),new t.Mesh(oX,oN),l),a.add(o),a.scale.setScalar(.097),o1.add(a),{dir:e,root:a,face:o,light:r,press:new E(0,e3),hover:new E(0,e4),flash:0}}),o3=new t.Vector3,o4=new t.Vector3,o6=new t.Color(1,1,1),{group:o1,place(e){o2=e},press(e){let t=o5[e<0?0:1];t.press.velocity=15,t.flash=1},update(e,t,a,o,r,i,l){for(let s of(o1.visible=oV+t+.097>r9&&a>.004,o5)){s.hover.set(+(s.dir===r)),l?(s.press.snap(0),s.hover.snap(s.hover.target),s.flash=0):(s.press.update(e),s.hover.update(e),s.flash*=Math.exp(-3.6*e));let n=s.hover.value;s.root.position.set(s.dir*o2,oV+t,.15),s.root.rotation.set(-.14-i.y*(.1+.1*n),-(.5*s.dir)*(1-.35*n)+i.x*(.12+.1*n),0),s.root.scale.setScalar(.097*(1+.07*n)),s.face.position.z=-.42*s.press.value,s.face.rotation.y=.3*s.dir*s.press.value,s.light.color.copy(o).lerp(o6,.12+.45*Math.max(n,s.flash)).multiplyScalar((.85+.5*n+1.4*s.flash)*a)}},pick(e,t,a,o,r){for(let i of o5)if(o3.copy(i.root.position).project(r),o4.copy(i.root.position),o4.y+=.097,o4.project(r),Math.hypot(e-(.5*o3.x+.5)*a,t-(.5-.5*o3.y)*o)<=Math.max(22,.5*Math.abs(o4.y-o3.y)*o*1.6))return i.dir;return 0},dispose(){[oq,oK,oj,oH,oX,o0].forEach(e=>e.dispose()),[oW,oI,oN,oG].forEach(e=>e.dispose()),o5.forEach(e=>e.light.dispose())}});rZ.add(i_.group);let iV=0;rZ.add(iR.mesh),iC&&rZ.add(iP.mesh);let iB={mode:"carousel",pending:"carousel",switchAt:0},iW={pedestal:new E(-4,S),emitter:new E(r3+.3,S),emitterScale:new E(0,S),glow:new E(0,z)},iI={ring:new E(u.useKova.getState().active,t5),title:new E(u.useKova.getState().active,tJ),away:new E(1,t0),stop:new E(-1,tW),roomAway:new E(1,t0),flood:new E(0,S),zero:new E(0,z),giant:new E(0,z),dark:new E(0,z),push:new E(0,F),close:new E(1,F),stand:new E(0,T),lean:new E(0,T),roomLight:new E(0,z),focus:new E(9,R),air:new E(1,z),assemble:new E(0,t2),refl:new E(0,z),blast:new E(0,T),wash:new E(0,z)},iN={rise:new E(0,C),dolly:new E(0,C),orbit:new E(0,C),roll:new E(0,C)},iG={stiffness:38,damping:11},iq={dolly:new E(0,iG),truck:new E(0,iG),orbit:new E(0,iG),roll:new E(0,iG),lean:new E(0,iG),rise:new E(0,iG)},iK={dolly:0,truck:0,orbit:0,roll:0,lean:0,rise:0},ij=r.FLAVOURS.map((e,t)=>{let a=96+37*t%5*9;return{stiffness:a,damping:2*Math.sqrt(a)*(.9+13*t%4*.025)}}),iH=r.FLAVOURS.map(e=>{var a;let o,r,i;return a=e.light??e.color,o=new t.Color(a),r={h:0,s:0,l:0},o.getHSL(r),o.setHSL(r.h,Math.min(.88,Math.max(.66,r.s)),.46),o.multiplyScalar(.2/Math.max(o.r,o.g,o.b,.001)),(i=.2126*o.r+.7152*o.g+.0722*o.b)>.085&&o.multiplyScalar(.085/i),o}),iX=r.FLAVOURS.map(e=>new t.Color(e.accent)),iY=r.FLAVOURS.map(e=>{var a;let o,r,i;return a=e.light??e.color,o=new t.Color(a),r={h:0,s:0,l:0},o.getHSL(r),o.setHSL(r.h,Math.min(.88,Math.max(.66,r.s)),r.l),(i=.2126*o.r+.7152*o.g+.0722*o.b)>.36&&o.multiplyScalar(.36/i),o}),iQ={x:new E(0,iG),y:new E(2,iG)},iZ=new t.Color,i$=new t.Color,iJ=new t.Color,i0=new t.Color,i1=(e,a)=>{let o=1-t.MathUtils.smoothstep(e,.1,.4),r=t.MathUtils.smoothstep(e,.36,.66);r>0?a.copy(iH[ty.JOURNEY[1]]).multiplyScalar(r):a.copy(iH[ty.JOURNEY[0]]).multiplyScalar(o)},i2=new t.Vector3,i5=new t.Vector3,i3=r.FLAVOURS.map(()=>({x:0,y:0,z:0,rx:0,ry:0,rz:0,scale:1,lit:0})),i4=r.FLAVOURS.map(()=>({x:0,y:0,z:0,rx:0,ry:0,rz:0,scale:1,lit:0,cfg:T})),i6=!0,i9=new t.Color,i8=new t.Color,i7=new t.Vector3,le=new t.Vector3,lt=null,la=()=>{if(lt?.isConnected||(lt=document.querySelector("[data-section='words']")),!lt)return 1/0;let e=rQ.getBoundingClientRect();return(lt.getBoundingClientRect().top-e.top)/Math.max(1,e.height)},lo=null,lr=!1,li=new t.Color,ll=r.FLAVOURS.map(e=>new t.Color(e.color)),ls=new t.Vector3,ln=new t.Color,lu=new t.Color,lc=new t.Color;await rW(.78);let lh=((e,a)=>{let[o,r]=tb,i={type:t.HalfFloatType,format:t.RGBAFormat,minFilter:t.LinearFilter,magFilter:t.LinearFilter,depthBuffer:!1,stencilBuffer:!1,generateMipmaps:!1},l=new t.WebGLRenderTarget(o,r,i),s=new t.WebGLRenderTarget(o,r,i),n={uPrev:{value:l.texture},uDt:{value:0},uAspect:{value:1},uSplat:{value:new t.Vector4(0,0,0,0)}},u=new t.ShaderMaterial({uniforms:n,depthTest:!1,depthWrite:!1,vertexShader:`
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
    `,fragmentShader:`
      uniform sampler2D uPrev;
      uniform float uDt;
      uniform float uAspect;
      uniform vec4 uSplat;
      varying vec2 vUv;
      void main() {
        vec4 here = texture2D(uPrev, vUv);
        // Semi-Lagrangian: fetch what flowed here (velocity in screen
        // heights / s, x aspect-corrected → uv).
        vec2 back = vUv - here.xy * vec2(1.0 / uAspect, 1.0) * uDt;
        vec4 s = texture2D(uPrev, back);
        vec2 v = s.xy * exp(-uDt * 1.700);
        vec2 d = (s.zw + s.xy * uDt) * exp(-uDt * 0.500);
        float dl = length(d);
        d *= min(1.0, 0.160 / max(dl, 1e-4));
        // The pointer's splat: its velocity under a soft brush, and a wake
        // (counter-rotating swirls either side of the stroke).
        vec2 r = (vUv - uSplat.xy) * vec2(uAspect, 1.0);
        float rr = ${(.17*.17).toFixed(5)};
        float g = exp(-dot(r, r) / rr);
        vec2 sv = uSplat.zw;
        float side = (r.x * sv.y - r.y * sv.x) / rr;
        v += (sv + vec2(-r.y, r.x) * side * 0.750) * g;
        // Smoke at the edges of the frame stays put (no wrap-around).
        vec2 e = smoothstep(vec2(0.0), vec2(0.04), vUv) * smoothstep(vec2(1.0), vec2(0.96), vUv);
        v *= e.x * e.y;
        gl_FragColor = vec4(v, d);
      }
    `});u.customProgramCacheKey=()=>"kova-smoke-field-1";let c=new t.Mesh(new t.PlaneGeometry(2,2),u);c.frustumCulled=!1;let h=new t.Scene;h.add(c);let d=new t.OrthographicCamera(-1,1,1,-1,0,1),p=-1,m=-1,f=0,v=0,g=.5,x=.5,w=1,y=(e,t)=>{let a=Math.max(1,window.innerHeight),o=Math.max(1,window.innerWidth),r=e/o,i=1-t/a;p>=0&&(f+=(r-p)*o/a,v+=i-m),p=r,m=i,g=r,x=i},b=e=>{"touch"!==e.pointerType&&(w=1,y(e.clientX,e.clientY))},M=e=>{let t=e.touches[0];w=2.4,t&&y(t.clientX,t.clientY)},S=e=>{let t=e.touches[0];t&&(p=-1,y(t.clientX,t.clientY))};a||(window.addEventListener("pointermove",b,{passive:!0}),window.addEventListener("touchstart",S,{passive:!0}),window.addEventListener("touchmove",M,{passive:!0}));let A=!1,C=()=>{let t=e.getRenderTarget(),a=e.getClearAlpha();e.setClearAlpha(0),e.setRenderTarget(l),e.clear(!0,!1,!1),e.setRenderTarget(s),e.clear(!0,!1,!1),e.setRenderTarget(t),e.setClearAlpha(a)},T=(t,a,o)=>{n.uPrev.value=l.texture,n.uDt.value=t,n.uAspect.value=a;let r=n.uSplat.value;if(o&&t>0){let e=f/t*w,a=v/t*w,o=Math.hypot(e,a),i=4*(w>1?1.5:1);o>i&&(e*=i/o,a*=i/o),r.set(g,x,.26*e,.26*a)}else r.set(.5,.5,0,0);f=0,v=0;let i=e.getRenderTarget();e.setRenderTarget(s),e.render(h,d),e.setRenderTarget(i);let u=l;l=s,s=u};return{get texture(){return l.texture},step(e,t,o){if(!o||a){A=!1,f=0,v=0;return}A||(C(),A=!0),T(Math.min(e,.05),t,!0)},warm(){C(),T(1/60,1,!1),C()},dispose(){window.removeEventListener("pointermove",b),window.removeEventListener("touchstart",S),window.removeEventListener("touchmove",M),l.dispose(),s.dispose(),c.geometry.dispose(),u.dispose()}}})(rY,p.motionOff);it.uniforms.uFieldOn.value=+!p.motionOff;let ld=(o9=new ek(rY,new t.WebGLRenderTarget(1,1,{type:t.HalfFloatType,samples:rK.samples})),rY.info.autoReset=!1,o8=new eN(rZ,r$),o9.addPass(o8),(o7=new eO(new t.Vector2(1,1),.8,.22,1.25)).highPassUniforms.smoothWidth.value=1.2,re={value:1/0},o7.materialHighPassFilter.uniforms.uSpark=re,rt={value:new t.Vector2},o7.materialHighPassFilter.uniforms.uTap=rt,o7.materialHighPassFilter.fragmentShader=`
    uniform sampler2D tDiffuse;
    uniform vec3 defaultColor;
    uniform float defaultOpacity;
    uniform float luminosityThreshold;
    uniform float smoothWidth;
    uniform float uSpark;
    uniform vec2 uTap;
    varying vec2 vUv;
    vec4 bright( vec2 uv ) {
      vec4 texel = texture2D( tDiffuse, uv );
      texel.xyz *= min( 1.0, uSpark / max( max( texel.x, texel.y ), max( texel.z, 1e-4 ) ) );
      float v = luminance( texel.xyz );
      float alpha = smoothstep( luminosityThreshold, luminosityThreshold + smoothWidth, v );
      return mix( vec4( defaultColor.rgb, defaultOpacity ), texel, alpha );
    }
    void main() {
      vec4 sum = vec4( 0.0 );
      for ( int j = 0; j < 4; j ++ ) {
        for ( int i = 0; i < 4; i ++ ) {
          sum += bright( vUv + ( vec2( float( i ), float( j ) ) - 1.5 ) * uTap );
        }
      }
      gl_FragColor = sum / 16.0;
    }
  `,o9.addPass(o7),ra=new eI,o9.addPass(ra),(ro=new eF({uniforms:{tDiffuse:{value:null},uExposure:{value:1.05},uContrast:{value:.2},uShadowTint:{value:new t.Vector3(...e_)},uHighlightTint:{value:new t.Vector3(...eV)},uVignette:{value:.55},uFrame:{value:0},tVel:{value:null},uBlur:{value:0},tCoc:{value:null},tSoft:{value:null},uDof:{value:0},uTexel:{value:new t.Vector2(1,1)},uShock:{value:new t.Vector4(.5,.5,0,0)},uWarp:{value:0},uFlash:{value:new t.Color(0,0,0)},uAspect:{value:1},uPaper:{value:new t.Vector3}},vertexShader:`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,fragmentShader:`
    uniform sampler2D tDiffuse;
    uniform float uExposure;
    uniform float uContrast;
    uniform vec3 uShadowTint;
    uniform vec3 uHighlightTint;
    uniform float uVignette;
    uniform float uFrame;
    uniform sampler2D tVel;
    uniform float uBlur;
    uniform sampler2D tCoc;
    uniform sampler2D tSoft;
    uniform float uDof;
    uniform vec2 uTexel;
    uniform vec4 uShock;
    uniform float uWarp;
    uniform vec3 uFlash;
    uniform float uAspect;
    uniform vec3 uPaper;
    varying vec2 vUv;

    float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }

    vec3 aces(vec3 c) {
      const mat3 inM = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
      const mat3 outM = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
      c = inM * (c / 0.6);
      vec3 a = c * (c + 0.0245786) - 0.000090537;
      vec3 b = c * (0.983729 * c + 0.4329510) + 0.238081;
      return clamp(outM * (a / b), 0.0, 1.0);
    }

    vec3 toSrgb(vec3 c) {
      return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
    }

    // The soft copy holds only what is itself blurred (or the backdrop),
    // premultiplied by that mask (SoftPass): sharp type and the sharp can
    // never bleed into a blurred can's halo. Where it holds nothing, the
    // sharp frame stands in.
    vec3 softTap(vec3 sharp, vec2 at, float k) {
      vec4 sv = texture2D(tSoft, at);
      float has = smoothstep(0.02, 0.3, sv.a);
      return mix(sharp, sv.rgb / max(sv.a, 0.001), k * has);
    }
    void main() {
      // The burst's pressure wave: a ring (uShock.z, in frame heights) that
      // refracts the frame outward as it passes, and a flash at its core.
      vec2 uv = vUv;
      // How far red and blue part here (uv), along the way the frame bends.
      vec2 split = vec2(0.0);
      float shockD = 0.0;
      float shockRing = 0.0;
      if (uShock.w > 0.001) {
        vec2 dv = (vUv - uShock.xy) * vec2(uAspect, 1.0);
        shockD = length(dv);
        float x = (shockD - uShock.z) / 0.085;
        shockRing = exp(-x * x);
        vec2 push = (dv / max(shockD, 1e-4)) * vec2(1.0 / uAspect, 1.0) * shockRing * uShock.w;
        uv -= push * 0.034;
        split += push * 0.007;
      }
      // The step's warp: the edges stretch outward as at speed, and the
      // middle of the frame is dragged along with the cans. It only ever
      // samples inward, so no edge of the frame shows.
      if (abs(uWarp) > 0.002) {
        vec2 p = vUv - 0.5;
        float w = abs(uWarp);
        float r2 = dot(p, p);
        uv -= p * r2 * w * 0.3;
        uv.x += uWarp * 0.035 * (1.0 - 4.0 * p.x * p.x) * (1.0 - 4.0 * p.y * p.y);
        split += p * r2 * w * 0.05;
      }
      bool parted = dot(split, split) > 1e-8;
      vec3 col = texture2D(tDiffuse, uv).rgb;
      if (parted) {
        col.r = texture2D(tDiffuse, uv - split).r;
        col.b = texture2D(tDiffuse, uv + split).b;
      }
      // One gather for both lens effects: a defocused can spreads over a
      // disc (its CoC, from dof.ts), a fast one along its motion (velocity.ts);
      // a defocused can in motion over the disc swept along the motion.
      vec2 vel = uBlur > 0.5 ? texture2D(tVel, uv).xy : vec2(0.0);
      float coc = uDof > 0.5 ? texture2D(tCoc, uv).r : 0.0;
      bool moving = dot(vel, vel) > 1e-7;
      if (coc > 0.75 || moving) {
        // Motion: the disc turned per pixel, the jitter per frame, so 16 taps
        // read as a smooth smear. Defocus alone: one fixed spiral over the
        // pre-blurred frame — no per-pixel noise to crawl as things move.
        float rot = moving ? ign(gl_FragCoord.xy) * 6.2831853 : 0.0;
        float j = ign(gl_FragCoord.xy + uFrame * 1.618) - 0.5;
        // From the sharp frame to the soft one as the disc grows (no step).
        float softK = smoothstep(1.0, 5.0, coc);
        vec3 acc = softTap(col, uv, softK);
        float wsum = 1.0;
        for (int i = 0; i < 16; i++) {
          float fi = float(i) + 0.5;
          float r = sqrt(fi / 16.0);
          float a = fi * 2.3999632 + rot;
          vec2 disc = vec2(cos(a), sin(a)) * r * coc;
          float k = (fi + j) / 16.0 - 0.5;
          vec2 suv = uv + disc * uTexel + vel * k;
          // A tap counts only if its own CoC reaches this pixel: the sharp
          // hero (CoC 0) never bleeds into the halo of a can behind it.
          // The backdrop (nothing drawn there: alpha 0) is behind everything
          // and always counts, so a blurred can's edge fades into it both
          // ways instead of ending on a hard rim.
          float w = 1.0;
          if (coc > 0.75) {
            vec4 tc = texture2D(tCoc, suv);
            // (Sharp drawn things — the type, the subject — never feed a
            // blurred pixel: at a small disc they leaked a white rim.)
            float own = clamp(tc.r - r * coc + 1.0, 0.0, 1.0) * smoothstep(0.25, 0.75, tc.r);
            w = mix(1.0, own, tc.a);
          }
          vec3 sharp = texture2D(tDiffuse, suv).rgb;
          vec3 tap = coc > 0.75 ? softTap(sharp, suv, softK) : sharp;
          acc += tap * w;
          wsum += w;
        }
        // Fade in over the first pixels of CoC: the half-size CoC's steps
        // never show as a seam.
        col = mix(col, acc / wsum, moving ? 1.0 : smoothstep(0.75, 2.5, coc));
      }
      if (uShock.w > 0.001) {
        col += uFlash * (exp(-shockD * shockD / 0.03) + shockRing * 0.18);
      }
      vec2 v = (vUv - 0.5) * vec2(1.0, 0.9);
      col *= mix(uVignette, 1.0, smoothstep(0.95, 0.3, length(v)));
      col = toSrgb(aces(col * uExposure));
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col += uShadowTint * (1.0 - l) * (1.0 - l) + uHighlightTint * l * l;
      col = clamp(col, 0.0, 1.0);
      col = mix(col, col * col * (3.0 - 2.0 * col), uContrast);
      // The scene's black meets the page's own without a seam.
      col = max(col, uPaper);
      vec2 p = gl_FragCoord.xy + uFrame * vec2(5.588238, 3.1416);
      col += (ign(p) + ign(p + 71.3) - 1.0) / 255.0;
      gl_FragColor = vec4(col, 1.0);
    }
  `})).uniforms.tSoft.value=ra.a.texture,o9.addPass(ro),(rr=rK.fxaa?new eU:null)&&o9.addPass(rr),{composer:o9,stats:()=>o8.stats,setSize(e,t,a){ro.uniforms.uTexel.value.set(1/(e*a),1/(t*a)),ro.uniforms.uAspect.value=e/t,o9.setPixelRatio(a),o9.setSize(e,t),o7.setSize(Math.round(e*a*rK.bloomScale),Math.round(t*a*rK.bloomScale)),rt.value.set(.25/Math.round(Math.round(e*a*rK.bloomScale)/2),.25/Math.round(Math.round(t*a*rK.bloomScale)/2))},setFrame(e){ro.uniforms.uFrame.value=e%997},setBlur(e,t){ro.uniforms.tVel.value=e,ro.uniforms.uBlur.value=t&&e?1:0},setDof(e,t){ro.uniforms.tCoc.value=e,ra.material.uniforms.tCoc.value=e,ro.uniforms.uDof.value=t&&e?1:0,ra.enabled=t&&!!e},setSpark(e){re.value=e},setWarp(e){ro.uniforms.uWarp.value=e},setPaper(e,t,a,o){ro.uniforms.uPaper.value.set(e,t,a).multiplyScalar(o)},setShock(e,t,a,o,r){ro.uniforms.uShock.value.set(e,t,a,o),ro.uniforms.uFlash.value.copy(r)},async warm(){let e=new t.OrthographicCamera(-1,1,1,-1,0,1),a=new t.PlaneGeometry(2,2);a.deleteAttribute("normal");let o=e=>{let o=new t.Scene;return e.forEach(e=>o.add(new t.Mesh(a,e))),o},r=[o7.materialHighPassFilter,...o7.separableBlurMaterials,o7.compositeMaterial,o7.blendMaterial,ra.material];rr&&r.push(ro.material);let i=rY.getRenderTarget();rY.setRenderTarget(o9.readBuffer);let l=rY.compileAsync(o(r),e);rY.setRenderTarget(null);let s=rY.compileAsync(o([(rr??ro).material]),e);rY.setRenderTarget(i),await Promise.all([l,s]),a.dispose()},dispose(){o9.dispose(),o7.dispose(),ra.dispose(),ro.dispose(),rr?.dispose()}}),lp=ld.composer,lm=((e,a)=>{let o=new t.WebGLRenderTarget(1,1,{type:t.HalfFloatType,depthBuffer:!0,stencilBuffer:!1,minFilter:t.LinearFilter,magFilter:t.LinearFilter}),r=new t.Scene;r.matrixWorldAutoUpdate=!1;let i=new t.ShaderMaterial({uniforms:{uPrevMVP:{value:new t.Matrix4},uScale:{value:0},uMax:{value:.075},uWarp:{value:new t.Vector3},uTwist:{value:0}},vertexShader:tv,fragmentShader:tg});i.customProgramCacheKey=()=>"kova-velocity-2";let l=[],s=[];for(let{uWarp:o,uTwist:n}of a){let a=i.clone();Object.assign(a.uniforms,{uWarp:o,uTwist:n}),a.customProgramCacheKey=i.customProgramCacheKey;let u=new t.Mesh(e,a);u.matrixAutoUpdate=!1,u.frustumCulled=!1,r.add(u),l.push(u),s.push(null)}let n=new t.Matrix4,u=new t.Matrix4,c=[new t.Vector3(0,.66,0),new t.Vector3(0,-.66,0),new t.Vector3(.27,0,0),new t.Vector3(-.27,0,0)],h=new t.Vector3,d=new t.Vector3,p=0,m=0;return{texture:o.texture,update(e,t,a,o){t.updateMatrixWorld(),u.multiplyMatrices(t.projectionMatrix,t.matrixWorldInverse);let r=a>1e-4?tf/a:0,i=0;return e.forEach((e,t)=>{e.updateMatrix(),n.multiplyMatrices(u,e.matrix);let a=l[t],p=s[t];if(a.visible=e.visible,p&&e.visible&&r>0)for(let e of c){h.copy(e).applyMatrix4(n),d.copy(e).applyMatrix4(p);let t=.5*Math.hypot(h.x-d.x,h.y-d.y)*o*r;t>i&&(i=t)}a.matrix.copy(e.matrix),a.matrixWorld.copy(e.matrix);let m=a.material.uniforms;m.uPrevMVP.value.copy(p??n),m.uScale.value=r,p?p.copy(n):s[t]=n.clone()}),(p=i>=1.6?4:Math.max(0,p-1))>0},reset(){s.fill(null),p=0},render(e,t){let a=e.info.render.calls,i=e.getRenderTarget();e.setRenderTarget(o),e.setClearColor(0,0),e.clear(!0,!0,!1),e.render(r,t),e.setRenderTarget(i),e.setClearColor(0,1),m=e.info.render.calls-a},async warm(e,t){let a=e.getRenderTarget();e.setRenderTarget(o);let i=e.compileAsync(r,t);e.setRenderTarget(a),await i,this.render(e,t),m=0},setSize(e,t){o.setSize(Math.max(1,Math.round(e)),Math.max(1,Math.round(t)))},calls:()=>m,dispose(){o.dispose(),l.forEach(e=>e.material.dispose()),i.dispose()}}})(r1,r5.map(e=>e.uniforms)),lf="gather"===rK.dof?((e,a)=>{let o=new t.WebGLRenderTarget(1,1,{type:t.HalfFloatType,depthBuffer:!0,stencilBuffer:!1,minFilter:t.LinearFilter,magFilter:t.LinearFilter}),r=new t.Scene;r.matrixWorldAutoUpdate=!1;let i={uFocus:{value:9},uAperture:{value:95},uMax:{value:14},uSize:{value:new t.Vector2(1,1)},uSharp:{value:new t.Vector4(0,0,0,0)}},l=(e={})=>{let a=new t.ShaderMaterial({uniforms:{...i,...e},vertexShader:en,fragmentShader:eu});return a.customProgramCacheKey=()=>"kova-coc-3",a},s={value:95},n=l({uAperture:s}),u=a.map(({uWarp:e,uTwist:t})=>l({uWarp:e,uTwist:t})),c=a.map(({uWarp:e,uTwist:t})=>l({uWarp:e,uTwist:t,uAperture:{value:0}})),h=[];for(let a of u){let o=new t.Mesh(e,a);o.matrixAutoUpdate=!1,o.frustumCulled=!1,r.add(o),h.push(o)}let d=[],p=[],m=new t.Vector3,f=1,v=0;return{texture:o.texture,attachInstanced(e){e.forEach(e=>{let a=new t.InstancedMesh(e.geometry,n,e.count||1);a.instanceMatrix=e.instanceMatrix,a.matrixAutoUpdate=!1,a.frustumCulled=!1,r.add(a),p.push({src:e,proxy:a})})},attachSharp(e){e.forEach(({src:e,material:a})=>{let o=new t.Mesh(e.geometry,a);o.matrixAutoUpdate=!1,o.frustumCulled=!1,r.add(o),d.push({src:e,proxy:o})})},update(e,t,a,o=0,r=-1,l=1,n=1){let v=95*f*l;i.uAperture.value=v,s.value=v*n,t.updateMatrixWorld(),i.uFocus.value=a,p.forEach(({src:e,proxy:t})=>{t.geometry!==e.geometry&&(t.geometry=e.geometry),t.count=e.count,t.visible=e.visible&&e.parent?.visible!==!1}),d.forEach(({src:e,proxy:t})=>{t.visible=e.visible,t.matrixWorld.copy(e.matrixWorld)});let g=v*n*Math.max(o-.03,0);return e.forEach((e,o)=>{let i=h[o];if(i.visible=e.visible,i.material=o===r?c[o]:u[o],e.updateMatrix(),i.matrix.copy(e.matrix),i.matrixWorld.copy(e.matrix),!e.visible||o===r)return;m.copy(e.position).applyMatrix4(t.matrixWorldInverse);let l=Math.max(-m.z,.1),s=v*Math.max(Math.abs(l-a)/l-.03,0);s>g&&(g=s)}),g>=.75},render(e,t){let a=e.info.render.calls,i=e.getRenderTarget();e.setRenderTarget(o),e.setClearColor(0,0),e.clear(!0,!0,!1),e.render(r,t),e.setRenderTarget(i),e.setClearColor(0,1),v=e.info.render.calls-a},async warm(e,t){let a=e.getRenderTarget();e.setRenderTarget(o);let i=e.compileAsync(r,t);e.setRenderTarget(a),await i,this.render(e,t),v=0},setSize(e,t){f=e/1440,i.uAperture.value=95*f,i.uMax.value=14*f,i.uSize.value.set(e,t),o.setSize(Math.max(1,Math.round(e/2)),Math.max(1,Math.round(t/2)))},calls:()=>v,setSharp(e,t,a,o){i.uSharp.value.set(e,t,a,o)},dispose(){o.dispose(),[n,...u,...c].forEach(e=>e.dispose())}}})(r1,r5.map(e=>e.uniforms)):null;lf?.attachInstanced([...ii.meshes,il.mesh]);let lv=((ri=new t.Group).name="order-set",ri.visible=!1,rl=r.FLAVOURS.length,rs=[new t.Plane(new t.Vector3(0,1,0),-r9)],rn=e2(new t.MeshPhysicalMaterial({color:1381914,metalness:.88,roughness:.3,clearcoat:.7,clearcoatRoughness:.14,clippingPlanes:rs}),"kova-order-lacquer"),ru=e2(new t.MeshStandardMaterial({color:0xd8d6d2,metalness:1,roughness:.14,clippingPlanes:rs}),"kova-order-chrome"),(rc=new t.ShaderMaterial({transparent:!0,depthWrite:!1,blending:t.AdditiveBlending,toneMapped:!1,clipping:!0,clippingPlanes:rs,vertexShader:`
      #include <clipping_planes_pars_vertex>
      varying vec3 vFace;
      varying vec3 vAlong;
      varying vec3 vEye;
      varying vec3 vGlow;
      void main() {
        #ifdef USE_INSTANCING
          mat4 im = instanceMatrix;
        #else
          mat4 im = mat4(1.0);
        #endif
        vec4 mvPosition = modelViewMatrix * im * vec4(position, 1.0);
        vFace = normalMatrix * mat3(im) * normal;
        // The ring lies flat about the drum's axis: this is the way it runs.
        vAlong = normalMatrix * mat3(im) * vec3(-position.z, 0.0, position.x);
        vEye = -mvPosition.xyz;
        #ifdef USE_INSTANCING_COLOR
          vGlow = instanceColor;
        #else
          vGlow = vec3(1.0);
        #endif
        gl_Position = projectionMatrix * mvPosition;
        #include <clipping_planes_vertex>
      }
    `,fragmentShader:`
      #include <clipping_planes_pars_fragment>
      varying vec3 vFace;
      varying vec3 vAlong;
      varying vec3 vEye;
      varying vec3 vGlow;
      void main() {
        #include <clipping_planes_fragment>
        vec3 eye = normalize(vEye);
        float f = dot(normalize(vFace), eye);
        float along = dot(normalize(vAlong), eye);
        // 1 on the tube's middle line as seen, 0 on its edge.
        float q = clamp(f * f / max(1.0 - along * along, 0.02), 0.0, 1.0);
        gl_FragColor = vec4(vGlow * q, 1.0);
      }
    `})).customProgramCacheKey=()=>"kova-order-light-1",rh=new t.CylinderGeometry(1,1,.26,96,1,!1).translate(0,-.13,0),rd=(0,d.mergeGeometries)([tS(1,.02,8,144,0),tS(.985,.02,8,144,-.26),new t.CylinderGeometry(.82,.84,.09,96).translate(0,.045,0)],!1),rp=tS(.6,tA,10,96,.09+.94*tA),rm=tS(.7,tT,10,144,-.26-.94*tT),rv=(rf=(e,a,o,r)=>{let i=new t.InstancedMesh(e,a,o);return i.name=r,i.frustumCulled=!1,i.instanceMatrix.setUsage(t.DynamicDrawUsage),ri.add(i),i})(rh,rn,rl,"order-drum"),rg=rf(rd,ru,rl,"order-chrome"),rx=rf(rp,rc,rl,"order-ring"),rw=rf(rm,rc,rl,"order-under"),ry=new t.Color(0,0,0),[rx,rw].forEach(e=>{for(let t=0;t<rl;t+=1)e.setColorAt(t,ry)}),rb={uColor:{value:new t.Color}},(rM=new t.ShaderMaterial({transparent:!0,depthWrite:!1,blending:t.AdditiveBlending,side:t.DoubleSide,toneMapped:!1,uniforms:rb,vertexShader:`
      varying float vFacing;
      varying float vY;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vec3 nrm = normalize(normalMatrix * normal);
        vFacing = abs(dot(nrm, normalize(-mv.xyz)));
        vY = uv.y;
        gl_Position = projectionMatrix * mv;
      }
    `,fragmentShader:`
      uniform vec3 uColor;
      varying float vFacing;
      varying float vY;
      void main() {
        // (No pow(): NaN on Metal at 0, and bloom spreads it frame-wide.)
        float f = clamp(vFacing, 0.0, 1.0);
        float through = f * sqrt(f);
        float fall = smoothstep(0.0, 0.25, vY) * (0.25 + 0.75 * vY);
        gl_FragColor = vec4(uColor * through * fall, 1.0);
      }
    `})).customProgramCacheKey=()=>"kova-order-beam-1",rS=new t.CylinderGeometry(.45,.62,1,64,1,!0).translate(0,-.5,0),(rA=new t.Mesh(rS,rM)).renderOrder=2,rA.frustumCulled=!1,ri.add(rA),rC=new t.Matrix4,rT=new t.Vector3,rz=new t.Color,rF=new t.Color(1,.985,.975),{group:ri,meshes:[rv,rg,rx,rw],update(e){e.drums.forEach((t,a)=>{rT.setScalar(t.r),rC.compose(t.position,t.quaternion,rT),rv.setMatrixAt(a,rC),rg.setMatrixAt(a,rC),rx.setMatrixAt(a,rC),rw.setMatrixAt(a,rC),rx.setColorAt(a,tF(rz,rF,tC*t.lit)),rw.setColorAt(a,tF(rz,e.accent,tz*t.lit))}),[rv,rg,rx,rw].forEach(e=>{e.instanceMatrix.needsUpdate=!0,e.instanceColor&&(e.instanceColor.needsUpdate=!0)});let t=e.beamAt,a=e.beamTop+5.2,o=t.y+.09*e.beamR*.6,r=Math.min(1,e.beam/.6);rA.position.set(t.x,a,t.z),rA.scale.set(e.beamR/.62,Math.max(.01,(a-o)*(1-(1-r)*(1-r)*(1-r))),e.beamR/.62),rb.uColor.value.copy(e.accent).multiplyScalar(.22*(.45+.55*e.beam)*Math.min(1,4*e.beam)),rA.visible=e.beam>.01},dispose(){[rh,rd,rp,rm,rS].forEach(e=>e.dispose()),[rn,ru,rc,rM].forEach(e=>e.dispose()),[rv,rg,rx,rw].forEach(e=>e.dispose())}});rZ.add(lv.group),lf?.attachInstanced(lv.meshes);let lg=r.FLAVOURS.map(()=>({position:new t.Vector3,quaternion:new t.Quaternion,r:.5,lit:0})),lx=new t.Vector3,lw=new t.Vector3,ly=.5,lb=0,lM=!0,lS={eye:{x:0,y:0,z:0},at:{x:0,y:0,z:0},fov:26},lA=new t.Color,lC=new t.Color,lT=new t.Color,lz=new t.Color,lF=new t.Color,lR=new t.Color,lP=new t.Color;lT.copy(it.uniforms.uSmokeLit.value),lF.copy(it.uniforms.uSmokeAsh.value),lz.copy(iP.uniforms.uLit.value),lA.set(r.FLAVOURS[u.useKova.getState().orderFlavour].accent),lf?.attachSharp([...iU.flats,...iD.flats]);let lk=window.matchMedia("(pointer: coarse)").matches,lE=(V={coarse:lk,motionOff:p.motionOff},rR=new E(0,ey),rP=new E(0,ey),rk=new E(0,{stiffness:20,damping:9}),rE=0,rU=0,rD=!1,rL=e=>{if("touch"===e.pointerType)return;let t=Math.max(1,window.innerWidth),a=Math.max(1,window.innerHeight);rE=Math.max(-1,Math.min(1,e.clientX/t*2-1)),rU=Math.max(-1,Math.min(1,-(e.clientY/a*2-1))),rD=!0},rO=()=>{rD=!1,rE=0,rU=0},V.coarse||(window.addEventListener("pointermove",rL,{passive:!0}),document.documentElement.addEventListener("pointerleave",rO),window.addEventListener("blur",rO)),{get x(){return rR.value},get y(){return rP.value},get speed(){return Math.hypot(rR.velocity,rP.velocity)},get presence(){return rk.value},update(e,t){if(V.motionOff){rR.snap(0),rP.snap(0),rk.snap(0);return}V.coarse?(rR.set(.5*Math.sin(.23*t)+.15*Math.sin(.071*t+2)),rP.set(.28*Math.sin(.17*t+1.3))):(rR.set(rE),rP.set(rU)),rk.set(+!!rD),rR.update(e),rP.update(e),rk.update(e)},dispose(){window.removeEventListener("pointermove",rL),document.documentElement.removeEventListener("pointerleave",rO),window.removeEventListener("blur",rO)}}),lU={aspect:1,portrait:!1,fov:26,xScale:1,bufferW:1,camPos:new t.Vector3,camAt:new t.Vector3,heroPos:new t.Vector3,heroAt:new t.Vector3,heroFov:33,sideX:1.5,clear:[-.5,.42],standPos:new t.Vector3,standAt:new t.Vector3,floorY:r9,zero:{lean:0,scale:1.35},smokeTop:.25,bandTop:.1,bandBottom:.4},lD=0,lL=0,lO=0,l_=((e,t=h)=>{let a=1/0;return{shouldDraw:o=>!e||!((a+=1e3*o)<t)&&(a=0,!0),force(){a=1/0}}})(rK.drawGate),lV=()=>{let a,r=Math.max(1,e.clientWidth),i=Math.max(1,e.clientHeight),l=(0,o.pixelRatio)(r,i,Math.min(window.devicePixelRatio||1,rK.maxDpr),"desktop"===rK.tier?42e5:2e6);if(r===lD&&i===lL&&l===lO)return;lD=r,lL=i,lO=l,rY.setDrawingBufferSize(r,i,l),ld.setSize(r,i,l),lm.setSize(r*l*.5,i*l*.5),lf?.setSize(r*l,i*l),ir?.setSize(r*l,i*l),it.uniforms.uReflTexel.value.set(4/(r*l),4/(i*l)),lU.aspect=r/i,lU.portrait=lU.aspect<.9,lU.xScale=Math.min(1,Math.max(.42,lU.aspect/1.6)),lU.bufferW=r*l,r$.aspect=lU.aspect,lU.fov=lU.portrait?38:26,r$.fov=lU.fov,lU.camPos.set(0,.35,lU.portrait?9.4:9),lU.camAt.set(0,lU.portrait?.05:-.2,0),(e=>{lU.heroFov=33;let a=e<640||lU.portrait,o=Math.tan(t.MathUtils.degToRad(33)/2);if(a){let e=Math.max(tK,tj/lU.aspect),t=r9+(.5-tq)*e;lU.heroAt.set(0,t,0),lU.heroPos.set(0,t-tH,e/2/o)}else{lU.heroPos.set(...tN),lU.heroAt.set(...tG);let e=Math.max(1,1.42/lU.aspect);lU.heroPos.sub(lU.heroAt).multiplyScalar(e).add(lU.heroAt)}let r=lU.heroPos.z- -.5;lU.sideX=Math.min(1.5,Math.max(.82,r*o*lU.aspect*.97)),i_.place(Math.min(.69,lU.heroPos.z*o*lU.aspect-.2))})(r),(0,ty.lineUpCentre)(lU,lU.standAt),lU.standPos.set(0,r9+ty.LINE_UP_CAMERA.low,lU.standAt.z+(lU.portrait?ty.LINE_UP_CAMERA.distancePortrait:ty.LINE_UP_CAMERA.distance)),iL.layout({portrait:lU.portrait,aspect:lU.aspect,fov:lU.portrait?ty.LINE_UP_CAMERA.fovPortrait:ty.LINE_UP_CAMERA.fov,eye:lU.standPos.z,pivot:lU.standAt.z}),r$.position.copy(lU.heroPos),r$.lookAt(lU.heroAt),r$.fov=lU.heroFov,r$.updateProjectionMatrix(),lU.clear=iU.layout({camera:r$,y:.08,z:-.12,gap:.458});let s=(lU.portrait?tB:tV)[2],n=900/(2*(lU.camPos.z-(lU.portrait?.35:.55)-s)*Math.tan(t.MathUtils.degToRad(lU.fov/2)));iD.set(lU.aspect,((b.CAN.radius+.052)*lK()+(lU.portrait?.12:.08))*n,.1*n);let u=iR.layout(lU);a=(lU.camPos.z-.8)/(lU.camPos.z-lU.camAt.z)*lU.camPos.distanceTo(lU.camAt),lU.zero={lean:-.122,scale:u.can*tx(lU).px(a)/b.CAN.height},lU.smokeTop=.5-(.5*u.can-(lU.portrait?64:118))/900,iP.uniforms.uTop.value=lU.smokeTop,iP.uniforms.uAspect.value=lU.aspect,il.layout(lU),it.uniforms.uAspect.value=lU.aspect,it.uniforms.uRes.value.set(r*l,i*l),ip.uniforms.uTopFade.value.set(lU.portrait?.42:.6,lU.portrait?.7:.86),l_.force()},lB=new ResizeObserver(lV),lW=()=>{let{heroExit:e,section:a,mode:o}=u.useKova.getState();return p.motionOff||"hero"!==a||"carousel"!==o?0:t.MathUtils.smoothstep(e,.06,1)},lI=(e,a,o)=>{let r=t3(e-a),i=Math.abs(r),l=Math.min(1,i),s=1-l,n=r<0?0:1,u=p.motionOff?0:.02*Math.sin(.7*o+e),c=p.motionOff?0:.035*Math.sin(.5*o-.9*r)*l,{x:h,y:d}=lE,m=r<0?-1:1,f=t.MathUtils.clamp(i-1,0,1),v=t.MathUtils.clamp(i-2,0,1),g=(e,a,o)=>t.MathUtils.lerp(t.MathUtils.lerp(e,a,f),o,v),x=lU.sideX/1.5,w=2.4*lW()*l,y=m*(l*lU.sideX+(f*tQ[0].x+v*tQ[1].x)*x+w),b=(2.4*h*lU.xScale-y)/.7,S=.07*l*Math.exp(-b*b)*lE.presence;return{x:y+.06*h*l*(1+.25*i),y:g(t.MathUtils.lerp(.22,tX[n],l),tQ[0].y[n],tQ[1].y[n])+u+S,z:-.5*l+f*tQ[0].z+v*tQ[1].z,rx:.19*s+g(.06*l,m*tQ[0].pitch,m*tQ[1].pitch)+.6*c-d*(.12*s+.05*l),ry:-.22*s+r*(2*Math.PI-.3)+c+h*(.34*s+.16*l),rz:-g(t.MathUtils.lerp(.05,tY[n],l),tQ[0].lean[n],tQ[1].lean[n])-c-.03*h*l,scale:t.MathUtils.lerp(1,.86,l)*(1-t.MathUtils.smoothstep(i,3.1,3.7)),lit:s*s+l*g(.34,tQ[0].lit,tQ[1].lit),cfg:M,wind:!0}},lN=[{yaw:-.22,lean:-.14,pitch:.2,ride:-.04,rise:.55,dolly:.35,orbit:-.05,roll:.012},{yaw:.24,lean:.12,pitch:.05,ride:-.06,rise:.12,dolly:.15,orbit:.16,roll:-.03},{yaw:-.1,lean:-.035,pitch:-.04,ride:-.1,rise:-.15,dolly:.4,orbit:-.02,roll:0},{yaw:.16,lean:.17,pitch:-.2,ride:-.14,rise:-.4,dolly:.22,orbit:-.12,roll:.035}],lG=[{yaw:-.26,lean:-.2,pitch:.26,ride:.02,rise:.95,dolly:.45,orbit:-.08,roll:.03,sc:1.06},{yaw:.28,lean:.2,pitch:.02,ride:0,rise:.05,dolly:.15,orbit:.42,roll:-.07,sc:1.04},{yaw:-.08,lean:0,pitch:-.02,ride:-.04,rise:-.25,dolly:.7,orbit:0,roll:0,sc:1.04},{yaw:.18,lean:.24,pitch:-.32,ride:0,rise:-.95,dolly:.55,orbit:-.3,roll:.06,sc:1.05}],lq=e=>{let t=lU.portrait?lG:lN;return t[Math.min(e,t.length-1)]},lK=()=>lU.portrait?1.2:1.5,lj=e=>lU.camAt.y+(lU.camPos.y-lU.camAt.y)*(e-lU.camAt.z)/(lU.camPos.z-lU.camAt.z),lH=(e,t,a)=>{let o=lI(e,t,a);if(e!==sM){let t=t3(e-iI.ring.target);return{...o,x:9*Math.sign(t||1),lit:0,cfg:S,scale:.86,wind:!1}}let r=p.motionOff?0:.012*Math.sin(.9*a);return{x:0,y:lj(.8)+r,z:.8,rx:.06-.1*lE.y,ry:(p.motionOff?0:.16*Math.sin(.4*a))+.26*lE.x,rz:lU.zero.lean,scale:lU.zero.scale,lit:1,cfg:T}},lX=r.FLAVOURS.map(()=>new E(0,t$)),lY=()=>(0,n.flightAt)(u.useKova.getState()),lQ=()=>(0,n.leaningAt)(u.useKova.getState()),lZ=(e,a,o,r)=>{let i=lH(e,o,r),l=i3[e];(0,ty.flightPose)(e,a,r,i,lU,p.motionOff,l);let s=i4[e];s.x=l.x;let n=Math.max(0,lX[e].value);s.y=l.y+n*(.13+(p.motionOff?0:.012*Math.sin(1.5*r))),s.z=l.z,s.rx=l.rx;let u=t.MathUtils.lerp(.22,.06,(0,ty.standing)(a));return s.ry=l.ry+lE.x*u+(ty.ROW_TURN.picked-ty.ROW_TURN.rest)*n,s.wind=!0,s.rz=l.rz,s.scale=l.scale,s.lit=l.lit,s.cfg=T,s},l$=(e,t,a)=>{let o=lZ(e,1,t,a);return o.lit=.6,o},lJ=new E(1,{stiffness:22,damping:9.4}),l0=-1,l1=(r_=u.useKova.getState().orderFlavour,r.FLAVOURS.map((e,t)=>(t-r_+r.FLAVOURS.length)%r.FLAVOURS.length)),l2=0,l5=(e,t,a)=>{p.motionOff||(e.sweep.dir=t,e.sweep.at=l2+a)},l3=-1,l4=1,l6=0,l9=!1,l8=!1,l7=new t.Vector3,se=new t.Vector3,st=[-1,1,-1,1],sa=r5.map(Z),so={top:Z(),base:Z(),emitter:Z()},sr=[...sa,...Object.values(so)],si={radius:b.CAN.radius,from:-e5,to:e5},sl={bodies:sr,camera:r$,rest:st,clear:[-.5,.42],clearing:1,wallTop:1,roll:0},ss=(e,t,a,o,r=!1)=>{l7.copy(e),l4=t,l6=a,l9=r,l8=!1,l3=l2+o},sn=-1,su=0,sc=0,sh=1,sd=new t.Vector3,sp=new t.Color,sm=new E(0,{stiffness:190,damping:11}),sf=(e,t=e,a=1)=>{p.motionOff||(sn=l2,su=e,sc=t,sh=a,sm.velocity+=9*e*a)},sv=r5.map(()=>({at:-1,power:0})),sg=new t.Vector3,sx=new t.Vector3(0,.22,0),sw=u.useKova.getState().mode,sy=u.useKova.getState().active,sb=u.useKova.getState().handOvers,sM=r.ZERO_INDEX,sS=!1,sA=!1,sC=-1,sT=null,sz=new E(0,tZ),sF=new t.Vector3,sR=new t.Vector3,sP=new t.Vector3,sk=new t.Quaternion,sE=u.useKova.getState().orderFlavour,sU=u.useKova.getState().cheers,sD=u.useKova.subscribe(e=>{if(e.handOvers!==sb&&(sb=e.handOvers,sC=sy,sy=e.active),e.active!==sy){let t=t3(e.active-sy);sy=e.active,iI.ring.set(iI.ring.target+t),iI.title.set(iI.title.target+t),p.motionOff&&iI.ring.snap(iI.ring.target),"hero"!==e.section||p.motionOff||i_.press(t>=0?1:-1),"hero"===e.section&&"carousel"===e.mode&&(l5(r5[e.active],t>=0?1:-1,.14),p.motionOff||(iS=l2+.1),ss(sx,.75,Math.sign(t),.1))}e.mode!==sw&&(sw=e.mode,(e=>{let{active:t}=u.useKova.getState(),a=iI.ring.target,o="room"===e;r5.forEach(r=>{let i=Math.round(Math.abs(t3(r.index-a))),l=p.motionOff?0:o?.22*(r.index===t):r.index===t?0:.08+.1*i;r.follow.pending=e,r.follow.switchAt=l2+l}),iB.pending=e,iB.switchAt=l2+(p.motionOff?0:.5*!o),o||l5(r5[t],-1,.42),o&&ss(r5[t].mesh.position,1.2,0,.26,!0)})(e.mode)),e.cheers!==sU&&(sU=e.cheers,"order"!==e.section||p.motionOff||(sf(.75),l5(r5[e.orderFlavour],1,.08),iS=l2+.05)),e.orderFlavour!==sE&&(l0=sE,l1[sE]=l1[e.orderFlavour],l1[e.orderFlavour]=0,sE=e.orderFlavour,"order"!==e.section||p.motionOff||(lJ.snap(0),lJ.set(1),l5(r5[e.orderFlavour],1,.55),iS=l2+.5)),l_.force()}),sL=new t.Raycaster,sO=new t.Vector2,s_=r5.map(e=>e.mesh),sV={x:0,y:0,z:0,rx:0,ry:0,rz:0,scale:1,lit:0},sB=new t.Vector3,sW=null,sI=(e,t)=>{let a=rQ.getBoundingClientRect();sO.set((e-a.left)/a.width*2-1,-(2*((t-a.top)/a.height))+1),sL.setFromCamera(sO,r$);let o=sL.intersectObjects(s_,!1)[0];return o?o.object.userData.index:null},sN=(e,t)=>{let a=rQ.getBoundingClientRect();return r7.pick(e-a.left,t-a.top,a.width,a.height,r$)},sG=(e,t)=>{let a=rQ.getBoundingClientRect();return i_.pick(e-a.left,t-a.top,a.width,a.height,r$)},sq=(e,t)=>{if(!(0,n.rowStands)(u.useKova.getState()))return -1;let a=rQ.getBoundingClientRect(),o=(e-a.left)/a.width*2-1,r=-(2*((t-a.top)/a.height))+1;return ty.FRONT_FIRST.find(e=>{(0,ty.lineUpPose)(e,lU,0,!0,sV);let t=b.CAN.radius*sV.scale,a=e5*sV.scale,i=(e,t)=>sB.set(sV.x+e,sV.y+t,sV.z).project(r$);return!(o<i(-t,0).x)&&!(o>i(t,0).x)&&r>i(0,-a).y&&r<i(0,a+.13).y})??-1},sK=e=>e.orderExit<.05&&(0,tM.encoreProgress)(e.orderEnter,e.orderProgress)>=tM.STOPPED,sj=e=>{"touch"!==e.pointerType&&u.useKova.getState().rowPick>=0&&(0,n.aimRow)(-1),ie=-1,iV=0},sH=e=>{sW={x:e.clientX,y:e.clientY}},sX=e=>{if(!sW||Math.hypot(e.clientX-sW.x,e.clientY-sW.y)>8){sW=null;return}sW=null;let t=u.useKova.getState();if("range"===t.section&&"mouse"!==e.pointerType){let a=sq(e.clientX,e.clientY);(0,n.pickInRow)(a===t.rowPick?-1:a);return}if("order"===t.section){let a=sK(t)?sI(e.clientX,e.clientY):null;null!==a&&a!==t.orderFlavour&&t.setOrderFlavour(a);return}if("hero"!==t.section)return;let a="carousel"===t.mode?sG(e.clientX,e.clientY):0;if(0!==a)return void(0,s.stepTo)(t.active+a);let o=sI(e.clientX,e.clientY);if("room"===t.mode){o!==t.active&&t.back();return}if(null===o){let t=sN(e.clientX,e.clientY);t>=0&&(0,s.stepTo)(t);return}o===t.active?t.open():(0,s.stepTo)(o)},sY=e=>{if(lk)return;let t=u.useKova.getState();if("order"===t.section){let a=sK(t)?sI(e.clientX,e.clientY):null;rQ.style.cursor=null!==a&&a!==t.orderFlavour?"pointer":"";return}if("range"===t.section&&"touch"!==e.pointerType){let a=sq(e.clientX,e.clientY);(a>=0||t.rowPick>=0)&&(0,n.aimRow)(a)}let a="hero"===t.section&&"carousel"===t.mode;iV=a?sG(e.clientX,e.clientY):0;let o=a&&0===iV?sI(e.clientX,e.clientY):null;ie=a&&0===iV&&null===o?sN(e.clientX,e.clientY):-1,rQ.style.cursor=null!==o||ie>=0||0!==iV?"pointer":""};rQ.addEventListener("pointerdown",sH),rQ.addEventListener("pointerup",sX),rQ.addEventListener("pointermove",sY),rQ.addEventListener("pointerleave",sj);let sQ={dof:!0,reflection:!0,burst:!0,set:!0,timing:!1,clearance:!1,samples:[]},sZ=1/0,s$=1/0,sJ=rY.getContext(),s0=sJ instanceof WebGL2RenderingContext?sJ.getExtension("EXT_disjoint_timer_query_webgl2"):null,s1=[],s2=(rV=-1,rB=-1,{tick(e){rV<0&&(rV=e);let t=rB<0?0:Math.min(.1,(e-rB)/1e3);return rB=e,{dt:Math.max(0,t),t:(e-rV)/1e3}},reset(){rB=-1}}),s5=0,s3={calls:0,triangles:0},s4=0,s6=!1,s9=e=>(e.pending!==e.mode&&l2>=e.switchAt&&(e.mode=e.pending),e.mode),s8=e=>e.s.scale.value<.02||(ls.copy(e.mesh.position).project(r$),Math.abs(ls.x)>1.25||Math.abs(ls.y)>2.4),s7=new tI,ne=["x","y","z","rx","ry","rz","scale","lit"],nt=!1,na=it.uniforms.uCasters.value,no=new t.Vector3,nr=new t.Vector3,ni=new t.Vector3,nl=0,ns=0,nn=-1,nu=!1;for(let e of(lV(),p.settled||p.motionOff?r5.forEach(e=>{let t=lI(e.index,iI.ring.value,0);Object.entries(e.s).forEach(([e,a])=>a.snap(t[e]))}):r5.forEach(e=>{e.s.y.snap(-2.5),e.s.scale.snap(.2)}),iW.pedestal.snap(r6),iW.emitter.snap(r3),iW.emitterScale.snap(1),await rW(.86),r5))rY.initTexture(e.label),await rI();iC&&rY.initTexture(iC),await rI(),ii.warm(!0),il.warm(!0),iL.warm(!0),await rI(),lh.warm(),it.uniforms.uField.value=lh.texture,await rI(),rY.setRenderTarget(lp.readBuffer),lv.group.visible=!0;let nc=rY.compileAsync(rZ,r$);lv.group.visible=!1,rY.setRenderTarget(null),await Promise.all([nc,ld.warm()]),await rG(),rK.motionBlur&&await lm.warm(rY,r$),ld.setBlur(lm.texture,!1),await rI(),lf&&(await lf.warm(rY,r$),ld.setDof(lf.texture,!0),lp.render(0),ld.setDof(lf.texture,!1),await rI()),ir&&(r5[u.useKova.getState().active].mesh.layers.enable(2),ir.render(rY,rZ,r$)),await rG(),await rW(.94),lp.render(0),await rI(),ii.warm(!1),il.warm(!1),iL.warm(!1),s5+=1,performance.measure("kova:scene-build",{start:rq}),await rW(1),lB.observe(e);let nh=(0,i.subscribeToTicker)(e=>{var a;let o,i,l,s,h,d,m;if(is||rY.getContext().isContextLost())return;let{dt:f,t:v}=s2.tick(e);l2=v;let g=u.useKova.getState(),x=s4>.4;if((s4=g.covered?s4+f:0)>.4){s5+=1;return}s6=x,p.motionOff?lJ.snap(1):lJ.update(f);let w=g.section,y=g.active;lE.update(f,v),p.motionOff?iI.ring.snap(iI.ring.target):iI.ring.update(f),p.motionOff||s6?iI.title.snap(iI.title.target):iI.title.update(f),iI.stop.set("room"===g.mode?g.feature:-1),p.motionOff||s6?iI.stop.snap(iI.stop.target):iI.stop.update(f),s7.update(iI.stop.value,iI.stop.target),nt="hero"===w||"range"===w,o=u.useKova.getState(),i="hero"!==w||o.heroExit>.12,o.active>r.ZERO_INDEX&&"carousel"===o.mode&&i&&("hero"!==w&&"zero"!==w||r5.every(e=>e.index===o.active||s8(e)))&&o.handOver(),sM=(l=u.useKova.getState()).active>r.ZERO_INDEX&&"carousel"===l.mode?l.active:r.ZERO_INDEX,(s="hero"===w&&l.heroExit>.12)||(sA=!1),sS=s&&(sM!==r.ZERO_INDEX||sA),sC>=0&&((e,t)=>{let a=r5[sC],o=r5[r.ZERO_INDEX];if(sC=-1,a===o)return;let i=t3(r.ZERO_INDEX-a.index);iI.ring.snap(iI.ring.target+i),iI.title.snap(iI.title.target+i),ne.forEach(e=>{o.s[e].value=a.s[e].value,o.s[e].velocity=a.s[e].velocity,o.s[e].target=a.s[e].target}),o.wound=null,sA=!0,r5.forEach(e=>{if(e===o)return;let a=lH(e.index,iI.ring.value,t);ne.forEach(t=>e.s[t].snap(a[t])),e.wound=null}),nu=!0,p.motionOff||"hero"!==e&&"zero"!==e||(sT=a,sz.snap(0),sz.set(1),sk.copy(a.mesh.quaternion),sP.set(0,1,0).applyQuaternion(sk),sR.copy(r$.getWorldPosition(ls)).sub(a.mesh.position),sR.addScaledVector(sP,-sR.dot(sP)).normalize(),sF.copy(sR).applyQuaternion(sk.invert()),l5(o,1,.04),"hero"===e&&ss(a.mesh.position,.75,0,.18))})(w,v),p.motionOff||s6?sz.snap(0):sz.update(f),1===sz.value&&sz.snap(0),r5.forEach(e=>{var a;let o,i,l,s,n,c,h,d,m;((e,t,a)=>{if(p.motionOff||e.index===r.ZERO_INDEX||e.index===sM)return;let o="hero"!==t;if(s6&&(e.staged=o),e.staged===o||!s8(e))return;e.staged=o;let i=iI.ring.value,l=o?lZ(e.index,0,i,a):lH(e.index,i,a);["x","y","z","rx","ry","rz","scale","lit"].forEach(t=>e.s[t].snap(l[t])),e.wound=null})(e,w,v),a=((e,t,a)=>{let o=u.useKova.getState(),i=iI.ring.value;if(("zero"===t||"range"===t)&&e.index!==sM&&!e.staged&&!p.motionOff)return lH(e.index,i,a);if(e.index===sM&&sM!==r.ZERO_INDEX&&"hero"!==t)return lH(sM,i,a);if(sS&&e.index!==sM&&"hero"===t||p.motionOff&&"zero"===t)return lH(e.index,i,a);if(p.motionOff&&"range"===t){let t=l$(e.index,i,a);return t.lit=1,t}if("zero"===t||"range"===t)return lZ(e.index,lY(),i,a);if("below"===t)return l$(e.index,i,a);if("order"===t){var l;let t,o,r;return l=e.index,t=u.useKova.getState(),o=i3[l],lU.bandTop=t.orderBand[0],lU.bandBottom=t.orderBand[1],(0,tM.encorePose)(l,(0,tM.encoreProgress)(t.orderEnter,t.orderProgress),a,t.orderFlavour,l0,l0>=0?l1[l0]:1,p.motionOff?1:lJ.value,lU,p.motionOff,l1[l],o),(r=i4[l]).x=o.x,r.y=o.y,r.z=o.z,r.rx=o.rx,r.ry=o.ry+(l===t.orderFlavour?.24*lE.x:0),r.wind=!0,r.rz=o.rz,r.scale=o.scale,r.lit=o.lit,r.cfg=ij[l],r}return"room"===s9(e.follow)?((e,t,a,o,r)=>{if(e!==t){let t=lI(e,a,r),o=t3(e-a);return{...t,x:Math.sign(o||1)*(5.5+1.2*Math.abs(o))*Math.max(lU.xScale,.7),lit:0,cfg:S,scale:.86}}let i=o>=0,l=p.motionOff?0:.18*Math.sin(.45*r),s=p.motionOff?0:.035*Math.sin(.9*r),n=i?.1:.34,c=i?lq(o):null,[h,d,m]=lU.portrait?tB:tV;return{x:h,y:d+s+(c?c.ride:0),z:m,rx:(c?.05+c.pitch:.14)-lE.y*n*.4,ry:(c?Math.PI+.2*l+c.yaw:l)+lE.x*n,rz:c?-.06+c.lean:-.44,scale:lK()*(c?.sc??1)*(1-.14*u.useKova.getState().roomPull),lit:1,cfg:i?C:A}})(e.index,o.active,i,o.feature,a):((e,t,a)=>{let o=lI(e,t,a),r=lW();if(r<=0||Math.abs(t3(e-t))>.5)return o;let i=lH(sM,t,a),l=(e,t)=>e+(t-e)*r;return{...o,x:l(o.x,i.x),y:l(o.y,i.y),z:l(o.z,i.z),rx:l(o.rx,i.rx),rz:l(o.rz,i.rz),scale:l(o.scale,i.scale)}})(e.index,i,a)})(e,w,v),(o=e.s).x.set(a.x,a.cfg),o.y.set(a.y,a.cfg),o.z.set(a.z,a.cfg),o.rx.set(a.rx,a.cfg),o.rz.set(a.rz,a.cfg),i=null===e.wound?o.ry.value:o.ry.target,l=a.ry-i,o.ry.set(a.wind&&null!==e.wound?i+a.ry-e.wound:i+Math.atan2(Math.sin(l),Math.cos(l)),a.cfg),e.wound=a.wind?a.ry:null,o.scale.set(a.scale,a.cfg),o.lit.set(a.lit),p.motionOff||s6?Object.values(o).forEach(e=>e.snap(e.target)):Object.values(o).forEach(e=>e.update(f)),e.mesh.position.set(o.x.value,o.y.value,o.z.value),s=e.index===r.ZERO_INDEX?2*Math.PI*sz.value:0,e.mesh.rotation.set(o.rx.value,o.ry.value+s,o.rz.value,"ZXY"),n=Math.max(0,o.scale.value),e.mesh.scale.setScalar(n),e.mesh.visible=n>.01,c=+!!nt,p.motionOff||s6?e.warp.reset():e.warp.update(o.x.velocity*c,o.y.velocity*c,o.z.velocity*c,e.mesh.quaternion,f),e.uniforms.uLit.value=t.MathUtils.clamp(o.lit.value,0,1),e.uniforms.uDusk.value=e.index===u.useKova.getState().active?s7.dusk:0,e.uniforms.uAim.value=s7.aim,e.uniforms.uOpen.value=s7.open,(h=e.sweep).at>=0&&l2>=h.at&&(h.at=-1,h.spring.snap(0),h.spring.set(1)),h.spring.update(f),d=t.MathUtils.clamp(h.spring.value,0,1),m=-(1.15*h.dir),e.uniforms.uSweep.value=m+2.3*h.dir*d,e.uniforms.uSweepAmt.value=.95*Math.sin(Math.PI*d)}),(()=>{if(!sT)return;let e=r5[r.ZERO_INDEX];if(sz.value>=.5||0===sz.value){e.cut.constant=1e4,sT.cut.constant=1e4,sT.cut.normal.set(0,1,0),e.cut.normal.set(0,1,0),sT=null;return}let t=sT.mesh;t.position.copy(e.mesh.position),t.quaternion.copy(e.mesh.quaternion),t.scale.copy(e.mesh.scale),t.visible=e.mesh.visible;let a=e.uniforms,o=sT.uniforms;o.uLit.value=a.uLit.value,o.uDusk.value=a.uDusk.value,o.uAim.value=a.uAim.value,o.uOpen.value=a.uOpen.value,o.uSweep.value=a.uSweep.value,o.uSweepAmt.value=a.uSweepAmt.value,o.uWarp.value.copy(a.uWarp.value),o.uTwist.value=a.uTwist.value,sR.copy(sF).applyQuaternion(e.mesh.quaternion);let i=sR.dot(e.mesh.position);sT.cut.normal.copy(sR),sT.cut.constant=-i,e.cut.normal.copy(sR).negate(),e.cut.constant=i})(),i8.setRGB(1,.93,.84).lerp(ln,.35),r5.forEach((e,t)=>{let a=ll[t],o=.2126*a.r+.7152*a.g+.0722*a.b;e.uniforms.uRim.value.setRGB(o,o,o).lerp(a,.35).lerp(i8,.5).multiplyScalar(.78)});let M="below"===w||"order"===w?0:"range"===w?1-t.MathUtils.smoothstep(lY(),.4,ty.LOCKED):1,R="hero"===w&&"carousel"===s9(iB);r$.updateMatrixWorld(),r5.forEach(e=>{let a=e===sT?0:Math.abs(t3(e.index-iI.ring.value));if(e.uniforms.uHazeAmt.value=R?.3*t.MathUtils.smoothstep(a,1.1,1.8):0,e.uniforms.uHaze.value.copy(i9),"cheap"===rK.dof){let t=Math.max(-ls.copy(e.mesh.position).applyMatrix4(r$.matrixWorldInverse).z,.1),a=Math.max(Math.abs(t-iI.focus.value)/t-.03,0);e.uniforms.uDefocus.value=sQ.dof?Math.min(3,95*a*M/4):0}});let P=s9(iB),k="hero"===w&&"carousel"===P,E=lW();iW.pedestal.set(k?r6-.42*E:-4.2),iW.emitter.set(r3+(k?E:1)*.3),iW.emitterScale.set(k?1-t.MathUtils.smoothstep(E,.1,.85):0),iW.glow.set(+!!k);let U="order"===w;U||(lM=!0);let D=g.orderFlavour;lc.copy(iY[U?D:"range"===w?(0,n.uiFlavour)(g):y]),ln.lerp(lc,c(U?.045:.08,f)),t4(ln,lc);let L="hero"===w&&"room"===g.mode;iI.flood.set(+!!L,L?S:z);let O=lY(),_="zero"===w&&g.rangeEnter>0||"range"===w,V=(0,n.rowStands)(g);!V&&g.rowPick>=0&&g.setRowPick(-1);let B=V?g.rowPick:-1;iL.update(V?B+1:-1,f,p.motionOff||s6),lX.forEach((e,t)=>{e.set(+(t===B||t===n.ROW_REST&&B===r.ZERO_INDEX)),p.motionOff||s6?e.snap(e.target):e.update(f)});let W="zero"===w||"range"===w&&g.rangeEnter<.995;iI.blast.set(_&&!p.motionOff?t.MathUtils.smoothstep(g.rangeEnter,.03,.8):0);let I=p.motionOff?"zero"===w:W;iI.zero.set(+!!I),iI.giant.set(+!!I,"hero"===w?t1:z),iI.dark.set(.6*("below"===w&&u.useKova.getState().rangeExit>.98));let N=L?g.roomPull:0;iI.push.set(L?1-.35*N:0,N>.001?T:F),iI.close.set("hero"!==w||L?0:1-E,E>0?T:F),iI.stand.set("below"===w?1:_?(0,ty.standing)(O):0),iI.lean.set(_||"below"===w?lQ():0),iI.roomLight.set(+!!L),iI.assemble.set("zero"===w||"range"===w?(g.zeroProgress>.1&&iI.away.value>.95)*(1-t.MathUtils.smoothstep(g.rangeEnter,.02,.5)):+("hero"!==w),g.rangeEnter>0?T:t2),iI.refl.set("hero"===w||U||"below"===w?1:_?t.MathUtils.smoothstep(O,.25,.55):0),iI.air.set("hero"===w?L?.7:1:"zero"===w?.5:"range"===w?1:.45*!!U),nn<0&&g.ready&&(nn=l2,ss(sx,1.5,0,p.settled?.2:.35),l8=!0);let G=k&&"carousel"===g.mode&&g.heroExit<u.HERO_LEFT&&iI.giant.value<.05&&iI.roomAway.value>.5&&(p.settled||nn>=0&&l2-nn>.35);iI.away.set(+!G,"hero"===w?t0:t1),iI.roomAway.set(L&&iI.away.value>.8&&iI.flood.value>.55?0:1,L?t0:t1),[iI.away,iI.roomAway,iW.pedestal,iW.emitter,iW.emitterScale,iW.glow,iI.flood,iI.zero,iI.giant,iI.dark,iI.push,iI.close,iI.stand,iI.lean,iI.roomLight,iI.focus,iI.air,iI.assemble,iI.refl,iI.blast,iI.wash].forEach(e=>p.motionOff||s6?e.snap(e.target):e.update(f)),r8.pedestal.position.y=iW.pedestal.value,r8.emitter.position.y=iW.emitter.value,r8.pedestal.visible=iW.pedestal.value>r9;let q=t.MathUtils.clamp(iW.emitterScale.value,0,1.2);r8.emitter.scale.setScalar(.56*q),r8.emitter.visible=q>.01;let K=Math.max(0,iW.glow.value);r8.setGlow(K,ln),iU.update(iI.title.value,iI.away.value),iO!==y&&(iO=y,r.FEATURES.forEach((e,t)=>iD.tint(tR+t,r.FLAVOURS[y].accent)));for(let e=0;e<tR+r.FEATURES.length;e+=1){let t=e<tR?e===y?-1:1/0:e-tR;iD.show(e,t-iI.stop.value,iI.roomAway.value)}i_.update(f,iW.pedestal.value-r6,K,iX[y],0!==iV?iV:g.aim,lE,p.motionOff||s6),r7.update(iI.ring.value,K,ie,c(.16,f)),r8.syncReflection(),ir&&(r8.reflection.visible=!1),i9.copy(ln).multiplyScalar(.03*K),iS>=0&&l2>=iS&&(iS=-1,iM.snap(0),iM.set(1)),iM.update(f);let j=Math.sin(Math.PI*t.MathUtils.clamp(iM.value,0,1)),H=t.MathUtils.clamp(iI.flood.value,0,1);iw.color.copy(ln).lerp(tP,.45),li.copy(lc).multiplyScalar(2.4).lerp(tP,.45),ix.color.copy(tU).lerp(li,H),iw.color.lerp(li,H),ix.intensity=1.6*(1+.6*j+.7*H),iw.intensity=1.6*(1+.9*j+.7*H),iw.position.y=t.MathUtils.lerp(2.2,1.6,H),ig.position.x=-3.2*(1-H),ib.groundColor.copy(ln).multiplyScalar(K).lerp(lc,H).multiplyScalar(.22*(1+.6*H)),ib.intensity=1;let X=r5[y].mesh;im.position.set(0,iW.emitter.value-.05,.05),im.intensity=.1*K*Math.min(1,q);let Y=iW.pedestal.value+.02;iv.position.set(0,Y+.1,.12),iv.color.copy(ln).lerp(tP,.35),iv.intensity=.03*K;let Q=X.position.y-X.scale.y*e5-Y;r8.setCanShadow(X.position.x,X.position.z,K*t.MathUtils.clamp(1-Q/.9,0,1)*(1-t.MathUtils.smoothstep(Math.abs(X.position.x),.15,.5)));let Z=it.uniforms;Z.uTime.value=p.motionOff?0:v,Z.uFrame.value=s5%997,lu.copy(ln).multiplyScalar(2.2*K),ia.setColour(lu),Z.uGlow.value.copy(ln).multiplyScalar(.9*K),Z.uRing.value.copy(ln).lerp(tP,.3).multiplyScalar(K),Z.uPedestal.value=t.MathUtils.clamp(1-(r6-iW.pedestal.value)/.6,0,1),Z.uFloodColor.value.lerp(lc,c(.2,f)),Z.uFlood.value=Math.max(0,iI.flood.value),Z.uFloodAt.value.set(0,.6);let J=r5[y].mesh.position;Z.uSet.value.set((J.x-r$.position.x)/Math.min(J.z-r$.position.z,-.5),(lU.portrait?2.5:1.85)-.7*s7.dusk),Z.uKeyAt.value.set(J.x,J.z),Z.uSetOn.value=+!!sQ.set,Z.uDusk.value=s7.dusk,Z.uEmber.value=s7.ember,Z.uZero.value=t.MathUtils.clamp(iI.zero.value,0,1),Z.uDark.value=t.MathUtils.clamp(iI.dark.value,0,1);let ee=t.MathUtils.clamp(iI.blast.value,0,1);if(_||"below"===w){let e=p.motionOff?1:t.MathUtils.clamp(O/ty.LOCKED,0,1);i1(e,iJ),i1(e+.08,i0),B>=0&&(iJ.copy(iH[B]),i0.copy(iJ))}else iJ.copy(iH["zero"===w?r.ZERO_INDEX:U?D:y]),i0.copy(iJ);let et=c(V?.1:_?.2:U?.045:.07,f);iZ.lerp(iJ,p.motionOff||s6?1:et),i$.lerp(i0,p.motionOff||s6?1:et),t4(iZ,iJ),t4(i$,i0),iI.wash.set("hero"===w&&(L||nn<0||l2-nn<3)?K:1);let ea=t.MathUtils.clamp(iI.wash.value,0,1);Z.uWashAmt.value=ea,Z.uWashA.value.copy(iZ).multiplyScalar(ea),Z.uWashB.value.copy(i$).multiplyScalar(ea);let eo=r5[U?D:sM].mesh.position,er=_||"below"===w,ei=er?t.MathUtils.clamp(iI.stand.value,0,1):0;a=_&&!p.motionOff&&!s6,(0,ty.lineUpCentre)(lU,sg),r5.forEach(e=>{let t=e.mesh.position.y-sg.y;if(t>.3)e.aloft=!0;else if(e.aloft&&t<.06){let t;e.aloft=!1,a&&(t=e.index===r.ZERO_INDEX,sv[e.index].at=l2,sv[e.index].power=t?1:.7,t?sf(.8):sm.velocity+=2.6,l5(e,e.mesh.position.x<0?-1:1,.05))}});let el=(h=it.uniforms,d=0,m=0,sv.forEach((e,a)=>{let o=l2-e.at,r=h.uHits.value[a];if(e.at<0||o>1.5){e.at=-1,r.w=0;return}let i=r5[a].mesh.position,l=e.power*Math.exp(-(2.6*o))*(1-t.MathUtils.smoothstep(o,1,1.5));r.set(i.x,i.z,3.4*(1-Math.exp(-(1.9*o))),l),h.uHitColours.value[a].copy(iY[a]),m=Math.max(m,l),d=Math.max(d,e.power*Math.exp(-(4*o)))}),h.uHitMax.value=m,d),es=er?t.MathUtils.clamp(iI.lean.value,0,1):0,en=(0,ty.sheetOf)(lU),eu=er?t.MathUtils.clamp((()=>{if(lo?.isConnected||(lo=document.querySelector("[data-section='range']")),!lo)return lQ();let e=lo.getBoundingClientRect(),a=Math.max(1,window.innerHeight);return(0,n.leaningAt)({...u.useKova.getState(),rangeProgress:t.MathUtils.clamp(-e.top/Math.max(1,e.height-a),0,1),rangeExit:t.MathUtils.clamp((a-e.bottom)/a,0,1)})})(),0,1):0,ec=p.motionOff?0:en.angle*(0,ty.tipped)(eu);iQ.x.set(er?0:U?t.MathUtils.clamp(.8*eo.x,-2.2,2.2):0),iQ.y.set((er||U?lU.portrait?1.9:1.45:lU.portrait?2.4:2)+10.6*Math.tan(ec)),iQ.x.update(f),iQ.y.update(f),(p.motionOff||s6)&&(iQ.x.snap(iQ.x.target),iQ.y.snap(iQ.y.target)),Z.uAccent.value.set(iQ.x.value,iQ.y.value,1+.6*ei+.9*el*ei),Z.uStand.value=ei,i2.set(0,lj(.8),.8).project(r$),Z.uBlast.value=ee,Z.uBlastAt.value.set(.5*i2.x+.5,.5*i2.y+.5),_&&!p.motionOff&&g.rangeEnter>.06&&i6?(i6=!1,sf(.9),l5(r5[r.ZERO_INDEX],1,.05)):(!_||g.rangeEnter<.02)&&(i6=!0);for(let e=0;e<8;e+=1){let a=r5[e],o=na[e];if(!a||!a.mesh.visible){o.set(0,0,0,0);continue}let r=a.mesh,i=r.position.y-r.scale.y*e5*.85-r9,l=a.index===y&&k?0:"zero"===w||"range"===w?t.MathUtils.smoothstep(O,.25,.5):1,s=t.MathUtils.clamp(a.s.lit.value,0,1);o.set(r.position.x,r.position.z,Math.max(0,i),i>-.2&&!U?l*r.scale.y*(.35+.35*s):0)}let eh=t.MathUtils.clamp(iI.air.value,0,1),ed=lu.copy(ln).lerp(lc,H);ic.uniforms.uTime.value=Z.uTime.value;let ep=Math.max(K,.65*H);ic.uniforms.uColor.value.copy(ed).multiplyScalar(.11*ep),ic.uniforms.uEven.value=H,ic.mesh.visible=ep>.01,ih.uniforms.uColor.value.copy(ed).lerp(tP,.3).multiplyScalar(.022*K*q),ih.place(iW.emitter.value-.03,Y),ih.mesh.visible=K*q>.01,id.uniforms.uTime.value=Z.uTime.value,id.uniforms.uAmount.value=eh,id.uniforms.uColor.value.copy(ed).multiplyScalar(.035+.04*H),id.mesh.visible=eh>.01,ip.uniforms.uTime.value=Z.uTime.value,ip.uniforms.uAmount.value=eh,ip.uniforms.uColor.value.setRGB(1,.97,.92).lerp(ed,.3),ip.mesh.visible=eh>.01;let em=_&&O<ty.LOCKED-.12;if(U)ls.copy(r5[D].mesh.position).applyMatrix4(r$.matrixWorldInverse),iI.focus.set(Math.max(-ls.z,1));else if("hero"===w||"zero"===w||em){let e=r5["hero"===w?y:sM].mesh;ls.copy(e.position).applyMatrix4(r$.matrixWorldInverse),iI.focus.set(Math.max(-ls.z,1))}else if(_||"below"===w){ls.copy(r5[r.ZERO_INDEX].mesh.position).applyMatrix4(r$.matrixWorldInverse);let e=-ls.z,t=0;r5.forEach(e=>{e.index!==r.ZERO_INDEX&&(ls.copy(e.mesh.position).applyMatrix4(r$.matrixWorldInverse),t+=-ls.z)}),t/=Math.max(1,r5.length-1),iI.focus.set(Math.max(1,e+(t-e)*.5))}else iI.focus.set(8.6);ip.uniforms.uRow.value=ei,ip.uniforms.uFocus.value=t.MathUtils.lerp(iI.focus.value,6.4,ei),ip.uniforms.uScale.value=lU.bufferW/lU.aspect/(2*Math.tan(t.MathUtils.degToRad(r$.fov)/2));let ef=t.MathUtils.clamp(iI.giant.value,0,1);iR.setOpacity(ef*(1-t.MathUtils.smoothstep(ee,.2,.75))),iR.setAssemble(t.MathUtils.clamp(iI.assemble.value,0,1));let ev=iP.uniforms;ev.uTime.value=Z.uTime.value,ev.uBlast.value=ee,ev.uFieldOn.value=Z.uFieldOn.value,ev.uField.value=Z.uField.value,ev.uAmount.value=Z.uZero.value*ef;let eg=U?p.motionOff?1:(0,tM.encoreProgress)(g.orderEnter,g.orderProgress):0,ex=U?t.MathUtils.smoothstep(eg,.02,.35)*(1-t.MathUtils.smoothstep(g.orderExit,.3,.9)):0,ew=p.motionOff||s6||!U?1:c(.045,f);if(lA.lerp(lP.set(r.FLAVOURS[D].accent),ew),lC.lerp(lP.set(r.FLAVOURS[D].color).multiplyScalar(.26),ew),lR.lerp(lP.set(r.FLAVOURS[D].color).multiplyScalar(.42),ew),it.uniforms.uSmokeLit.value.copy(U?lC:lT),it.uniforms.uSmokeAsh.value.copy(U?tk:lF),ev.uLit.value.copy(U?lR:lz),U?(Z.uZero.value=Math.max(Z.uZero.value,.8*ex),ev.uAmount.value=Math.max(ev.uAmount.value,.7*ex),ev.uTop.value=lU.portrait?.16:.22):ev.uTop.value=lU.smokeTop,iP.mesh.visible=ev.uAmount.value>.004&&ee<.6,lv.group.visible=ex>.001,lv.group.visible){let e=p.motionOff?1:t.MathUtils.smoothstep(lJ.value,0,1);r5.forEach((a,o)=>{let r=lg[o],i=a.mesh;r.quaternion.copy(i.quaternion),lx.set(0,1,0).applyQuaternion(i.quaternion);let l=o===D?l0>=0?e:1:o===l0?1-e:0;r.r=(0,tM.drumUnder)(i.position,lx,i.scale.x,l,r.position);let s=o===D?0:Math.max(1,l1[o]),n=(0,tM.orderArrive)(s,eg),u=n>.8&&n<1?Math.sin((n-.8)/.2*Math.PI):0;r.lit=(t.MathUtils.smoothstep(n,.55,1)+1.4*u)*!!i.visible});let a=l0>=0&&e<1,o=lg[D],r=lM||p.motionOff?1:a?0:c(.08,f);lw.lerp(o.position,r),ly+=(o.r-ly)*r,lb+=(r5[D].mesh.position.y-lb)*r,lM=!1,lv.update({drums:lg,chosen:D,accent:lA,beamTop:lb,beamAt:lw,beamR:ly,beam:t.MathUtils.smoothstep(eg,tM.STOPPED-.06,tM.STOPPED+.12)*ex})}il.update(Z.uTime.value,ef*(ee>0?1:t.MathUtils.smoothstep(iI.assemble.value,.25,1)),ee);let ey=r5[y].mesh;if(l3>=0&&l2>=l3&&l8&&window.scrollY>8&&(l3=-1),l3>=0&&l2>=l3){l3=-1,performance.mark("kova:burst");let e=r.INGREDIENTS[r.FLAVOURS[y].id]??[];l9&&(l7.copy(ey.position),se.set(0,1,0).applyQuaternion(ey.quaternion).multiplyScalar(e5*ey.scale.y)),ii.burst(l7,e,l4,l6,l9?se:void 0,l8?.28:1),sf(l9?1:.55*l4,1,l8?.28:1),p.motionOff||(iS=l2)}let eb=lU.portrait?tO:tD,eM=lU.portrait?t_:tL,eS=t.MathUtils.clamp(iI.roomLight.value,0,1);for(let e=0;e<4;e+=1)st[e]=t.MathUtils.lerp(eb[e],eM[e],eS);sl.clear=lU.clear,sl.clearing=1-eS,sl.roll=-.44*eS,sl.wallTop=lU.portrait?.6:.7,r5.forEach((e,t)=>{$(sa[t],e.mesh,si,e.mesh.scale.x,f),sa[t].radius+=e.warp.reach}),$(so.top,r8.pedestal,eJ.top,1,f),$(so.base,r8.pedestal,eJ.base,1,f),$(so.emitter,r8.emitter,eJ.emitter,r8.emitter.scale.x,f),ii.group.visible=sQ.burst,ii.setFocus(iI.focus.value,.12),ld.setSpark("hero"===w?1.9:1/0),ii.update(f,v,ey.position,ey.scale.x*(lU.portrait?.7:1),"hero"===w&&g.feature<0&&E<.4,sl),sQ.clearance&&(sZ=Math.min(sZ,ii.clearance(sr)),s$=Math.min(s$,ii.spacing()));let eA=0;if(sn>=0){let e=(l2-sn)*sh;e>.8?sn=-1:(sd.copy(("order"===w?r5[g.orderFlavour].mesh:ey).position).project(r$),eA=1.6*sc*Math.exp(-(5*e))*t.MathUtils.smoothstep(e,0,.03),sp.copy(ln).lerp(tP,.55).multiplyScalar(.7*su*Math.exp(-(7*e))),ld.setShock(.5*sd.x+.5,.5*sd.y+.5,.95*(1-Math.exp(-(4.2*e))),eA,sp))}0===eA&&ld.setShock(.5,.5,0,0,sp.setRGB(0,0,0)),ld.setWarp("hero"!==w||p.motionOff||s6?0:t.MathUtils.clamp(iI.ring.velocity/4.6,-1.4,1.4)),p.motionOff?sm.snap(0):sm.update(f),ir&&(r5.forEach(e=>e.mesh.layers.disable(2)),"hero"===w?ey.layers.enable(2):U?r5[D].mesh.layers.enable(2):(_||"below"===w)&&r5.forEach(e=>e.mesh.layers.enable(2)),Z.uReflAmt.value=(.42+.2*ei)*t.MathUtils.clamp(iI.refl.value,0,1)),_||"below"===w?(0,ty.flightCamera)("below"===w?1:O,lU,iK):U?(0,tM.encoreCamera)((0,tM.encoreProgress)(g.orderEnter,g.orderProgress),lU,iK):(iK.dolly=0,iK.truck=0,iK.orbit=0,iK.roll=0,iK.lean=0,iK.rise=0),iq.dolly.set(iK.dolly),iq.truck.set(iK.truck),iq.orbit.set(iK.orbit),iq.roll.set(iK.roll),iq.lean.set(iK.lean),iq.rise.set(iK.rise),Object.values(iq).forEach(e=>p.motionOff?e.snap(0):s6?e.snap(e.target):e.update(f));let eC="hero"===w&&"room"===g.mode&&g.feature>=0?lq(g.feature):null;iN.rise.set(eC?eC.rise:0),iN.dolly.set(eC?eC.dolly:0),iN.orbit.set(eC?eC.orbit:0),iN.roll.set(eC?eC.roll:0),Object.values(iN).forEach(e=>p.motionOff||s6?e.snap(e.target):e.update(f));let eT=er?1-t.MathUtils.smoothstep(la(),1,1.6):0,ez=e=>eT>0?t.MathUtils.lerp(e.value,e.target,eT):e.value,eF=iI.push.value,eR=lU.portrait?.6:1;no.set(.24*lE.x*eR,.12*lE.y*eR-.06*eF+.03*sm.value,-eF*(lU.portrait?.35:.55)+.22*sm.value);let eP=ez(iI.close),ek=ez(iI.stand);ni.lerpVectors(lU.camAt,lU.heroAt,eP).lerp(lU.standAt,ek),r$.position.lerpVectors(lU.camPos,lU.heroPos,eP).lerp(lU.standPos,ek).sub(ni).applyAxisAngle(tE,eF*(lU.portrait?.08:.15)+ez(iq.orbit)+iN.orbit.value).add(ni).add(no),r$.position.y+=iN.rise.value,nr.copy(ni),lU.portrait&&(nr.y+=.08*eF),U&&((0,tM.orderCamera)(lU,lS),r$.position.x+=lS.eye.x-lU.camPos.x,r$.position.y+=lS.eye.y-lU.camPos.y,r$.position.z+=lS.eye.z-lU.camPos.z,nr.x+=lS.at.x-lU.camAt.x,nr.y+=lS.at.y-lU.camAt.y,nr.z+=lS.at.z-lU.camAt.z),r$.position.x+=ez(iq.truck),r$.position.y+=ez(iq.rise),nr.x+=ez(iq.truck);let eE=t.MathUtils.clamp(iI.roomLight.value,0,1);if(eE>0){let[e,t,a]=lU.portrait?tB:tV,o=(r$.position.z-a)/(r$.position.z-nr.z),r=lU.portrait?r$.position.y+(nr.y-r$.position.y)*o:t-.2;nr.lerp(i5.set(e,r,a),eE)}i5.copy(nr).sub(r$.position).normalize(),r$.position.addScaledVector(i5,-ez(iq.dolly)+iN.dolly.value);let eU=r5[sM].mesh.position,eD=ez(iq.lean);nr.x+=(eU.x-nr.x)*eD,nr.y+=(eU.y-nr.y)*eD;let eL=t.MathUtils.lerp(t.MathUtils.lerp(lU.fov,lU.heroFov,t.MathUtils.clamp(eP,0,1)),lU.portrait?ty.LINE_UP_CAMERA.fovPortrait:ty.LINE_UP_CAMERA.fov,t.MathUtils.clamp(ek,0,1))+(U?lS.fov-lU.fov:0);r$.fov!==eL&&(r$.fov=eL,r$.updateProjectionMatrix()),ec>0&&(i7.set(0,r9,lU.standAt.z),r$.position.sub(i7).applyAxisAngle(r4,ec).add(i7),nr.sub(i7).applyAxisAngle(r4,ec).add(i7),io.set(en.front)),io.mesh.visible=ec>0&&r$.position.y<r9,Z.uSheet.value.set(en.front,0),ld.setPaper(iz.r,iz.g,iz.b,Math.min(1,es/ty.LEAN.paper));let eO=U?g.orderExit:0;if(eO>0){let e=.3*eO*2*r$.position.distanceTo(nr)*Math.tan(t.MathUtils.degToRad(.5*r$.fov));r$.position.y-=e,nr.y-=e}r$.lookAt(nr);let e_=.012*sm.value+ez(iq.roll)+iN.roll.value;if(0!==e_&&r$.rotateZ(e_),lr=((e,a)=>{if(r$.view?.enabled&&r$.clearViewOffset(),!e)return!1;let o=la();if(!(o<1.5)&&a<=0)return!1;r$.updateMatrixWorld(),le.set(0,r9,(0,ty.sheetOf)(lU).front).project(r$);let r=(1-le.y)/2,i=r-(o+.1),l=.012*t.MathUtils.clamp((1-o)/.06,0,1),s=o<1?Math.max(0,o+l-r):0,n=i>0?i:-s;return!(1e-5>=Math.abs(n))&&(r$.setViewOffset(lU.aspect,1,0,n,lU.aspect,1),!0)})(er,ec),"range"===w&&O>ty.LOCKED-.1&&(r$.updateMatrixWorld(),ty.FRONT_FIRST.forEach((e,a)=>{let o=n.rowMarks[e];if(!o)return;let r=r5[e].mesh,i=({position:e,scale:t},a)=>sB.set(e.x+a*b.CAN.radius*t.x,e.y,e.z).project(r$).x,l=i(r,-1),s=i(r,1);if(a>0){let e=r5[ty.FRONT_FIRST[Math.max(0,a-2)]].mesh;r.position.x<e.position.x?s=Math.min(s,i(e,-1)):l=Math.max(l,i(e,1))}let u=t.MathUtils.clamp((l+s)/4+.5,46/lD,1-46/lD)*lD;sB.copy(r.position),sB.y+=e5*r.scale.y,sB.z+=b.CAN.radius*r.scale.z;let c=(.5-.5*sB.project(r$).y)*lL;o.style.transform=`translate3d(${u.toFixed(1)}px, ${c.toFixed(1)}px, 0)`}),iL.face(r$.position,nr)),iI.roomAway.value<.999){let[e,t,a]=lU.portrait?tB:tV;r$.updateMatrixWorld(),i5.set(e,t,a);let o=-ls.copy(i5).applyMatrix4(r$.matrixWorldInverse).z;iD.follow({camera:r$,depth:o+.5,y:i5.project(r$).y})}let eV=p.motionOff?0:.3*Math.sin(.32*v)*iI.roomLight.value;if(rZ.environmentRotation.set(-(.14*lE.y),.55*lE.x+eV,0),nl+=f,sQ.timing&&(()=>{if(!s0||!(sJ instanceof WebGL2RenderingContext))return;let e=sJ.getParameter(s0.GPU_DISJOINT_EXT);for(;s1.length;){let t=s1[0];if(!sJ.getQueryParameter(t,sJ.QUERY_RESULT_AVAILABLE))break;let a=sJ.getQueryParameter(t,sJ.QUERY_RESULT);e||sQ.samples.push(a/1e6),sJ.deleteQuery(t),s1.shift()}})(),lr&&l_.force(),l_.shouldDraw(f)){let e=sQ.timing?(()=>{if(!s0||!(sJ instanceof WebGL2RenderingContext))return null;let e=sJ.createQuery();return e&&sJ.beginQuery(s0.TIME_ELAPSED_EXT,e),e})():null;rY.info.reset(),(s6||nu)&&lm.reset(),nu=!1;let t=rK.motionBlur&&!p.motionOff&&"order"!==w&&lm.update(s_,r$,nl,lU.bufferW);if(t&&lm.render(rY,r$),ld.setBlur(lm.texture,t),U){let e=lg[D].position;lf?.setSharp(e.x,e.y,e.z,.3)}else lf?.setSharp(0,0,0,0);let a=!!lf&&!!sQ.dof&&lf.update(s_,r$,iI.focus.value,Math.max(sQ.burst?ii.spread(r$,iI.focus.value):0,il.spread(iI.focus.value)),"hero"===w?y:U?D:"zero"===w||er?r.ZERO_INDEX:-1,M,"zero"===w?.26:U?1:.12);lf&&a&&lf.render(rY,r$),ld.setDof(lf?.texture??null,a),ir&&sQ.reflection&&Z.uReflAmt.value>.001&&ir.render(rY,rZ,r$);let o=Z.uZero.value>.001;lh.step(nl,lU.aspect,o),Z.uField.value=lh.texture,ns+=+!!t,nl=0,ld.setFrame(s5),lp.render(f),s3={...ld.stats(),velocity:t?lm.calls():0,dof:a&&lf?lf.calls():0,reflection:ir&&Z.uReflAmt.value>.001?ir.calls():0},s5+=1,e&&s0&&sJ instanceof WebGL2RenderingContext&&(sJ.endQuery(s0.TIME_ELAPSED_EXT),s1.push(e))}},()=>0),nd=window;return nd.__kova={frames:()=>s5,stats:()=>s3,blurFrames:()=>ns,lab:e=>{Object.assign(sQ,e),e.timing&&(sQ.samples=[]),l_.force()},samples:()=>sQ.samples.slice(),ingredients:()=>iu,clearance:()=>{let e=sZ,t=s$;return sZ=1/0,s$=1/0,{now:ii.clearance(sr),worst:e,pieces:t}},programs:()=>rY.info.programs?.length??0,box:()=>{let e=u.useKova.getState(),a=r5["order"===e.section?e.orderFlavour:e.active].mesh;r1.boundingBox||r1.computeBoundingBox();let o=r1.boundingBox,r={l:9,r:-9,b:9,t:-9},i=new t.Vector3;for(let e=0;e<8;e++)i.set(1&e?o.max.x:o.min.x,2&e?o.max.y:o.min.y,4&e?o.max.z:o.min.z).applyMatrix4(a.matrixWorld).project(r$),r.l=Math.min(r.l,i.x),r.r=Math.max(r.r,i.x),r.b=Math.min(r.b,i.y),r.t=Math.max(r.t,i.y);return r}},{canvas:rQ,gl:rY.getContext(),frames:()=>s5,isBroken:()=>rY.getContext().isContextLost(),dispose(){is=!0,nh(),sD(),lB.disconnect(),rQ.removeEventListener("pointerdown",sH),rQ.removeEventListener("pointerup",sX),rQ.removeEventListener("pointermove",sY),rQ.removeEventListener("pointerleave",sj),r5.forEach(e=>{e.mesh.material.dispose(),e.label.dispose(),e.print?.close()}),r1.dispose(),r7.dispose(),iU.dispose(),iD.dispose(),iL.dispose(),iE.map.dispose(),i_.dispose(),r8.dispose(),it.dispose(),ia.dispose(),io.dispose(),ic.dispose(),ih.dispose(),lv.dispose(),id.dispose(),ip.dispose(),lm.dispose(),lf?.dispose(),ir?.dispose(),ii.dispose(),lE.dispose(),iC?.dispose(),lh.dispose(),iA?.close(),iR.dispose(),iP.dispose(),il.dispose(),ld.dispose(),rJ.dispose(),rY.dispose(),rY.forceContextLoss(),rQ.remove(),delete nd.__kova}}};e.s(["createKovaScene",0,t6],48992)}]);