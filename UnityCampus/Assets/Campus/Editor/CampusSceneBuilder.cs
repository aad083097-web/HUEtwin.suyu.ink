using System;
using System.Linq;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.SceneManagement;

public static class CampusSceneBuilder
{
    private const string ModelPath = "Assets/Campus/HebeuCampus.glb";
    public const string ScenePath = "Assets/Scenes/Campus.unity";
    // glTFast mirrors X for Unity. Turn the resulting south-facing axes into east +X and north +Z.
    private static readonly Quaternion NorthUp = new Quaternion(0f, 1f, 0f, 0f);

    [MenuItem("Tools/Hebeu/Create Campus Scene")]
    public static void Create() => CreateScene(ModelPath, ScenePath);

    internal static void CreateScene(string sourcePath, string scenePath, Action<GameObject, Camera> decorate = null)
    {
        GameObject source = AssetDatabase.LoadAssetAtPath<GameObject>(sourcePath);
        if (source == null)
            throw new InvalidOperationException("Campus GLB has not imported as a prefab.");

        Scene scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
        GameObject campus = (GameObject)PrefabUtility.InstantiatePrefab(source, scene);
        campus.name = "Hebei University of Engineering";
        campus.transform.rotation = NorthUp;

        MeshFilter[] meshes = campus.GetComponentsInChildren<MeshFilter>(true);
        int colliders = 0;
        foreach (MeshFilter filter in meshes)
        {
            if (filter.sharedMesh == null || !IsSolid(filter.transform, campus.transform) ||
                !HasCollisionFace(filter.sharedMesh))
                continue;
            MeshCollider collider = filter.gameObject.AddComponent<MeshCollider>();
            collider.sharedMesh = filter.sharedMesh;
            colliders++;
        }
        if (meshes.Length < 600 || colliders < 30)
            throw new InvalidOperationException($"Unexpected campus import: {meshes.Length} meshes, {colliders} solid surfaces.");

        RenderSettings.ambientMode = AmbientMode.Trilight;
        RenderSettings.ambientSkyColor = new Color(.68f, .77f, .90f);
        RenderSettings.ambientEquatorColor = new Color(.48f, .52f, .49f);
        RenderSettings.ambientGroundColor = new Color(.35f, .37f, .31f);
        GameObject sunObject = new GameObject("Sun");
        Light sun = sunObject.AddComponent<Light>();
        sun.type = LightType.Directional;
        sun.color = new Color(1f, .93f, .83f);
        sun.intensity = 1.6f;
        sun.shadows = LightShadows.Soft;
        sunObject.transform.rotation = NorthUp * Quaternion.Euler(49f, -34f, 0f);
        RenderSettings.sun = sun;

        Physics.SyncTransforms();
        var gate = campus.transform.TransformPoint(new Vector3(0f, 15f, 576f));
        if (!Physics.Raycast(gate, Vector3.down, out RaycastHit floor, 20f))
            throw new InvalidOperationException("No walkable ground found inside the south gate.");
        Transform library = campus.GetComponentsInChildren<Transform>()
            .FirstOrDefault(node => node.name.StartsWith("01_library |", StringComparison.Ordinal));
        Vector3 heading = library ? library.position - floor.point : Vector3.forward;
        heading.y = 0f;
        if (heading.sqrMagnitude < 1f)
            heading = Vector3.forward;

        GameObject player = new GameObject("Campus Explorer");
        player.transform.SetPositionAndRotation(floor.point + Vector3.up * .06f, Quaternion.LookRotation(heading));
        CharacterController controller = player.AddComponent<CharacterController>();
        controller.height = 1.76f;
        controller.center = Vector3.up * .88f;
        controller.radius = .32f;
        controller.stepOffset = .34f;
        controller.slopeLimit = 48f;
        controller.skinWidth = .045f;
        controller.minMoveDistance = 0f;

        GameObject cameraObject = new GameObject("First Person Camera");
        cameraObject.tag = "MainCamera";
        cameraObject.transform.SetParent(player.transform, false);
        cameraObject.transform.localPosition = Vector3.up * 1.66f;
        Camera camera = cameraObject.AddComponent<Camera>();
        camera.nearClipPlane = .08f;
        camera.farClipPlane = 4200f;
        camera.fieldOfView = 66f;
        camera.backgroundColor = new Color(.60f, .80f, .96f);
        camera.clearFlags = CameraClearFlags.SolidColor;
        cameraObject.AddComponent<AudioListener>();
        player.AddComponent<CampusWalker>().SetView(cameraObject.transform);

        decorate?.Invoke(campus, camera);
        if (!EditorSceneManager.SaveScene(scene, scenePath))
            throw new InvalidOperationException("Unity did not save the campus scene.");
        EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene(scenePath, true) };
        AssetDatabase.SaveAssets();
        Selection.activeGameObject = player;
        if (SceneView.lastActiveSceneView != null)
            SceneView.lastActiveSceneView.LookAt(new Vector3(0f, 0f, 0f), Quaternion.Euler(50f, 0f, 0f), 990f);
        Debug.Log($"Campus imported: {meshes.Length} mesh objects, {colliders} collision surfaces. Spawn: {floor.point} on {floor.collider.name}");
    }

    private static bool HasCollisionFace(Mesh mesh)
    {
        Vector3[] vertices = mesh.vertices;
        for (int submesh = 0; submesh < mesh.subMeshCount; submesh++)
        {
            if (mesh.GetTopology(submesh) != MeshTopology.Triangles)
                continue;
            int[] indices = mesh.GetTriangles(submesh);
            for (int i = 0; i + 2 < indices.Length; i += 3)
            {
                Vector3 a = vertices[indices[i]];
                Vector3 b = vertices[indices[i + 1]];
                Vector3 c = vertices[indices[i + 2]];
                if (Vector3.Cross(b - a, c - a).sqrMagnitude > 1e-12f)
                    return true;
            }
        }
        return false;
    }

    private static bool IsSolid(Transform node, Transform root)
    {
        for (Transform part = node; part != null && part != root; part = part.parent)
        {
            string name = part.name;
            if (name.Contains("湖水") || name.Contains("湿地水") || name.Contains("仅渲染用地面"))
                return false;
            if (name.Contains("草地") || name.Contains("草坪") || name.Contains("树池") || name.Contains("路面") ||
                name.Contains("车行道") || name.Contains("车行路") || name.Contains("人行道") ||
                name.Contains("铺装") || name.Contains("硬化地面") || name.Contains("模型底座") ||
                name.Contains("路缘") || name.Contains("道路") || name.Contains("砖墙") ||
                name.Contains("砖立面") || name.Contains("橙砖") || name.Contains("石材") ||
                name.Contains("混凝土") || name.Contains("屋面") || name.Contains("玻璃幕墙") ||
                name.Contains("外墙") || name.Contains("围墙"))
                return true;
        }
        return false;
    }
}
