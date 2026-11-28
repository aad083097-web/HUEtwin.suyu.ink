Shader "Hebeu/Campus Lamp Pool"
{
    Properties
    {
        _Color ("Pathed light", Color) = (.59,.44,.26,1)
        _Night ("Night strength", Range(0,1)) = 0
    }
    SubShader
    {
        Tags { "Queue"="Transparent-12" "RenderType"="Transparent" }
        Cull Off ZWrite Off Blend One One
        Pass
        {
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma multi_compile_fog
            #include "UnityCG.cginc"

            float4 _Color;
            float _Night;

            struct Varyings
            {
                float4 clip : SV_POSITION;
                float2 uv : TEXCOORD0;
                UNITY_FOG_COORDS(1)
            };

            Varyings Vert(float4 vertex : POSITION, float2 uv : TEXCOORD0)
            {
                Varyings output;
                output.clip = UnityObjectToClipPos(vertex);
                output.uv = uv * 2.0 - 1.0;
                UNITY_TRANSFER_FOG(output,output.clip);
                return output;
            }

            half4 Frag(Varyings input) : SV_Target
            {
                float distance = length(input.uv);
                float amount = (1.0 - smoothstep(.12,1.0,distance)) * (1.0 - distance * .4);
                half4 light = half4(_Color.rgb * (amount * _Night * .64),0);
                UNITY_APPLY_FOG_COLOR(input.fogCoord,light,half4(0,0,0,0));
                return light;
            }
            ENDHLSL
        }
    }
}
