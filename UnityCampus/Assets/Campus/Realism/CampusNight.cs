using System.Collections.Generic;
using System.Globalization;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

public sealed class CampusNight : MonoBehaviour
{
    private readonly List<Lamp> lamps = new();
    private readonly List<Light> spots = new();
    private readonly RaycastHit[] groundHits = new RaycastHit[12];
    private readonly List<Material> materials = new();
    private readonly List<Mesh> meshes = new();
    private readonly List<(int index, float distance)> closest = new();
    private Material paneMaterial;
    private Material poolMaterial;
    private Material bulbMaterial;
    private GameObject lighting;
    private Camera eye;
    private float weight;
    private float nextUpdate;

    private readonly struct Lamp
    {
        public readonly Vector3 head;
        public readonly Vector3 direction;

        public Lamp(Vector3 head, Vector3 direction)
        {
            this.head = head;
            this.direction = direction;
        }
    }

    public void Initialize(Camera camera)
    {
        eye = camera;
        lighting = new GameObject("校园夜间照明");
        lighting.transform.SetParent(transform.parent, false);
        lighting.SetActive(false);

        Shader glowingShader = Resources.Load<Shader>("CampusNightGlow");
        paneMaterial = NewMaterial(glowingShader, new Color(1.02f, .63f, .28f));
        bulbMaterial = NewMaterial(glowingShader, new Color(1.7f, 1.16f, .66f));
        poolMaterial = NewMaterial(Resources.Load<Shader>("CampusLampPool"), new Color(.59f, .44f, .26f));
        Material steel = NewMaterial(Shader.Find("Universal Render Pipeline/Lit"), new Color(.168f, .199f, .201f));
        steel.SetFloat("_Smoothness", .48f);
        steel.SetFloat("_Metallic", .24f);

        BakeWindows();
        BakeLamps(steel);
        for (int i = 0; i < 10; i++)
        {
            var fixture = new GameObject("附近路灯照明");
            fixture.transform.SetParent(lighting.transform, false);
            Light spot = fixture.AddComponent<Light>();
            spot.type = LightType.Spot;
            spot.range = 24f;
            spot.spotAngle = 115f;
            spot.innerSpotAngle = 63f;
            spot.color = new Color(1f, .77f, .51f);
            spot.shadows = LightShadows.None;
            spot.enabled = false;
            spots.Add(spot);
        }

        Volume volume = FindAnyObjectByType<Volume>();
        if (volume != null && volume.profile != null)
        {
            if (!volume.profile.TryGet(out Bloom bloom))
                bloom = volume.profile.Add<Bloom>();
            bloom.intensity.Override(.19f);
            bloom.threshold.Override(1.06f);
            bloom.scatter.Override(.59f);
        }
        Debug.Log($"Campus night lighting: {lamps.Count} grounded lamps.");
    }

    public void SetWeight(float value)
    {
        weight = value;
        bool enabled = value > .009f;
        if (lighting.activeSelf != enabled)
        {
            lighting.SetActive(enabled);
            nextUpdate = 0f;
        }
        if (!enabled)
            return;

        paneMaterial.SetFloat("_Night", value);
        bulbMaterial.SetFloat("_Night", value);
        poolMaterial.SetFloat("_Night", value);
        foreach (Light spot in spots)
            spot.intensity = value * 25f;
    }

    private void LateUpdate()
    {
        if (lighting == null || weight <= .009f || Time.unscaledTime < nextUpdate)
            return;

        nextUpdate = Time.unscaledTime + .35f;
        closest.Clear();
        Vector3 position = eye.transform.position;
        for (int i = 0; i < lamps.Count; i++)
        {
            Vector3 offset = position - lamps[i].head;
            if (offset.sqrMagnitude < 70f * 70f)
                closest.Add((i, offset.sqrMagnitude));
        }
        closest.Sort((a, b) => a.distance.CompareTo(b.distance));
        for (int i = 0; i < spots.Count; i++)
        {
            Light spot = spots[i];
            spot.enabled = i < closest.Count;
            if (!spot.enabled)
                continue;
            Lamp lamp = lamps[closest[i].index];
            spot.transform.SetPositionAndRotation(lamp.head - Vector3.up * .1f,
                Quaternion.LookRotation((lamp.direction * .68f - Vector3.up).normalized, Vector3.forward));
        }
    }

    private Material NewMaterial(Shader shader, Color color)
    {
        var material = new Material(shader) { color = color };
        materials.Add(material);
        return material;
    }

    private void BakeWindows()
    {
        var windows = new Dictionary<(int, int), Surface>();
        foreach (string line in Resources.Load<TextAsset>("CampusNightWindows").text.Split('\n', System.StringSplitOptions.RemoveEmptyEntries))
        {
            var item = line.Split(',');
            Vector3 center = new Vector3(Number(item[0]), Number(item[1]), Number(item[2]));
            Vector3 tangent = new Vector3(Number(item[3]), 0f, Number(item[4]));
            float shade = Number(item[7]);
            Tile(windows, center).Quad(center, tangent * Number(item[5]) * .485f, Vector3.up * Number(item[6]) * .485f,
                new Color(1f, .71f + shade * .27f, .57f + shade * .43f, shade));
        }
        foreach (Surface tile in windows.Values)
            AddMesh("夜间亮窗", lighting.transform, tile, paneMaterial);
    }

    private void BakeLamps(Material steel)
    {
        var posts = new Dictionary<(int, int), Surface>();
        var bulbs = new Dictionary<(int, int), Surface>();
        var pools = new Dictionary<(int, int), Surface>();
        foreach (string line in Resources.Load<TextAsset>("CampusRoadLamps").text.Split('\n', System.StringSplitOptions.RemoveEmptyEntries))
        {
            var item = line.Split(',');
            Vector3 ground = new Vector3(Number(item[0]), 0f, Number(item[1]));
            if (!FindGround(ground, out ground.y))
                continue;

            Vector3 direction = new Vector3(Number(item[2]), 0f, Number(item[3]));
            Vector3 side = Vector3.Cross(direction, Vector3.up);
            Vector3 top = ground + Vector3.up * 6.55f;
            Vector3 head = top + direction * 1.45f;
            lamps.Add(new Lamp(head, direction));

            Surface metal = Tile(posts, ground);
            metal.Post(ground, .17f, .123f, .72f);
            metal.Post(ground + Vector3.up * .7f, .109f, .063f, 5.88f);
            metal.Box(top - Vector3.up * .036f + direction * .62f, direction * .7f, Vector3.up * .042f, side * .049f);
            metal.Box(head, direction * .46f, Vector3.up * .083f, side * .21f);
            Tile(bulbs, ground).Quad(head - Vector3.up * .089f, direction * .405f, side * .174f, Color.white);

            Vector3 poolCenter = ground + direction * 4.7f;
            AddPool(Tile(pools, ground), poolCenter, direction, side);
        }
        foreach (Surface tile in posts.Values)
            AddMesh("校园路灯灯杆", null, tile, steel);
        foreach (Surface tile in bulbs.Values)
            AddMesh("路灯发光灯罩", lighting.transform, tile, bulbMaterial);
        foreach (Surface tile in pools.Values)
            AddMesh("路面照明", lighting.transform, tile, poolMaterial);
    }

    private void AddPool(Surface surface, Vector3 center, Vector3 front, Vector3 side)
    {
        const int grid = 6;
        var indices = new int[grid * grid];
        for (int z = 0; z < grid; z++)
        for (int x = 0; x < grid; x++)
        {
            Vector2 uv = new Vector2(x / (grid - 1f), z / (grid - 1f));
            Vector3 point = center + side * ((uv.x - .5f) * 25f) + front * ((uv.y - .5f) * 20f);
            indices[z * grid + x] = -1;
            if (!FindGround(point,out float y) || Mathf.Abs(y - center.y) > 2.1f)
                continue;
            point.y = y + .033f;
            indices[z * grid + x] = surface.Vertex(point, uv, Color.white);
        }
        for (int z = 0; z < grid - 1; z++)
        for (int x = 0; x < grid - 1; x++)
        {
            int a = indices[z*grid+x], b = indices[z*grid+x+1], c = indices[(z+1)*grid+x+1], d = indices[(z+1)*grid+x];
            surface.Triangle(a,b,c);
            surface.Triangle(a,c,d);
        }
    }

    private bool FindGround(Vector3 point, out float height)
    {
        height = float.NegativeInfinity;
        float rooftop = float.NegativeInfinity;
        int count = Physics.RaycastNonAlloc(new Vector3(point.x,65f,point.z), Vector3.down,
            groundHits, 80f, Physics.DefaultRaycastLayers, QueryTriggerInteraction.Ignore);
        for (int i = 0; i < count; i++)
        {
            RaycastHit hit = groundHits[i];
            string name = hit.collider.name;
            if (name.Contains("屋面") || name.Contains("屋盖") || name.Contains("外墙"))
            {
                rooftop = Mathf.Max(rooftop, hit.point.y);
                continue;
            }
            if (hit.normal.y >= .7f && !name.Contains("模型底座") && hit.point.y > -.55f)
                height = Mathf.Max(height, hit.point.y);
        }
        return !float.IsNegativeInfinity(height) && rooftop <= height + .3f;
    }

    private static Surface Tile(Dictionary<(int, int), Surface> surfaces, Vector3 point)
    {
        var key = (Mathf.FloorToInt(point.x / 150f), Mathf.FloorToInt(point.z / 150f));
        if (!surfaces.TryGetValue(key, out Surface surface))
        {
            surface = new Surface();
            surfaces.Add(key, surface);
        }
        return surface;
    }

    private void AddMesh(string label, Transform parent, Surface surface, Material material)
    {
        var mesh = new Mesh { name = label, indexFormat = IndexFormat.UInt32 };
        meshes.Add(mesh);
        mesh.SetVertices(surface.vertices);
        mesh.SetUVs(0, surface.uvs);
        mesh.SetColors(surface.colors);
        mesh.SetTriangles(surface.triangles, 0);
        mesh.RecalculateNormals();
        mesh.RecalculateBounds();

        var group = new GameObject(label);
        group.transform.SetParent(parent, false);
        group.AddComponent<MeshFilter>().sharedMesh = mesh;
        MeshRenderer renderer = group.AddComponent<MeshRenderer>();
        renderer.sharedMaterial = material;
        renderer.shadowCastingMode = ShadowCastingMode.Off;
        renderer.lightProbeUsage = LightProbeUsage.Off;
    }

    private static float Number(string value) => float.Parse(value, CultureInfo.InvariantCulture);

    private void OnDestroy()
    {
        foreach (Material material in materials) Destroy(material);
        foreach (Mesh mesh in meshes) Destroy(mesh);
    }

    private sealed class Surface
    {
        public readonly List<Vector3> vertices = new();
        public readonly List<Vector2> uvs = new();
        public readonly List<Color> colors = new();
        public readonly List<int> triangles = new();

        public int Vertex(Vector3 point, Vector2 uv, Color color)
        {
            vertices.Add(point);
            uvs.Add(uv);
            colors.Add(color);
            return vertices.Count - 1;
        }

        public void Triangle(int a, int b, int c)
        {
            if (a < 0 || b < 0 || c < 0)
                return;
            triangles.Add(a);
            triangles.Add(b);
            triangles.Add(c);
        }

        public void Quad(Vector3 center, Vector3 u, Vector3 v, Color color)
        {
            int a = Vertex(center - u - v, Vector2.zero, color);
            Vertex(center + u - v, Vector2.right, color);
            Vertex(center + u + v, Vector2.one, color);
            Vertex(center - u + v, Vector2.up, color);
            Triangle(a, a + 1, a + 2);
            Triangle(a, a + 2, a + 3);
        }

        public void Post(Vector3 center, float bottomRadius, float topRadius, float height)
        {
            const int sides = 8;
            int start = vertices.Count;
            for (int i = 0; i < sides; i++)
            {
                float angle = i * Mathf.PI * 2f / sides;
                Vector3 radial = new Vector3(Mathf.Cos(angle), 0f, Mathf.Sin(angle));
                Vertex(center + radial * bottomRadius, Vector2.zero, Color.white);
                Vertex(center + radial * topRadius + Vector3.up * height, Vector2.zero, Color.white);
            }
            for (int i = 0; i < sides; i++)
            {
                int a = start + i * 2;
                int b = start + (i + 1) % sides * 2;
                Triangle(a, a + 1, b + 1);
                Triangle(a, b + 1, b);
            }
        }

        public void Box(Vector3 center, Vector3 a, Vector3 b, Vector3 c)
        {
            Quad(center + a, b, c, Color.white);
            Quad(center - a, c, b, Color.white);
            Quad(center + b, c, a, Color.white);
            Quad(center - b, a, c, Color.white);
            Quad(center + c, a, b, Color.white);
            Quad(center - c, b, a, Color.white);
        }
    }
}
