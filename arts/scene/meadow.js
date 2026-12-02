import * as T from "./engine.js";
import { bankDistance, groundHeight, millPath } from "./landscape.js";

// Opaque patches of bent grass blades, fern fronds and willow scrub.
// Clustering around parent plants leaves irregular clearings between stands.
export function makeMeadow(compact) {
  let seed = 27937;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const tau = 2 * Math.PI;
  const patches = new Map();
  let positions, colors, indices;
  function selectPatch(x,z) {
    const key = Math.floor(x/14) + "," + Math.floor(z/14);
    if (!patches.has(key)) patches.set(key, {positions:[], colors:[], indices:[]});
    ({positions,colors,indices} = patches.get(key));
  }
  const greens = [0x727246,0x7a804d,0x656f40,0x87804f,0x687448].map(hex => new T.Color(hex));
  const foliage = [0x596a3e,0x78824a,0x637849,0x84905a].map(hex => new T.Color(hex));
  const bark = new T.Color(0x615846);
  const pick = palette => palette[Math.floor(random() * palette.length)];
  function point(x,y,z,color,light) {
    colors.push(color.r*light,color.g*light,color.b*light);
    positions.push(x,y,z);
    return positions.length/3-1;
  }
  function openGround(x,z) {
    return bankDistance(x,z)>5.8 && millPath(x,z)<.06 &&
      !(x>2.45 && x<13.55 && z>-16.3 && z<-5.0) &&
      !(x>-11 && x<-4 && z>-.5 && z<5.2);
  }
  function tuft(x,y,z,scale) {
    const tone = pick(greens);
    const blades = 6 + Math.floor(random()*5);
    for (let i=0;i<blades;i++) {
      const angle = random()*tau, dx=Math.cos(angle), dz=Math.sin(angle);
      const spread = random()*.19*scale;
      const bx=x+dx*spread, bz=z+dz*spread;
      const h=scale*(.21+random()*.42), w=scale*(.015+random()*.019);
      const bend=h*(.42+random()*.58);
      const a=point(bx+dz*w,y,bz-dx*w,tone,.48);
      const b=point(bx-dz*w,y,bz+dx*w,tone,.52);
      const mx=bx+dx*bend*.34, mz=bz+dz*bend*.34;
      const c=point(mx+dz*w*.57,y+h*.71,mz-dx*w*.57,tone,.88);
      const d=point(mx-dz*w*.57,y+h*.71,mz+dx*w*.57,tone,1);
      const tip=point(bx+dx*bend,y+h,bz+dz*bend,tone,1.13);
      indices.push(a,b,c,b,d,c,c,d,tip);
    }
  }
  // A folded leaf catches light along its central rib, with tapered ends.
  function leaf(x,y,z,angle,length,width,lift,tone,light,fold=true) {
    const dx=Math.cos(angle), dz=Math.sin(angle);
    const mx=x+dx*length*.46, mz=z+dz*length*.46, my=y+lift*.6+width*.27;
    const a=point(x,y,z,tone,light*.78);
    const b=point(mx+dz*width,my,mz-dx*width,tone,light*.88);
    const d=point(mx-dz*width,my-width*.16,mz+dx*width,tone,light*.95);
    const e=point(x+dx*length,y+lift,z+dz*length,tone,light*1.07);
    if (fold) {
      const c=point(mx,my+width*.48,mz,tone,light);
      indices.push(a,b,c,a,c,d,b,e,c,c,e,d);
    } else {
      indices.push(a,b,d,b,e,d);
    }
  }
  // Narrow, tapered wood joins the leaves into recognisable arching stems.
  function stem(x,y,z,ex,ey,ez,width,tone) {
    const root=positions.length/3;
    for (let i=0;i<3;i++) {
      const a=i*tau/3, dx=Math.cos(a)*width, dz=Math.sin(a)*width;
      point(x+dx,y,z+dz,tone,.73);
      point(ex+dx*.5,ey,ez+dz*.5,tone,.90);
    }
    for (let i=0;i<3;i++) {
      const a=root+2*i,b=root+2*((i+1)%3);
      indices.push(a,a+1,b,b,a+1,b+1);
    }
  }
  function fern(x,y,z,scale) {
    const tone=pick(foliage), start=random()*tau;
    for(let i=0;i<6;i++){
      const a=start+i*tau/6+random()*.36, dx=Math.cos(a), dz=Math.sin(a);
      const length=scale*(.46+random()*.54), arch=scale*(.40+random()*.23);
      let px=x, py=y, pz=z;
      for(let k=1;k<=6;k++){
        const t=k/6, bx=x+dx*t*length, bz=z+dz*t*length;
        const by=y+arch*(1.8*t-1.22*t*t);
        // A narrow ribbon is sufficient for the spine of each frond.
        const w=.013*scale*(1-t*.7);
        const left=point(px+dz*w,py,pz-dx*w,tone,.67);
        point(px-dz*w,py,pz+dx*w,tone,.67);
        point(bx+dz*w,by,bz-dx*w,tone,.90);
        point(bx-dz*w,by,bz+dx*w,tone,.90);
        indices.push(left,left+1,left+2,left+1,left+3,left+2);
        const size=length*(.055+.22*Math.sin(Math.PI*t*.97));
        for(const side of [-1,1]) leaf(bx,by,bz,a+side*(.74+.42*t),size,size*.14,size*.03,tone,.85+t*.22);
        px=bx;py=by;pz=bz;
      }
    }
  }
  function scrub(x,y,z,size) {
    const tone=pick(foliage), start=random()*tau;
    const stems=compact?4:5;
    for (let i=0;i<stems;i++) {
      const a=start+i*tau/stems+.55*random(), dx=Math.cos(a), dz=Math.sin(a);
      const h=size*(.57+.59*random()), reach=size*(.23+.46*random());
      const mx=x+dx*reach*.33, mz=z+dz*reach*.33;
      const ex=x+dx*reach, ez=z+dz*reach;
      stem(x,y,z,mx,y+h*.56,mz,size*.019,bark);
      stem(mx,y+h*.56,mz,ex,y+h,ez,size*.011,bark);
      for(let j=0;j<4;j++){
        const t=.36+j*.18, side=j%2 ? -1:1;
        const b=a+side*(.72+random()*.55), bx=x+dx*reach*t*t, bz=z+dz*reach*t*t;
        const by=y+h*t, branch=size*(.22+random()*.25);
        stem(bx,by,bz,bx+Math.cos(b)*branch,by+branch*.48,bz+Math.sin(b)*branch,size*.009,bark);
        for(let k=0;k<5;k++){
          const u=.16+.19*k, len=size*(.14+.09*random());
          leaf(bx+Math.cos(b)*branch*u,by+branch*.48*u,bz+Math.sin(b)*branch*u,
            b+(k%2?1:-1)*.88,len,len*.25,len*(.03+.32*random()),tone,.72+.38*t,false);
        }
      }
    }
  }
  // Keep the same plant locations on every device. Reduce only the number
  // of small tufts and ferns on a narrow screen.
  for(let i=0;i<420;i++){
    const cx=random()*69-26, cz=random()*70-35;
    const radius=1.05+random()*3.0, vigor=.66+random()*.86;
    const wooded=T.MathUtils.smoothstep(Math.max(Math.abs(cx),Math.abs(cz)),15,27);
    for(let j=0;j<9;j++){
      const a=random()*tau, r=Math.sqrt(random())*radius;
      const x=cx+r*Math.cos(a), z=cz+r*Math.sin(a);
      if(!openGround(x,z)) continue;
      selectPatch(x,z);
      const y=groundHeight(x,z)-.045;
      const plantSeed=seed;
      if(j===0 && random()<.10+.75*wooded) {
        scrub(x,y,z,(.85+2.9*wooded)*(.68+random()*.78));
      } else if(j===1 && random()<.54 && (!compact || i%2===0)){
        fern(x,y,z,vigor*(.85+.45*wooded));
      } else if(!compact || j%2===0) {
        tuft(x,y,z,vigor*(.80+.27*wooded));
      }
      seed=plantSeed;
    }
  }
  const material=new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:.96});
  const meadow=new T.Group();
  meadow.name="Meadow and woodland understory";
  for (const patch of patches.values()) {
    if (!patch.indices.length) continue;
    const geometry=new T.BufferGeometry();
    geometry.setAttribute("position",new T.Float32BufferAttribute(patch.positions,3));
    geometry.setAttribute("color",new T.Float32BufferAttribute(patch.colors,3));
    geometry.setIndex(patch.indices);
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    meadow.add(new T.Mesh(geometry,material));
  }
  return meadow;
}
