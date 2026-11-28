using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

public static class CampusRealismBuilder
{
    private const string Folder = "Assets/Campus/Realism";
    private const string Scene = "Assets/Scenes/CampusRealism.unity";

    private sealed class Forms
    {
        public Mesh nearTrunk, nearLeaves, farTrunk, farLeaves;
        public Material trunkMaterial, leavesMaterial;
        public float leafWidth;
    }

    [MenuItem("Tools/Hebeu/Create Realistic Campus")]
    public static void Create()
    {
        CampusSceneBuilder.CreateScene(Folder + "/CampusSurfaces.glb", Scene, Decorate);
    }

    private static void Decorate(GameObject campus, Camera camera)
    {
        RenderSettings.sun.intensity = 1.35f;
        RenderSettings.sun.color = new Color(1f, .956f, .89f);
        RenderSettings.sun.transform.rotation = Quaternion.Euler(42f, -35f, 0f);
        RenderSettings.sun.shadowBias = .26f;
        RenderSettings.sun.shadowNormalBias = .27f;
        RenderSettings.ambientSkyColor = new Color(.65f, .75f, .87f);
        RenderSettings.ambientEquatorColor = new Color(.47f, .53f, .49f);
        RenderSettings.ambientGroundColor = new Color(.31f, .35f, .29f);
        RenderSettings.fog = true;
        RenderSettings.fogMode = FogMode.ExponentialSquared;
        RenderSettings.fogColor = new Color(.72f, .78f, .84f);
        RenderSettings.fogDensity = .00105f;

        Material sky = GetMaterial("DaylightSky", "Skybox/Procedural");
        sky.SetFloat("_SunSize", .036f);
        sky.SetFloat("_AtmosphereThickness", 1.04f);
        sky.SetFloat("_Exposure", 1.15f);
        sky.SetColor("_GroundColor", new Color(.47f,.51f,.51f));
        EditorUtility.SetDirty(sky);
        RenderSettings.skybox = sky;
        camera.clearFlags = CameraClearFlags.Skybox;
        camera.allowHDR = true;
        camera.allowMSAA = true;
        camera.GetUniversalAdditionalCameraData().renderPostProcessing = true;
        if (GraphicsSettings.currentRenderPipeline is UniversalRenderPipelineAsset pipeline)
        {
            pipeline.shadowDistance = 155f;
            pipeline.msaaSampleCount = 4;
            EditorUtility.SetDirty(pipeline);
        }

        string profilePath = Folder + "/DaylightProfile.asset";
        VolumeProfile profile = AssetDatabase.LoadAssetAtPath<VolumeProfile>(profilePath);
        if (profile == null)
        {
            profile = ScriptableObject.CreateInstance<VolumeProfile>();
            AssetDatabase.CreateAsset(profile, profilePath);
        }
        if (!profile.TryGet(out Tonemapping tonemapping))
        {
            tonemapping = profile.Add<Tonemapping>();
            AssetDatabase.AddObjectToAsset(tonemapping, profile);
        }
        tonemapping.mode.Override(TonemappingMode.Neutral);
        if (!profile.TryGet(out ColorAdjustments grading))
        {
            grading = profile.Add<ColorAdjustments>();
            AssetDatabase.AddObjectToAsset(grading, profile);
        }
        grading.postExposure.Override(-.10f);
        grading.contrast.Override(5f);
        grading.saturation.Override(-6f);
        EditorUtility.SetDirty(tonemapping);
        EditorUtility.SetDirty(grading);
        EditorUtility.SetDirty(profile);
        Volume volume = new GameObject("Daylight and color").AddComponent<Volume>();
        volume.isGlobal = true;
        volume.sharedProfile = profile;

        GameObject vegetation = new GameObject("Grounded trees, shrubs and grass");
        vegetation.AddComponent<CampusVegetation>().data = BuildPlanting(campus);
    }

    private static CampusVegetationData BuildPlanting(GameObject campus)
    {
        GameObject templates = AssetDatabase.LoadAssetAtPath<GameObject>(Folder + "/CampusTreeForms.glb");
        TextAsset points = AssetDatabase.LoadAssetAtPath<TextAsset>(Folder + "/CampusPlanting.csv");
        if (templates == null || points == null) throw new InvalidOperationException("Missing vegetation assets.");

        var meshes = templates.GetComponentsInChildren<MeshFilter>(true).ToDictionary(filter => filter.name);
        var species = new Dictionary<string, Forms>();
        foreach (KeyValuePair<string, MeshFilter> entry in meshes)
        {
            const string suffix = "_Near_Bark";
            if (!entry.Key.EndsWith(suffix, StringComparison.Ordinal)) continue;
            string kind = entry.Key.Substring(0, entry.Key.Length - suffix.Length);
            MeshFilter bark = entry.Value;
            MeshFilter leaves = meshes[kind + "_Near_Leaves"];
            Forms forms = new Forms {
                nearTrunk = bark.sharedMesh, nearLeaves = leaves.sharedMesh,
                farTrunk = meshes[kind + "_Far_Bark"].sharedMesh,
                farLeaves = meshes[kind + "_Far_Leaves"].sharedMesh,
                trunkMaterial = ConvertMaterial(kind + "_Bark", bark.GetComponent<Renderer>().sharedMaterial, false),
                leavesMaterial = ConvertMaterial(kind + "_Leaves", leaves.GetComponent<Renderer>().sharedMaterial, true),
                leafWidth = Mathf.Max(leaves.sharedMesh.bounds.size.x, leaves.sharedMesh.bounds.size.z)
            };
            if (forms.leavesMaterial.mainTexture == null) throw new InvalidOperationException(kind + " is missing its leaf texture.");
            species.Add(kind, forms);
        }
        if (species.Count != 9) throw new InvalidOperationException($"Expected 9 vegetation species, found {species.Count}.");

        Mesh grass = GetGrassMesh();
        Material grassMaterial = GetMaterial("MeadowBlades", "Universal Render Pipeline/Lit");
        grassMaterial.color = new Color(.29f, .40f, .16f);
        grassMaterial.SetFloat("_Smoothness", .1f);
        grassMaterial.SetFloat("_Cull", 0);
        grassMaterial.enableInstancing = true;
        EditorUtility.SetDirty(grassMaterial);
        species.Add("grass", new Forms { nearLeaves = grass, farLeaves = grass, leavesMaterial = grassMaterial });

        var surfaces = campus.GetComponentsInChildren<MeshCollider>()
            .Where(collider => Soil(collider.name))
            .Select(collider => (collider, bounds: collider.bounds)).ToArray();
        if (surfaces.Length < 10) throw new InvalidOperationException("Campus soil collision surfaces were not found.");

        var random = new System.Random(20261128);
        var bins = new Dictionary<(string kind, int x, int z), List<Matrix4x4>>();
        int trees = 0, tufts = 0, missed = 0;
        foreach (string line in points.text.Split('\n', StringSplitOptions.RemoveEmptyEntries))
        {
            string[] fields = line.Trim().Split(',');
            string kind = fields[0];
            float x = Parse(fields[1]), z = Parse(fields[2]);
            bool isGrass = kind == "grass";
            int count = isGrass ? 3 : 1;
            for (int i = 0; i < count; i++)
            {
                float px = isGrass ? x + Range(random, -2.3f, 2.3f) : x;
                float pz = isGrass ? z + Range(random, -2.3f, 2.3f) : z;
                if (!FindGround(surfaces, px, pz, out float height))
                {
                    missed++;
                    continue;
                }
                float scale = isGrass ? Range(random, .66f, 1.35f) : Parse(fields[3]);
                float width = isGrass ? Range(random, .72f, 1.43f) :
                    Mathf.Clamp(Parse(fields[4]) / Mathf.Max(.5f, species[kind].leafWidth), scale * .68f, scale * 1.13f);
                Vector3 root = new Vector3(px, height - (isGrass ? .018f : .085f), pz);
                Quaternion rotation = Quaternion.Euler(0f, Range(random, 0f, 360f), 0f);
                float tile = isGrass ? 34f : 86f;
                var key = (kind, Mathf.FloorToInt(px / tile), Mathf.FloorToInt(pz / tile));
                if (!bins.TryGetValue(key, out List<Matrix4x4> matrices)) bins.Add(key, matrices = new List<Matrix4x4>());
                matrices.Add(Matrix4x4.TRS(root, rotation, new Vector3(width, scale, width)));
                if (isGrass) tufts++; else trees++;
            }
        }

        var batches = new List<CampusVegetationData.Batch>();
        foreach (var pair in bins)
        {
            Forms forms = species[pair.Key.kind];
            for (int offset = 0; offset < pair.Value.Count; offset += 240)
            {
                Matrix4x4[] matrices = pair.Value.GetRange(offset, Mathf.Min(240, pair.Value.Count - offset)).ToArray();
                Bounds bounds = new Bounds(matrices[0].GetPosition(), Vector3.zero);
                foreach (Matrix4x4 matrix in matrices) bounds.Encapsulate(matrix.GetPosition());
                bounds.Expand(22f);
                batches.Add(new CampusVegetationData.Batch {
                    kind = pair.Key.kind, grass = pair.Key.kind == "grass", bounds = bounds, matrices = matrices,
                    nearTrunk = forms.nearTrunk, nearLeaves = forms.nearLeaves,
                    farTrunk = forms.farTrunk, farLeaves = forms.farLeaves,
                    trunkMaterial = forms.trunkMaterial, leavesMaterial = forms.leavesMaterial
                });
            }
        }

        string path = Folder + "/GroundedVegetation.asset";
        CampusVegetationData data = AssetDatabase.LoadAssetAtPath<CampusVegetationData>(path);
        if (data == null)
        {
            data = ScriptableObject.CreateInstance<CampusVegetationData>();
            AssetDatabase.CreateAsset(data, path);
        }
        data.batches = batches.ToArray();
        data.treeCount = trees;
        data.grassCount = tufts;
        data.rootsWithoutSurface = missed;
        EditorUtility.SetDirty(data);
        Debug.Log($"Campus planting: {trees} trees and shrubs, {tufts} grass tufts, {batches.Count} render batches; {missed} positions without ground.");
        return data;
    }

    private static bool Soil(string name) =>
        name.Contains("草地") || name.Contains("草坪") || name.Contains("树池") ||
        name.Contains("花坛泥土");

    private static bool FindGround((MeshCollider collider, Bounds bounds)[] surfaces, float x, float z, out float height)
    {
        height = float.NegativeInfinity;
        Ray down = new Ray(new Vector3(x, 90f, z), Vector3.down);
        foreach (var surface in surfaces)
        {
            Bounds b = surface.bounds;
            if (x < b.min.x || x > b.max.x || z < b.min.z || z > b.max.z || b.max.y < height)
                continue;
            if (surface.collider.Raycast(down, out RaycastHit hit, 130f))
                height = Mathf.Max(height, hit.point.y);
        }
        return float.IsFinite(height);
    }

    private static Material ConvertMaterial(string name, Material original, bool leaf)
    {
        Material material = GetMaterial(name, "Universal Render Pipeline/Lit");
        material.color = original.color;
        material.mainTexture = original.HasProperty("baseColorTexture")
            ? original.GetTexture("baseColorTexture") : original.mainTexture;
        material.SetFloat("_Smoothness", leaf ? .14f : .07f);
        material.enableInstancing = true;
        if (leaf)
        {
            material.color = Color.Lerp(material.color, new Color(.72f, .79f, .50f), .37f);
            material.SetTexture("_EmissionMap", material.mainTexture);
            material.SetColor("_EmissionColor", material.color * .30f);
            material.EnableKeyword("_EMISSION");
            material.SetFloat("_AlphaClip", 1f);
            material.SetFloat("_Cull", 0);
            material.SetFloat("_Cutoff", .43f);
            material.EnableKeyword("_ALPHATEST_ON");
            material.SetOverrideTag("RenderType", "TransparentCutout");
            material.renderQueue = (int)RenderQueue.AlphaTest;
        }
        EditorUtility.SetDirty(material);
        return material;
    }

    private static Material GetMaterial(string name, string shader)
    {
        string path = Folder + "/" + name + ".mat";
        Material material = AssetDatabase.LoadAssetAtPath<Material>(path);
        if (material != null) return material;
        Shader source = Shader.Find(shader);
        if (source == null) throw new InvalidOperationException("Shader not found: " + shader);
        material = new Material(source) { name = name };
        AssetDatabase.CreateAsset(material, path);
        return material;
    }

    private static Mesh GetGrassMesh()
    {
        string path = Folder + "/MeadowBlades.asset";
        Mesh existing = AssetDatabase.LoadAssetAtPath<Mesh>(path);
        if (existing) return existing;
        var vertices = new List<Vector3>();
        var indices = new List<int>();
        var random = new System.Random(71);
        for (int i = 0; i < 7; i++)
        {
            float angle = i * 2.39996f;
            Vector3 outwards = new Vector3(Mathf.Cos(angle), 0, Mathf.Sin(angle));
            Vector3 side = Vector3.Cross(Vector3.up, outwards) * Range(random, .007f, .018f);
            float height = Range(random, .14f, .34f);
            Vector3 root = outwards * Range(random, .01f, .075f);
            Vector3 mid = root + outwards * height * .12f + Vector3.up * height * .53f;
            Vector3 tip = root + outwards * height * .40f + Vector3.up * height;
            int v = vertices.Count;
            vertices.AddRange(new[] { root - side, root + side, mid - side * .58f, mid + side * .58f, tip });
            indices.AddRange(new[] { v, v + 1, v + 2, v + 2, v + 1, v + 3, v + 2, v + 3, v + 4 });
        }
        Mesh mesh = new Mesh { name = "Short meadow blades" };
        mesh.SetVertices(vertices);
        mesh.SetTriangles(indices, 0);
        mesh.RecalculateNormals();
        mesh.RecalculateBounds();
        AssetDatabase.CreateAsset(mesh, path);
        return mesh;
    }

    private static float Parse(string value) => float.Parse(value, CultureInfo.InvariantCulture);
    private static float Range(System.Random random, float min, float max) => min + (max - min) * (float)random.NextDouble();
}
