using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

[ExecuteAlways]
public sealed class CampusVegetation : MonoBehaviour
{
    public CampusVegetationData data;
    internal readonly Dictionary<Material, Material> climateMaterials = new();
    private readonly Plane[] planes = new Plane[6];

    private void OnEnable() => RenderPipelineManager.beginCameraRendering += Render;
    private void OnDisable() => RenderPipelineManager.beginCameraRendering -= Render;

    private void Render(ScriptableRenderContext context, Camera camera)
    {
        if (data == null || data.batches == null ||
            (camera.cameraType != CameraType.Game && camera.cameraType != CameraType.SceneView))
            return;

        Vector3 eye = camera.transform.position;
        GeometryUtility.CalculateFrustumPlanes(camera, planes);
        foreach (CampusVegetationData.Batch batch in data.batches)
        {
            float distance = batch.bounds.SqrDistance(eye);
            float limit = batch.grass ? 115f : 1700f;
            if (distance > limit * limit || !GeometryUtility.TestPlanesAABB(planes, batch.bounds))
                continue;

            bool near = distance < 75f * 75f;
            if (!batch.grass)
                Draw(camera, batch, near ? batch.nearTrunk : batch.farTrunk, batch.trunkMaterial, near);
            Material foliage = batch.leavesMaterial;
            if (foliage != null && climateMaterials.TryGetValue(foliage, out Material seasonal))
                foliage = seasonal;
            Draw(camera, batch, near ? batch.nearLeaves : batch.farLeaves, foliage, near && !batch.grass);
        }
    }

    private static void Draw(Camera camera, CampusVegetationData.Batch batch, Mesh mesh, Material material, bool castShadows)
    {
        if (mesh == null || material == null || batch.matrices.Length == 0)
            return;
        RenderParams parameters = new RenderParams(material)
        {
            camera = camera,
            worldBounds = batch.bounds,
            shadowCastingMode = castShadows ? ShadowCastingMode.On : ShadowCastingMode.Off,
            receiveShadows = true,
            lightProbeUsage = LightProbeUsage.Off
        };
        Graphics.RenderMeshInstanced(parameters, mesh, 0, batch.matrices);
    }
}
