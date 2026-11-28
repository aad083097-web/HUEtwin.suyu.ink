using System;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEngine;

public static class CampusWebBuild
{
    public static void Build()
    {
        string[] args = Environment.GetCommandLineArgs();
        int index = Array.IndexOf(args, "-buildOutput");
        if (index < 0 || index + 1 >= args.Length)
            throw new InvalidOperationException("Pass -buildOutput followed by the destination directory.");

        PlayerSettings.productName = "Hebeu Campus Explorer";
        PlayerSettings.WebGL.compressionFormat = WebGLCompressionFormat.Brotli;
        PlayerSettings.WebGL.decompressionFallback = true;
        PlayerSettings.WebGL.dataCaching = true;
        PlayerSettings.WebGL.nameFilesAsHashes = true;

        BuildReport report = BuildPipeline.BuildPlayer(new BuildPlayerOptions
        {
            scenes = new[] { "Assets/Scenes/CampusRealism.unity" },
            target = BuildTarget.WebGL,
            locationPathName = args[index + 1],
            options = BuildOptions.None
        });
        if (report.summary.result != BuildResult.Succeeded)
            throw new InvalidOperationException($"Campus Web build: {report.summary.result} ({report.summary.totalErrors} errors).");
        Debug.Log($"Campus Web build complete: {report.summary.totalSize} bytes");
    }
}
