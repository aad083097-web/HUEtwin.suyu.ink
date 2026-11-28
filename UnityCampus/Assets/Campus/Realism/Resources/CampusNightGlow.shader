Shader "Hebeu/Campus Night Glow"
{
    Properties
    {
        _Color ("Light color", Color) = (1,.63,.28,1)
        _Night ("Night strength", Range(0,1)) = 0
    }
    SubShader
    {
        Tags { "Queue"="Transparent" "RenderType"="Transparent" }
        Cull Off ZWrite Off Blend SrcAlpha OneMinusSrcAlpha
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
                half4 color : COLOR;
            };

            Varyings Vert(float4 vertex : POSITION, float2 uv : TEXCOORD0, half4 color : COLOR)
            {
                Varyings output;
                output.clip = UnityObjectToClipPos(vertex);
                output.uv = uv;
                output.color = color;
                UNITY_TRANSFER_FOG(output,output.clip);
                return output;
            }

            half4 Frag(Varyings input) : SV_Target
            {
                float2 border = min(input.uv,1.0-input.uv);
                float edge = smoothstep(0.0,.062,min(border.x,border.y));
                float falloff = lerp(.686,1.07,input.uv.y);
                half4 result = half4(_Color.rgb * input.color.rgb * falloff, edge * input.color.a * _Night);
                UNITY_APPLY_FOG(input.fogCoord,result);
                return result;
            }
            ENDHLSL
        }
    }
}
