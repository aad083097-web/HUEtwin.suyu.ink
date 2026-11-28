Shader "Hebeu/Campus Sky"
{
    Properties
    {
        _Horizon ("Horizon", Color) = (.73,.8,.88,1)
        _Zenith ("Zenith", Color) = (.26,.53,.83,1)
        _Solar ("Sun direction", Vector) = (0,1,0,0)
        _Climate ("Day, cloud, twilight, haze", Vector) = (1,.19,0,.08)
    }
    SubShader
    {
        Tags { "Queue"="Background" "RenderType"="Background" "PreviewType"="Skybox" }
        Cull Off ZWrite Off
        Pass
        {
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #include "UnityCG.cginc"

            float4 _Horizon, _Zenith, _Solar, _Climate;
            struct Varyings { float4 clip : SV_POSITION; float3 direction : TEXCOORD0; };

            Varyings Vert(float4 vertex : POSITION)
            {
                Varyings output;
                output.clip = UnityObjectToClipPos(vertex);
                output.direction = vertex.xyz;
                return output;
            }

            float Hash(float2 cell)
            {
                cell = frac(cell * float2(.3183099, .3678794));
                cell += dot(cell, cell.yx + 19.19);
                return frac(cell.x * cell.y * 57.13);
            }

            float Noise(float2 p)
            {
                float2 cell = floor(p);
                float2 f = frac(p);
                f = f * f * (3.0 - 2.0 * f);
                return lerp(lerp(Hash(cell), Hash(cell + float2(1,0)), f.x),
                            lerp(Hash(cell + float2(0,1)), Hash(cell + 1.0), f.x), f.y);
            }

            half4 Frag(Varyings input) : SV_Target
            {
                float3 ray = normalize(input.direction);
                float elevation = saturate(ray.y);
                float sun = saturate(dot(ray, normalize(_Solar.xyz)));
                float moon = saturate(dot(ray, -normalize(_Solar.xyz)));
                float day = _Climate.x;
                float cloudCover = _Climate.y;

                float3 color = lerp(_Horizon.rgb, _Zenith.rgb, sqrt(elevation));
                color += float3(.65,.26,.075) * (_Climate.z * pow(sun, 5.0) * (1.0 - elevation));
                color += float3(1.0,.93,.76) * (smoothstep(.99947,.99970,sun) + .12 * pow(sun,32.0))
                    * smoothstep(-.025,.06,_Solar.y) * (1.0 - cloudCover * .82);
                color += float3(.49,.64,.86) * smoothstep(.99938,.99968,moon) * (1.0 - day);

                float2 grid = ray.xz / max(ray.y + .55,.37) * 490.0;
                float star = step(.991,Hash(floor(grid))) * (1.0 - smoothstep(.066,.25,length(frac(grid) - .5)));
                color += star * (1.0 - day) * (1.0 - cloudCover) * smoothstep(.07,.35,elevation) * .38;

                float2 drift = ray.xz / max(.10,ray.y + .16) * 2.75 + _Time.y * float2(.022,.013);
                float shape = Noise(drift) * .57 + Noise(drift * 2.05 + 13.1) * .30 + Noise(drift * 4.3) * .13;
                float cloud = smoothstep(.83 - cloudCover * .56,.98 - cloudCover * .56,shape);
                cloud *= smoothstep(.01,.26,elevation);
                float3 tone = lerp(float3(.034,.052,.086),
                    lerp(float3(.83,.87,.91),float3(.47,.52,.57),cloudCover * cloudCover),day);
                color = lerp(color,tone,cloud * (.52 + cloudCover * .37));
                color = lerp(color,_Horizon.rgb,saturate(_Climate.w) * (1.0 - smoothstep(0,.4,elevation)));
                return half4(color,1);
            }
            ENDHLSL
        }
    }
}
