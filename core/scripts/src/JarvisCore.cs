using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using Microsoft.Win32;

namespace JarvisCore
{
    internal static class JsonUtil
    {
        private static readonly JavaScriptSerializer Serializer = new JavaScriptSerializer { MaxJsonLength = 16 * 1024 * 1024 };

        public static string Serialize(object obj)
        {
            return Serializer.Serialize(obj);
        }

        public static Dictionary<string, object> ParseObject(string json)
        {
            if (string.IsNullOrWhiteSpace(json)) return new Dictionary<string, object>();
            var obj = Serializer.DeserializeObject(json) as Dictionary<string, object>;
            return obj ?? new Dictionary<string, object>();
        }

        public static object TryParseAny(string json)
        {
            if (string.IsNullOrWhiteSpace(json)) return null;
            try { return Serializer.DeserializeObject(json); }
            catch { return null; }
        }

        public static string GetStr(Dictionary<string, object> d, string key, string def = "")
        {
            if (d == null || !d.ContainsKey(key) || d[key] == null) return def;
            return Convert.ToString(d[key]);
        }

        public static int GetInt(Dictionary<string, object> d, string key, int def = 0)
        {
            if (d == null || !d.ContainsKey(key) || d[key] == null) return def;
            int val;
            return int.TryParse(Convert.ToString(d[key]), out val) ? val : def;
        }

        public static double GetDouble(Dictionary<string, object> d, string key, double def = 0.0)
        {
            if (d == null || !d.ContainsKey(key) || d[key] == null) return def;
            double val;
            return double.TryParse(Convert.ToString(d[key]), System.Globalization.NumberStyles.Any, System.Globalization.CultureInfo.InvariantCulture, out val) ? val : def;
        }

        public static bool GetBool(Dictionary<string, object> d, string key, bool def = false)
        {
            if (d == null || !d.ContainsKey(key) || d[key] == null) return def;
            if (d[key] is bool) return (bool)d[key];
            bool val;
            return bool.TryParse(Convert.ToString(d[key]), out val) ? val : def;
        }
    }

    internal static class HardwareProbe
    {
        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Auto)]
        private class MEMORYSTATUSEX
        {
            public uint dwLength;
            public uint dwMemoryLoad;
            public ulong ullTotalPhys;
            public ulong ullAvailPhys;
            public ulong ullTotalPageFile;
            public ulong ullAvailPageFile;
            public ulong ullTotalVirtual;
            public ulong ullAvailVirtual;
            public ulong ullAvailExtendedVirtual;
            public MEMORYSTATUSEX()
            {
                dwLength = (uint)Marshal.SizeOf(typeof(MEMORYSTATUSEX));
            }
        }

        [return: MarshalAs(UnmanagedType.Bool)]
        [DllImport("kernel32.dll", CharSet = CharSet.Auto, SetLastError = true)]
        private static extern bool GlobalMemoryStatusEx([In, Out] MEMORYSTATUSEX lpBuffer);

        private static string GetCpuName()
        {
            try
            {
                using (var key = Registry.LocalMachine.OpenSubKey(@"HARDWARE\DESCRIPTION\System\CentralProcessor\0"))
                {
                    if (key != null)
                    {
                        var val = key.GetValue("ProcessorNameString") as string;
                        if (!string.IsNullOrWhiteSpace(val))
                            return Regex.Replace(val.Trim(), @"\s+", " ");
                    }
                }
            }
            catch { }
            return Environment.GetEnvironmentVariable("PROCESSOR_IDENTIFIER") ?? "Unknown x64 CPU";
        }

        private static string FindNvidiaSmi()
        {
            string[] candidates = new[]
            {
                "nvidia-smi.exe",
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), "nvidia-smi.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "NVIDIA Corporation", "NVSMI", "nvidia-smi.exe")
            };
            foreach (var c in candidates)
            {
                if (c == "nvidia-smi.exe")
                {
                    var pathEnv = Environment.GetEnvironmentVariable("PATH") ?? "";
                    foreach (var dir in pathEnv.Split(';'))
                    {
                        if (string.IsNullOrWhiteSpace(dir)) continue;
                        var p = Path.Combine(dir.Trim(), "nvidia-smi.exe");
                        if (File.Exists(p)) return p;
                    }
                }
                else if (File.Exists(c))
                {
                    return c;
                }
            }
            return null;
        }

        public static Dictionary<string, object> Probe(string coreRoot, string jarvisRoot = null)
        {
            var mem = new MEMORYSTATUSEX();
            ulong totalBytes = 0;
            ulong freeBytes = 0;
            ulong totalPfBytes = 0;
            ulong freePfBytes = 0;
            if (GlobalMemoryStatusEx(mem))
            {
                totalBytes = mem.ullTotalPhys;
                freeBytes = mem.ullAvailPhys;
                totalPfBytes = mem.ullTotalPageFile;
                freePfBytes = mem.ullAvailPageFile;
            }
            double totalRamMb = Math.Round(totalBytes / (1024.0 * 1024.0), 0);
            double freeRamMb = Math.Round(freeBytes / (1024.0 * 1024.0), 0);
            double totalRamGb = Math.Round(totalBytes / (1024.0 * 1024.0 * 1024.0), 2);
            double freeRamGb = Math.Round(freeBytes / (1024.0 * 1024.0 * 1024.0), 2);
            long totalPfMb = (long)Math.Round(totalPfBytes / (1024.0 * 1024.0), 0);
            long freePfMb = (long)Math.Round(freePfBytes / (1024.0 * 1024.0), 0);
            long usableRamBudgetMb = totalRamMb <= 18000 ? Math.Max(0L, Math.Min((long)freeRamMb, 6656L)) : Math.Max(0L, (long)freeRamMb - 2048L);

            double diskFreeGb = 0.0;
            double diskTotalGb = 0.0;
            try
            {
                string drivePath = Path.GetPathRoot(string.IsNullOrWhiteSpace(jarvisRoot) ? coreRoot : jarvisRoot);
                if (!string.IsNullOrWhiteSpace(drivePath))
                {
                    var di = new DriveInfo(drivePath);
                    if (di.IsReady)
                    {
                        diskFreeGb = Math.Round(di.AvailableFreeSpace / (1024.0 * 1024.0 * 1024.0), 2);
                        diskTotalGb = Math.Round(di.TotalSize / (1024.0 * 1024.0 * 1024.0), 2);
                    }
                }
            }
            catch { }

            bool gpuFound = false;
            string gpuName = "None detected";
            string driverVersion = "N/A";
            int totalVramMb = 0;
            int freeVramMb = 0;
            var computeProcs = new List<Dictionary<string, object>>();
            string smiPath = FindNvidiaSmi();

            if (!string.IsNullOrEmpty(smiPath))
            {
                try
                {
                    var psi = new ProcessStartInfo
                    {
                        FileName = smiPath,
                        Arguments = "--query-gpu=name,driver_version,memory.total,memory.free --format=csv,noheader,nounits",
                        UseShellExecute = false,
                        RedirectStandardOutput = true,
                        RedirectStandardError = true,
                        CreateNoWindow = true
                    };
                    using (var proc = Process.Start(psi))
                    {
                        string output = proc.StandardOutput.ReadToEnd();
                        proc.WaitForExit(3000);
                        if (!string.IsNullOrWhiteSpace(output))
                        {
                            var lines = output.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries);
                            if (lines.Length > 0)
                            {
                                var parts = lines[0].Split(',');
                                if (parts.Length >= 4)
                                {
                                    gpuFound = true;
                                    gpuName = parts[0].Trim();
                                    driverVersion = parts[1].Trim();
                                    int.TryParse(parts[2].Trim(), out totalVramMb);
                                    int.TryParse(parts[3].Trim(), out freeVramMb);
                                }
                            }
                        }
                    }
                    var ppsi = new ProcessStartInfo
                    {
                        FileName = smiPath,
                        Arguments = "--query-compute-apps=pid,process_name,used_memory --format=csv,noheader,nounits",
                        UseShellExecute = false,
                        RedirectStandardOutput = true,
                        RedirectStandardError = true,
                        CreateNoWindow = true
                    };
                    using (var pproc = Process.Start(ppsi))
                    {
                        string pout = pproc.StandardOutput.ReadToEnd();
                        pproc.WaitForExit(3000);
                        if (!string.IsNullOrWhiteSpace(pout))
                        {
                            foreach (var line in pout.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries))
                            {
                                string ln = line.Trim();
                                if (string.IsNullOrEmpty(ln) || ln.IndexOf("No running", StringComparison.OrdinalIgnoreCase) >= 0) continue;
                                var pp = ln.Split(',');
                                if (pp.Length >= 3)
                                {
                                    int cpid;
                                    double cvram;
                                    if (int.TryParse(pp[0].Trim(), out cpid) &&
                                        double.TryParse(pp[2].Trim(), System.Globalization.NumberStyles.Any, System.Globalization.CultureInfo.InvariantCulture, out cvram))
                                    {
                                        computeProcs.Add(new Dictionary<string, object>
                                        {
                                            { "pid", cpid },
                                            { "process_name", pp[1].Trim() },
                                            { "used_vram_mb", (int)Math.Round(cvram) }
                                        });
                                    }
                                }
                            }
                        }
                    }
                }
                catch { }
            }

            double totalVramGb = Math.Round(totalVramMb / 1024.0, 2);
            double freeVramGb = Math.Round(freeVramMb / 1024.0, 2);

            string tier = "cpu_only";
            string gpuStatus = "Unavailable (CPU-only)";
            if (gpuFound)
            {
                if (totalVramMb >= 20000)
                {
                    tier = "workstation_20gb_plus";
                    gpuStatus = "Workstation (Full GPU offload + multi-model concurrency)";
                }
                else if (totalVramMb >= 11500)
                {
                    tier = "mid_12gb_vram";
                    gpuStatus = "Optimal for 7B-14B (Full GPU VRAM offload)";
                }
                else if (totalVramMb >= 4000)
                {
                    tier = "laptop_hybrid_vram";
                    gpuStatus = "Supported (Hybrid GPU/CPU offload - partial VRAM offload)";
                }
                else
                {
                    tier = "low_vram";
                    gpuStatus = "Limited (Low VRAM - CPU fallback likely)";
                }
            }

            string ollamaExe = Path.Combine(coreRoot, "runtime", "ollama", "ollama.exe");
            string llamaServerExe = Path.Combine(coreRoot, "runtime", "ollama", "lib", "ollama", "llama-server.exe");
            string uvExe = Path.Combine(coreRoot, "toolchain", "uv.exe");
            string bunExe = Path.Combine(coreRoot, "toolchain", "bun", "bun.exe");

            string policyTier = "T0";
            string policySummary = "CPU-only or <=4 GB VRAM / <=8 GB RAM: tiny CPU models; no concurrent heavy inference.";
            if (gpuFound && totalVramMb >= 4000 && totalRamMb > 8192)
            {
                if (totalVramMb >= 24000 && totalRamMb >= 60000)
                {
                    policyTier = "T4";
                    policySummary = ">=24 GB VRAM / >=64 GB RAM: high-end TTS/music and concurrent workloads.";
                }
                else if (totalVramMb >= 16000 && totalRamMb >= 32000)
                {
                    policyTier = "T3";
                    policySummary = "16-24 GB VRAM / 32-64 GB RAM: larger speech/music models.";
                }
                else if (totalVramMb >= 8000 && totalRamMb >= 24000)
                {
                    policyTier = "T2";
                    policySummary = "8-12 GB VRAM / 24-32 GB RAM: more resident speech models; limited concurrency.";
                }
                else
                {
                    policyTier = "T1";
                    policySummary = "4-6 GB VRAM / 16 GB RAM target laptop: quantized/offloaded models; one heavy GPU job at a time.";
                }
            }

            return new Dictionary<string, object>
            {
                { "probed_utc", DateTime.UtcNow.ToString("o") },
                { "os", Environment.OSVersion.VersionString },
                { "is_64bit", Environment.Is64BitOperatingSystem },
                { "cpu", GetCpuName() },
                { "logical_processors", Environment.ProcessorCount },
                { "total_ram_mb", (long)totalRamMb },
                { "free_ram_mb", (long)freeRamMb },
                { "total_ram_gb", totalRamGb },
                { "free_ram_gb", freeRamGb },
                { "total_pagefile_mb", totalPfMb },
                { "free_pagefile_mb", freePfMb },
                { "usable_ram_budget_mb", usableRamBudgetMb },
                { "disk_free_gb", diskFreeGb },
                { "disk_total_gb", diskTotalGb },
                { "nvidia_gpu_found", gpuFound },
                { "nvidia_gpu_name", gpuName },
                { "nvidia_driver_version", driverVersion },
                { "total_vram_mb", totalVramMb },
                { "free_vram_mb", freeVramMb },
                { "total_vram_gb", totalVramGb },
                { "free_vram_gb", freeVramGb },
                { "compute_processes", computeProcs },
                { "tier", tier },
                { "policy_tier", policyTier },
                { "policy_tier_summary", policySummary },
                { "gpu_acceleration_status", gpuStatus },
                {
                    "recommendations",
                    new Dictionary<string, object>
                    {
                        { "compact_model_ctx", ComputeAdaptiveContext(totalRamGb, freeRamGb, totalVramGb, 5.5, "qwen3.5:9b") },
                        { "mid_14b_ctx", ComputeAdaptiveContext(totalRamGb, freeRamGb, totalVramGb, 8.5, "qwen2.5-coder:14b") },
                        { "num_parallel", totalVramGb >= 16.0 ? 2 : 1 },
                        { "prefer_exclusive_gpu_leases", totalVramMb < 12000 },
                        { "audio_tier", totalVramMb >= 20000 ? "workstation_24gb" : (totalVramMb >= 10000 ? "mid_12gb" : (gpuFound && totalVramMb >= 4000 ? "laptop_6gb" : "cpu_only")) }
                    }
                },
                {
                    "runtimes_available",
                    new Dictionary<string, object>
                    {
                        { "ollama", File.Exists(ollamaExe) },
                        { "llama_server", File.Exists(llamaServerExe) },
                        { "uv", File.Exists(uvExe) },
                        { "bun", File.Exists(bunExe) },
                        { "sqlite3", File.Exists(Path.Combine(coreRoot, "tools", "sqlite3.exe")) },
                        { "ripgrep", File.Exists(Path.Combine(coreRoot, "tools", "rg.exe")) }
                    }
                }
            };
        }

        public static int ComputeAdaptiveContext(double totalRamGb, double freeRamGb, double vramGb, double modelSizeGb, string modelTag)
        {
            string tag = (modelTag ?? "").ToLowerInvariant();
            bool isSmallCompact = (modelSizeGb > 0 && modelSizeGb <= 6.8) || Regex.IsMatch(tag, @"(^|[:\-_])(1b|2b|3b|4b|7b|8b|9b)($|[:\-_])");
            bool isMoeWorkstation = Regex.IsMatch(tag, @"(30b-a3b|35b-a3b|qwen4)");
            bool isLarge24Plus = (modelSizeGb > 12.0) || Regex.IsMatch(tag, @"(^|[:\-_])(24b|27b|30b|32b|35b|70b|devstral|qwen4)($|[:\-_])");

            if (isSmallCompact)
            {
                if (totalRamGb >= 30 || vramGb >= 16) return 65536;
                if (vramGb > 0 && vramGb < 10 && totalRamGb < 24) return 16384;
                if (totalRamGb >= 14) return 32768;
                return 16384;
            }
            if (isLarge24Plus)
            {
                if (isMoeWorkstation && (totalRamGb >= 48 || vramGb >= 24)) return 65536;
                if (totalRamGb >= 48 || vramGb >= 24) return 32768;
                if (totalRamGb >= 30 || vramGb >= 16) return 24576;
                if (totalRamGb >= 22) return 16384;
                return 8192;
            }
            if (totalRamGb >= 30 || vramGb >= 16) return 32768;
            if (totalRamGb >= 20 || vramGb >= 12) return 24576;
            if (totalRamGb >= 14)
            {
                if (freeRamGb < 8.0 && vramGb < 10) return 12288;
                return 16384;
            }
            return 8192;
        }
    }

    internal static class ModelScanner
    {
        private static readonly HashSet<string> ModelExts = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            ".gguf", ".safetensors", ".ckpt", ".onnx", ".pt", ".pth", ".bin"
        };

        private static void ScanSingleModelsDir(
            string moduleName,
            string domain,
            string domainDir,
            List<Dictionary<string, object>> entries,
            List<string> domains,
            Dictionary<string, string> moduleModelDirs)
        {
            if (string.IsNullOrWhiteSpace(domainDir) || !Directory.Exists(domainDir)) return;
            string fullDir = Path.GetFullPath(domainDir);
            if (!domains.Contains(domain)) domains.Add(domain);
            if (!moduleModelDirs.ContainsKey(domain)) moduleModelDirs[domain] = fullDir;

            var seenTags = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

            // 1. Ollama manifests-v2 & manifests inside this module's models directory
            string[] manifestRoots = new[]
            {
                Path.Combine(fullDir, "manifests-v2"),
                Path.Combine(fullDir, "manifests")
            };
            foreach (var mRoot in manifestRoots)
            {
                if (!Directory.Exists(mRoot)) continue;
                foreach (var mf in Directory.GetFiles(mRoot, "*", SearchOption.AllDirectories))
                {
                    if (mf.EndsWith("schema.json", StringComparison.OrdinalIgnoreCase)) continue;
                    string rel = mf.Substring(mRoot.Length).TrimStart('\\', '/');
                    var parts = rel.Split(new[] { '\\', '/' }, StringSplitOptions.RemoveEmptyEntries);
                    string tag = parts.Length >= 4
                        ? (string.Equals(parts[1], "library", StringComparison.OrdinalIgnoreCase)
                            ? (parts[2] + ":" + parts[3])
                            : (parts[1] + "/" + parts[2] + ":" + parts[3]))
                        : (parts.Length >= 2 ? string.Join(":", parts) : Path.GetFileName(mf));

                    if (!seenTags.Add(tag)) continue;

                    long totalBytes = 0;
                    try
                    {
                        var parsed = JsonUtil.TryParseAny(File.ReadAllText(mf, Encoding.UTF8)) as Dictionary<string, object>;
                        if (parsed != null && parsed.ContainsKey("layers"))
                        {
                            var layers = parsed["layers"] as object[];
                            if (layers != null)
                            {
                                foreach (var l in layers)
                                {
                                    var ld = l as Dictionary<string, object>;
                                    if (ld != null && ld.ContainsKey("size"))
                                    {
                                        long sz;
                                        if (long.TryParse(Convert.ToString(ld["size"]), out sz)) totalBytes += sz;
                                    }
                                }
                            }
                        }
                    }
                    catch { }

                    double sizeGb = Math.Round(totalBytes / (1024.0 * 1024.0 * 1024.0), 2);
                    int vramEstMb = totalBytes > 0 ? (int)Math.Ceiling((totalBytes / (1024.0 * 1024.0)) * 1.12) : 4096;

                    entries.Add(new Dictionary<string, object>
                    {
                        { "id", domain + "/" + tag },
                        { "tag", tag },
                        { "domain", domain },
                        { "module", moduleName },
                        { "format", "ollama" },
                        { "engine_hint", "ollama" },
                        { "ollama_models_dir", fullDir },
                        { "path", mf },
                        { "size_bytes", totalBytes },
                        { "size_gb", sizeGb },
                        { "vram_est_mb", vramEstMb }
                    });
                }
            }

            // 2. Standalone model files (.gguf, .safetensors, .onnx, etc.) skipping Ollama internal dirs
            foreach (var file in Directory.GetFiles(fullDir, "*", SearchOption.AllDirectories))
            {
                string rel = file.Substring(fullDir.Length).TrimStart('\\', '/');
                var relParts = rel.Split(new[] { '\\', '/' }, StringSplitOptions.RemoveEmptyEntries);
                string top = relParts.Length > 0 ? relParts[0] : "";
                if (top.Equals("blobs", StringComparison.OrdinalIgnoreCase) ||
                    top.Equals("manifests", StringComparison.OrdinalIgnoreCase) ||
                    top.Equals("manifests-v2", StringComparison.OrdinalIgnoreCase) ||
                    top.Equals("metadata", StringComparison.OrdinalIgnoreCase))
                {
                    continue;
                }

                string ext = Path.GetExtension(file);
                if (!ModelExts.Contains(ext)) continue;

                var fi = new FileInfo(file);
                double sizeGb = Math.Round(fi.Length / (1024.0 * 1024.0 * 1024.0), 2);
                int vramEstMb = fi.Length > 0 ? (int)Math.Ceiling((fi.Length / (1024.0 * 1024.0)) * 1.15) : 2048;
                string fmt = ext.TrimStart('.').ToLowerInvariant();
                string engineHint = fmt == "gguf" ? "llama-server" : "python-cuda";
                string stem = Regex.Replace(Path.GetFileNameWithoutExtension(file).ToLowerInvariant(), @"[^a-z0-9_\-\.]", "-").Trim('-');
                string customTag = fmt == "gguf" ? ("custom-" + stem) : stem;

                entries.Add(new Dictionary<string, object>
                {
                    { "id", domain + "/" + rel.Replace('\\', '/') },
                    { "tag", customTag },
                    { "domain", domain },
                    { "module", moduleName },
                    { "format", fmt },
                    { "engine_hint", engineHint },
                    { "ollama_models_dir", fullDir },
                    { "path", file },
                    { "size_bytes", fi.Length },
                    { "size_gb", sizeGb },
                    { "vram_est_mb", vramEstMb }
                });
            }
        }

        private static string MapModuleFolderToDomain(string folderName)
        {
            if (string.Equals(folderName, "Portable_Agentic-dev-kit", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(folderName, "agentic-dev-kit", StringComparison.OrdinalIgnoreCase))
            {
                return "agentic-coding";
            }
            if (string.Equals(folderName, "audio-engine", StringComparison.OrdinalIgnoreCase))
            {
                return "audio-engine";
            }
            return folderName.ToLowerInvariant();
        }

        public static Dictionary<string, object> ScanWorkspace(string jarvisRoot, string coreRoot)
        {
            var entries = new List<Dictionary<string, object>>();
            var domains = new List<string>();
            var moduleModelDirs = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            var scannedDirs = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

            // 1. Check if jarvisRoot itself is a standalone module (e.g. core inside Portable-Agentic-Dev-Kit/core or Jarvis-Audio-Engine/core)
            string rootModels = Path.Combine(jarvisRoot, "models");
            if (Directory.Exists(rootModels))
            {
                bool isDirectOllamaModule =
                    Directory.Exists(Path.Combine(rootModels, "manifests")) ||
                    Directory.Exists(Path.Combine(rootModels, "manifests-v2")) ||
                    Directory.Exists(Path.Combine(rootModels, "blobs")) ||
                    Directory.Exists(Path.Combine(rootModels, "imports"));
                bool isDirectAudioModule =
                    Directory.Exists(Path.Combine(rootModels, "vad")) ||
                    Directory.Exists(Path.Combine(rootModels, "asr")) ||
                    Directory.Exists(Path.Combine(rootModels, "tts")) ||
                    File.Exists(Path.Combine(jarvisRoot, "requirements-speech.txt"));

                if (isDirectOllamaModule)
                {
                    string modName = Path.GetFileName(jarvisRoot.TrimEnd('\\', '/'));
                    string full = Path.GetFullPath(rootModels);
                    if (scannedDirs.Add(full))
                    {
                        ScanSingleModelsDir(modName, "agentic-coding", full, entries, domains, moduleModelDirs);
                    }
                }
                else if (isDirectAudioModule)
                {
                    string modName = Path.GetFileName(jarvisRoot.TrimEnd('\\', '/'));
                    string full = Path.GetFullPath(rootModels);
                    if (scannedDirs.Add(full))
                    {
                        ScanSingleModelsDir(modName, "audio-engine", full, entries, domains, moduleModelDirs);
                    }
                }
                else
                {
                    // Legacy subfolder scan if present
                    foreach (var sub in Directory.GetDirectories(rootModels))
                    {
                        string dom = Path.GetFileName(sub);
                        if (string.IsNullOrWhiteSpace(dom) || dom.StartsWith(".")) continue;
                        string full = Path.GetFullPath(sub);
                        if (scannedDirs.Add(full))
                        {
                            ScanSingleModelsDir(dom, dom, full, entries, domains, moduleModelDirs);
                        }
                    }
                }
            }

            // 2. Scan modules/*/models (e.g., modules/audio-engine/models)
            string modulesContainer = Path.Combine(jarvisRoot, "modules");
            if (Directory.Exists(modulesContainer))
            {
                foreach (var modDir in Directory.GetDirectories(modulesContainer))
                {
                    string mName = Path.GetFileName(modDir);
                    if (string.IsNullOrWhiteSpace(mName) || mName.StartsWith(".")) continue;
                    string candidate = Path.Combine(modDir, "models");
                    if (Directory.Exists(candidate))
                    {
                        string full = Path.GetFullPath(candidate);
                        if (scannedDirs.Add(full))
                        {
                            ScanSingleModelsDir(mName, MapModuleFolderToDomain(mName), full, entries, domains, moduleModelDirs);
                        }
                    }
                }
            }

            // 3. Scan top-level module folders inside jarvisRoot having an internal models/ directory (e.g., Portable_Agentic-dev-kit/models)
            if (Directory.Exists(jarvisRoot))
            {
                foreach (var sibDir in Directory.GetDirectories(jarvisRoot))
                {
                    string sName = Path.GetFileName(sibDir);
                    if (string.IsNullOrWhiteSpace(sName) || sName.StartsWith(".") ||
                        sName.Equals("core", StringComparison.OrdinalIgnoreCase) ||
                        sName.Equals("modules", StringComparison.OrdinalIgnoreCase) ||
                        sName.Equals("models", StringComparison.OrdinalIgnoreCase) ||
                        sName.Equals("workspaces", StringComparison.OrdinalIgnoreCase) ||
                        sName.Equals("workspace", StringComparison.OrdinalIgnoreCase) ||
                        sName.Equals("docs", StringComparison.OrdinalIgnoreCase))
                    {
                        continue;
                    }
                    string candidate = Path.Combine(sibDir, "models");
                    if (Directory.Exists(candidate))
                    {
                        string full = Path.GetFullPath(candidate);
                        if (scannedDirs.Add(full))
                        {
                            ScanSingleModelsDir(sName, MapModuleFolderToDomain(sName), full, entries, domains, moduleModelDirs);
                        }
                    }
                }
            }

            // 4. Optional explicit core/modules.json registration
            string regFile = Path.Combine(coreRoot, "modules.json");
            if (File.Exists(regFile))
            {
                try
                {
                    var reg = JsonUtil.TryParseAny(File.ReadAllText(regFile, Encoding.UTF8)) as Dictionary<string, object>;
                    if (reg != null)
                    {
                        foreach (var kv in reg)
                        {
                            string p = Convert.ToString(kv.Value);
                            if (string.IsNullOrWhiteSpace(p)) continue;
                            if (!Path.IsPathRooted(p)) p = Path.GetFullPath(Path.Combine(jarvisRoot, p));
                            if (Directory.Exists(p) && scannedDirs.Add(Path.GetFullPath(p)))
                            {
                                ScanSingleModelsDir(kv.Key, MapModuleFolderToDomain(kv.Key), p, entries, domains, moduleModelDirs);
                            }
                        }
                    }
                }
                catch { }
            }

            return new Dictionary<string, object>
            {
                { "scanned_utc", DateTime.UtcNow.ToString("o") },
                { "jarvis_root", jarvisRoot },
                { "models_mode", "per_module" },
                { "module_model_dirs", moduleModelDirs },
                { "domains", domains },
                { "count", entries.Count },
                { "models", entries }
            };
        }
    }

    internal sealed class LeaseConflictException : Exception
    {
        public int StatusCode { get; private set; }
        public string Code { get; private set; }
        public Dictionary<string, object> ExtraData { get; private set; }
        public LeaseConflictException(int statusCode, string code, string message, Dictionary<string, object> extraData = null) : base(message)
        {
            StatusCode = statusCode;
            Code = code;
            ExtraData = extraData;
        }
    }

    internal sealed class LeaseRecord
    {
        public string LeaseId;
        public string Module;
        public string Engine;
        public string Model;
        public string BaseModel;
        public string Domain;
        public string ModelsDir;
        public string ModelPath;
        public int Port;
        public string EndpointUrl;
        public int WorkerPid;
        public int NumCtx;
        public string KvCacheType;
        public bool FlashAttention;
        public bool FitOff;
        public string ExecutionMode;
        public string RuntimeTierReason;
        public int NumParallel;
        public int VramEstMb;
        public int RamEstMb;
        public int ActualVramMb;
        public int ActualRamMb;
        public int PeakVramMb;
        public int PeakRamMb;
        public int Priority;
        public bool Exclusive;
        public bool ProtectedP0;
        public bool Restorable;
        public string UnloadUrl;
        public DateTime CreatedUtc;
        public DateTime LastHeartbeatUtc;
        public int TtlSec;
        public string Status;

        public Dictionary<string, object> ToDict()
        {
            return new Dictionary<string, object>
            {
                { "lease_id", LeaseId },
                { "module", Module },
                { "engine", Engine },
                { "model", Model },
                { "base_model", BaseModel },
                { "domain", Domain },
                { "models_dir", ModelsDir },
                { "model_path", ModelPath },
                { "port", Port },
                { "endpoint_url", EndpointUrl },
                { "worker_pid", WorkerPid },
                { "num_ctx", NumCtx },
                { "kv_cache_type", KvCacheType },
                { "flash_attention", FlashAttention },
                { "fit_off", FitOff },
                { "execution_mode", ExecutionMode ?? "gpu" },
                { "runtime_tier_reason", RuntimeTierReason ?? "" },
                { "num_parallel", NumParallel },
                { "vram_est_mb", VramEstMb },
                { "ram_est_mb", RamEstMb },
                { "actual_vram_mb", ActualVramMb },
                { "actual_ram_mb", ActualRamMb },
                { "peak_vram_mb", PeakVramMb },
                { "peak_ram_mb", PeakRamMb },
                { "priority", Priority },
                { "exclusive", Exclusive },
                { "protected_p0", ProtectedP0 },
                { "restorable", Restorable },
                { "unload_url", UnloadUrl ?? "" },
                { "created_utc", CreatedUtc.ToString("o") },
                { "last_heartbeat_utc", LastHeartbeatUtc.ToString("o") },
                { "ttl_sec", TtlSec },
                { "status", Status }
            };
        }
    }

    internal sealed class SnapshotItem
    {
        public string Module;
        public string Engine;
        public string Model;
        public string Domain;
        public string ModelsDir;
        public int NumCtx;
        public string KvCacheType;
        public bool FlashAttention;
        public int NumParallel;
        public int VramEstMb;
        public int RamEstMb;
        public int Priority;
        public int TtlSec;

        public Dictionary<string, object> ToDict()
        {
            return new Dictionary<string, object>
            {
                { "module", Module },
                { "engine", Engine },
                { "model", Model },
                { "domain", Domain },
                { "models_dir", ModelsDir ?? "" },
                { "num_ctx", NumCtx },
                { "kv_cache_type", KvCacheType ?? "q8_0" },
                { "flash_attention", FlashAttention },
                { "num_parallel", NumParallel },
                { "vram_est_mb", VramEstMb },
                { "ram_est_mb", RamEstMb },
                { "priority", Priority },
                { "ttl_sec", TtlSec }
            };
        }
    }

    internal sealed class RuntimeSnapshotRecord
    {
        public string SnapshotId;
        public string TriggerLeaseId;
        public string TriggerModule;
        public string Status;
        public DateTime CreatedUtc;
        public List<SnapshotItem> Items = new List<SnapshotItem>();

        public Dictionary<string, object> ToDict()
        {
            var list = new List<Dictionary<string, object>>();
            foreach (var it in Items) list.Add(it.ToDict());
            return new Dictionary<string, object>
            {
                { "snapshot_id", SnapshotId },
                { "trigger_lease_id", TriggerLeaseId },
                { "trigger_module", TriggerModule },
                { "status", Status },
                { "created_utc", CreatedUtc.ToString("o") },
                { "items", list }
            };
        }
    }

    internal sealed class ServiceRuntimeRecord
    {
        public string ModuleId = "";
        public string Folder = "";
        public string WorkspaceFolder = "";
        public string WorkspaceDir = "";
        public string Domain = "";
        public string Role = "";
        public string McpBat = "";
        public string Startup = "on_demand"; // essential | on_demand | task_worker
        public string Host = "127.0.0.1";
        public int DefaultPort = 0;
        public string PortFile = "";
        public string HealthPath = "";
        public string HealthOkField = "ok";
        public string StartScript = "";
        public string StopScript = "";
        public int StartupTimeoutSec = 30;
        public int IdleTtlSec = 300;
        public int MinRamMb = 0;
        public int MinVramMb = 0;
        public bool RequiresGpu = false;
        public bool ProtectedIfActiveLease = true;

        public string Status = "stopped"; // stopped | starting | running | stopping | evicted
        public int ResolvedPort = 0;
        public string EndpointUrl = "";
        public DateTime StartedUtc = DateTime.MinValue;
        public DateTime LastUsedUtc = DateTime.MinValue;
        public DateTime LastEvictedUtc = DateTime.MinValue;
        public string EvictionReason = "";
        public int WakeCount = 0;
        public int EvictionCount = 0;
        public int ActiveRequests = 0;
        public readonly object StartLock = new object();

        public int ResolveLivePort(string jarvisRoot)
        {
            if (!string.IsNullOrWhiteSpace(PortFile) && !string.IsNullOrWhiteSpace(Folder))
            {
                try
                {
                    string modRoot = Path.Combine(jarvisRoot, "modules", Folder);
                    string pf = Path.IsPathRooted(PortFile) ? PortFile : Path.Combine(modRoot, PortFile.Replace('/', Path.DirectorySeparatorChar));
                    if (File.Exists(pf))
                    {
                        string raw = (File.ReadAllText(pf, Encoding.UTF8) ?? "").Trim();
                        int p;
                        if (int.TryParse(raw, out p) && p > 0) return p;
                    }
                }
                catch { }
            }
            return DefaultPort;
        }

        public Dictionary<string, object> ToDict(int activeLeaseCount, bool healthy)
        {
            double? idleRemainingSec = null;
            if (Startup == "on_demand" && IdleTtlSec > 0 && Status == "running" && ActiveRequests == 0 && activeLeaseCount == 0 && LastUsedUtc > DateTime.MinValue)
            {
                double elapsed = (DateTime.UtcNow - LastUsedUtc).TotalSeconds;
                idleRemainingSec = Math.Max(0.0, Math.Round(IdleTtlSec - elapsed, 1));
            }
            return new Dictionary<string, object>
            {
                { "module", ModuleId },
                { "folder", Folder },
                { "workspace_folder", WorkspaceFolder },
                { "workspace_dir", WorkspaceDir },
                { "domain", Domain },
                { "role", Role },
                { "mcp_bat", McpBat },
                { "startup", Startup },
                { "host", Host },
                { "port", ResolvedPort > 0 ? ResolvedPort : DefaultPort },
                { "endpoint_url", EndpointUrl ?? "" },
                { "status", Status },
                { "healthy", healthy },
                { "active_requests", ActiveRequests },
                { "active_lease_count", activeLeaseCount },
                { "idle_ttl_sec", IdleTtlSec },
                { "idle_remaining_sec", idleRemainingSec },
                { "min_ram_mb", MinRamMb },
                { "min_vram_mb", MinVramMb },
                { "requires_gpu", RequiresGpu },
                { "protected_if_active_lease", ProtectedIfActiveLease },
                { "wake_count", WakeCount },
                { "eviction_count", EvictionCount },
                { "eviction_reason", EvictionReason ?? "" },
                { "started_utc", StartedUtc > DateTime.MinValue ? StartedUtc.ToString("o") : "" },
                { "last_used_utc", LastUsedUtc > DateTime.MinValue ? LastUsedUtc.ToString("o") : "" },
                { "last_evicted_utc", LastEvictedUtc > DateTime.MinValue ? LastEvictedUtc.ToString("o") : "" }
            };
        }
    }

    internal sealed class LifecycleEventRecord
    {
        public string EventId = "";
        public string TimestampUtc = "";
        public string Kind = "";
        public string ModuleId = "";
        public string Detail = "";
        public Dictionary<string, object> Data = new Dictionary<string, object>();

        public Dictionary<string, object> ToDict()
        {
            return new Dictionary<string, object>
            {
                { "event_id", EventId },
                { "timestamp_utc", TimestampUtc },
                { "kind", Kind },
                { "module", ModuleId },
                { "detail", Detail },
                { "data", Data ?? new Dictionary<string, object>() }
            };
        }
    }

    internal sealed class CoreDaemon
    {
        private readonly string _jarvisRoot;
        private readonly string _coreRoot;
        private readonly string _modelsRoot;
        private readonly string _workspacesRoot;
        private readonly int _port;
        private readonly string _stateDir;
        private readonly string _logsDir;
        private readonly string _logPath;
        private readonly object _lock = new object();
        private readonly object _logLock = new object();
        private readonly object _eventLock = new object();
        private readonly List<LeaseRecord> _leases = new List<LeaseRecord>();
        private readonly List<RuntimeSnapshotRecord> _snapshots = new List<RuntimeSnapshotRecord>();
        private readonly Dictionary<string, ServiceRuntimeRecord> _services = new Dictionary<string, ServiceRuntimeRecord>(StringComparer.OrdinalIgnoreCase);
        private readonly List<string> _moduleOrder = new List<string>();
        private readonly List<LifecycleEventRecord> _events = new List<LifecycleEventRecord>();
        private readonly DateTime _startedUtc = DateTime.UtcNow;
        private Dictionary<string, object> _lastHardware;
        private Dictionary<string, object> _lastModelsIndex;
        private int _leaseSeq = 0;
        private int _snapSeq = 0;
        private int _eventSeq = 0;
        private int _reaperBusy = 0;
        private Timer _reaperTimer;

        private static bool IsValidJarvisRoot(string dir)
        {
            if (string.IsNullOrWhiteSpace(dir) || !Directory.Exists(dir)) return false;
            return Directory.Exists(Path.Combine(dir, "modules")) ||
                   Directory.Exists(Path.Combine(dir, "models")) ||
                   Directory.Exists(Path.Combine(dir, "core"));
        }

        public CoreDaemon(string jarvisRoot, string coreRoot, int port)
        {
            _coreRoot = coreRoot;
            if (!IsValidJarvisRoot(jarvisRoot))
            {
                jarvisRoot = Directory.GetParent(coreRoot).FullName;
            }
            _jarvisRoot = jarvisRoot;
            bool isMultiModule = Directory.Exists(Path.Combine(_jarvisRoot, "modules")) ||
                                 Directory.Exists(Path.Combine(_jarvisRoot, "Portable_Agentic-dev-kit"));
            string kitDefaultWs = Path.Combine(_jarvisRoot, "workspace");
            _modelsRoot = Path.Combine(_jarvisRoot, "models");
            _workspacesRoot = isMultiModule ? Path.Combine(_jarvisRoot, "workspaces") : kitDefaultWs;
            _port = port;
            _stateDir = Path.Combine(_coreRoot, "state");
            _logsDir = Path.Combine(_coreRoot, "logs");
            _logPath = Path.Combine(_logsDir, "core.log");
            Directory.CreateDirectory(_stateDir);
            Directory.CreateDirectory(_logsDir);
            Directory.CreateDirectory(_workspacesRoot);
        }

        private void Log(string msg)
        {
            string line = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss.fff") + " " + msg;
            lock (_logLock)
            {
                try { File.AppendAllText(_logPath, line + Environment.NewLine, new UTF8Encoding(false)); } catch { }
            }
        }

        private void WriteStateJson(string fileName, object obj)
        {
            try
            {
                var path = Path.Combine(_stateDir, fileName);
                File.WriteAllText(path, JsonUtil.Serialize(obj), new UTF8Encoding(false));
            }
            catch { }
        }

        private void PersistLeasesLocked()
        {
            var list = new List<Dictionary<string, object>>();
            foreach (var l in _leases) list.Add(l.ToDict());
            WriteStateJson("leases.json", new Dictionary<string, object>
            {
                { "updated_utc", DateTime.UtcNow.ToString("o") },
                { "count", list.Count },
                { "leases", list }
            });
        }

        private void PersistSnapshotsLocked()
        {
            var list = new List<Dictionary<string, object>>();
            foreach (var s in _snapshots) list.Add(s.ToDict());
            WriteStateJson("runtime_snapshots.json", new Dictionary<string, object>
            {
                { "updated_utc", DateTime.UtcNow.ToString("o") },
                { "count", list.Count },
                { "snapshots", list }
            });
        }

        private void RestorePersistedStateAtBoot()
        {
            lock (_lock)
            {
                try
                {
                    string lp = Path.Combine(_stateDir, "leases.json");
                    if (File.Exists(lp))
                    {
                        var parsed = JsonUtil.TryParseAny(File.ReadAllText(lp, Encoding.UTF8)) as Dictionary<string, object>;
                        var arr = parsed != null && parsed.ContainsKey("leases") ? parsed["leases"] as System.Collections.IEnumerable : null;
                        if (arr != null)
                        {
                            foreach (var item in arr)
                            {
                                var ld = item as Dictionary<string, object>;
                                if (ld == null) continue;
                                int pid = JsonUtil.GetInt(ld, "worker_pid", 0);
                                if (pid > 0 && !IsProcessAlive(pid)) continue;
                                var rec = new LeaseRecord
                                {
                                    LeaseId = JsonUtil.GetStr(ld, "lease_id"),
                                    Module = JsonUtil.GetStr(ld, "module"),
                                    Engine = JsonUtil.GetStr(ld, "engine"),
                                    Model = JsonUtil.GetStr(ld, "model"),
                                    BaseModel = JsonUtil.GetStr(ld, "base_model"),
                                    Domain = JsonUtil.GetStr(ld, "domain"),
                                    ModelsDir = JsonUtil.GetStr(ld, "models_dir"),
                                    ModelPath = JsonUtil.GetStr(ld, "model_path"),
                                    Port = JsonUtil.GetInt(ld, "port", 0),
                                    EndpointUrl = JsonUtil.GetStr(ld, "endpoint_url"),
                                    WorkerPid = pid,
                                    NumCtx = JsonUtil.GetInt(ld, "num_ctx", 0),
                                    KvCacheType = JsonUtil.GetStr(ld, "kv_cache_type"),
                                    FlashAttention = JsonUtil.GetBool(ld, "flash_attention", true),
                                    FitOff = JsonUtil.GetBool(ld, "fit_off", false),
                                    ExecutionMode = JsonUtil.GetStr(ld, "execution_mode", "gpu"),
                                    RuntimeTierReason = JsonUtil.GetStr(ld, "runtime_tier_reason", ""),
                                    NumParallel = JsonUtil.GetInt(ld, "num_parallel", 1),
                                    VramEstMb = JsonUtil.GetInt(ld, "vram_est_mb", 0),
                                    RamEstMb = JsonUtil.GetInt(ld, "ram_est_mb", 0),
                                    ActualVramMb = JsonUtil.GetInt(ld, "actual_vram_mb", 0),
                                    ActualRamMb = JsonUtil.GetInt(ld, "actual_ram_mb", 0),
                                    PeakVramMb = JsonUtil.GetInt(ld, "peak_vram_mb", 0),
                                    PeakRamMb = JsonUtil.GetInt(ld, "peak_ram_mb", 0),
                                    Priority = JsonUtil.GetInt(ld, "priority", 50),
                                    Exclusive = JsonUtil.GetBool(ld, "exclusive", false),
                                    ProtectedP0 = JsonUtil.GetBool(ld, "protected_p0", false),
                                    Restorable = JsonUtil.GetBool(ld, "restorable", false),
                                    UnloadUrl = JsonUtil.GetStr(ld, "unload_url"),
                                    CreatedUtc = DateTime.UtcNow,
                                    LastHeartbeatUtc = DateTime.UtcNow,
                                    TtlSec = JsonUtil.GetInt(ld, "ttl_sec", 600),
                                    Status = "recovered"
                                };
                                int seqNum;
                                if (rec.LeaseId.StartsWith("lease-") && int.TryParse(rec.LeaseId.Substring(6), out seqNum))
                                {
                                    if (seqNum > _leaseSeq) _leaseSeq = seqNum;
                                }
                                if (pid > 0) _leases.Add(rec);
                            }
                            PersistLeasesLocked();
                        }
                    }
                }
                catch { }
                try
                {
                    string sp = Path.Combine(_stateDir, "runtime_snapshots.json");
                    if (File.Exists(sp))
                    {
                        var parsed = JsonUtil.TryParseAny(File.ReadAllText(sp, Encoding.UTF8)) as Dictionary<string, object>;
                        var arr = parsed != null && parsed.ContainsKey("snapshots") ? parsed["snapshots"] as System.Collections.IEnumerable : null;
                        if (arr != null)
                        {
                            foreach (var item in arr)
                            {
                                var sd = item as Dictionary<string, object>;
                                if (sd == null) continue;
                                var srec = new RuntimeSnapshotRecord
                                {
                                    SnapshotId = JsonUtil.GetStr(sd, "snapshot_id"),
                                    TriggerLeaseId = JsonUtil.GetStr(sd, "trigger_lease_id"),
                                    TriggerModule = JsonUtil.GetStr(sd, "trigger_module"),
                                    Status = JsonUtil.GetStr(sd, "status", "saved"),
                                    CreatedUtc = DateTime.UtcNow
                                };
                                var sItems = sd.ContainsKey("items") ? sd["items"] as System.Collections.IEnumerable : null;
                                if (sItems != null)
                                {
                                    foreach (var rawIt in sItems)
                                    {
                                        var idict = rawIt as Dictionary<string, object>;
                                        if (idict == null) continue;
                                        srec.Items.Add(new SnapshotItem
                                        {
                                            Module = JsonUtil.GetStr(idict, "module"),
                                            Engine = JsonUtil.GetStr(idict, "engine"),
                                            Model = JsonUtil.GetStr(idict, "model"),
                                            Domain = JsonUtil.GetStr(idict, "domain"),
                                            ModelsDir = JsonUtil.GetStr(idict, "models_dir"),
                                            NumCtx = JsonUtil.GetInt(idict, "num_ctx", 0),
                                            KvCacheType = JsonUtil.GetStr(idict, "kv_cache_type", "q8_0"),
                                            FlashAttention = JsonUtil.GetBool(idict, "flash_attention", true),
                                            NumParallel = JsonUtil.GetInt(idict, "num_parallel", 1),
                                            VramEstMb = JsonUtil.GetInt(idict, "vram_est_mb", 0),
                                            RamEstMb = JsonUtil.GetInt(idict, "ram_est_mb", 0),
                                            Priority = JsonUtil.GetInt(idict, "priority", 50),
                                            TtlSec = JsonUtil.GetInt(idict, "ttl_sec", 600)
                                        });
                                    }
                                }
                                int snapSeqNum;
                                if (srec.SnapshotId.StartsWith("snap-") && int.TryParse(srec.SnapshotId.Substring(5), out snapSeqNum))
                                {
                                    if (snapSeqNum > _snapSeq) _snapSeq = snapSeqNum;
                                }
                                if (!string.IsNullOrEmpty(srec.SnapshotId)) _snapshots.Add(srec);
                            }
                        }
                    }
                }
                catch { }
            }
        }

        private void ComputeCommittedBudgetsLocked(out int committedVramMb, out int unallocatedVramMb, out int committedRamMb, out int unallocatedRamMb)
        {
            committedVramMb = 0;
            unallocatedVramMb = 0;
            committedRamMb = 0;
            unallocatedRamMb = 0;
            foreach (var l in _leases)
            {
                int vUsed = Math.Max(l.VramEstMb, l.ActualVramMb);
                committedVramMb += vUsed;
                unallocatedVramMb += Math.Max(0, l.VramEstMb - l.ActualVramMb);
                int rUsed = Math.Max(l.RamEstMb, l.ActualRamMb);
                committedRamMb += rUsed;
                unallocatedRamMb += Math.Max(0, l.RamEstMb - l.ActualRamMb);
            }
        }

        public Dictionary<string, object> RefreshHardware()
        {
            var hw = HardwareProbe.Probe(_coreRoot, _jarvisRoot);
            lock (_lock)
            {
                PruneDeadOrExpiredLocked();
                int commVram, unallocVram, commRam, unallocRam;
                ComputeCommittedBudgetsLocked(out commVram, out unallocVram, out commRam, out unallocRam);
                int freeVram = JsonUtil.GetInt(hw, "free_vram_mb", 0);
                int freeRam = JsonUtil.GetInt(hw, "free_ram_mb", 0);
                hw["committed_vram_mb"] = commVram;
                hw["committed_ram_mb"] = commRam;
                hw["effective_free_vram_mb"] = Math.Max(0, freeVram - unallocVram);
                hw["effective_free_ram_mb"] = Math.Max(0, freeRam - unallocRam);
                hw["active_leases_count"] = _leases.Count;
                _lastHardware = hw;
            }
            WriteStateJson("hardware.json", hw);
            return hw;
        }

        public Dictionary<string, object> GetToolchain()
        {
            string uvExe = Path.Combine(_coreRoot, "toolchain", "uv.exe");
            string bunExe = Path.Combine(_coreRoot, "toolchain", "bun", "bun.exe");
            string ffmpegExe = Path.Combine(_coreRoot, "tools", "ffmpeg.exe");
            if (!File.Exists(ffmpegExe))
            {
                string venvFfmpeg = Path.Combine(_jarvisRoot, "modules", "audio-engine", ".venv", "Lib", "site-packages", "imageio_ffmpeg", "binaries", "ffmpeg-win-x86_64-v7.1.exe");
                if (File.Exists(venvFfmpeg)) ffmpegExe = venvFfmpeg;
                else ffmpegExe = "";
            }
            return new Dictionary<string, object>
            {
                { "ok", true },
                { "jarvis_root", _jarvisRoot },
                { "core_root", _coreRoot },
                { "uv_exe", uvExe },
                { "uv_ok", File.Exists(uvExe) },
                { "bun_exe", bunExe },
                { "bun_ok", File.Exists(bunExe) },
                { "python_install_dir", Path.Combine(_coreRoot, "toolchain", "python") },
                { "uv_cache_dir", Path.Combine(_coreRoot, "cache", "uv") },
                { "hf_home", Path.Combine(_coreRoot, "cache", "hf") },
                { "torch_home", Path.Combine(_coreRoot, "cache", "torch") },
                { "ollama_exe", Path.Combine(_coreRoot, "runtime", "ollama", "ollama.exe") },
                { "llama_server_exe", Path.Combine(_coreRoot, "runtime", "ollama", "lib", "ollama", "llama-server.exe") },
                { "sqlite3_exe", Path.Combine(_coreRoot, "tools", "sqlite3.exe") },
                { "ripgrep_exe", Path.Combine(_coreRoot, "tools", "rg.exe") },
                { "ffmpeg_exe", ffmpegExe },
                { "ffmpeg_ok", !string.IsNullOrEmpty(ffmpegExe) }
            };
        }

        public Dictionary<string, object> RescanModels()
        {
            var idx = ModelScanner.ScanWorkspace(_jarvisRoot, _coreRoot);
            lock (_lock) { _lastModelsIndex = idx; }
            WriteStateJson("models_index.json", idx);
            return idx;
        }

        private static bool IsProcessAlive(int pid)
        {
            if (pid <= 0) return false;
            try
            {
                using (var p = Process.GetProcessById(pid))
                {
                    return !p.HasExited;
                }
            }
            catch { return false; }
        }

        private static bool IsTcpListening(int port)
        {
            if (port <= 0) return false;
            try
            {
                using (var client = new TcpClient())
                {
                    var res = client.BeginConnect("127.0.0.1", port, null, null);
                    bool ok = res.AsyncWaitHandle.WaitOne(TimeSpan.FromMilliseconds(250));
                    if (!ok) return false;
                    client.EndConnect(res);
                    return true;
                }
            }
            catch { return false; }
        }

        private int AllocateFreePort(HashSet<int> reserved)
        {
            for (int p = 11451; p <= 11489; p++)
            {
                if (reserved.Contains(p)) continue;
                if (!IsTcpListening(p)) return p;
            }
            throw new InvalidOperationException("No free worker ports available in range 11451-11489.");
        }

        private void StopWorkerPid(int pid, string reason)
        {
            if (pid <= 0 || pid == Process.GetCurrentProcess().Id) return;
            try
            {
                using (var p = Process.GetProcessById(pid))
                {
                    if (p.HasExited) return;
                    Log("Stopping worker PID=" + pid + " (" + reason + ")");
                }
                var psi = new ProcessStartInfo
                {
                    FileName = "taskkill.exe",
                    Arguments = "/F /T /PID " + pid,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    RedirectStandardOutput = true,
                    RedirectStandardError = true
                };
                using (var tk = Process.Start(psi)) { tk.WaitForExit(4000); }
            }
            catch { }
        }

        private void PruneDeadOrExpiredLocked()
        {
            var now = DateTime.UtcNow;
            var toRemove = new List<LeaseRecord>();
            foreach (var l in _leases)
            {
                if (l.WorkerPid > 0 && !IsProcessAlive(l.WorkerPid))
                {
                    toRemove.Add(l);
                    continue;
                }
                if (l.TtlSec > 0 && (now - l.LastHeartbeatUtc).TotalSeconds > l.TtlSec)
                {
                    toRemove.Add(l);
                }
            }
            foreach (var l in toRemove)
            {
                _leases.Remove(l);
                CooperativeUnload(l, "expired_or_dead");
                if (l.WorkerPid > 0 && !AnyOtherLeaseUsesPidLocked(l.WorkerPid, l.LeaseId))
                {
                    StopWorkerPid(l.WorkerPid, "expired_or_dead");
                }
                RecordEvent("lease_expire", l.Module, "Lease expired or dead: " + l.LeaseId + " (" + l.Model + ")", new Dictionary<string, object> { { "lease_id", l.LeaseId }, { "model", l.Model ?? "" } });
            }
            if (toRemove.Count > 0) PersistLeasesLocked();
        }

        private bool AnyOtherLeaseUsesPidLocked(int pid, string excludeLeaseId)
        {
            foreach (var l in _leases)
            {
                if (l.LeaseId != excludeLeaseId && l.WorkerPid == pid) return true;
            }
            return false;
        }

        private Dictionary<string, object> ResolveModelEntry(string requestedModel, string domainHint, string explicitModelsDir)
        {
            Dictionary<string, object> idx;
            lock (_lock) { idx = _lastModelsIndex; }
            if (idx == null) idx = RescanModels();

            var models = idx["models"] as List<Dictionary<string, object>>;
            if (models == null) models = new List<Dictionary<string, object>>();

            string req = (requestedModel ?? "").Trim();
            string baseReq = Regex.Replace(req, @"-think$", "", RegexOptions.IgnoreCase);

            // Exact id match (e.g. "agentic-coding/qwen3.5:9b")
            foreach (var m in models)
            {
                if (string.Equals(JsonUtil.GetStr(m, "id"), baseReq, StringComparison.OrdinalIgnoreCase))
                    return m;
            }
            // Domain + tag match (with audio <-> audio-engine alias)
            if (!string.IsNullOrWhiteSpace(domainHint))
            {
                string altDomain = string.Equals(domainHint, "audio", StringComparison.OrdinalIgnoreCase)
                    ? "audio-engine"
                    : domainHint;
                foreach (var m in models)
                {
                    string mDom = JsonUtil.GetStr(m, "domain");
                    if ((string.Equals(mDom, domainHint, StringComparison.OrdinalIgnoreCase) ||
                         string.Equals(mDom, altDomain, StringComparison.OrdinalIgnoreCase)) &&
                        string.Equals(JsonUtil.GetStr(m, "tag"), baseReq, StringComparison.OrdinalIgnoreCase))
                        return m;
                }
            }
            // Any domain tag match
            foreach (var m in models)
            {
                if (string.Equals(JsonUtil.GetStr(m, "tag"), baseReq, StringComparison.OrdinalIgnoreCase))
                    return m;
            }
            // Explicit models_dir fallback
            if (!string.IsNullOrWhiteSpace(explicitModelsDir) && Directory.Exists(explicitModelsDir))
            {
                return new Dictionary<string, object>
                {
                    { "id", (domainHint ?? "custom") + "/" + baseReq },
                    { "tag", baseReq },
                    { "domain", domainHint ?? "custom" },
                    { "format", "ollama" },
                    { "engine_hint", "ollama" },
                    { "ollama_models_dir", Path.GetFullPath(explicitModelsDir) },
                    { "path", "" },
                    { "size_bytes", 0L },
                    { "size_gb", 6.0 },
                    { "vram_est_mb", 5500 }
                };
            }
            return null;
        }

        private static string TryHttpGet(string url, int timeoutMs)
        {
            try
            {
                var req = (HttpWebRequest)WebRequest.Create(url);
                req.Method = "GET";
                req.Timeout = timeoutMs;
                req.Proxy = null;
                using (var resp = (HttpWebResponse)req.GetResponse())
                using (var sr = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
                {
                    return sr.ReadToEnd();
                }
            }
            catch { return null; }
        }

        private static string TryHttpPost(string url, string jsonBody, int timeoutMs)
        {
            try
            {
                var req = (HttpWebRequest)WebRequest.Create(url);
                req.Method = "POST";
                req.Timeout = timeoutMs;
                req.Proxy = null;
                byte[] b = Encoding.UTF8.GetBytes(jsonBody ?? "{}");
                req.ContentType = "application/json; charset=utf-8";
                req.ContentLength = b.Length;
                using (var s = req.GetRequestStream()) s.Write(b, 0, b.Length);
                using (var resp = (HttpWebResponse)req.GetResponse())
                using (var sr = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
                {
                    return sr.ReadToEnd();
                }
            }
            catch { return null; }
        }

        private void CooperativeUnload(LeaseRecord rec, string reason)
        {
            if (rec == null) return;
            if (!string.IsNullOrWhiteSpace(rec.UnloadUrl))
            {
                Log("Requesting cooperative unload on " + rec.UnloadUrl + " for lease=" + rec.LeaseId + " (" + reason + ")");
                TryHttpPost(rec.UnloadUrl, JsonUtil.Serialize(new Dictionary<string, object>
                {
                    { "lease_id", rec.LeaseId },
                    { "model", rec.Model ?? "" },
                    { "reason", reason }
                }), 3000);
            }
            else if (string.Equals(rec.Engine, "ollama", StringComparison.OrdinalIgnoreCase) && !string.IsNullOrWhiteSpace(rec.EndpointUrl) && (!string.IsNullOrWhiteSpace(rec.BaseModel) || !string.IsNullOrWhiteSpace(rec.Model)))
            {
                string unloadModel = !string.IsNullOrWhiteSpace(rec.BaseModel) ? rec.BaseModel : rec.Model;
                Log("Requesting Ollama keep_alive=0 unload on " + rec.EndpointUrl + " model=" + unloadModel + " (" + reason + ")");
                TryHttpPost(rec.EndpointUrl.TrimEnd('/') + "/api/generate", JsonUtil.Serialize(new Dictionary<string, object>
                {
                    { "model", unloadModel },
                    { "keep_alive", 0 }
                }), 2500);
            }
        }

        private Process StartLoggedProcess(string exe, string args, string workDir, Dictionary<string, string> envVars, string logFilePath)
        {
            var psi = new ProcessStartInfo
            {
                FileName = exe,
                Arguments = args,
                WorkingDirectory = workDir,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true
            };
            if (envVars != null)
            {
                foreach (var kv in envVars) psi.EnvironmentVariables[kv.Key] = kv.Value;
            }

            var proc = new Process { StartInfo = psi };
            object fileLock = new object();
            proc.OutputDataReceived += (s, e) =>
            {
                if (e.Data == null) return;
                lock (fileLock)
                {
                    try { File.AppendAllText(logFilePath, "[OUT] " + e.Data + Environment.NewLine, new UTF8Encoding(false)); } catch { }
                }
            };
            proc.ErrorDataReceived += (s, e) =>
            {
                if (e.Data == null) return;
                lock (fileLock)
                {
                    try { File.AppendAllText(logFilePath, "[ERR] " + e.Data + Environment.NewLine, new UTF8Encoding(false)); } catch { }
                }
            };
            proc.Start();
            proc.BeginOutputReadLine();
            proc.BeginErrorReadLine();
            return proc;
        }

        /// <summary>
        /// Lease a runtime. Extra options for model serving (so modules never run Ollama themselves):
        ///   gguf_path  raw .gguf to import once into models_dir under `model`
        ///   preload    load the model into VRAM (keep_alive=-1) after the lease is granted,
        ///              then report actual VRAM/RAM use; result under "preload"
        /// </summary>
        public Dictionary<string, object> AcquireRuntime(Dictionary<string, object> body)
        {
            var res = AcquireRuntimeCore(body);
            if (JsonUtil.GetBool(body, "preload", false) && JsonUtil.GetBool(res, "ok", false) &&
                string.Equals(JsonUtil.GetStr(res, "engine"), "ollama", StringComparison.OrdinalIgnoreCase))
            {
                // Runs outside _lock so other modules are not blocked while weights load.
                res["preload"] = PreloadOllamaModel(res);
            }
            return res;
        }

        private static bool OllamaStoreHasModel(string modelsDir, string tag)
        {
            if (string.IsNullOrWhiteSpace(modelsDir) || string.IsNullOrWhiteSpace(tag)) return false;
            string t = Regex.Replace(tag.Trim(), @"-think$", "", RegexOptions.IgnoreCase);
            string name = t, ver = "latest";
            int c = t.LastIndexOf(':');
            if (c > 0) { name = t.Substring(0, c); ver = t.Substring(c + 1); }
            foreach (var sub in new[] { Path.Combine("manifests", "registry.ollama.ai", "library"), Path.Combine("manifests-v2", "ollama.com", "library") })
            {
                if (File.Exists(Path.Combine(Path.Combine(Path.Combine(modelsDir, sub), name), ver))) return true;
            }
            return false;
        }

        private Dictionary<string, object> PreloadOllamaModel(Dictionary<string, object> res)
        {
            string ep = JsonUtil.GetStr(res, "endpoint_url").TrimEnd('/');
            string model = JsonUtil.GetStr(res, "base_model", JsonUtil.GetStr(res, "model"));
            int ctx = JsonUtil.GetInt(res, "num_ctx", 0);
            string leaseId = JsonUtil.GetStr(res, "lease_id");
            var outp = new Dictionary<string, object>();
            var sw = Stopwatch.StartNew();
            string r = TryHttpPost(ep + "/api/generate", JsonUtil.Serialize(new Dictionary<string, object>
            {
                { "model", model },
                { "prompt", "" },
                { "keep_alive", -1 },
                { "options", new Dictionary<string, object> { { "num_ctx", ctx } } }
            }), 300000);
            sw.Stop();
            outp["ok"] = r != null;
            outp["load_sec"] = Math.Round(sw.Elapsed.TotalSeconds, 1);
            if (r == null) outp["error"] = "Model warm-up failed; see core/logs/worker_" + leaseId + ".log";

            long size = 0, sizeVram = 0;
            var ps = JsonUtil.ParseObject(TryHttpGet(ep + "/api/ps", 5000) ?? "{}");
            var models = ps != null && ps.ContainsKey("models") ? ps["models"] as System.Collections.IEnumerable : null;
            if (models != null)
            {
                foreach (var o in models)
                {
                    var m = o as Dictionary<string, object>;
                    if (m == null) continue;
                    try { size = Convert.ToInt64(m["size"]); sizeVram = Convert.ToInt64(m["size_vram"]); } catch { }
                    break;
                }
            }
            int sizeMb = (int)(size / (1024 * 1024));
            int vramMb = (int)(sizeVram / (1024 * 1024));
            outp["size_mb"] = sizeMb;
            outp["vram_mb"] = vramMb;
            outp["gpu_pct"] = sizeMb > 0 ? (int)Math.Round(100.0 * vramMb / sizeMb) : 0;
            lock (_lock)
            {
                foreach (var l in _leases)
                {
                    if (l.LeaseId != leaseId) continue;
                    l.ActualVramMb = vramMb;
                    if (vramMb > l.PeakVramMb) l.PeakVramMb = vramMb;
                    l.ActualRamMb = Math.Max(0, sizeMb - vramMb);
                    l.LastHeartbeatUtc = DateTime.UtcNow;
                    PersistLeasesLocked();
                    break;
                }
            }
            Log("Preloaded " + model + " on " + ep + " in " + outp["load_sec"] + "s (vram=" + vramMb + "MB of " + sizeMb + "MB)");
            return outp;
        }

        private Dictionary<string, object> AcquireRuntimeCore(Dictionary<string, object> body)
        {
            string module = JsonUtil.GetStr(body, "module", "unknown");
            string engine = JsonUtil.GetStr(body, "engine", "ollama").ToLowerInvariant();
            string requestedModel = JsonUtil.GetStr(body, "model", "");
            string domain = JsonUtil.GetStr(body, "domain", "");
            string explicitModelsDir = JsonUtil.GetStr(body, "models_dir", "");
            int reqCtx = JsonUtil.GetInt(body, "num_ctx", 0);
            string kvType = JsonUtil.GetStr(body, "kv_cache_type", "q8_0");
            bool flashAttn = !body.ContainsKey("flash_attention") || JsonUtil.GetBool(body, "flash_attention", true);
            int reqParallel = JsonUtil.GetInt(body, "num_parallel", 0);
            bool exclusive = JsonUtil.GetBool(body, "exclusive", false);
            int priority = JsonUtil.GetInt(body, "priority", 50);
            bool protectedP0 = JsonUtil.GetBool(body, "protected_p0", priority >= 90);
            int reqVramEstMb = JsonUtil.GetInt(body, "vram_est_mb", 0);
            int reqRamEstMb = JsonUtil.GetInt(body, "ram_est_mb", 0);
            bool hasExplicitMinRam = body.ContainsKey("min_ram_mb") && JsonUtil.GetInt(body, "min_ram_mb", 0) > 0;
            int minRamMb = JsonUtil.GetInt(body, "min_ram_mb", reqRamEstMb);
            int reqWorkerPid = JsonUtil.GetInt(body, "worker_pid", 0);
            int reqPort = JsonUtil.GetInt(body, "port", 0);
            string reqEndpointUrl = JsonUtil.GetStr(body, "endpoint_url", "");
            string reqUnloadUrl = JsonUtil.GetStr(body, "unload_url", "");
            bool restorable = body.ContainsKey("restorable") ? JsonUtil.GetBool(body, "restorable", true) : (engine == "ollama" || engine == "llama-server" || engine == "managed-worker");
            int ttlSec = Math.Max(5, JsonUtil.GetInt(body, "ttl_sec", 600));

            string runtimePreference = JsonUtil.GetStr(body, "runtime_preference", "auto").Trim().ToLowerInvariant();
            bool requireGpu = JsonUtil.GetBool(body, "require_gpu", false) || runtimePreference == "gpu";
            bool allowGpuCpuOffload = !body.ContainsKey("allow_gpu_cpu_offload") || JsonUtil.GetBool(body, "allow_gpu_cpu_offload", true);
            bool isLlmEngine = (engine == "ollama" || engine == "llama-server");
            bool allowCpuFallback = body.ContainsKey("allow_cpu_fallback")
                ? JsonUtil.GetBool(body, "allow_cpu_fallback", true)
                : (isLlmEngine && !exclusive && !requireGpu);
            int waitTimeoutSec = Math.Max(0, Math.Min(120, JsonUtil.GetInt(body, "wait_timeout_sec", runtimePreference == "wait" ? 30 : 0)));

            var hw = RefreshHardware();
            double totalRamGb = JsonUtil.GetDouble(hw, "total_ram_gb", 16.0);
            double totalRamMb = JsonUtil.GetDouble(hw, "total_ram_mb", 16384.0);
            double freeRamGb = JsonUtil.GetDouble(hw, "free_ram_gb", 8.0);
            int freeRamMb = JsonUtil.GetInt(hw, "free_ram_mb", 8192);
            long freePfMb = (long)JsonUtil.GetDouble(hw, "free_pagefile_mb", 8192.0);
            double totalVramGb = JsonUtil.GetDouble(hw, "total_vram_gb", 0.0);
            int totalVramMb = JsonUtil.GetInt(hw, "total_vram_mb", 0);
            int freeVramMb = JsonUtil.GetInt(hw, "free_vram_mb", 0);
            bool gpuFound = JsonUtil.GetBool(hw, "nvidia_gpu_found", false);

            var resolved = ResolveModelEntry(requestedModel, domain, explicitModelsDir);

            // A raw .gguf for an external store: import it into models_dir on first use.
            string ggufPath = JsonUtil.GetStr(body, "gguf_path", "");
            if (engine == "ollama" && !string.IsNullOrWhiteSpace(ggufPath) && !string.IsNullOrWhiteSpace(explicitModelsDir))
            {
                explicitModelsDir = Path.GetFullPath(explicitModelsDir);
                Directory.CreateDirectory(explicitModelsDir);
                if (!OllamaStoreHasModel(explicitModelsDir, requestedModel))
                {
                    ggufPath = Path.GetFullPath(ggufPath);
                    if (!File.Exists(ggufPath)) throw new FileNotFoundException("GGUF not found: " + ggufPath);
                    long gBytes = new FileInfo(ggufPath).Length;
                    string baseTag = Regex.Replace(requestedModel.Trim(), @"-think$", "", RegexOptions.IgnoreCase);
                    resolved = new Dictionary<string, object>
                    {
                        { "id", (string.IsNullOrWhiteSpace(domain) ? "custom" : domain) + "/" + baseTag },
                        { "tag", baseTag },
                        { "domain", string.IsNullOrWhiteSpace(domain) ? "custom" : domain },
                        { "format", "gguf" },
                        { "engine_hint", "ollama" },
                        { "ollama_models_dir", explicitModelsDir },
                        { "path", ggufPath },
                        { "size_bytes", gBytes },
                        { "size_gb", Math.Round(gBytes / 1073741824.0, 2) },
                        { "vram_est_mb", 5500 }
                    };
                    Log("Will import GGUF " + ggufPath + " as " + baseTag + " into " + explicitModelsDir);
                }
            }

            if (engine != "gpu-slot" && engine != "managed-worker" && resolved == null)
            {
                // Rescan once in case new models were dropped into models/
                RescanModels();
                resolved = ResolveModelEntry(requestedModel, domain, explicitModelsDir);
                if (resolved == null)
                {
                    throw new InvalidOperationException("Model not found in core models/ index: " + requestedModel +
                        (string.IsNullOrEmpty(domain) ? "" : " (domain=" + domain + ")"));
                }
            }

            string baseModel = resolved != null ? JsonUtil.GetStr(resolved, "tag", requestedModel) : requestedModel;
            string modelsDir = resolved != null ? JsonUtil.GetStr(resolved, "ollama_models_dir", explicitModelsDir) : explicitModelsDir;
            string modelPath = resolved != null ? JsonUtil.GetStr(resolved, "path", "") : "";
            string resolvedDomain = resolved != null ? JsonUtil.GetStr(resolved, "domain", domain) : domain;
            double modelSizeGb = resolved != null ? JsonUtil.GetDouble(resolved, "size_gb", 6.0) : 6.0;
            int baseVramEstMb = body.ContainsKey("vram_est_mb")
                ? Math.Max(0, reqVramEstMb)
                : (resolved != null ? JsonUtil.GetInt(resolved, "vram_est_mb", 5000) : ((engine == "gpu-slot" || engine == "managed-worker") ? 0 : 5000));

            int numCtx = reqCtx > 0 ? reqCtx : HardwareProbe.ComputeAdaptiveContext(totalRamGb, freeRamGb, totalVramGb, modelSizeGb, requestedModel);
            int numParallel = reqParallel > 0 ? reqParallel : (totalVramGb >= 16.0 ? 2 : 1);

            int waitedSec = 0;
            if (isLlmEngine && waitTimeoutSec > 0 && runtimePreference != "cpu_ram" && gpuFound && totalVramMb > 0)
            {
                var waitDeadline = DateTime.UtcNow.AddSeconds(waitTimeoutSec);
                while (DateTime.UtcNow < waitDeadline)
                {
                    bool gpuBlockedNow = false;
                    lock (_lock)
                    {
                        PruneDeadOrExpiredLocked();
                        int cv, uv, cr, ur;
                        ComputeCommittedBudgetsLocked(out cv, out uv, out cr, out ur);
                        int effVramNow = Math.Max(0, freeVramMb - uv);
                        foreach (var l in _leases)
                        {
                            if ((l.ProtectedP0 || l.Priority > priority) &&
                                (l.VramEstMb > 0 || l.ActualVramMb > 0 || string.Equals(l.Engine, "gpu-slot", StringComparison.OrdinalIgnoreCase)))
                            {
                                gpuBlockedNow = true;
                                break;
                            }
                        }
                        int minNeededVram = requireGpu ? (baseVramEstMb + 256) : 1400;
                        if (!gpuBlockedNow && effVramNow >= minNeededVram)
                        {
                            break;
                        }
                    }
                    Thread.Sleep(1000);
                    waitedSec++;
                    hw = RefreshHardware();
                    freeRamMb = JsonUtil.GetInt(hw, "free_ram_mb", freeRamMb);
                    freeVramMb = JsonUtil.GetInt(hw, "free_vram_mb", freeVramMb);
                    freePfMb = (long)JsonUtil.GetDouble(hw, "free_pagefile_mb", freePfMb);
                }
            }

            var evictedIds = new List<string>();

            lock (_lock)
            {
                PruneDeadOrExpiredLocked();

                int commVram, unallocVram, commRam, unallocRam;
                ComputeCommittedBudgetsLocked(out commVram, out unallocVram, out commRam, out unallocRam);
                int effectiveFreeVramMb = Math.Max(0, freeVramMb - unallocVram);
                int effectiveFreeRamMb = Math.Max(0, freeRamMb - unallocRam);

                string executionMode = "gpu";
                string runtimeTierReason = "";
                int vramEstMb = baseVramEstMb;
                int ramEstMb = reqRamEstMb;
                bool fitOff = false;
                string createdSnapshotId = "";

                if (!isLlmEngine)
                {
                    // Legacy admission & eviction for gpu-slot / managed-worker:
                    // - Use Windows-commit-aware RAM headroom so standby file cache doesn't trigger false evictions
                    // - Only evict victims from the constrained resource class (VRAM vs CPU RAM) with strictly lower priority (or external module)
                    long effectiveCommitMb = Math.Max((long)effectiveFreeRamMb, Math.Min(Math.Max(0L, freePfMb - 512L), (long)(totalRamMb * 0.85)));
                    bool needVramEvict = gpuFound && vramEstMb > 0 && vramEstMb > Math.Max(0, effectiveFreeVramMb - 256);
                    bool needRamEvict = minRamMb > 0 && (freeRamMb > 0 || freePfMb > 0) && minRamMb > effectiveCommitMb;
                    bool needEvict = exclusive || needVramEvict || needRamEvict;

                    if (needEvict && _leases.Count > 0)
                    {
                        foreach (var l in _leases)
                        {
                            if (l.ProtectedP0 && priority < l.Priority)
                            {
                                throw new LeaseConflictException(
                                    409,
                                    "busy_with_p0",
                                    string.Format("Active P0 session '{0}' (lease={1}, priority={2}) cannot be preempted by '{3}' (priority={4}).", l.Module, l.LeaseId, l.Priority, module, priority)
                                );
                            }
                        }

                        var victims = new List<LeaseRecord>();
                        foreach (var l in _leases)
                        {
                            if (l.ProtectedP0) continue;
                            if (exclusive)
                            {
                                victims.Add(l);
                                continue;
                            }
                            bool victimHoldsVram = l.VramEstMb > 0 || l.ActualVramMb > 0 || string.Equals(l.Engine, "gpu-slot", StringComparison.OrdinalIgnoreCase);
                            bool victimHoldsSigRam = l.ActualRamMb >= 256 || (l.RamEstMb >= 512 && !victimHoldsVram);
                            bool matchesConstrainedResource =
                                (needVramEvict && victimHoldsVram) ||
                                (needRamEvict && victimHoldsSigRam);
                            if (!matchesConstrainedResource) continue;
                            bool canPreempt = l.Priority < priority ||
                                (l.Priority == priority && !string.Equals(l.Module, module, StringComparison.OrdinalIgnoreCase));
                            if (canPreempt)
                            {
                                victims.Add(l);
                            }
                        }
                        if (victims.Count > 0 && exclusive)
                        {
                            var snap = new RuntimeSnapshotRecord
                            {
                                SnapshotId = "snap-" + (++_snapSeq).ToString("D4"),
                                TriggerLeaseId = "",
                                TriggerModule = module,
                                Status = "saved",
                                CreatedUtc = DateTime.UtcNow
                            };
                            foreach (var v in victims)
                            {
                                if (!v.Restorable) continue;
                                snap.Items.Add(new SnapshotItem
                                {
                                    Module = v.Module,
                                    Engine = v.Engine,
                                    Model = v.Model,
                                    Domain = v.Domain,
                                    ModelsDir = v.ModelsDir,
                                    NumCtx = v.NumCtx,
                                    KvCacheType = v.KvCacheType,
                                    FlashAttention = v.FlashAttention,
                                    NumParallel = v.NumParallel,
                                    VramEstMb = v.VramEstMb,
                                    RamEstMb = v.RamEstMb,
                                    Priority = v.Priority,
                                    TtlSec = v.TtlSec
                                });
                            }
                            if (snap.Items.Count > 0)
                            {
                                _snapshots.Add(snap);
                                createdSnapshotId = snap.SnapshotId;
                            }
                        }
                        foreach (var v in victims)
                        {
                            _leases.Remove(v);
                            evictedIds.Add(v.LeaseId);
                            CooperativeUnload(v, "evicted_for_" + module);
                            if (v.WorkerPid > 0 && !AnyOtherLeaseUsesPidLocked(v.WorkerPid, v.LeaseId))
                            {
                                StopWorkerPid(v.WorkerPid, "evicted_for_" + module);
                            }
                        }
                        if (victims.Count > 0)
                        {
                            PersistLeasesLocked();
                            Thread.Sleep(700);
                            hw = RefreshHardware();
                            freeRamMb = JsonUtil.GetInt(hw, "free_ram_mb", freeRamMb);
                            freeVramMb = JsonUtil.GetInt(hw, "free_vram_mb", freeVramMb);
                            freePfMb = (long)JsonUtil.GetDouble(hw, "free_pagefile_mb", freePfMb);
                            ComputeCommittedBudgetsLocked(out commVram, out unallocVram, out commRam, out unallocRam);
                            effectiveFreeVramMb = Math.Max(0, freeVramMb - unallocVram);
                            effectiveFreeRamMb = Math.Max(0, freeRamMb - unallocRam);
                            effectiveCommitMb = Math.Max((long)effectiveFreeRamMb, Math.Min(Math.Max(0L, freePfMb - 512L), (long)(totalRamMb * 0.85)));
                        }
                    }

                    if (gpuFound && totalVramMb > 0 && vramEstMb > 0 && vramEstMb > effectiveFreeVramMb)
                    {
                        throw new LeaseConflictException(
                            409,
                            "insufficient_vram",
                            string.Format("Insufficient free/uncommitted GPU VRAM for '{0}': requires {1} MB, effective available {2} MB.", module, vramEstMb, effectiveFreeVramMb)
                        );
                    }
                    if (minRamMb > 0 && (freeRamMb > 0 || freePfMb > 0) && minRamMb > effectiveCommitMb)
                    {
                        throw new LeaseConflictException(
                            409,
                            "insufficient_ram",
                            string.Format("Insufficient free system RAM/commit for '{0}': requires {1} MB, effective available {2} MB.", module, minRamMb, effectiveCommitMb)
                        );
                    }
                    executionMode = vramEstMb > 0 ? "gpu" : "cpu_ram";
                    runtimeTierReason = vramEstMb > 0 ? "GPU slot leased" : "CPU/RAM slot leased";
                }
                else
                {
                    // Intelligent 4-tier LLM runtime allocation: gpu -> gpu_cpu_offload -> cpu_ram (or error if require_gpu)
                    bool p0OccupyingGpu = false;
                    LeaseRecord p0GpuLease = null;
                    bool higherPriorityGpu = false;
                    foreach (var l in _leases)
                    {
                        bool usesGpu = l.VramEstMb > 0 || l.ActualVramMb > 0 || string.Equals(l.Engine, "gpu-slot", StringComparison.OrdinalIgnoreCase);
                        if (!usesGpu) continue;
                        if (l.ProtectedP0 && priority < l.Priority)
                        {
                            p0OccupyingGpu = true;
                            p0GpuLease = l;
                        }
                        else if (l.Priority > priority)
                        {
                            higherPriorityGpu = true;
                        }
                    }

                    // Fast-path: reuse an already-running warm Ollama worker before considering eviction or downgrading tier
                    if (engine == "ollama" && !exclusive)
                    {
                        foreach (var existing in _leases)
                        {
                            string exMode = existing.ExecutionMode ?? "gpu";
                            bool modeCompatible =
                                (runtimePreference == "auto" && (!p0OccupyingGpu || exMode == "cpu_ram")) ||
                                string.Equals(exMode, runtimePreference, StringComparison.OrdinalIgnoreCase);
                            if (existing.Engine == "ollama" &&
                                modeCompatible &&
                                string.Equals(existing.ModelsDir, modelsDir, StringComparison.OrdinalIgnoreCase) &&
                                existing.NumCtx == numCtx &&
                                string.Equals(existing.KvCacheType, kvType, StringComparison.OrdinalIgnoreCase) &&
                                existing.WorkerPid > 0 && IsProcessAlive(existing.WorkerPid) && IsTcpListening(existing.Port))
                            {
                                string reuseId = "lease-" + (++_leaseSeq).ToString("D4");
                                string reuseReason = "Reused warm Ollama worker (" + exMode + ")";
                                var reuseRec = new LeaseRecord
                                {
                                    LeaseId = reuseId,
                                    Module = module,
                                    Engine = engine,
                                    Model = string.IsNullOrWhiteSpace(requestedModel) ? baseModel : requestedModel,
                                    BaseModel = baseModel,
                                    Domain = resolvedDomain,
                                    ModelsDir = modelsDir,
                                    ModelPath = modelPath,
                                    Port = existing.Port,
                                    EndpointUrl = existing.EndpointUrl,
                                    WorkerPid = existing.WorkerPid,
                                    NumCtx = numCtx,
                                    KvCacheType = kvType,
                                    FlashAttention = flashAttn,
                                    FitOff = existing.FitOff,
                                    ExecutionMode = exMode,
                                    RuntimeTierReason = reuseReason,
                                    NumParallel = existing.NumParallel,
                                    VramEstMb = 0,
                                    RamEstMb = 0,
                                    Priority = priority,
                                    Exclusive = exclusive,
                                    ProtectedP0 = protectedP0,
                                    Restorable = restorable,
                                    UnloadUrl = reqUnloadUrl,
                                    CreatedUtc = DateTime.UtcNow,
                                    LastHeartbeatUtc = DateTime.UtcNow,
                                    TtlSec = ttlSec,
                                    Status = "active_reused"
                                };
                                _leases.Add(reuseRec);
                                PersistLeasesLocked();
                                Log("Reused warm Ollama worker on port " + existing.Port + " for module=" + module + " model=" + reuseRec.Model + " mode=" + exMode);
                                return new Dictionary<string, object>
                                {
                                    { "ok", true },
                                    { "reused", true },
                                    { "lease_id", reuseId },
                                    { "module", module },
                                    { "engine", engine },
                                    { "execution_mode", exMode },
                                    { "runtime_tier_reason", reuseReason },
                                    { "waited_sec", waitedSec },
                                    { "vram_est_mb", 0 },
                                    { "ram_est_mb", 0 },
                                    { "endpoint_url", reuseRec.EndpointUrl },
                                    { "port", reuseRec.Port },
                                    { "worker_pid", reuseRec.WorkerPid },
                                    { "model", reuseRec.Model },
                                    { "base_model", baseModel },
                                    { "domain", resolvedDomain },
                                    { "models_dir", modelsDir },
                                    { "num_ctx", numCtx },
                                    { "kv_cache_type", kvType },
                                    { "flash_attention", flashAttn },
                                    { "num_parallel", reuseRec.NumParallel },
                                    { "evicted_leases", evictedIds },
                                    { "snapshot_id", "" },
                                    { "hardware", RefreshHardware() }
                                };
                            }
                        }
                    }

                    // Evict lower-priority non-P0 leases only if we want GPU and VRAM is tight (or exclusive=true)
                    bool wantsGpu = runtimePreference != "cpu_ram" && gpuFound && totalVramMb > 0 && !p0OccupyingGpu;
                    bool needVramEvict = wantsGpu && baseVramEstMb > Math.Max(0, effectiveFreeVramMb - 256);
                    bool needRamEvict = minRamMb > 0 && minRamMb > Math.Max(0, effectiveFreeRamMb - 512);
                    if ((exclusive || needVramEvict || needRamEvict) && _leases.Count > 0)
                    {
                        if (exclusive && p0OccupyingGpu && p0GpuLease != null)
                        {
                            throw new LeaseConflictException(
                                409,
                                "busy_with_p0",
                                string.Format("Active P0 session '{0}' (lease={1}, priority={2}) cannot be preempted by '{3}' (priority={4}).", p0GpuLease.Module, p0GpuLease.LeaseId, p0GpuLease.Priority, module, priority),
                                new Dictionary<string, object> { { "suggested_fallback", "cpu_ram" }, { "waited_sec", waitedSec } }
                            );
                        }

                        var victims = new List<LeaseRecord>();
                        foreach (var l in _leases)
                        {
                            if (!l.ProtectedP0 && (exclusive || l.Priority <= priority))
                            {
                                victims.Add(l);
                            }
                        }
                        if (victims.Count > 0 && exclusive)
                        {
                            var snap = new RuntimeSnapshotRecord
                            {
                                SnapshotId = "snap-" + (++_snapSeq).ToString("D4"),
                                TriggerLeaseId = "",
                                TriggerModule = module,
                                Status = "saved",
                                CreatedUtc = DateTime.UtcNow
                            };
                            foreach (var v in victims)
                            {
                                if (!v.Restorable) continue;
                                snap.Items.Add(new SnapshotItem
                                {
                                    Module = v.Module,
                                    Engine = v.Engine,
                                    Model = v.Model,
                                    Domain = v.Domain,
                                    ModelsDir = v.ModelsDir,
                                    NumCtx = v.NumCtx,
                                    KvCacheType = v.KvCacheType,
                                    FlashAttention = v.FlashAttention,
                                    NumParallel = v.NumParallel,
                                    VramEstMb = v.VramEstMb,
                                    RamEstMb = v.RamEstMb,
                                    Priority = v.Priority,
                                    TtlSec = v.TtlSec
                                });
                            }
                            if (snap.Items.Count > 0)
                            {
                                _snapshots.Add(snap);
                                createdSnapshotId = snap.SnapshotId;
                            }
                        }
                        foreach (var v in victims)
                        {
                            _leases.Remove(v);
                            evictedIds.Add(v.LeaseId);
                            CooperativeUnload(v, "evicted_for_" + module);
                            if (v.WorkerPid > 0 && !AnyOtherLeaseUsesPidLocked(v.WorkerPid, v.LeaseId))
                            {
                                StopWorkerPid(v.WorkerPid, "evicted_for_" + module);
                            }
                        }
                        if (victims.Count > 0)
                        {
                            PersistLeasesLocked();
                            Thread.Sleep(700);
                            hw = RefreshHardware();
                            freeRamMb = JsonUtil.GetInt(hw, "free_ram_mb", freeRamMb);
                            freeVramMb = JsonUtil.GetInt(hw, "free_vram_mb", freeVramMb);
                            freePfMb = (long)JsonUtil.GetDouble(hw, "free_pagefile_mb", freePfMb);
                            ComputeCommittedBudgetsLocked(out commVram, out unallocVram, out commRam, out unallocRam);
                            effectiveFreeVramMb = Math.Max(0, freeVramMb - unallocVram);
                            effectiveFreeRamMb = Math.Max(0, freeRamMb - unallocRam);
                        }
                    }

                    // Select optimal execution tier
                    if (runtimePreference == "cpu_ram")
                    {
                        executionMode = "cpu_ram";
                        vramEstMb = 0;
                        fitOff = false;
                        numParallel = 1;
                        ramEstMb = Math.Max(reqRamEstMb, Math.Max(1024, (int)(modelSizeGb * 1024) + 512));
                        runtimeTierReason = "Explicitly requested CPU + RAM runtime";
                    }
                    else if (!gpuFound || totalVramMb <= 0)
                    {
                        if (requireGpu)
                        {
                            throw new LeaseConflictException(409, "no_gpu",
                                string.Format("No NVIDIA GPU detected for '{0}' (require_gpu=true).", module),
                                new Dictionary<string, object> { { "suggested_fallback", "cpu_ram" }, { "waited_sec", waitedSec } });
                        }
                        executionMode = "cpu_ram";
                        vramEstMb = 0;
                        fitOff = false;
                        numParallel = 1;
                        ramEstMb = Math.Max(reqRamEstMb, Math.Max(1024, (int)(modelSizeGb * 1024) + 512));
                        runtimeTierReason = "No NVIDIA GPU detected; allocated CPU + RAM runtime";
                    }
                    else if (p0OccupyingGpu)
                    {
                        if (!allowCpuFallback || requireGpu)
                        {
                            throw new LeaseConflictException(
                                409,
                                "busy_with_p0",
                                string.Format("Active P0 session '{0}' (lease={1}, priority={2}) is occupying GPU; '{3}' cannot preempt.", p0GpuLease.Module, p0GpuLease.LeaseId, p0GpuLease.Priority, module),
                                new Dictionary<string, object> { { "suggested_fallback", "cpu_ram" }, { "effective_free_vram_mb", effectiveFreeVramMb }, { "effective_free_ram_mb", effectiveFreeRamMb }, { "waited_sec", waitedSec } }
                            );
                        }
                        executionMode = "cpu_ram";
                        vramEstMb = 0;
                        fitOff = false;
                        numParallel = 1;
                        ramEstMb = Math.Max(reqRamEstMb, Math.Max(1024, (int)(modelSizeGb * 1024) + 512));
                        runtimeTierReason = string.Format("GPU busy with protected P0 session '{0}'; allocated isolated CPU + RAM runtime", p0GpuLease.Module);
                    }
                    else if (effectiveFreeVramMb >= baseVramEstMb + 256 && runtimePreference != "gpu_cpu_offload")
                    {
                        executionMode = "gpu";
                        fitOff = (totalVramGb >= 5.5 && effectiveFreeVramMb >= 5400 && modelSizeGb > 0 && modelSizeGb <= 6.0 && numCtx <= 16384);
                        vramEstMb = Math.Max(512, Math.Min(effectiveFreeVramMb - 128, baseVramEstMb));
                        ramEstMb = Math.Max(reqRamEstMb, 512);
                        runtimeTierReason = string.Format("Full GPU runtime ({0} MB free VRAM >= {1} MB model)", effectiveFreeVramMb, baseVramEstMb);
                    }
                    else if (allowGpuCpuOffload && effectiveFreeVramMb >= 1400)
                    {
                        executionMode = "gpu_cpu_offload";
                        fitOff = false;
                        numParallel = 1;
                        vramEstMb = Math.Max(512, effectiveFreeVramMb - 384);
                        int spillMb = Math.Max(512, baseVramEstMb - vramEstMb + 512);
                        ramEstMb = Math.Max(reqRamEstMb, spillMb);
                        runtimeTierReason = string.Format("Hybrid GPU+CPU offload ({0} MB free VRAM < {1} MB full model; spilling remaining layers to RAM)", effectiveFreeVramMb, baseVramEstMb);
                    }
                    else
                    {
                        if (!allowCpuFallback || requireGpu)
                        {
                            throw new LeaseConflictException(
                                409,
                                higherPriorityGpu ? "busy_with_higher_priority" : "insufficient_vram",
                                string.Format("Insufficient free/uncommitted GPU VRAM for '{0}': requires {1} MB, effective available {2} MB.", module, baseVramEstMb, effectiveFreeVramMb),
                                new Dictionary<string, object> { { "suggested_fallback", "cpu_ram" }, { "effective_free_vram_mb", effectiveFreeVramMb }, { "effective_free_ram_mb", effectiveFreeRamMb }, { "waited_sec", waitedSec } }
                            );
                        }
                        executionMode = "cpu_ram";
                        vramEstMb = 0;
                        fitOff = false;
                        numParallel = 1;
                        ramEstMb = Math.Max(reqRamEstMb, Math.Max(1024, (int)(modelSizeGb * 1024) + 512));
                        runtimeTierReason = string.Format("Insufficient free GPU VRAM ({0} MB free); allocated CPU + RAM runtime", effectiveFreeVramMb);
                    }

                    // Validate RAM admission cleanly without falsely blocking Windows standby-cached hosts
                    if (hasExplicitMinRam && freeRamMb > 0 && minRamMb > effectiveFreeRamMb)
                    {
                        throw new LeaseConflictException(
                            409,
                            "insufficient_ram",
                            string.Format("Insufficient free system RAM for '{0}': requires {1} MB, effective available {2} MB.", module, minRamMb, effectiveFreeRamMb)
                        );
                    }
                    long effectiveCommitMb = Math.Max((long)effectiveFreeRamMb, Math.Min(Math.Max(0L, freePfMb - 1024L), (long)(totalRamMb * 0.85)));
                    if (effectiveFreeRamMb < 768 && effectiveCommitMb < 2048)
                    {
                        throw new LeaseConflictException(
                            409,
                            "insufficient_ram",
                            string.Format("System RAM and pagefile critically low for '{0}': free RAM={1} MB, free pagefile={2} MB.", module, effectiveFreeRamMb, freePfMb)
                        );
                    }
                    if (effectiveFreeRamMb < ramEstMb && numCtx > 16384)
                    {
                        numCtx = 16384;
                        runtimeTierReason += " (context capped at 16384 for RAM headroom)";
                    }

                    // Check if an existing warm Ollama worker already matches this exact execution mode + context + store
                    if (engine == "ollama" && !exclusive)
                    {
                        foreach (var existing in _leases)
                        {
                            if (existing.Engine == "ollama" &&
                                string.Equals(existing.ModelsDir, modelsDir, StringComparison.OrdinalIgnoreCase) &&
                                string.Equals(existing.ExecutionMode ?? "gpu", executionMode, StringComparison.OrdinalIgnoreCase) &&
                                existing.NumCtx == numCtx &&
                                existing.FitOff == fitOff &&
                                string.Equals(existing.KvCacheType, kvType, StringComparison.OrdinalIgnoreCase) &&
                                existing.WorkerPid > 0 && IsProcessAlive(existing.WorkerPid) && IsTcpListening(existing.Port))
                            {
                                string reuseId = "lease-" + (++_leaseSeq).ToString("D4");
                                var reuseRec = new LeaseRecord
                                {
                                    LeaseId = reuseId,
                                    Module = module,
                                    Engine = engine,
                                    Model = string.IsNullOrWhiteSpace(requestedModel) ? baseModel : requestedModel,
                                    BaseModel = baseModel,
                                    Domain = resolvedDomain,
                                    ModelsDir = modelsDir,
                                    ModelPath = modelPath,
                                    Port = existing.Port,
                                    EndpointUrl = existing.EndpointUrl,
                                    WorkerPid = existing.WorkerPid,
                                    NumCtx = numCtx,
                                    KvCacheType = kvType,
                                    FlashAttention = flashAttn,
                                    FitOff = fitOff,
                                    ExecutionMode = executionMode,
                                    RuntimeTierReason = runtimeTierReason,
                                    NumParallel = existing.NumParallel,
                                    VramEstMb = vramEstMb,
                                    RamEstMb = ramEstMb,
                                    Priority = priority,
                                    Exclusive = exclusive,
                                    ProtectedP0 = protectedP0,
                                    Restorable = restorable,
                                    UnloadUrl = reqUnloadUrl,
                                    CreatedUtc = DateTime.UtcNow,
                                    LastHeartbeatUtc = DateTime.UtcNow,
                                    TtlSec = ttlSec,
                                    Status = "active_reused"
                                };
                                _leases.Add(reuseRec);
                                PersistLeasesLocked();
                                Log("Reused warm Ollama worker on port " + existing.Port + " for module=" + module + " model=" + reuseRec.Model + " mode=" + executionMode);
                                return new Dictionary<string, object>
                                {
                                    { "ok", true },
                                    { "reused", true },
                                    { "lease_id", reuseId },
                                    { "module", module },
                                    { "engine", engine },
                                    { "execution_mode", executionMode },
                                    { "runtime_tier_reason", runtimeTierReason },
                                    { "waited_sec", waitedSec },
                                    { "vram_est_mb", vramEstMb },
                                    { "ram_est_mb", ramEstMb },
                                    { "endpoint_url", reuseRec.EndpointUrl },
                                    { "port", reuseRec.Port },
                                    { "worker_pid", reuseRec.WorkerPid },
                                    { "model", reuseRec.Model },
                                    { "base_model", baseModel },
                                    { "domain", resolvedDomain },
                                    { "models_dir", modelsDir },
                                    { "num_ctx", numCtx },
                                    { "kv_cache_type", kvType },
                                    { "flash_attention", flashAttn },
                                    { "num_parallel", reuseRec.NumParallel },
                                    { "evicted_leases", evictedIds },
                                    { "snapshot_id", "" },
                                    { "hardware", RefreshHardware() }
                                };
                            }
                        }
                    }
                }

                string leaseId = "lease-" + (++_leaseSeq).ToString("D4");
                if (!string.IsNullOrEmpty(createdSnapshotId))
                {
                    foreach (var s in _snapshots)
                    {
                        if (s.SnapshotId == createdSnapshotId) s.TriggerLeaseId = leaseId;
                    }
                    PersistSnapshotsLocked();
                }
                var reservedPorts = new HashSet<int>();
                foreach (var l in _leases) if (l.Port > 0) reservedPorts.Add(l.Port);

                if (engine == "gpu-slot" || engine == "managed-worker")
                {
                    var slotRec = new LeaseRecord
                    {
                        LeaseId = leaseId,
                        Module = module,
                        Engine = engine,
                        Model = requestedModel,
                        BaseModel = baseModel,
                        Domain = resolvedDomain,
                        ModelsDir = modelsDir,
                        ModelPath = modelPath,
                        Port = reqPort,
                        EndpointUrl = reqEndpointUrl,
                        WorkerPid = reqWorkerPid,
                        NumCtx = 0,
                        KvCacheType = "",
                        FlashAttention = false,
                        ExecutionMode = executionMode,
                        RuntimeTierReason = runtimeTierReason,
                        NumParallel = 1,
                        VramEstMb = vramEstMb,
                        RamEstMb = reqRamEstMb,
                        Priority = priority,
                        Exclusive = exclusive,
                        ProtectedP0 = protectedP0,
                        Restorable = restorable,
                        UnloadUrl = reqUnloadUrl,
                        CreatedUtc = DateTime.UtcNow,
                        LastHeartbeatUtc = DateTime.UtcNow,
                        TtlSec = ttlSec,
                        Status = "active"
                    };
                    _leases.Add(slotRec);
                    PersistLeasesLocked();
                    return new Dictionary<string, object>
                    {
                        { "ok", true },
                        { "reused", false },
                        { "lease_id", leaseId },
                        { "module", module },
                        { "engine", engine },
                        { "execution_mode", executionMode },
                        { "runtime_tier_reason", runtimeTierReason },
                        { "worker_pid", reqWorkerPid },
                        { "models_dir", modelsDir },
                        { "evicted_leases", evictedIds },
                        { "snapshot_id", createdSnapshotId },
                        {
                            "env",
                            new Dictionary<string, object>
                            {
                                { "CUDA_VISIBLE_DEVICES", "0" },
                                { "JARVIS_MODELS_ROOT", _modelsRoot },
                                { "JARVIS_WORKSPACES_ROOT", _workspacesRoot },
                                { "UV_CACHE_DIR", Path.Combine(_coreRoot, "cache", "uv") },
                                { "UV_PYTHON_INSTALL_DIR", Path.Combine(_coreRoot, "toolchain", "python") },
                                { "HF_HOME", Path.Combine(_coreRoot, "cache", "hf") },
                                { "TORCH_HOME", Path.Combine(_coreRoot, "cache", "torch") }
                            }
                        },
                        { "hardware", RefreshHardware() }
                    };
                }

                int port = AllocateFreePort(reservedPorts);
                string endpointUrl = "http://127.0.0.1:" + port;
                string workerLog = Path.Combine(_logsDir, "worker_" + leaseId + ".log");
                int workerPid = 0;

                if (engine == "ollama")
                {
                    string ollamaExe = Path.Combine(_coreRoot, "runtime", "ollama", "ollama.exe");
                    if (!File.Exists(ollamaExe))
                        throw new FileNotFoundException("Core Ollama runtime not found at: " + ollamaExe);

                    bool isCpuOnly = (executionMode == "cpu_ram");
                    bool effectiveFlashAttn = flashAttn || !string.Equals(kvType, "f16", StringComparison.OrdinalIgnoreCase);
                    var env = new Dictionary<string, string>
                    {
                        { "OLLAMA_MODELS", modelsDir },
                        { "OLLAMA_HOST", "127.0.0.1:" + port },
                        { "OLLAMA_NO_CLOUD", "1" },
                        { "OLLAMA_CONTEXT_LENGTH", numCtx.ToString() },
                        { "OLLAMA_FLASH_ATTENTION", effectiveFlashAttn ? "1" : "0" },
                        { "OLLAMA_KV_CACHE_TYPE", effectiveFlashAttn ? kvType : "f16" },
                        { "OLLAMA_KEEP_ALIVE", "10m" },
                        { "OLLAMA_NUM_PARALLEL", numParallel.ToString() },
                        { "OLLAMA_MAX_LOADED_MODELS", "1" },
                        { "OLLAMA_GPU_OVERHEAD", "0" },
                        { "NO_PROXY", "127.0.0.1,localhost" }
                    };
                    if (isCpuOnly)
                    {
                        env["CUDA_VISIBLE_DEVICES"] = "-1";
                        env["OLLAMA_LLM_LIBRARY"] = "cpu";
                        env["OLLAMA_VULKAN"] = "0";
                        env["OLLAMA_IGPU_ENABLE"] = "0";
                    }
                    else if (fitOff)
                    {
                        env["LLAMA_ARG_FIT"] = "off";
                    }
                    else
                    {
                        env["LLAMA_ARG_FIT_TARGET"] = "0";
                    }

                    var proc = StartLoggedProcess(ollamaExe, "serve", Path.GetDirectoryName(ollamaExe), env, workerLog);
                    workerPid = proc.Id;

                    bool ready = false;
                    for (int i = 0; i < 60; i++)
                    {
                        if (proc.HasExited)
                            throw new InvalidOperationException("Ollama exited early (code " + proc.ExitCode + "). See " + workerLog);
                        string health = TryHttpGet(endpointUrl + "/", 1000);
                        if (!string.IsNullOrEmpty(health) && health.IndexOf("Ollama is running", StringComparison.OrdinalIgnoreCase) >= 0)
                        {
                            ready = true;
                            break;
                        }
                        Thread.Sleep(1000);
                    }
                    if (!ready)
                    {
                        StopWorkerPid(workerPid, "startup_timeout");
                        throw new TimeoutException("Timed out waiting for core Ollama worker on " + endpointUrl);
                    }

                    // If resolved model is a standalone .gguf file, register it into this Ollama store on demand
                    if (resolved != null && string.Equals(JsonUtil.GetStr(resolved, "format"), "gguf", StringComparison.OrdinalIgnoreCase) && !string.IsNullOrEmpty(modelPath))
                    {
                        string modelfilePath = Path.Combine(_logsDir, "Modelfile." + leaseId + ".tmp");
                        File.WriteAllText(modelfilePath, "FROM \"" + modelPath.Replace('\\', '/') + "\"\n", new UTF8Encoding(false));
                        var cpsi = new ProcessStartInfo
                        {
                            FileName = ollamaExe,
                            Arguments = "create \"" + baseModel + "\" -f \"" + modelfilePath + "\"",
                            UseShellExecute = false,
                            CreateNoWindow = true,
                            // Not redirected: unread progress output could fill the pipe and hang the import.
                            RedirectStandardOutput = false,
                            RedirectStandardError = false
                        };
                        cpsi.EnvironmentVariables["OLLAMA_HOST"] = "127.0.0.1:" + port;
                        cpsi.EnvironmentVariables["OLLAMA_MODELS"] = modelsDir;
                        using (var cp = Process.Start(cpsi)) { cp.WaitForExit(900000); }
                        try { File.Delete(modelfilePath); } catch { }
                    }
                }
                else if (engine == "llama-server")
                {
                    string llamaExe = Path.Combine(_coreRoot, "runtime", "ollama", "lib", "ollama", "llama-server.exe");
                    if (!File.Exists(llamaExe))
                        throw new FileNotFoundException("Core llama-server.exe not found at: " + llamaExe);
                    if (string.IsNullOrEmpty(modelPath) || !File.Exists(modelPath))
                        throw new InvalidOperationException("llama-server requires a .gguf file path; got: " + modelPath);

                    int ngl = 99;
                    if (executionMode == "cpu_ram") ngl = 0;
                    else if (executionMode == "gpu_cpu_offload")
                        ngl = Math.Max(1, Math.Min(32, (int)Math.Round(32.0 * vramEstMb / Math.Max(1, baseVramEstMb))));
                    string args = string.Format("-m \"{0}\" --host 127.0.0.1 --port {1} -c {2} -ngl {3}", modelPath, port, numCtx, ngl);
                    Dictionary<string, string> llamaEnv = null;
                    if (executionMode == "cpu_ram")
                    {
                        llamaEnv = new Dictionary<string, string> { { "CUDA_VISIBLE_DEVICES", "-1" } };
                    }
                    var proc = StartLoggedProcess(llamaExe, args, Path.GetDirectoryName(llamaExe), llamaEnv, workerLog);
                    workerPid = proc.Id;

                    bool ready = false;
                    for (int i = 0; i < 60; i++)
                    {
                        if (proc.HasExited)
                            throw new InvalidOperationException("llama-server exited early (code " + proc.ExitCode + "). See " + workerLog);
                        string health = TryHttpGet(endpointUrl + "/health", 1000);
                        if (!string.IsNullOrEmpty(health))
                        {
                            ready = true;
                            break;
                        }
                        Thread.Sleep(1000);
                    }
                    if (!ready)
                    {
                        StopWorkerPid(workerPid, "startup_timeout");
                        throw new TimeoutException("Timed out waiting for llama-server on " + endpointUrl);
                    }
                }
                else
                {
                    throw new ArgumentException("Unsupported engine: " + engine + " (expected ollama, llama-server, gpu-slot, or managed-worker)");
                }

                var rec = new LeaseRecord
                {
                    LeaseId = leaseId,
                    Module = module,
                    Engine = engine,
                    Model = string.IsNullOrWhiteSpace(requestedModel) ? baseModel : requestedModel,
                    BaseModel = baseModel,
                    Domain = resolvedDomain,
                    ModelsDir = modelsDir,
                    ModelPath = modelPath,
                    Port = port,
                    EndpointUrl = endpointUrl,
                    WorkerPid = workerPid,
                    NumCtx = numCtx,
                    KvCacheType = kvType,
                    FlashAttention = flashAttn,
                    FitOff = fitOff,
                    ExecutionMode = executionMode,
                    RuntimeTierReason = runtimeTierReason,
                    NumParallel = numParallel,
                    VramEstMb = vramEstMb,
                    RamEstMb = ramEstMb,
                    Priority = priority,
                    Exclusive = exclusive,
                    ProtectedP0 = protectedP0,
                    Restorable = restorable,
                    UnloadUrl = reqUnloadUrl,
                    CreatedUtc = DateTime.UtcNow,
                    LastHeartbeatUtc = DateTime.UtcNow,
                    TtlSec = ttlSec,
                    Status = "active"
                };
                _leases.Add(rec);
                PersistLeasesLocked();
                Log("Provisioned " + engine + " lease=" + leaseId + " module=" + module + " model=" + rec.Model + " mode=" + executionMode + " port=" + port + " ctx=" + numCtx);

                return new Dictionary<string, object>
                {
                    { "ok", true },
                    { "reused", false },
                    { "lease_id", leaseId },
                    { "module", module },
                    { "engine", engine },
                    { "execution_mode", executionMode },
                    { "runtime_tier_reason", runtimeTierReason },
                    { "waited_sec", waitedSec },
                    { "vram_est_mb", vramEstMb },
                    { "ram_est_mb", ramEstMb },
                    { "endpoint_url", endpointUrl },
                    { "port", port },
                    { "worker_pid", workerPid },
                    { "model", rec.Model },
                    { "base_model", baseModel },
                    { "domain", resolvedDomain },
                    { "models_dir", modelsDir },
                    { "num_ctx", numCtx },
                    { "kv_cache_type", kvType },
                    { "flash_attention", flashAttn },
                    { "num_parallel", numParallel },
                    { "evicted_leases", evictedIds },
                    { "snapshot_id", createdSnapshotId },
                    { "hardware", RefreshHardware() }
                };
            }
        }

        private void ApplyLeaseTelemetryLocked(LeaseRecord l, Dictionary<string, object> body)
        {
            l.LastHeartbeatUtc = DateTime.UtcNow;
            if (body.ContainsKey("actual_vram_mb"))
            {
                int v = Math.Max(0, JsonUtil.GetInt(body, "actual_vram_mb", l.ActualVramMb));
                l.ActualVramMb = v;
                if (v > l.PeakVramMb) l.PeakVramMb = v;
            }
            if (body.ContainsKey("peak_vram_mb"))
            {
                int pv = Math.Max(0, JsonUtil.GetInt(body, "peak_vram_mb", l.PeakVramMb));
                if (pv > l.PeakVramMb) l.PeakVramMb = pv;
            }
            if (body.ContainsKey("actual_ram_mb"))
            {
                int r = Math.Max(0, JsonUtil.GetInt(body, "actual_ram_mb", l.ActualRamMb));
                l.ActualRamMb = r;
                if (r > l.PeakRamMb) l.PeakRamMb = r;
            }
            if (body.ContainsKey("peak_ram_mb"))
            {
                int pr = Math.Max(0, JsonUtil.GetInt(body, "peak_ram_mb", l.PeakRamMb));
                if (pr > l.PeakRamMb) l.PeakRamMb = pr;
            }
            if (body.ContainsKey("vram_est_mb"))
            {
                int ve = Math.Max(0, JsonUtil.GetInt(body, "vram_est_mb", l.VramEstMb));
                l.VramEstMb = ve;
            }
            if (body.ContainsKey("ram_est_mb"))
            {
                int re = Math.Max(0, JsonUtil.GetInt(body, "ram_est_mb", l.RamEstMb));
                l.RamEstMb = re;
            }
            if (body.ContainsKey("worker_pid"))
            {
                int wp = JsonUtil.GetInt(body, "worker_pid", l.WorkerPid);
                if (wp > 0) l.WorkerPid = wp;
            }
            if (body.ContainsKey("unload_url"))
            {
                l.UnloadUrl = JsonUtil.GetStr(body, "unload_url", l.UnloadUrl ?? "");
            }
            if (body.ContainsKey("status"))
            {
                string st = JsonUtil.GetStr(body, "status", "");
                if (!string.IsNullOrWhiteSpace(st)) l.Status = st;
            }
        }

        public Dictionary<string, object> Heartbeat(Dictionary<string, object> body)
        {
            string leaseId = JsonUtil.GetStr(body, "lease_id");
            Dictionary<string, object> leaseDict = null;
            lock (_lock)
            {
                foreach (var l in _leases)
                {
                    if (l.LeaseId == leaseId)
                    {
                        ApplyLeaseTelemetryLocked(l, body);
                        PersistLeasesLocked();
                        leaseDict = l.ToDict();
                        break;
                    }
                }
            }
            if (leaseDict != null)
            {
                return new Dictionary<string, object> { { "ok", true }, { "lease_id", leaseId }, { "lease", leaseDict } };
            }
            return new Dictionary<string, object> { { "ok", false }, { "error", "Lease not found: " + leaseId } };
        }

        public Dictionary<string, object> ReportUsage(Dictionary<string, object> body)
        {
            string leaseId = JsonUtil.GetStr(body, "lease_id");
            Dictionary<string, object> leaseDict = null;
            lock (_lock)
            {
                foreach (var l in _leases)
                {
                    if (l.LeaseId == leaseId)
                    {
                        ApplyLeaseTelemetryLocked(l, body);
                        PersistLeasesLocked();
                        leaseDict = l.ToDict();
                        break;
                    }
                }
            }
            if (leaseDict == null)
            {
                return new Dictionary<string, object> { { "ok", false }, { "error", "Lease not found: " + leaseId } };
            }
            return new Dictionary<string, object>
            {
                { "ok", true },
                { "lease_id", leaseId },
                { "lease", leaseDict },
                { "hardware", RefreshHardware() }
            };
        }

        public Dictionary<string, object> ReleaseLease(Dictionary<string, object> body)
        {
            string leaseId = JsonUtil.GetStr(body, "lease_id");
            string module = JsonUtil.GetStr(body, "module");
            bool unload = !body.ContainsKey("unload") || JsonUtil.GetBool(body, "unload", true);
            bool autoRestore = JsonUtil.GetBool(body, "auto_restore", false);
            var released = new List<string>();
            var stoppedPids = new List<int>();
            var restorableSnapIds = new List<string>();

            lock (_lock)
            {
                var matches = new List<LeaseRecord>();
                foreach (var l in _leases)
                {
                    if ((!string.IsNullOrWhiteSpace(leaseId) && l.LeaseId == leaseId) ||
                        (string.IsNullOrWhiteSpace(leaseId) && !string.IsNullOrWhiteSpace(module) && string.Equals(l.Module, module, StringComparison.OrdinalIgnoreCase)))
                    {
                        matches.Add(l);
                    }
                }

                foreach (var m in matches)
                {
                    _leases.Remove(m);
                    released.Add(m.LeaseId);
                    if (unload)
                    {
                        CooperativeUnload(m, "released_by_" + m.Module);
                    }
                    if (unload && m.WorkerPid > 0 && !AnyOtherLeaseUsesPidLocked(m.WorkerPid, m.LeaseId))
                    {
                        StopWorkerPid(m.WorkerPid, "released_by_" + m.Module);
                        stoppedPids.Add(m.WorkerPid);
                    }
                }
                foreach (var s in _snapshots)
                {
                    if (s.Status == "saved" && released.Contains(s.TriggerLeaseId))
                    {
                        restorableSnapIds.Add(s.SnapshotId);
                    }
                }
                if (matches.Count > 0) PersistLeasesLocked();
            }

            var autoRestored = new List<Dictionary<string, object>>();
            if (autoRestore && restorableSnapIds.Count > 0)
            {
                foreach (var sid in restorableSnapIds)
                {
                    autoRestored.Add(RestoreSnapshot(new Dictionary<string, object> { { "snapshot_id", sid } }));
                }
            }

            Log("Released leases=[" + string.Join(",", released.ToArray()) + "] unload=" + unload);
            return new Dictionary<string, object>
            {
                { "ok", true },
                { "released_leases", released },
                { "stopped_pids", stoppedPids },
                { "restorable_snapshot_ids", restorableSnapIds },
                { "auto_restored", autoRestored }
            };
        }

        public Dictionary<string, object> GetSnapshots()
        {
            var list = new List<Dictionary<string, object>>();
            lock (_lock)
            {
                foreach (var s in _snapshots) list.Add(s.ToDict());
            }
            return new Dictionary<string, object>
            {
                { "ok", true },
                { "count", list.Count },
                { "snapshots", list }
            };
        }

        public Dictionary<string, object> RestoreSnapshot(Dictionary<string, object> body)
        {
            string snapId = JsonUtil.GetStr(body, "snapshot_id", "");
            string triggerLeaseId = JsonUtil.GetStr(body, "trigger_lease_id", "");
            RuntimeSnapshotRecord target = null;
            var itemsCopy = new List<SnapshotItem>();

            lock (_lock)
            {
                for (int i = _snapshots.Count - 1; i >= 0; i--)
                {
                    var s = _snapshots[i];
                    if (!string.IsNullOrEmpty(snapId))
                    {
                        if (s.SnapshotId == snapId) { target = s; break; }
                    }
                    else if (!string.IsNullOrEmpty(triggerLeaseId))
                    {
                        if (s.TriggerLeaseId == triggerLeaseId && s.Status == "saved") { target = s; break; }
                    }
                    else if (s.Status == "saved")
                    {
                        target = s;
                        break;
                    }
                }
                if (target == null)
                {
                    return new Dictionary<string, object> { { "ok", false }, { "error", "No matching restorable snapshot found." } };
                }
                target.Status = "restoring";
                foreach (var it in target.Items) itemsCopy.Add(it);
                PersistSnapshotsLocked();
            }

            var results = new List<Dictionary<string, object>>();
            bool allOk = true;
            bool anyOk = false;
            foreach (var it in itemsCopy)
            {
                try
                {
                    var acqBody = new Dictionary<string, object>
                    {
                        { "module", it.Module },
                        { "engine", it.Engine },
                        { "model", it.Model },
                        { "domain", it.Domain },
                        { "models_dir", it.ModelsDir ?? "" },
                        { "num_ctx", it.NumCtx },
                        { "kv_cache_type", string.IsNullOrEmpty(it.KvCacheType) ? "q8_0" : it.KvCacheType },
                        { "flash_attention", it.FlashAttention },
                        { "num_parallel", it.NumParallel },
                        { "vram_est_mb", it.VramEstMb },
                        { "ram_est_mb", it.RamEstMb },
                        { "priority", it.Priority },
                        { "ttl_sec", it.TtlSec }
                    };
                    var res = AcquireRuntime(acqBody);
                    anyOk = true;
                    results.Add(new Dictionary<string, object>
                    {
                        { "ok", true },
                        { "module", it.Module },
                        { "model", it.Model },
                        { "lease_id", JsonUtil.GetStr(res, "lease_id") },
                        { "endpoint_url", JsonUtil.GetStr(res, "endpoint_url") }
                    });
                }
                catch (Exception ex)
                {
                    allOk = false;
                    results.Add(new Dictionary<string, object>
                    {
                        { "ok", false },
                        { "module", it.Module },
                        { "model", it.Model },
                        { "error", ex.Message }
                    });
                }
            }

            lock (_lock)
            {
                if (itemsCopy.Count == 0) target.Status = "restored";
                else if (allOk && anyOk) target.Status = "restored";
                else if (anyOk) target.Status = "partial_restored";
                else target.Status = "restore_failed";
                PersistSnapshotsLocked();
            }

            return new Dictionary<string, object>
            {
                { "ok", anyOk || itemsCopy.Count == 0 },
                { "snapshot_id", target.SnapshotId },
                { "status", target.Status },
                { "restored", results }
            };
        }

        public Dictionary<string, object> StopAllWorkers()
        {
            var stoppedLeases = new List<string>();
            var stoppedServices = new List<string>();
            lock (_lock)
            {
                foreach (var l in _leases)
                {
                    stoppedLeases.Add(l.LeaseId);
                    CooperativeUnload(l, "stop_all");
                    if (l.WorkerPid > 0) StopWorkerPid(l.WorkerPid, "stop_all");
                }
                _leases.Clear();
                PersistLeasesLocked();
            }

            List<ServiceRuntimeRecord> svcsCopy;
            lock (_lock)
            {
                svcsCopy = new List<ServiceRuntimeRecord>(_services.Values);
            }
            foreach (var svc in svcsCopy)
            {
                if (string.IsNullOrWhiteSpace(svc.StopScript)) continue;
                try
                {
                    if (svc.Status == "running" || CheckServiceHealth(svc, 500))
                    {
                        StopService(svc.ModuleId, "core_shutdown", false);
                        stoppedServices.Add(svc.ModuleId);
                    }
                }
                catch { }
            }

            return new Dictionary<string, object>
            {
                { "ok", true },
                { "stopped_leases", stoppedLeases },
                { "stopped_services", stoppedServices }
            };
        }

        private void RecordEvent(string kind, string moduleId, string detail, Dictionary<string, object> data = null)
        {
            var rec = new LifecycleEventRecord
            {
                EventId = "evt-" + Interlocked.Increment(ref _eventSeq).ToString("D5"),
                TimestampUtc = DateTime.UtcNow.ToString("o"),
                Kind = kind ?? "",
                ModuleId = moduleId ?? "",
                Detail = detail ?? "",
                Data = data ?? new Dictionary<string, object>()
            };
            List<Dictionary<string, object>> snap = null;
            lock (_eventLock)
            {
                _events.Add(rec);
                if (_events.Count > 200) _events.RemoveRange(0, _events.Count - 200);
                snap = new List<Dictionary<string, object>>(_events.Count);
                foreach (var e in _events) snap.Add(e.ToDict());
            }
            Log("[" + rec.Kind + "] module=" + rec.ModuleId + " " + rec.Detail);
            WriteStateJson("events.json", new Dictionary<string, object>
            {
                { "updated_utc", DateTime.UtcNow.ToString("o") },
                { "count", snap.Count },
                { "events", snap }
            });
        }

        private static bool MatchesModule(string candidate, ServiceRuntimeRecord svc)
        {
            if (string.IsNullOrWhiteSpace(candidate) || svc == null) return false;
            return string.Equals(candidate, svc.ModuleId, StringComparison.OrdinalIgnoreCase) ||
                   string.Equals(candidate, svc.Folder, StringComparison.OrdinalIgnoreCase) ||
                   string.Equals(candidate, svc.WorkspaceFolder, StringComparison.OrdinalIgnoreCase) ||
                   string.Equals(candidate, svc.Domain, StringComparison.OrdinalIgnoreCase);
        }

        private int CountActiveLeasesForServiceLocked(ServiceRuntimeRecord svc)
        {
            int count = 0;
            foreach (var l in _leases)
            {
                if (MatchesModule(l.Module, svc) || MatchesModule(l.Domain, svc)) count++;
            }
            return count;
        }

        private void PersistServicesState()
        {
            try
            {
                var list = new List<Dictionary<string, object>>();
                lock (_lock)
                {
                    foreach (var id in _moduleOrder)
                    {
                        ServiceRuntimeRecord svc;
                        if (!_services.TryGetValue(id, out svc)) continue;
                        int lc = CountActiveLeasesForServiceLocked(svc);
                        list.Add(svc.ToDict(lc, svc.Status == "running"));
                    }
                }
                WriteStateJson("services.json", new Dictionary<string, object>
                {
                    { "updated_utc", DateTime.UtcNow.ToString("o") },
                    { "count", list.Count },
                    { "services", list }
                });
            }
            catch { }
        }

        public void LoadModuleCatalog(bool probeHealth = true)
        {
            string manifestPath = Path.Combine(_jarvisRoot, "modules", "modules.json");
            if (!File.Exists(manifestPath)) return;
            try
            {
                var doc = JsonUtil.TryParseAny(File.ReadAllText(manifestPath, Encoding.UTF8)) as Dictionary<string, object>;
                var arr = doc != null && doc.ContainsKey("modules") ? doc["modules"] as System.Collections.IEnumerable : null;
                if (arr == null) return;

                Dictionary<string, Dictionary<string, object>> savedMap = new Dictionary<string, Dictionary<string, object>>(StringComparer.OrdinalIgnoreCase);
                string savedPath = Path.Combine(_stateDir, "services.json");
                if (File.Exists(savedPath))
                {
                    try
                    {
                        var sp = JsonUtil.TryParseAny(File.ReadAllText(savedPath, Encoding.UTF8)) as Dictionary<string, object>;
                        var sarr = sp != null && sp.ContainsKey("services") ? sp["services"] as System.Collections.IEnumerable : null;
                        if (sarr != null)
                        {
                            foreach (var si in sarr)
                            {
                                var sd = si as Dictionary<string, object>;
                                if (sd == null) continue;
                                string sm = JsonUtil.GetStr(sd, "module");
                                if (!string.IsNullOrEmpty(sm)) savedMap[sm] = sd;
                            }
                        }
                    }
                    catch { }
                }

                var loadedOrder = new List<string>();
                var loadedRecs = new List<ServiceRuntimeRecord>();
                lock (_lock)
                {
                    foreach (var item in arr)
                    {
                        var md = item as Dictionary<string, object>;
                        if (md == null) continue;
                        string id = JsonUtil.GetStr(md, "id");
                        if (string.IsNullOrWhiteSpace(id)) continue;
                        loadedOrder.Add(id);

                        ServiceRuntimeRecord svc;
                        bool isNew = false;
                        if (!_services.TryGetValue(id, out svc))
                        {
                            svc = new ServiceRuntimeRecord { ModuleId = id };
                            _services[id] = svc;
                            isNew = true;
                        }

                        svc.Folder = JsonUtil.GetStr(md, "folder", id);
                        svc.WorkspaceFolder = JsonUtil.GetStr(md, "workspace_folder", id);
                        svc.WorkspaceDir = Path.Combine(_workspacesRoot, svc.WorkspaceFolder);
                        try { Directory.CreateDirectory(svc.WorkspaceDir); } catch { }
                        svc.Domain = JsonUtil.GetStr(md, "domain", id);
                        svc.Role = JsonUtil.GetStr(md, "role", "");
                        svc.McpBat = JsonUtil.GetStr(md, "mcp_bat", "MCP_SERVER.bat");

                        var sd = md.ContainsKey("service") ? md["service"] as Dictionary<string, object> : null;
                        if (sd != null)
                        {
                            svc.Startup = JsonUtil.GetStr(sd, "startup", "on_demand").ToLowerInvariant();
                            svc.Host = JsonUtil.GetStr(sd, "host", "127.0.0.1");
                            svc.DefaultPort = JsonUtil.GetInt(sd, "port", 0);
                            svc.PortFile = JsonUtil.GetStr(sd, "port_file", "");
                            svc.HealthPath = JsonUtil.GetStr(sd, "health_path", "");
                            svc.HealthOkField = JsonUtil.GetStr(sd, "health_ok_field", "ok");
                            svc.StartScript = JsonUtil.GetStr(sd, "start_script", "");
                            svc.StopScript = JsonUtil.GetStr(sd, "stop_script", "");
                            svc.StartupTimeoutSec = Math.Max(5, JsonUtil.GetInt(sd, "startup_timeout_sec", 30));
                            svc.IdleTtlSec = Math.Max(0, JsonUtil.GetInt(sd, "idle_ttl_sec", 300));
                            svc.MinRamMb = Math.Max(0, JsonUtil.GetInt(sd, "min_ram_mb", 0));
                            svc.MinVramMb = Math.Max(0, JsonUtil.GetInt(sd, "min_vram_mb", 0));
                            svc.RequiresGpu = JsonUtil.GetBool(sd, "requires_gpu", false);
                            svc.ProtectedIfActiveLease = JsonUtil.GetBool(sd, "protected_if_active_lease", true);
                        }
                        if (string.IsNullOrWhiteSpace(svc.StopScript))
                            svc.StopScript = JsonUtil.GetStr(md, "stop_script", "");

                        if (isNew && savedMap.ContainsKey(id))
                        {
                            var prev = savedMap[id];
                            svc.WakeCount = JsonUtil.GetInt(prev, "wake_count", 0);
                            svc.EvictionCount = JsonUtil.GetInt(prev, "eviction_count", 0);
                            svc.EvictionReason = JsonUtil.GetStr(prev, "eviction_reason", "");
                            string le = JsonUtil.GetStr(prev, "last_evicted_utc", "");
                            DateTime parsedDt;
                            if (!string.IsNullOrEmpty(le) && DateTime.TryParse(le, null, System.Globalization.DateTimeStyles.RoundtripKind, out parsedDt))
                                svc.LastEvictedUtc = parsedDt.ToUniversalTime();
                        }

                        svc.ResolvedPort = svc.ResolveLivePort(_jarvisRoot);
                        if (svc.ResolvedPort > 0) svc.EndpointUrl = "http://" + svc.Host + ":" + svc.ResolvedPort;
                        loadedRecs.Add(svc);
                    }
                    _moduleOrder.Clear();
                    _moduleOrder.AddRange(loadedOrder);
                }

                if (probeHealth)
                {
                    foreach (var svc in loadedRecs)
                    {
                        if (!string.IsNullOrWhiteSpace(svc.HealthPath) && CheckServiceHealth(svc, 600))
                        {
                            svc.Status = "running";
                            if (svc.StartedUtc == DateTime.MinValue) svc.StartedUtc = DateTime.UtcNow;
                            if (svc.LastUsedUtc == DateTime.MinValue) svc.LastUsedUtc = DateTime.UtcNow;
                        }
                        else if (svc.Status == "running")
                        {
                            svc.Status = "stopped";
                        }
                    }
                }
                PersistServicesState();
            }
            catch (Exception ex)
            {
                Log("LoadModuleCatalog failed: " + ex.Message);
            }
        }

        private bool CheckServiceHealth(ServiceRuntimeRecord svc, int timeoutMs = 1000)
        {
            if (svc == null) return false;
            int port = svc.ResolveLivePort(_jarvisRoot);
            svc.ResolvedPort = port;
            if (port <= 0) return false;
            svc.EndpointUrl = "http://" + svc.Host + ":" + port;
            if (string.IsNullOrWhiteSpace(svc.HealthPath))
                return IsTcpListening(port);

            string raw = TryHttpGet(svc.EndpointUrl + svc.HealthPath, timeoutMs);
            if (string.IsNullOrWhiteSpace(raw)) return false;
            if (string.IsNullOrWhiteSpace(svc.HealthOkField)) return true;
            var obj = JsonUtil.TryParseAny(raw) as Dictionary<string, object>;
            if (obj == null) return true;
            return JsonUtil.GetBool(obj, svc.HealthOkField, true);
        }

        private ServiceRuntimeRecord FindService(string moduleId)
        {
            if (string.IsNullOrWhiteSpace(moduleId)) return null;
            ServiceRuntimeRecord svc = null;
            lock (_lock)
            {
                if (_services.TryGetValue(moduleId, out svc)) return svc;
                foreach (var kv in _services)
                {
                    if (MatchesModule(moduleId, kv.Value)) return kv.Value;
                }
            }
            LoadModuleCatalog(false);
            lock (_lock)
            {
                if (_services.TryGetValue(moduleId, out svc)) return svc;
                foreach (var kv in _services)
                {
                    if (MatchesModule(moduleId, kv.Value)) return kv.Value;
                }
            }
            return null;
        }

        private int RunModuleLifecycleScript(ServiceRuntimeRecord svc, string relScript, string label, int timeoutMs)
        {
            string modDir = Path.Combine(_jarvisRoot, "modules", svc.Folder);
            string fullScript = Path.GetFullPath(Path.Combine(modDir, relScript.Replace('/', Path.DirectorySeparatorChar)));
            if (!File.Exists(fullScript))
                throw new FileNotFoundException("Module script not found: " + fullScript);

            string exe = "cmd.exe";
            string args = "/c \"" + fullScript + "\"";
            if (fullScript.EndsWith(".ps1", StringComparison.OrdinalIgnoreCase))
            {
                exe = "powershell.exe";
                args = "-NoProfile -ExecutionPolicy Bypass -File \"" + fullScript + "\"";
            }

            string svcLog = Path.Combine(_logsDir, "service_" + svc.ModuleId + ".log");
            var env = new Dictionary<string, string>
            {
                { "JARVIS_CORE_URL", "http://127.0.0.1:" + _port },
                { "JARVIS_MODULE_ID", svc.ModuleId },
                { "JARVIS_WORKSPACE_DIR", svc.WorkspaceDir }
            };
            using (var proc = StartLoggedProcess(exe, args, modDir, env, svcLog))
            {
                if (!proc.WaitForExit(timeoutMs))
                {
                    try { proc.Kill(); } catch { }
                    return -1;
                }
                return proc.ExitCode;
            }
        }

        public Dictionary<string, object> GetServices(bool liveProbe = true)
        {
            LoadModuleCatalog(liveProbe);
            var outList = new List<Dictionary<string, object>>();
            List<ServiceRuntimeRecord> snapshot;
            lock (_lock)
            {
                snapshot = new List<ServiceRuntimeRecord>();
                foreach (var id in _moduleOrder)
                {
                    ServiceRuntimeRecord svc;
                    if (_services.TryGetValue(id, out svc)) snapshot.Add(svc);
                }
            }
            foreach (var svc in snapshot)
            {
                bool healthy = false;
                if (svc.Startup == "task_worker")
                {
                    int lc;
                    lock (_lock) { lc = CountActiveLeasesForServiceLocked(svc); }
                    healthy = (lc > 0);
                    outList.Add(svc.ToDict(lc, healthy));
                }
                else
                {
                    healthy = liveProbe ? CheckServiceHealth(svc, 700) : (svc.Status == "running");
                    if (healthy)
                    {
                        svc.Status = "running";
                        if (svc.StartedUtc == DateTime.MinValue) svc.StartedUtc = DateTime.UtcNow;
                        if (svc.LastUsedUtc == DateTime.MinValue) svc.LastUsedUtc = DateTime.UtcNow;
                    }
                    else if (svc.Status == "running")
                    {
                        svc.Status = "stopped";
                    }
                    int lc;
                    lock (_lock) { lc = CountActiveLeasesForServiceLocked(svc); }
                    outList.Add(svc.ToDict(lc, healthy));
                }
            }
            return new Dictionary<string, object>
            {
                { "ok", true },
                { "count", outList.Count },
                { "services", outList }
            };
        }

        public Dictionary<string, object> GetEvents(int limit = 60)
        {
            var outList = new List<Dictionary<string, object>>();
            lock (_eventLock)
            {
                int start = Math.Max(0, _events.Count - Math.Max(1, Math.Min(200, limit)));
                for (int i = _events.Count - 1; i >= start; i--)
                {
                    outList.Add(_events[i].ToDict());
                }
            }
            return new Dictionary<string, object>
            {
                { "ok", true },
                { "count", outList.Count },
                { "events", outList }
            };
        }

        public Dictionary<string, object> TouchService(string moduleId)
        {
            var svc = FindService(moduleId);
            if (svc == null) throw new LeaseConflictException(404, "unknown_module", "Unknown module: " + moduleId);
            svc.LastUsedUtc = DateTime.UtcNow;
            bool healthy = CheckServiceHealth(svc, 700);
            if (healthy) svc.Status = "running";
            PersistServicesState();
            int lc;
            lock (_lock) { lc = CountActiveLeasesForServiceLocked(svc); }
            return new Dictionary<string, object>
            {
                { "ok", true },
                { "module", svc.ModuleId },
                { "service", svc.ToDict(lc, healthy) }
            };
        }

        public Dictionary<string, object> EnsureServiceStarted(string moduleId, Dictionary<string, object> body = null)
        {
            var svc = FindService(moduleId);
            if (svc == null) throw new LeaseConflictException(404, "unknown_module", "Unknown module: " + moduleId);

            if (svc.Startup == "task_worker" || string.IsNullOrWhiteSpace(svc.StartScript))
            {
                svc.LastUsedUtc = DateTime.UtcNow;
                int lc;
                lock (_lock) { lc = CountActiveLeasesForServiceLocked(svc); }
                PersistServicesState();
                return new Dictionary<string, object>
                {
                    { "ok", true },
                    { "module", svc.ModuleId },
                    { "task_worker", true },
                    { "woke_on_demand", false },
                    { "service", svc.ToDict(lc, lc > 0) }
                };
            }

            lock (svc.StartLock)
            {
                if (CheckServiceHealth(svc, 2200))
                {
                    svc.Status = "running";
                    if (svc.StartedUtc == DateTime.MinValue) svc.StartedUtc = DateTime.UtcNow;
                    svc.LastUsedUtc = DateTime.UtcNow;
                    PersistServicesState();
                    int lcOk;
                    lock (_lock) { lcOk = CountActiveLeasesForServiceLocked(svc); }
                    return new Dictionary<string, object>
                    {
                        { "ok", true },
                        { "module", svc.ModuleId },
                        { "already_running", true },
                        { "woke_on_demand", false },
                        { "endpoint_url", svc.EndpointUrl },
                        { "service", svc.ToDict(lcOk, true) }
                    };
                }

                if (svc.MinRamMb > 0)
                {
                    var hw = RefreshHardware();
                    int freeRam = JsonUtil.GetInt(hw, "effective_free_ram_mb", 0);
                    int freePf = JsonUtil.GetInt(hw, "free_pagefile_mb", 0);
                    if (freeRam < svc.MinRamMb)
                    {
                        EvictIdleServices(-1, true);
                        hw = RefreshHardware();
                        freeRam = JsonUtil.GetInt(hw, "effective_free_ram_mb", 0);
                        freePf = JsonUtil.GetInt(hw, "free_pagefile_mb", 0);
                        if (freeRam < Math.Min(svc.MinRamMb, 256) && freePf < svc.MinRamMb)
                        {
                            throw new LeaseConflictException(409, "insufficient_ram",
                                "Insufficient free memory (RAM=" + freeRam + " MB, commit=" + freePf + " MB) to wake module " + svc.ModuleId);
                        }
                    }
                }

                var sw = Stopwatch.StartNew();
                svc.Status = "starting";
                RecordEvent("service_wake", svc.ModuleId, "Waking on-demand service via " + svc.StartScript, null);

                int scriptExit = RunModuleLifecycleScript(svc, svc.StartScript, "start", Math.Max(15000, svc.StartupTimeoutSec * 1000));
                DateTime deadline = DateTime.UtcNow.AddSeconds(svc.StartupTimeoutSec);
                bool ready = CheckServiceHealth(svc, 1000);
                while (!ready && DateTime.UtcNow < deadline)
                {
                    Thread.Sleep(350);
                    ready = CheckServiceHealth(svc, 1000);
                }

                if (!ready)
                {
                    svc.Status = "stopped";
                    PersistServicesState();
                    RecordEvent("service_wake_failed", svc.ModuleId, "Timed out waiting for health endpoint (script_exit=" + scriptExit + ")", null);
                    throw new LeaseConflictException(503, "service_start_failed",
                        "Module " + svc.ModuleId + " failed to become healthy within " + svc.StartupTimeoutSec + "s (script_exit=" + scriptExit + ").");
                }

                sw.Stop();
                svc.Status = "running";
                svc.StartedUtc = DateTime.UtcNow;
                svc.LastUsedUtc = DateTime.UtcNow;
                svc.WakeCount++;
                svc.EvictionReason = "";
                PersistServicesState();
                RecordEvent("service_ready", svc.ModuleId, "Ready on " + svc.EndpointUrl + " in " + sw.ElapsedMilliseconds + "ms", new Dictionary<string, object>
                {
                    { "endpoint_url", svc.EndpointUrl },
                    { "startup_ms", sw.ElapsedMilliseconds }
                });

                int lc;
                lock (_lock) { lc = CountActiveLeasesForServiceLocked(svc); }
                return new Dictionary<string, object>
                {
                    { "ok", true },
                    { "module", svc.ModuleId },
                    { "already_running", false },
                    { "woke_on_demand", true },
                    { "startup_ms", sw.ElapsedMilliseconds },
                    { "endpoint_url", svc.EndpointUrl },
                    { "service", svc.ToDict(lc, true) }
                };
            }
        }

        public Dictionary<string, object> StopService(string moduleId, string reason = "manual_stop", bool releaseLeases = true)
        {
            var svc = FindService(moduleId);
            if (svc == null) throw new LeaseConflictException(404, "unknown_module", "Unknown module: " + moduleId);

            bool isAutoEvict = (reason == "idle_ttl" || reason == "memory_pressure");
            lock (svc.StartLock)
            {
                if (isAutoEvict)
                {
                    if (svc.ActiveRequests > 0)
                    {
                        return new Dictionary<string, object> { { "ok", false }, { "skipped", "active_requests" }, { "module", svc.ModuleId } };
                    }
                    int lcCheck;
                    lock (_lock) { lcCheck = CountActiveLeasesForServiceLocked(svc); }
                    if (svc.ProtectedIfActiveLease && lcCheck > 0)
                    {
                        return new Dictionary<string, object> { { "ok", false }, { "skipped", "protected_active_lease" }, { "module", svc.ModuleId } };
                    }
                }

                svc.Status = "stopping";
                if (releaseLeases)
                {
                    try { ReleaseLease(new Dictionary<string, object> { { "module", svc.ModuleId }, { "unload", true } }); } catch { }
                    if (!string.Equals(svc.Folder, svc.ModuleId, StringComparison.OrdinalIgnoreCase))
                    {
                        try { ReleaseLease(new Dictionary<string, object> { { "module", svc.Folder }, { "unload", true } }); } catch { }
                    }
                }

                int exitCode = 0;
                if (!string.IsNullOrWhiteSpace(svc.StopScript))
                {
                    try { exitCode = RunModuleLifecycleScript(svc, svc.StopScript, "stop", 15000); } catch { exitCode = -1; }
                }

                svc.Status = isAutoEvict ? "evicted" : "stopped";
                svc.LastEvictedUtc = DateTime.UtcNow;
                svc.EvictionReason = reason;
                svc.EvictionCount++;
                svc.StartedUtc = DateTime.MinValue;
                PersistServicesState();
                RecordEvent("service_evict", svc.ModuleId, "Stopped/evicted cleanly (reason=" + reason + ", exit=" + exitCode + ")", new Dictionary<string, object>
                {
                    { "reason", reason },
                    { "eviction_count", svc.EvictionCount }
                });

                int lcAfter;
                lock (_lock) { lcAfter = CountActiveLeasesForServiceLocked(svc); }
                return new Dictionary<string, object>
                {
                    { "ok", true },
                    { "module", svc.ModuleId },
                    { "reason", reason },
                    { "service", svc.ToDict(lcAfter, false) }
                };
            }
        }

        public Dictionary<string, object> EvictIdleServices(int maxIdleSecOverride = -1, bool forcePressure = false)
        {
            List<ServiceRuntimeRecord> candidates;
            lock (_lock)
            {
                candidates = new List<ServiceRuntimeRecord>(_services.Values);
            }
            candidates.Sort((a, b) => DateTime.Compare(a.LastUsedUtc, b.LastUsedUtc));

            var evicted = new List<string>();
            var now = DateTime.UtcNow;
            foreach (var svc in candidates)
            {
                if (svc.Startup != "on_demand") continue;
                if (string.IsNullOrWhiteSpace(svc.StopScript)) continue;
                if (svc.ActiveRequests > 0) continue;

                int lc;
                lock (_lock) { lc = CountActiveLeasesForServiceLocked(svc); }
                if (svc.ProtectedIfActiveLease && lc > 0) continue;

                bool alive = (svc.Status == "running") || (!string.IsNullOrWhiteSpace(svc.HealthPath) && CheckServiceHealth(svc, 500));
                if (!alive) continue;

                if (!forcePressure && maxIdleSecOverride < 0 && svc.IdleTtlSec <= 0) continue;
                int effTtl = maxIdleSecOverride >= 0 ? maxIdleSecOverride : svc.IdleTtlSec;

                double idleSec = svc.LastUsedUtc > DateTime.MinValue ? (now - svc.LastUsedUtc).TotalSeconds : 0.0;
                if (forcePressure || idleSec >= effTtl)
                {
                    var res = StopService(svc.ModuleId, forcePressure ? "memory_pressure" : "idle_ttl", true);
                    if (JsonUtil.GetBool(res, "ok", false))
                    {
                        evicted.Add(svc.ModuleId);
                    }
                }
            }

            return new Dictionary<string, object>
            {
                { "ok", true },
                { "evicted_modules", evicted },
                { "count", evicted.Count }
            };
        }

        public Dictionary<string, object> EnsureEssentialServices()
        {
            LoadModuleCatalog(true);
            List<ServiceRuntimeRecord> snapshot;
            lock (_lock)
            {
                snapshot = new List<ServiceRuntimeRecord>();
                foreach (var id in _moduleOrder)
                {
                    ServiceRuntimeRecord svc;
                    if (_services.TryGetValue(id, out svc)) snapshot.Add(svc);
                }
            }

            var started = new List<Dictionary<string, object>>();
            foreach (var svc in snapshot)
            {
                if (svc.Startup == "essential" && !string.IsNullOrWhiteSpace(svc.StartScript))
                {
                    started.Add(EnsureServiceStarted(svc.ModuleId, null));
                }
            }
            return new Dictionary<string, object>
            {
                { "ok", true },
                { "essential_services", started }
            };
        }

        private void OnReaperTick(object state)
        {
            if (Interlocked.CompareExchange(ref _reaperBusy, 1, 0) != 0) return;
            try
            {
                lock (_lock)
                {
                    PruneDeadOrExpiredLocked();
                }
                EvictIdleServices(-1, false);
            }
            catch (Exception ex)
            {
                Log("Reaper error: " + ex.Message);
            }
            finally
            {
                Interlocked.Exchange(ref _reaperBusy, 0);
            }
        }

        private void HandleModuleProxy(HttpListenerContext ctx, string moduleId, string subPath)
        {
            var req = ctx.Request;
            var resp = ctx.Response;
            var svc = FindService(moduleId);
            if (svc == null)
            {
                byte[] nb = Encoding.UTF8.GetBytes("{\"ok\":false,\"error\":\"Unknown module: " + moduleId + "\"}");
                resp.StatusCode = 404;
                resp.ContentType = "application/json; charset=utf-8";
                resp.ContentLength64 = nb.Length;
                resp.OutputStream.Write(nb, 0, nb.Length);
                resp.Close();
                return;
            }
            if (svc.DefaultPort <= 0 && string.IsNullOrWhiteSpace(svc.PortFile))
            {
                byte[] nb = Encoding.UTF8.GetBytes("{\"ok\":false,\"error\":\"Module " + svc.ModuleId + " is a task/MCP worker with no HTTP port\"}");
                resp.StatusCode = 400;
                resp.ContentType = "application/json; charset=utf-8";
                resp.ContentLength64 = nb.Length;
                resp.OutputStream.Write(nb, 0, nb.Length);
                resp.Close();
                return;
            }

            Interlocked.Increment(ref svc.ActiveRequests);
            svc.LastUsedUtc = DateTime.UtcNow;
            try
            {
                EnsureServiceStarted(svc.ModuleId, null);
                int port = svc.ResolveLivePort(_jarvisRoot);
                if (port <= 0) port = svc.DefaultPort;
                string normalizedSub = string.IsNullOrEmpty(subPath) ? "/" : (subPath.StartsWith("/") ? subPath : "/" + subPath);
                string query = (req.Url != null) ? req.Url.Query : "";
                string targetUrl = "http://" + svc.Host + ":" + port + normalizedSub + query;

                var up = (HttpWebRequest)WebRequest.Create(targetUrl);
                up.Method = req.HttpMethod;
                up.Proxy = null;
                up.AllowAutoRedirect = false;
                up.Timeout = 180000;
                up.ReadWriteTimeout = 180000;
                if (!string.IsNullOrEmpty(req.ContentType)) up.ContentType = req.ContentType;
                foreach (string hKey in req.Headers.AllKeys)
                {
                    if (string.IsNullOrEmpty(hKey)) continue;
                    string hl = hKey.ToLowerInvariant();
                    if (hl == "authorization" || hl == "accept" || hl.StartsWith("x-"))
                    {
                        try { up.Headers[hKey] = req.Headers[hKey]; } catch { }
                    }
                }
                up.Headers["X-Jarvis-Core-Proxied"] = "1";

                if (req.HasEntityBody)
                {
                    using (var ms = new MemoryStream())
                    {
                        req.InputStream.CopyTo(ms);
                        byte[] reqBytes = ms.ToArray();
                        up.ContentLength = reqBytes.Length;
                        using (var us = up.GetRequestStream()) us.Write(reqBytes, 0, reqBytes.Length);
                    }
                }
                else if (up.Method == "POST" || up.Method == "PUT" || up.Method == "PATCH")
                {
                    up.ContentLength = 0;
                }

                HttpWebResponse upResp = null;
                try
                {
                    upResp = (HttpWebResponse)up.GetResponse();
                }
                catch (WebException wex)
                {
                    upResp = wex.Response as HttpWebResponse;
                    if (upResp == null) throw;
                }

                using (upResp)
                {
                    resp.StatusCode = (int)upResp.StatusCode;
                    if (!string.IsNullOrEmpty(upResp.ContentType)) resp.ContentType = upResp.ContentType;
                    foreach (string rk in upResp.Headers.AllKeys)
                    {
                        if (rk != null && rk.StartsWith("X-", StringComparison.OrdinalIgnoreCase))
                        {
                            try { resp.Headers[rk] = upResp.Headers[rk]; } catch { }
                        }
                    }
                    bool isSse = (upResp.ContentType ?? "").IndexOf("event-stream", StringComparison.OrdinalIgnoreCase) >= 0;
                    if (upResp.ContentLength >= 0 && !isSse)
                    {
                        try { resp.ContentLength64 = upResp.ContentLength; } catch { }
                    }
                    else if (isSse)
                    {
                        resp.SendChunked = true;
                    }
                    using (var rs = upResp.GetResponseStream())
                    {
                        if (rs != null)
                        {
                            byte[] buf = new byte[8192];
                            int n;
                            while ((n = rs.Read(buf, 0, buf.Length)) > 0)
                            {
                                resp.OutputStream.Write(buf, 0, n);
                                if (isSse) resp.OutputStream.Flush();
                            }
                        }
                    }
                    resp.Close();
                    RecordEvent("proxy_call", svc.ModuleId, req.HttpMethod + " " + normalizedSub + " -> " + (int)upResp.StatusCode, null);
                }
            }
            catch (LeaseConflictException lex)
            {
                try
                {
                    byte[] eb = Encoding.UTF8.GetBytes(JsonUtil.Serialize(new Dictionary<string, object>
                    {
                        { "ok", false },
                        { "code", lex.Code },
                        { "error", lex.Message }
                    }));
                    resp.StatusCode = lex.StatusCode;
                    resp.ContentType = "application/json; charset=utf-8";
                    resp.ContentLength64 = eb.Length;
                    resp.OutputStream.Write(eb, 0, eb.Length);
                    resp.Close();
                }
                catch { }
            }
            catch (Exception ex)
            {
                try
                {
                    byte[] eb = Encoding.UTF8.GetBytes(JsonUtil.Serialize(new Dictionary<string, object>
                    {
                        { "ok", false },
                        { "error", ex.Message }
                    }));
                    resp.StatusCode = 502;
                    resp.ContentType = "application/json; charset=utf-8";
                    resp.ContentLength64 = eb.Length;
                    resp.OutputStream.Write(eb, 0, eb.Length);
                    resp.Close();
                }
                catch { }
            }
            finally
            {
                Interlocked.Decrement(ref svc.ActiveRequests);
                svc.LastUsedUtc = DateTime.UtcNow;
                PersistServicesState();
            }
        }

        public Dictionary<string, object> GetStatus()
        {
            var hw = RefreshHardware();
            var idx = RescanModels();
            var svcs = GetServices(true);
            var evts = GetEvents(20);
            List<Dictionary<string, object>> leasesOut = new List<Dictionary<string, object>>();
            lock (_lock)
            {
                PruneDeadOrExpiredLocked();
                foreach (var l in _leases) leasesOut.Add(l.ToDict());
            }
            return new Dictionary<string, object>
            {
                { "ok", true },
                { "pid", Process.GetCurrentProcess().Id },
                { "port", _port },
                { "uptime_sec", Math.Round((DateTime.UtcNow - _startedUtc).TotalSeconds, 1) },
                { "jarvis_root", _jarvisRoot },
                { "core_root", _coreRoot },
                { "models_root", _modelsRoot },
                { "workspaces_root", _workspacesRoot },
                { "hardware", hw },
                { "models_count", idx["count"] },
                { "models_domains", idx["domains"] },
                { "active_leases", leasesOut },
                { "services", svcs["services"] },
                { "recent_events", evts["events"] }
            };
        }

        public int Serve()
        {
            ServicePointManager.DefaultConnectionLimit = 64;
            ServicePointManager.Expect100Continue = false;

            RestorePersistedStateAtBoot();
            LoadModuleCatalog(true);
            RefreshHardware();
            RescanModels();
            PersistLeasesLocked();
            PersistSnapshotsLocked();
            PersistServicesState();

            string pidPath = Path.Combine(_stateDir, "core.pid");
            File.WriteAllText(pidPath, Process.GetCurrentProcess().Id.ToString(), new UTF8Encoding(false));

            _reaperTimer = new Timer(OnReaperTick, null, 10000, 10000);

            var listener = new HttpListener();
            listener.Prefixes.Add(string.Format("http://127.0.0.1:{0}/", _port));
            listener.Start();
            Log("Jarvis Core listening on http://127.0.0.1:" + _port + " (jarvis_root=" + _jarvisRoot + ")");
            Console.WriteLine("Jarvis Core ready on http://127.0.0.1:" + _port);

            bool stopping = false;
            Console.CancelKeyPress += (s, e) => { e.Cancel = true; stopping = true; listener.Stop(); };

            while (!stopping)
            {
                try
                {
                    var ctx = listener.GetContext();
                    ThreadPool.QueueUserWorkItem(delegate { HandleHttp(ctx); });
                }
                catch (HttpListenerException) { break; }
                catch (Exception ex) { Log("Accept error: " + ex.Message); }
            }

            try { if (_reaperTimer != null) _reaperTimer.Dispose(); } catch { }
            StopAllWorkers();
            try { if (File.Exists(pidPath)) File.Delete(pidPath); } catch { }
            return 0;
        }

        private void HandleHttp(HttpListenerContext ctx)
        {
            var req = ctx.Request;
            var resp = ctx.Response;
            int status = 200;
            object resultObj = null;
            try
            {
                string rawAbsPath = (req.Url != null ? req.Url.AbsolutePath : "/");
                string path = rawAbsPath.TrimEnd('/').ToLowerInvariant();
                if (string.IsNullOrEmpty(path)) path = "/";

                if (path.StartsWith("/modules/") || path.StartsWith("/v1/modules/"))
                {
                    string prefix = path.StartsWith("/v1/modules/") ? "/v1/modules/" : "/modules/";
                    string rem = rawAbsPath.Substring(prefix.Length);
                    int slash = rem.IndexOf('/');
                    string modId = slash >= 0 ? rem.Substring(0, slash) : rem;
                    string subPath = slash >= 0 ? rem.Substring(slash) : "/";
                    HandleModuleProxy(ctx, modId, subPath);
                    return;
                }

                string method = req.HttpMethod.ToUpperInvariant();
                string bodyText = "";
                if (req.HasEntityBody)
                {
                    using (var sr = new StreamReader(req.InputStream, Encoding.UTF8)) bodyText = sr.ReadToEnd();
                }
                var body = JsonUtil.ParseObject(bodyText);

                if (method == "GET" && path == "/health")
                {
                    resultObj = new Dictionary<string, object>
                    {
                        { "ok", true },
                        { "pid", Process.GetCurrentProcess().Id },
                        { "port", _port },
                        { "uptime_sec", Math.Round((DateTime.UtcNow - _startedUtc).TotalSeconds, 1) },
                        { "jarvis_root", _jarvisRoot },
                        { "core_root", _coreRoot },
                        { "models_root", _modelsRoot },
                        { "workspaces_root", _workspacesRoot }
                    };
                }
                else if (method == "GET" && path == "/v1/status")
                {
                    resultObj = GetStatus();
                }
                else if (method == "GET" && path == "/v1/services")
                {
                    bool liveProbe = true;
                    if (req.QueryString != null && req.QueryString["probe"] == "0")
                        liveProbe = false;
                    resultObj = GetServices(liveProbe);
                }
                else if (method == "GET" && path == "/v1/events")
                {
                    int lim = 60;
                    if (req.QueryString != null && !string.IsNullOrEmpty(req.QueryString["limit"]))
                        int.TryParse(req.QueryString["limit"], out lim);
                    resultObj = GetEvents(lim);
                }
                else if (method == "POST" && path == "/v1/services/ensure-essential")
                {
                    resultObj = EnsureEssentialServices();
                }
                else if (method == "POST" && path == "/v1/services/evict-idle")
                {
                    int maxIdle = body.ContainsKey("max_idle_sec") ? JsonUtil.GetInt(body, "max_idle_sec", -1) : -1;
                    bool pressure = JsonUtil.GetBool(body, "force_pressure", false);
                    resultObj = EvictIdleServices(maxIdle, pressure);
                }
                else if (method == "POST" && path == "/v1/services/ensure")
                {
                    resultObj = EnsureServiceStarted(JsonUtil.GetStr(body, "module"), body);
                }
                else if (method == "POST" && path.StartsWith("/v1/services/") && path.EndsWith("/ensure"))
                {
                    string mod = rawAbsPath.Substring("/v1/services/".Length);
                    mod = mod.Substring(0, mod.Length - "/ensure".Length).Trim('/');
                    resultObj = EnsureServiceStarted(mod, body);
                }
                else if (method == "POST" && path.StartsWith("/v1/services/") && path.EndsWith("/touch"))
                {
                    string mod = rawAbsPath.Substring("/v1/services/".Length);
                    mod = mod.Substring(0, mod.Length - "/touch".Length).Trim('/');
                    resultObj = TouchService(mod);
                }
                else if (method == "POST" && path.StartsWith("/v1/services/") && (path.EndsWith("/stop") || path.EndsWith("/release")))
                {
                    string mod = rawAbsPath.Substring("/v1/services/".Length);
                    int cut = mod.LastIndexOf('/');
                    if (cut > 0) mod = mod.Substring(0, cut).Trim('/');
                    string reason = JsonUtil.GetStr(body, "reason", "manual_stop");
                    bool relLeases = !body.ContainsKey("release_leases") || JsonUtil.GetBool(body, "release_leases", true);
                    resultObj = StopService(mod, reason, relLeases);
                }
                else if (method == "GET" && path == "/v1/system/hardware")
                {
                    resultObj = RefreshHardware();
                }
                else if (method == "GET" && path == "/v1/toolchain")
                {
                    resultObj = GetToolchain();
                }
                else if (method == "GET" && path == "/v1/models")
                {
                    lock (_lock) { resultObj = _lastModelsIndex; }
                    if (resultObj == null) resultObj = RescanModels();
                }
                else if (method == "POST" && path == "/v1/models/scan")
                {
                    resultObj = RescanModels();
                }
                else if (method == "GET" && path == "/v1/leases")
                {
                    lock (_lock)
                    {
                        PruneDeadOrExpiredLocked();
                        var list = new List<Dictionary<string, object>>();
                        foreach (var l in _leases) list.Add(l.ToDict());
                        resultObj = new Dictionary<string, object> { { "ok", true }, { "leases", list } };
                    }
                }
                else if (method == "POST" && path == "/v1/runtime/acquire")
                {
                    resultObj = AcquireRuntime(body);
                }
                else if (method == "POST" && path == "/v1/runtime/heartbeat")
                {
                    resultObj = Heartbeat(body);
                }
                else if (method == "POST" && path == "/v1/runtime/report")
                {
                    resultObj = ReportUsage(body);
                }
                else if (method == "POST" && path == "/v1/runtime/release")
                {
                    resultObj = ReleaseLease(body);
                }
                else if (method == "GET" && path == "/v1/runtime/snapshots")
                {
                    resultObj = GetSnapshots();
                }
                else if (method == "POST" && path == "/v1/runtime/restore")
                {
                    resultObj = RestoreSnapshot(body);
                }
                else if (method == "POST" && path == "/v1/runtime/stop-all")
                {
                    resultObj = StopAllWorkers();
                }
                else if (method == "POST" && path == "/v1/shutdown")
                {
                    resultObj = StopAllWorkers();
                    var th = new Thread(() =>
                    {
                        Thread.Sleep(150);
                        try
                        {
                            string pidPath = Path.Combine(_coreRoot, "state", "core.pid");
                            if (File.Exists(pidPath)) File.Delete(pidPath);
                        }
                        catch { }
                        Environment.Exit(0);
                    });
                    th.IsBackground = true;
                    th.Start();
                }
                else
                {
                    status = 404;
                    resultObj = new Dictionary<string, object> { { "ok", false }, { "error", "Not found: " + method + " " + path } };
                }
            }
            catch (LeaseConflictException lex)
            {
                status = lex.StatusCode;
                Log("HTTP conflict (" + lex.Code + "): " + lex.Message);
                var errDict = new Dictionary<string, object>
                {
                    { "ok", false },
                    { "code", lex.Code },
                    { "error", lex.Message }
                };
                if (lex.ExtraData != null)
                {
                    foreach (var kv in lex.ExtraData) errDict[kv.Key] = kv.Value;
                }
                resultObj = errDict;
            }
            catch (Exception ex)
            {
                status = 500;
                Log("HTTP error: " + ex);
                resultObj = new Dictionary<string, object> { { "ok", false }, { "error", ex.Message } };
            }

            try
            {
                byte[] bytes = Encoding.UTF8.GetBytes(JsonUtil.Serialize(resultObj));
                resp.StatusCode = status;
                resp.ContentType = "application/json; charset=utf-8";
                resp.ContentLength64 = bytes.Length;
                resp.OutputStream.Write(bytes, 0, bytes.Length);
                resp.Close();
            }
            catch { }
        }
    }

    internal static class Program
    {
        [return: MarshalAs(UnmanagedType.Bool)]
        [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        private static extern bool CreateProcessW(
            string lpApplicationName,
            string lpCommandLine,
            IntPtr lpProcessAttributes,
            IntPtr lpThreadAttributes,
            bool bInheritHandles,
            uint dwCreationFlags,
            IntPtr lpEnvironment,
            string lpCurrentDirectory,
            ref STARTUPINFO lpStartupInfo,
            out PROCESS_INFORMATION lpProcessInformation);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool CloseHandle(IntPtr hObject);

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct STARTUPINFO
        {
            public int cb;
            public string lpReserved;
            public string lpDesktop;
            public string lpTitle;
            public int dwX, dwY, dwXSize, dwYSize;
            public int dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags;
            public short wShowWindow, cbReserved2;
            public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct PROCESS_INFORMATION
        {
            public IntPtr hProcess;
            public IntPtr hThread;
            public int dwProcessId;
            public int dwThreadId;
        }

        private static bool StartDetachedProcess(string exePath, string args, string workDir)
        {
            var si = new STARTUPINFO();
            si.cb = Marshal.SizeOf(typeof(STARTUPINFO));
            PROCESS_INFORMATION pi;
            const uint DETACHED_PROCESS = 0x00000008;
            const uint CREATE_NO_WINDOW = 0x08000000;
            const uint CREATE_NEW_PROCESS_GROUP = 0x00000200;
            string cmdLine = "\"" + exePath + "\" " + args;
            bool ok = CreateProcessW(
                null,
                cmdLine,
                IntPtr.Zero,
                IntPtr.Zero,
                false,
                DETACHED_PROCESS | CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP,
                IntPtr.Zero,
                workDir,
                ref si,
                out pi);
            if (ok)
            {
                if (pi.hThread != IntPtr.Zero) CloseHandle(pi.hThread);
                if (pi.hProcess != IntPtr.Zero) CloseHandle(pi.hProcess);
            }
            return ok;
        }

        private static string DetectCoreRoot()
        {
            string exeDir = AppDomain.CurrentDomain.BaseDirectory;
            var cur = new DirectoryInfo(exeDir);
            for (int i = 0; i < 4 && cur != null; i++)
            {
                if (File.Exists(Path.Combine(cur.FullName, "START_CORE.bat")) ||
                    Directory.Exists(Path.Combine(cur.FullName, "runtime")))
                {
                    return cur.FullName;
                }
                cur = cur.Parent;
            }
            return Path.GetFullPath(Path.Combine(exeDir, ".."));
        }

        private static string HttpCall(string url, string method, string jsonBody, int timeoutMs)
        {
            var req = (HttpWebRequest)WebRequest.Create(url);
            req.Method = method;
            req.Timeout = timeoutMs;
            req.ReadWriteTimeout = timeoutMs;
            req.Proxy = null;
            if (!string.IsNullOrEmpty(jsonBody))
            {
                byte[] b = Encoding.UTF8.GetBytes(jsonBody);
                req.ContentType = "application/json; charset=utf-8";
                req.ContentLength = b.Length;
                using (var s = req.GetRequestStream()) s.Write(b, 0, b.Length);
            }
            else if (method == "POST" || method == "PUT" || method == "PATCH")
            {
                req.ContentLength = 0;
            }
            try
            {
                using (var resp = (HttpWebResponse)req.GetResponse())
                using (var sr = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
                {
                    return sr.ReadToEnd();
                }
            }
            catch (WebException wex)
            {
                if (wex.Response != null)
                {
                    using (var er = wex.Response)
                    using (var sr = new StreamReader(er.GetResponseStream(), Encoding.UTF8))
                    {
                        return sr.ReadToEnd();
                    }
                }
                throw;
            }
        }

        private static bool EnsureCoreDaemonRunning(int port, string coreRoot, string jarvisRoot)
        {
            string healthUrl = string.Format("http://127.0.0.1:{0}/health", port);
            try
            {
                string h = HttpCall(healthUrl, "GET", null, 1200);
                if (!string.IsNullOrWhiteSpace(h)) return true;
            }
            catch { }

            string exeSelf = Process.GetCurrentProcess().MainModule.FileName;
            string serveArgs = string.Format("serve --port {0} --core-root \"{1}\" --jarvis-root \"{2}\"", port, coreRoot, jarvisRoot);
            if (!StartDetachedProcess(exeSelf, serveArgs, coreRoot))
            {
                var psi = new ProcessStartInfo
                {
                    FileName = exeSelf,
                    Arguments = serveArgs,
                    WorkingDirectory = coreRoot,
                    UseShellExecute = false,
                    CreateNoWindow = true
                };
                Process.Start(psi);
            }

            for (int i = 0; i < 30; i++)
            {
                try
                {
                    string h = HttpCall(healthUrl, "GET", null, 1000);
                    if (!string.IsNullOrWhiteSpace(h)) return true;
                }
                catch { }
                Thread.Sleep(500);
            }
            return false;
        }

        private static Dictionary<string, object> McpToolDef(string name, string desc, Dictionary<string, object> props, string[] req)
        {
            var schema = new Dictionary<string, object>
            {
                { "type", "object" },
                { "properties", props ?? new Dictionary<string, object>() }
            };
            if (req != null && req.Length > 0) schema["required"] = req;
            return new Dictionary<string, object>
            {
                { "name", name },
                { "description", desc },
                { "inputSchema", schema }
            };
        }

        private static int RunCoreMcpStdio(int port, string coreRoot, string jarvisRoot)
        {
            Console.InputEncoding = Encoding.UTF8;
            Console.OutputEncoding = new UTF8Encoding(false);
            string baseUrl = "http://127.0.0.1:" + port;

            var tools = new object[]
            {
                McpToolDef("core_status", "Inspect Jarvis Core status: live hardware RAM/VRAM, active model leases, supervised modules, and recent lifecycle events.", new Dictionary<string, object>(), null),
                McpToolDef("list_modules", "List all modules registered in modules/modules.json with runtime state, endpoint URL, workspace directory, idle TTL countdown, wake/eviction counters.", new Dictionary<string, object>(), null),
                McpToolDef("ensure_module", "Lazily wake an on-demand or essential module via Jarvis Core if stopped, returning its live endpoint URL and status.", new Dictionary<string, object>
                {
                    { "module", new Dictionary<string, object> { { "type", "string" }, { "description", "Module id (e.g. cloud-router, audio-engine, agentic-dev-kit)." } } }
                }, new[] { "module" }),
                McpToolDef("stop_module", "Gracefully stop/evict a module and release any matching Core runtime leases.", new Dictionary<string, object>
                {
                    { "module", new Dictionary<string, object> { { "type", "string" }, { "description", "Module id to stop." } } },
                    { "reason", new Dictionary<string, object> { { "type", "string" }, { "description", "Optional stop reason (default manual_stop)." } } }
                }, new[] { "module" }),
                McpToolDef("evict_idle_modules", "Trigger Core's idle eviction sweep immediately for on-demand modules.", new Dictionary<string, object>
                {
                    { "max_idle_sec", new Dictionary<string, object> { { "type", "integer" }, { "description", "Optional idle age threshold override in seconds (0 = evict any unblocked idle on-demand module)." } } },
                    { "force_pressure", new Dictionary<string, object> { { "type", "boolean" }, { "description", "Evict eligible idle on-demand modules immediately regardless of TTL." } } }
                }, null),
                McpToolDef("list_events", "Inspect Core's central ledger of module wakes, evictions, lease allocations, expirations, and proxied calls.", new Dictionary<string, object>
                {
                    { "limit", new Dictionary<string, object> { { "type", "integer" }, { "description", "Maximum events to return (default 40)." } } }
                }, null),
                McpToolDef("call_module_http", "Invoke any HTTP endpoint on a module through Core (/modules/<module><path>). Automatically wakes the module if asleep and refreshes its idle timer.", new Dictionary<string, object>
                {
                    { "module", new Dictionary<string, object> { { "type", "string" }, { "description", "Target module id (e.g. cloud-router, audio-engine)." } } },
                    { "method", new Dictionary<string, object> { { "type", "string" }, { "description", "HTTP method (GET, POST, etc., default GET)." } } },
                    { "path", new Dictionary<string, object> { { "type", "string" }, { "description", "Relative path on module (e.g. /api/v1/health or /v1/models)." } } },
                    { "body", new Dictionary<string, object> { { "type", "object" }, { "description", "Optional JSON request body." } } }
                }, new[] { "module" }),
                McpToolDef("list_models", "List all locally discovered models per module domain and directory.", new Dictionary<string, object>(), null),
                McpToolDef("release_runtime", "Release local GPU/RAM runtime leases held by a module or lease_id.", new Dictionary<string, object>
                {
                    { "module", new Dictionary<string, object> { { "type", "string" }, { "description", "Module id whose leases to release." } } },
                    { "lease_id", new Dictionary<string, object> { { "type", "string" }, { "description", "Specific lease ID to release." } } }
                }, null)
            };

            string line;
            while ((line = Console.In.ReadLine()) != null)
            {
                if (string.IsNullOrWhiteSpace(line)) continue;
                Dictionary<string, object> req;
                try { req = JsonUtil.ParseObject(line); }
                catch { continue; }
                bool hasId = req.ContainsKey("id");
                object id = hasId ? req["id"] : null;
                string method = JsonUtil.GetStr(req, "method");
                var prm = req.ContainsKey("params") ? req["params"] as Dictionary<string, object> : new Dictionary<string, object>();
                if (prm == null) prm = new Dictionary<string, object>();

                try
                {
                    object result = null;
                    if (method == "initialize")
                    {
                        result = new Dictionary<string, object>
                        {
                            { "protocolVersion", "2024-11-05" },
                            { "capabilities", new Dictionary<string, object> { { "tools", new Dictionary<string, object>() } } },
                            { "serverInfo", new Dictionary<string, object> { { "name", "jarvis-core-supervisor" }, { "version", "2.0.0" } } }
                        };
                    }
                    else if (method == "notifications/initialized" || !hasId)
                    {
                        continue;
                    }
                    else if (method == "ping")
                    {
                        result = new Dictionary<string, object>();
                    }
                    else if (method == "tools/list")
                    {
                        result = new Dictionary<string, object> { { "tools", tools } };
                    }
                    else if (method == "tools/call")
                    {
                        EnsureCoreDaemonRunning(port, coreRoot, jarvisRoot);
                        string tName = JsonUtil.GetStr(prm, "name");
                        var tArgs = prm.ContainsKey("arguments") ? prm["arguments"] as Dictionary<string, object> : new Dictionary<string, object>();
                        if (tArgs == null) tArgs = new Dictionary<string, object>();
                        string rawText;
                        bool isErr = false;

                        if (tName == "core_status")
                            rawText = HttpCall(baseUrl + "/v1/status", "GET", null, 8000);
                        else if (tName == "list_modules")
                            rawText = HttpCall(baseUrl + "/v1/services", "GET", null, 8000);
                        else if (tName == "ensure_module")
                        {
                            string m = Uri.EscapeDataString(JsonUtil.GetStr(tArgs, "module"));
                            rawText = HttpCall(baseUrl + "/v1/services/" + m + "/ensure", "POST", "{}", 65000);
                        }
                        else if (tName == "stop_module")
                        {
                            string m = Uri.EscapeDataString(JsonUtil.GetStr(tArgs, "module"));
                            string reason = JsonUtil.GetStr(tArgs, "reason", "manual_stop");
                            rawText = HttpCall(baseUrl + "/v1/services/" + m + "/stop", "POST", JsonUtil.Serialize(new Dictionary<string, object> { { "reason", reason } }), 25000);
                        }
                        else if (tName == "evict_idle_modules")
                        {
                            rawText = HttpCall(baseUrl + "/v1/services/evict-idle", "POST", JsonUtil.Serialize(tArgs), 30000);
                        }
                        else if (tName == "list_events")
                        {
                            int lim = JsonUtil.GetInt(tArgs, "limit", 40);
                            rawText = HttpCall(baseUrl + "/v1/events?limit=" + lim, "GET", null, 5000);
                        }
                        else if (tName == "call_module_http")
                        {
                            string mod = Uri.EscapeDataString(JsonUtil.GetStr(tArgs, "module"));
                            string httpMethod = JsonUtil.GetStr(tArgs, "method", "GET").ToUpperInvariant();
                            string sub = JsonUtil.GetStr(tArgs, "path", "/");
                            if (!sub.StartsWith("/")) sub = "/" + sub;
                            string bodyJson = null;
                            if (tArgs.ContainsKey("body") && tArgs["body"] != null)
                                bodyJson = JsonUtil.Serialize(tArgs["body"]);
                            rawText = HttpCall(baseUrl + "/modules/" + mod + sub, httpMethod, bodyJson, 120000);
                        }
                        else if (tName == "list_models")
                            rawText = HttpCall(baseUrl + "/v1/models", "GET", null, 8000);
                        else if (tName == "release_runtime")
                            rawText = HttpCall(baseUrl + "/v1/runtime/release", "POST", JsonUtil.Serialize(tArgs), 15000);
                        else
                        {
                            rawText = "{\"ok\":false,\"error\":\"Unknown Core MCP tool: " + tName + "\"}";
                            isErr = true;
                        }

                        result = new Dictionary<string, object>
                        {
                            { "content", new object[] { new Dictionary<string, object> { { "type", "text" }, { "text", rawText } } } },
                            { "isError", isErr }
                        };
                    }
                    else
                    {
                        Console.Out.WriteLine(JsonUtil.Serialize(new Dictionary<string, object>
                        {
                            { "jsonrpc", "2.0" },
                            { "id", id },
                            { "error", new Dictionary<string, object> { { "code", -32601 }, { "message", "Method not found: " + method } } }
                        }));
                        Console.Out.Flush();
                        continue;
                    }

                    Console.Out.WriteLine(JsonUtil.Serialize(new Dictionary<string, object>
                    {
                        { "jsonrpc", "2.0" },
                        { "id", id },
                        { "result", result }
                    }));
                    Console.Out.Flush();
                }
                catch (Exception ex)
                {
                    if (hasId)
                    {
                        Console.Out.WriteLine(JsonUtil.Serialize(new Dictionary<string, object>
                        {
                            { "jsonrpc", "2.0" },
                            { "id", id },
                            { "error", new Dictionary<string, object> { { "code", -32000 }, { "message", ex.Message } } }
                        }));
                        Console.Out.Flush();
                    }
                }
            }
            return 0;
        }

        public static int Main(string[] args)
        {
            string cmd = args.Length > 0 ? args[0].ToLowerInvariant() : "status";
            int port = 11440;
            string jarvisRoot = "";
            string coreRoot = DetectCoreRoot();

            for (int i = 1; i < args.Length; i++)
            {
                if (args[i] == "--port" && i + 1 < args.Length) int.TryParse(args[++i], out port);
                else if (args[i] == "--jarvis-root" && i + 1 < args.Length)
                {
                    string cand = Path.GetFullPath(args[++i]);
                    if (Directory.Exists(cand) &&
                        (Directory.Exists(Path.Combine(cand, "modules")) ||
                         Directory.Exists(Path.Combine(cand, "models")) ||
                         Directory.Exists(Path.Combine(cand, "core"))))
                    {
                        jarvisRoot = cand;
                    }
                }
                else if (args[i] == "--core-root" && i + 1 < args.Length)
                {
                    string cand = Path.GetFullPath(args[++i]);
                    if (Directory.Exists(cand)) coreRoot = cand;
                }
            }
            if (string.IsNullOrWhiteSpace(jarvisRoot) || !Directory.Exists(jarvisRoot))
            {
                jarvisRoot = Directory.GetParent(coreRoot).FullName;
            }

            if (cmd == "serve")
            {
                var daemon = new CoreDaemon(jarvisRoot, coreRoot, port);
                return daemon.Serve();
            }
            if (cmd == "probe")
            {
                var hw = HardwareProbe.Probe(coreRoot);
                string stateDir = Path.Combine(coreRoot, "state");
                Directory.CreateDirectory(stateDir);
                File.WriteAllText(Path.Combine(stateDir, "hardware.json"), JsonUtil.Serialize(hw), new UTF8Encoding(false));
                Console.WriteLine(JsonUtil.Serialize(hw));
                return 0;
            }
            if (cmd == "scan")
            {
                var idx = ModelScanner.ScanWorkspace(jarvisRoot, coreRoot);
                string stateDir = Path.Combine(coreRoot, "state");
                Directory.CreateDirectory(stateDir);
                File.WriteAllText(Path.Combine(stateDir, "models_index.json"), JsonUtil.Serialize(idx), new UTF8Encoding(false));
                Console.WriteLine(JsonUtil.Serialize(idx));
                return 0;
            }
            if (cmd == "ensure")
            {
                string healthUrl = string.Format("http://127.0.0.1:{0}/health", port);
                try
                {
                    string h = HttpCall(healthUrl, "GET", null, 1500);
                    Console.WriteLine(h);
                    return 0;
                }
                catch { }

                string exeSelf = Process.GetCurrentProcess().MainModule.FileName;
                string serveArgs = string.Format("serve --port {0} --core-root \"{1}\" --jarvis-root \"{2}\"", port, coreRoot, jarvisRoot);
                if (!StartDetachedProcess(exeSelf, serveArgs, coreRoot))
                {
                    var psi = new ProcessStartInfo
                    {
                        FileName = exeSelf,
                        Arguments = serveArgs,
                        WorkingDirectory = coreRoot,
                        UseShellExecute = false,
                        CreateNoWindow = true
                    };
                    Process.Start(psi);
                }

                for (int i = 0; i < 30; i++)
                {
                    try
                    {
                        string h = HttpCall(healthUrl, "GET", null, 1000);
                        Console.WriteLine(h);
                        return 0;
                    }
                    catch { }
                    Thread.Sleep(500);
                }
                Console.Error.WriteLine("{\"ok\":false,\"error\":\"Timed out starting jarvis-core daemon\"}");
                return 1;
            }
            if (cmd == "status")
            {
                try
                {
                    Console.WriteLine(HttpCall(string.Format("http://127.0.0.1:{0}/v1/status", port), "GET", null, 3000));
                    return 0;
                }
                catch
                {
                    var daemon = new CoreDaemon(jarvisRoot, coreRoot, port);
                    var st = daemon.GetStatus();
                    st["daemon_online"] = false;
                    Console.WriteLine(JsonUtil.Serialize(st));
                    return 0;
                }
            }
            if (cmd == "stop")
            {
                try { HttpCall(string.Format("http://127.0.0.1:{0}/v1/runtime/stop-all", port), "POST", "{}", 30000); } catch { }
                string pidPath = Path.Combine(coreRoot, "state", "core.pid");
                if (File.Exists(pidPath))
                {
                    int pid;
                    if (int.TryParse(File.ReadAllText(pidPath).Trim(), out pid))
                    {
                        try
                        {
                            using (var p = Process.GetProcessById(pid))
                            {
                                if (p.MainModule != null && p.MainModule.FileName.StartsWith(coreRoot, StringComparison.OrdinalIgnoreCase))
                                    p.Kill();
                            }
                        }
                        catch { }
                    }
                    try { File.Delete(pidPath); } catch { }
                }
                Console.WriteLine("{\"ok\":true,\"stopped\":true}");
                return 0;
            }

            if (cmd == "mcp")
            {
                return RunCoreMcpStdio(port, coreRoot, jarvisRoot);
            }

            Console.Error.WriteLine("Usage: jarvis-core.exe <serve|ensure|probe|scan|status|stop|mcp> [--port 11440]");
            return 1;
        }
    }
}
