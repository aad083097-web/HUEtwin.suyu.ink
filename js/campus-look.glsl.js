// Linear-light surface response, evaluated after windows and façade lighting.
export const surfaceLook = /* glsl */ `
if (uCampusArt > .5) {
  vec3 artN = inverseTransformDirection(normal, viewMatrix);
  vec3 artView = normalize(cameraPosition-vWorldPosFx);
  float artSun = dot(artN,uBuildingSunDir);
  float dayWeight = uDay * (1.0 - .85 * uWinterCover) * (1.0 - .75 * uSnow);
  float artLight = dot(outgoingLight, vec3(.22,.68,.10));
  float artGreen = smoothstep(.0,.055,outgoingLight.g - max(outgoingLight.b,outgoingLight.r)*.9);
  #if defined(IS_VEG) || defined(PN_GROUND)
    float areaTone = fxNoise(vWorldPosFx.xz*.14 + vWorldPosFx.y*.28);
  #endif
  if (uCampusArt < 1.5 || uCampusArt > 2.5) {
    #if defined(IS_FOLIAGE)
      // Light transmitted through a backlit canopy, plus cooler shaded leaves.
      float through = pow(max(dot(-artView,uBuildingSunDir),0.),3.);
      float canopy = smoothstep(.15, .85, areaTone*.63 + .37*fxNoise(vWorldPosFx.xz*.75+vWorldPosFx.y*.56));
      vec3 leaf = outgoingLight*mix(vec3(.48,.62,.87),vec3(1.28,1.23,.84),canopy);
      leaf += diffuseColor.rgb*vec3(.25,.20,.025)*max(artSun,0.)*canopy;
      leaf += vec3(.93,1.,.42)*diffuseColor.rgb*(through*.95+.07)*(1.-abs(artSun));
      outgoingLight = mix(outgoingLight,leaf,dayWeight);
    #elif defined(IS_GRASS) || defined(PN_GROUND)
      vec3 turf = outgoingLight*mix(vec3(.71,.85,.88),vec3(1.07,1.12,.92),areaTone);
      turf += vec3(.009,.018,.004)*artGreen*(1.-smoothstep(.02,.12,artLight));
      turf += diffuseColor.rgb*vec3(.18,.20,.06)*pow(max(dot(-artView,uBuildingSunDir),0.),4.);
      outgoingLight = mix(outgoingLight,turf,dayWeight*artGreen);
    #elif defined(IS_WINDOW_GLASS)
      float fresnel = pow(1.-clamp(abs(dot(artN,artView)),0.,1.),3.);
      outgoingLight += vec3(.11,.18,.23)*fresnel*uDay;
    #elif defined(IS_WATER)
      outgoingLight *= mix(vec3(1.), vec3(.81,1.02,1.09),dayWeight*(1.-uIce));
    #else
      float wall = 1. - smoothstep(.22,.65,abs(artN.y));
      float baseShade = 1.-smoothstep(.05,1.9,vWorldPosFx.y-uGround);
      outgoingLight *= 1.-wall*baseShade*.19*dayWeight;
      outgoingLight += vec3(.004,.006,.010)*wall*dayWeight*(1.-smoothstep(.0,.6,artSun));
    #endif
  } else {
    float skyKey = smoothstep(-.06,.085,artSun);
    float bands = .25*smoothstep(.035,.065,artLight)+.38*smoothstep(.12,.16,artLight)
                +.24*smoothstep(.26,.32,artLight)+.13*smoothstep(.46,.56,artLight);
    #if defined(IS_VEG) || defined(PN_GROUND)
      float block = smoothstep(.43,.56,areaTone);
      #ifdef IS_FOLIAGE
        vec3 shade = mix(vec3(.017,.107,.116),vec3(.047,.25,.176),block);
        vec3 light = mix(vec3(.21,.51,.13),vec3(.53,.76,.18),block);
        float paint = smoothstep(.115,.166,artLight + .043*artSun);
      #else
        vec3 shade = mix(vec3(.06,.19,.13),vec3(.13,.32,.124),block);
        vec3 light = mix(vec3(.30,.58,.115),vec3(.54,.76,.205),block);
        float paint = smoothstep(.135,.235,artLight + .023*artSun);
      #endif
      vec3 gouache = mix(shade,light,paint);
      outgoingLight = mix(outgoingLight,gouache,dayWeight*artGreen*.70*smoothstep(.012,.11,artLight)*(1.-uGrassCure)*(1.-fxSnowMask));
    #elif defined(IS_WINDOW_GLASS)
      vec3 glass = mix(vec3(.065,.178,.26),vec3(.51,.83,1.),bands);
      outgoingLight = mix(outgoingLight,glass,.28*uDay);
    #elif defined(IS_WATER)
      vec3 lagoon = mix(vec3(.025,.295,.40),vec3(.37,.84,.89),bands);
      float sparkle = smoothstep(.82,.90,fxNoise(vWorldPosFx.xz*vec2(.8,5.)+uWaterSeconds*.35));
      outgoingLight = mix(outgoingLight,lagoon+sparkle*.43,dayWeight*(1.-uIce)*.54);
    #else
      vec3 paintColor = outgoingLight * ((.023 + .49*bands)/max(.05,artLight));
      paintColor = mix(paintColor,paintColor*vec3(1.05,.98,.92),skyKey);
      paintColor += mix(vec3(.009,.015,.029),vec3(.04,.032,.016),skyKey)*smoothstep(.009,.06,artLight);
      float wall = 1. - smoothstep(.15,.6,abs(artN.y));
      outgoingLight = mix(outgoingLight,paintColor,.46*dayWeight*(1.-wall));
      outgoingLight *= mix(1.,mix(.66,.97,smoothstep(.02,.52,artSun)),wall*uDay*(1.-fxSnowMask));
    #endif
    // 雪面沿用实际受光差异，保留阴影里的冷色，避免被草色和色阶覆盖。
    if (fxSnowMask > .001) {
      float sunlit = smoothstep(.09,.55,artLight);
      vec3 white = mix(vec3(.66,.745,.86),vec3(.87,.92,.99),sunlit);
      outgoingLight = mix(outgoingLight,white,smoothstep(.12,.86,fxSnowMask)*uDay);
    }
  }
}
`;

// Painted cumulus on the sky dome. The same direction field is visible in the
// lake. Use a smooth envelope at sunrise, in fog and during storms.
export const skyLook = /* glsl */ `
if (uCampusArt > .5) {
  float clearDay = smoothstep(.025,.36,uSunDir.y)*(1.-uNight)*(1.-uOvercast)*(1.-uDenseFog);
  if (y > .0 && clearDay > .0) {
    bool paint = (uCampusArt>1.5 && uCampusArt<2.5);
    vec3 brightSky = mix(vec3(.76,.92,1.02),paint ? vec3(.051,.457,.98) : vec3(.127,.357,.64),smoothstep(.00,.32,y));
    brightSky = mix(brightSky,paint ? vec3(.014,.15,.64) : vec3(.03,.115,.32),smoothstep(.18,.83,y));
    // Project into a ring around the horizon, so the tops of the billows
    // stay upright. Using xz as the noise coordinate keeps the seam continuous.
    vec2 ring = normalize(dir.xz+1.e-6)*3.3 + vec2(time*.0017,0.);
    vec2 uv = ring + vec2(.33,1.)*y*3.8;
    float rise = vnoise(ring*1.09+1.8);
    float a = vnoise(uv*3.2+5.3);
    float b = vnoise(uv*8.9+1.1);
    float fine = vnoise(uv*24.0);
    float bank = .016+.33*rise*rise+.075*uCover + .083*(a-.5)+.041*(b-.5)+.016*(fine-.5);
    // A second deck breaks up long slopes. Its bright tops appear through
    // the nearer cloud shadow without a raymarch or a second sky target.
    float cap = vnoise(ring*2.35+vec2(3.2,6.7));
    float deck = .08 + .16*cap + .068*(b-.5) + .026*(fine-.5) - .11*rise;
    bank = max(bank,deck);
    float base = .046+.03*vnoise(ring*3.5)+.012*b;
    float shape = min(bank-y,y-base);
    float rim = bank-y;
    float billow = (rise-.55)*.24+(a-.5)*.14+(b-.5)*.061+.026*(fine-.5);
    float key = y+.56*billow+.044*cs - .105*rise + .082*(cap-.5);
    vec3 cloud;
    float mask;
    if (paint) {
      mask = smoothstep(-.003,.003,shape);
      cloud = mix(vec3(.38,.62,.93),vec3(.72,.86,1.),smoothstep(.11,.12,key));
      cloud = mix(cloud,vec3(1.07,1.08,1.08),smoothstep(.145,.154,key));
      cloud = mix(vec3(1.12,1.1,1.06),cloud,smoothstep(.009,.018,rim));
    } else {
      mask = smoothstep(-.014,.035,shape)*.90;
      cloud = mix(vec3(.34,.44,.56),vec3(1.15,1.14,1.09),smoothstep(-.06,.255,key));
      cloud += vec3(.35,.34,.31)*(1.-smoothstep(.0,.044,rim));
    }
    brightSky = mix(brightSky,cloud,mask);
    brightSky += vec3(1.,.9,.65)*pow(max(cs,0.),14.)*.43;
    float sunMask = 1.-smoothstep(.986,.9999,cs);
    float weight = (paint ? 1. : .77)*clearDay*sunMask*smoothstep(.01,.095,y);
    if (paint) {
      // 晴冬保留淡蓝天空；下雪时由真实天气云层接管，不叠盛夏白云。
      weight *= (1.-smoothstep(.0,.58,uSnowfall))*(1.-smoothstep(.0,.70,uWinterSky));
    }
    col = mix(col,brightSky,weight);
  }
}
`;
