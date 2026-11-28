using System.Collections.Generic;
using System.Globalization;
using UnityEngine;
using UnityEngine.Rendering;

public sealed class CampusClimate : MonoBehaviour
{
    private enum Season { Spring, Summer, Autumn, Winter }
    private enum Weather { Sunny, Cloudy, Rain, Snow, Fog }

    private static readonly float[] solarDeclination = { 0f, 23.44f, -4f, -23.44f };
    private static readonly Color[] leafTint = {
        new Color(.97f, 1.16f, .75f), Color.white,
        new Color(1.68f, .82f, .29f), new Color(1.09f, .82f, .55f)
    };
    private static readonly Color[] lawnTint = {
        new Color(1.08f, 1.13f, .83f), Color.white,
        new Color(1.4f, .88f, .43f), new Color(1.1f, .87f, .58f)
    };
    private static readonly Color[] sunlight = {
        new Color(1f, .94f, .84f), new Color(1f, .956f, .89f),
        new Color(1f, .88f, .68f), new Color(.85f, .91f, 1f)
    };
    private static readonly float[] cloudCover = { .19f, .68f, .97f, .9f, .79f };
    private static readonly float[] sunStrength = { 1f, .5f, .18f, .32f, .24f };
    private static readonly float[] fogDensity = { .00082f, .00125f, .0022f, .00245f, .0051f };

    private readonly Dictionary<Material, Material> clones = new();
    private readonly Dictionary<Material, Color> leaves = new();
    private readonly Dictionary<Material, Color> lawns = new();
    private readonly Dictionary<Material, Color> lakes = new();
    private readonly Dictionary<Material, Color> paving = new();
    private Season season = Season.Summer;
    private Weather weather = Weather.Sunny;
    private float hour = 10.5f;
    private float drawnHour = 10.5f;
    private float clouds, direct, haze, snowCover, wetness;
    private float nextUpdate;
    private Color treeColor = Color.white;
    private Color lawnColor = Color.white;
    private Camera eye;
    private Light sun;
    private CampusNight nightLighting;
    private Material originalSky;
    private Material sky;
    private Material particleMaterial;
    private ParticleSystem rain;
    private ParticleSystem snow;

    private void Start()
    {
        eye = Camera.main;
        sun = RenderSettings.sun;
        originalSky = RenderSettings.skybox;
        sky = new Material(Resources.Load<Shader>("CampusSky"));
        RenderSettings.skybox = sky;
        RenderSettings.fog = true;
        RenderSettings.fogMode = FogMode.ExponentialSquared;
        CollectMaterials();
        nightLighting = gameObject.AddComponent<CampusNight>();
        nightLighting.Initialize(eye);
        particleMaterial = new Material(Resources.Load<Shader>("CampusPrecipitation"));
        rain = CreatePrecipitation("Rain", true);
        snow = CreatePrecipitation("Snow", false);
        clouds = cloudCover[0];
        direct = sunStrength[0];
        haze = fogDensity[0];
        ApplyClimate(1f);
    }

    [UnityEngine.Scripting.Preserve]
    public void SetClimate(string value)
    {
        string[] fields = value.Split(',');
        if (fields.Length != 3 ||
            !int.TryParse(fields[0], out int seasonId) || seasonId < 0 || seasonId >= solarDeclination.Length ||
            !int.TryParse(fields[1], out int weatherId) || weatherId < 0 || weatherId >= cloudCover.Length ||
            !float.TryParse(fields[2], NumberStyles.Float, CultureInfo.InvariantCulture, out float time) ||
            (float.IsNaN(time) || float.IsInfinity(time)))
            return;

        season = (Season)seasonId;
        weather = (Weather)weatherId;
        hour = Mathf.Repeat(time, 24f);
    }

    private void LateUpdate()
    {
        Vector3 origin = eye.transform.position + Vector3.up * 12f;
        rain.transform.position = origin;
        snow.transform.position = origin;
        if (Time.unscaledTime < nextUpdate)
            return;
        nextUpdate = Time.unscaledTime + .05f;
        ApplyClimate(.16f);
    }

    private void ApplyClimate(float blend)
    {
        drawnHour = Mathf.Repeat(drawnHour + (Mathf.Repeat(hour - drawnHour + 12f, 24f) - 12f) * blend, 24f);
        int climate = (int)weather;
        int quarter = (int)season;
        clouds = Mathf.Lerp(clouds, cloudCover[climate], blend);
        direct = Mathf.Lerp(direct, sunStrength[climate], blend);
        haze = Mathf.Lerp(haze, fogDensity[climate], blend);
        snowCover = Mathf.Lerp(snowCover, weather == Weather.Snow ? .92f : season == Season.Winter ? .3f : 0f, blend);
        wetness = Mathf.Lerp(wetness, weather == Weather.Rain ? 1f : 0f, blend);
        treeColor = Color.Lerp(treeColor, leafTint[quarter], blend);
        lawnColor = Color.Lerp(lawnColor, lawnTint[quarter], blend);

        Vector3 solar = SunPosition(drawnHour, solarDeclination[quarter]);
        float day = Mathf.SmoothStep(0f, 1f, Mathf.InverseLerp(-.13f, .2f, solar.y));
        float twilight = Mathf.Clamp01(1f - Mathf.Abs(solar.y - .04f) * 6f) * (1f - clouds * .65f);
        Vector3 lightDirection = solar.y > 0f ? solar : -solar;
        sun.transform.rotation = Quaternion.LookRotation(-lightDirection, Vector3.forward);
        sun.intensity = Mathf.Lerp(.044f, 1.35f * direct, day);
        sun.color = Color.Lerp(new Color(.40f, .57f, .9f),
            Color.Lerp(sunlight[quarter], new Color(1f, .56f, .31f), twilight), day);
        sun.shadowStrength = Mathf.Lerp(.10f, .80f, day * direct);

        Color horizon = Color.Lerp(new Color(.034f, .067f, .13f),
            Color.Lerp(new Color(.73f, .8f, .88f), new Color(.56f, .61f, .65f), clouds), day);
        Color skyTop = Color.Lerp(new Color(.014f, .027f, .071f),
            Color.Lerp(new Color(.26f, .53f, .83f), new Color(.49f, .55f, .62f), clouds), day);
        RenderSettings.fogDensity = haze;
        RenderSettings.fogColor = horizon;
        RenderSettings.ambientSkyColor = Color.Lerp(new Color(.12f, .17f, .28f), new Color(.65f, .75f, .87f), day);
        RenderSettings.ambientEquatorColor = RenderSettings.ambientSkyColor * .68f;
        RenderSettings.ambientGroundColor = RenderSettings.ambientSkyColor * .42f;
        sky.SetColor("_Horizon", horizon);
        sky.SetColor("_Zenith", skyTop);
        sky.SetVector("_Solar", new Vector4(solar.x, solar.y, solar.z, 0f));
        sky.SetVector("_Climate", new Vector4(day, clouds, twilight, RenderSettings.fogDensity * 100f));

        foreach (var leaf in leaves)
            SetBaseColor(leaf.Key, Color.Lerp(leaf.Value * treeColor, new Color(.92f, .96f, 1f), snowCover * .42f));
        foreach (var lawn in lawns)
        {
            SetBaseColor(lawn.Key, Color.Lerp(lawn.Value * lawnColor, new Color(1.22f, 1.29f, 1.32f), snowCover * .8f));
            if (lawn.Key.HasProperty("emissiveFactor"))
                lawn.Key.SetColor("emissiveFactor", new Color(.24f, .28f, .31f) * snowCover * (.18f + day * .82f));
        }
        foreach (var lake in lakes)
        {
            float ice = season == Season.Winter ? snowCover : 0f;
            SetBaseColor(lake.Key, Color.Lerp(lake.Value, new Color(.65f, .8f, .87f, lake.Value.a), ice * .85f));
        }
        foreach (var road in paving)
            SetBaseColor(road.Key, Color.Lerp(road.Value, road.Value * new Color(.61f, .65f, .72f), wetness));
        nightLighting.SetWeight(Mathf.SmoothStep(0f, 1f, Mathf.InverseLerp(.08f, -.14f, solar.y)));
        SetPrecipitation(rain, weather == Weather.Rain, 220f, day);
        SetPrecipitation(snow, weather == Weather.Snow, 120f, day);
    }

    // Positive Z is north in the Unity campus. The input clock is Beijing time.
    private static Vector3 SunPosition(float time, float declination)
    {
        float latitude = 36.6f * Mathf.Deg2Rad;
        float decl = declination * Mathf.Deg2Rad;
        float angle = (time + (114.5f - 120f) / 15f - 12f) * 15f * Mathf.Deg2Rad;
        return new Vector3(-Mathf.Cos(decl) * Mathf.Sin(angle),
            Mathf.Sin(latitude) * Mathf.Sin(decl) + Mathf.Cos(latitude) * Mathf.Cos(decl) * Mathf.Cos(angle),
            Mathf.Cos(latitude) * Mathf.Sin(decl) - Mathf.Sin(latitude) * Mathf.Cos(decl) * Mathf.Cos(angle));
    }

    private static string BaseProperty(Material material) => material.HasProperty("baseColorFactor") ? "baseColorFactor" : "_BaseColor";

    private static void SetBaseColor(Material material, Color color)
    {
        string property = BaseProperty(material);
        if (material.HasProperty(property))
            material.SetColor(property, color);
    }

    private Material Clone(Material material)
    {
        if (!clones.TryGetValue(material, out Material copy))
        {
            copy = new Material(material);
            clones.Add(material, copy);
        }
        return copy;
    }

    private void CollectMaterials()
    {
        CampusVegetation vegetation = FindAnyObjectByType<CampusVegetation>();
        foreach (CampusVegetationData.Batch batch in vegetation.data.batches)
        {
            Material original = batch.leavesMaterial;
            if (original == null)
                continue;
            Material copy = Clone(original);
            vegetation.climateMaterials[original] = copy;
            (batch.grass ? lawns : leaves)[copy] = copy.GetColor(BaseProperty(copy));
        }

        foreach (MeshRenderer surface in FindObjectsByType<MeshRenderer>(FindObjectsSortMode.None))
        {
            Material[] materials = surface.sharedMaterials;
            bool changed = false;
            for (int i = 0; i < materials.Length; i++)
            {
                Material material = materials[i];
                if (material == null)
                    continue;
                string name = material.name;
                Dictionary<Material, Color> palette = null;
                if (name.Contains("草坪") || name.Contains("草带") || name.Contains("草缝") || name.Contains("自然岸坡"))
                    palette = lawns;
                else if (name == "校园湖水" || name.Contains("清蓝水面"))
                    palette = lakes;
                else if (name.StartsWith("主路") && (name.Contains("灰棕") || name.Contains("车行") || name.Contains("人行道")) ||
                         name.Contains("沥青") || name.Contains("硬化"))
                    palette = paving;
                if (palette == null)
                    continue;
                Material copy = Clone(material);
                palette[copy] = material.GetColor(BaseProperty(material));
                materials[i] = copy;
                changed = true;
            }
            if (changed)
                surface.sharedMaterials = materials;
        }
    }

    private ParticleSystem CreatePrecipitation(string label, bool isRain)
    {
        GameObject area = new GameObject(label);
        area.transform.SetParent(transform, false);
        area.transform.position = eye.transform.position + Vector3.up * 12f;
        ParticleSystem system = area.AddComponent<ParticleSystem>();
        system.Stop(true, ParticleSystemStopBehavior.StopEmittingAndClear);
        var main = system.main;
        main.playOnAwake = false;
        main.simulationSpace = ParticleSystemSimulationSpace.World;
        main.startSpeed = 0f;
        main.startLifetime = isRain ? 1.12f : 6f;
        main.startSize = isRain ? .033f : new ParticleSystem.MinMaxCurve(.05f, .12f);
        main.maxParticles = isRain ? 390 : 620;
        var shape = system.shape;
        shape.enabled = true;
        shape.shapeType = ParticleSystemShapeType.Box;
        shape.scale = isRain ? new Vector3(25f, 5f, 25f) : new Vector3(35f, 9f, 35f);
        var airflow = system.velocityOverLifetime;
        airflow.enabled = true;
        airflow.space = ParticleSystemSimulationSpace.World;
        airflow.x = new ParticleSystem.MinMaxCurve(isRain ? 2f : .9f, isRain ? 2.5f : 1.3f);
        airflow.y = new ParticleSystem.MinMaxCurve(isRain ? -24f : -3.6f, isRain ? -20f : -2.3f);
        airflow.z = new ParticleSystem.MinMaxCurve(isRain ? 1f : .2f, isRain ? 1.4f : .7f);
        var renderer = area.GetComponent<ParticleSystemRenderer>();
        renderer.sharedMaterial = particleMaterial;
        renderer.renderMode = isRain ? ParticleSystemRenderMode.Stretch : ParticleSystemRenderMode.Billboard;
        renderer.lengthScale = isRain ? 15f : 1f;
        renderer.velocityScale = 0f;
        renderer.shadowCastingMode = ShadowCastingMode.Off;
        renderer.receiveShadows = false;
        return system;
    }

    private static void SetPrecipitation(ParticleSystem system, bool enabled, float rate, float day)
    {
        if (!enabled)
        {
            if (system.isPlaying)
                system.Stop(false, ParticleSystemStopBehavior.StopEmitting);
            return;
        }

        var main = system.main;
        main.startColor = Color.Lerp(new Color(.35f, .46f, .65f, .52f), new Color(.84f, .91f, 1f, .8f), day);
        var emission = system.emission;
        emission.rateOverTime = rate;
        if (!system.isPlaying)
            system.Play();
    }

    private void OnDestroy()
    {
        if (sky != null && RenderSettings.skybox == sky)
            RenderSettings.skybox = originalSky;
        foreach (Material material in clones.Values)
            Destroy(material);
        if (sky != null)
            Destroy(sky);
        if (particleMaterial != null)
            Destroy(particleMaterial);
    }
}
