using System;
using UnityEngine;

[PreferBinarySerialization]
public sealed class CampusVegetationData : ScriptableObject
{
    [Serializable]
    public sealed class Batch
    {
        public string kind;
        public Bounds bounds;
        public Matrix4x4[] matrices;
        public Mesh nearTrunk, nearLeaves, farTrunk, farLeaves;
        public Material trunkMaterial, leavesMaterial;
        public bool grass;
    }

    public Batch[] batches;
    public int treeCount;
    public int grassCount;
    public int rootsWithoutSurface;
}

