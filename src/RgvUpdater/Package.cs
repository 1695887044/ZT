using System.Diagnostics;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace Rgv.Offline;

internal record Asset(string Path, long Size, string Sha256, bool Included);
internal record Release(string Format, string Kind, string Version, string Core, int DataSchema,
    string? BaseHash, string Notes, Asset[] Files);
internal record Receipt(byte[] Content, byte[] Signature);

// 开发端与现场使用同一套清单与验签规则。包内没有命令、可选路径或动态信任根。
internal static class Package
{
    public const string Exe = "RgvCollector.exe", Web = "wwwroot", Index = "wwwroot/index.html", Stamp = "release.rgv";
    public const long MaxPackageBytes = 1_100_000_000;
    public const string Format = "rgv.collector.win-x64/1";
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) {
        UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow, MaxDepth = 10
    };
    public static void Require(bool value, string reason)
    {
        if (!value) throw new InvalidDataException(reason);
    }
    public static RSA PublicKey()
    {
        using var reader = new StreamReader(typeof(Package).Assembly.GetManifestResourceStream("release.signer")!);
        var key = RSA.Create();
        key.ImportFromPem(reader.ReadToEnd());
        return key;
    }
    public static string Hash(byte[] bytes) => Convert.ToHexString(SHA256.HashData(bytes));
    public static string HashFile(string file)
    {
        using var input = File.OpenRead(file);
        return Convert.ToHexString(SHA256.HashData(input));
    }
    public static Version Parse(string version)
    {
        Require(Regex.IsMatch(version, @"\A1\.(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})\z"), "仅支持 1.x.y 三段数字版本。");
        var v = Version.Parse(version);
        Require(v.Minor < 65535 && v.Build < 65535, "版本号超出范围。");
        return v;
    }
    public static string CoreVersion(string root)
    {
        var info = FileVersionInfo.GetVersionInfo(Path.Combine(root, Exe));
        Require(info.ProductName == "RgvCollector", "所选目录中的程序不属于 RgvCollector。");
        return new Version(info.FileMajorPart, info.FileMinorPart, info.FileBuildPart).ToString();
    }
    public static Release Verify(Receipt receipt)
    {
        using var key = PublicKey();
        Require(key.VerifyData(receipt.Content, receipt.Signature, HashAlgorithmName.SHA256, RSASignaturePadding.Pss), "升级签名无效，请向开发方重新获取。");
        var m = JsonSerializer.Deserialize<Release>(receipt.Content, Json) ?? throw new InvalidDataException("缺少版本信息。");
        Require(m.Format == Format && m.DataSchema == 1 && m.Kind is "full" or "delta" or "web" &&
            m.Notes.Length <= 2000 && m.Files.Length is >= 2 and <= 4096, "产品、平台、数据库或升级格式不兼容。");
        Require(Parse(m.Version) >= Parse(m.Core) && (m.Kind == "web" || m.Version == m.Core), "程序和发行版本不匹配。");
        Require(m.Kind == "full" ? m.BaseHash == null : m.BaseHash?.Length == 64, "增量更新必须指定基线。");
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var file in m.Files)
        {
            Require(file.Path == Exe || file.Path == Index || Regex.IsMatch(file.Path,
                @"\Awwwroot/(assets|licenses)/[A-Za-z0-9_-][A-Za-z0-9_.-]{0,149}\.(js|css|wasm|txt|svg|png|woff2)\z"), "清单包含非程序文件或非法路径。");
            Require(seen.Add(file.Path) && file.Size is > 0 and <= 536870912 && file.Sha256.Length == 64, "清单文件重复或大小超限。");
            Require(m.Kind != "full" || file.Included, "完整包不能省略文件。");
            Require(m.Kind != "web" || file.Path != Exe || !file.Included, "网页包不能替换主程序。");
        }
        Require(seen.Contains(Exe) && seen.Contains(Index) && m.Files.Sum(f => f.Size) <= 1073741824, "清单缺少程序入口或超出容量限制。");
        return m;
    }
    public static Receipt ReadStamp(string root)
    {
        var path = Path.Combine(root, Stamp);
        Require(new FileInfo(path).Length <= 2_000_000, "版本记录过大。");
        return JsonSerializer.Deserialize<Receipt>(File.ReadAllBytes(path), Json) ?? throw new InvalidDataException("版本记录为空。");
    }
    public static bool Matches(string path, Asset file) => File.Exists(path) && new FileInfo(path).Length == file.Size && HashFile(path) == file.Sha256;
    public static void CheckTree(string root, Release release)
    {
        foreach (var f in release.Files) Require(Matches(Path.Combine(root,f.Path), f), "文件校验失败，" + f.Path);
        Require(CoreVersion(root) == release.Core, "应用程序版本与清单不一致。");
    }
    private static void CopyExactly(Stream input, Stream output, long size)
    {
        var buffer = new byte[81920];
        while (size > 0)
        {
            int n = input.Read(buffer, 0, (int)Math.Min(size, buffer.Length));
            if (n == 0) throw new EndOfStreamException("文件不完整。");
            output.Write(buffer,0,n);
            size -= n;
        }
        Require(input.ReadByte() == -1, "文件超过声明大小。");
    }
    private static byte[] Small(ZipArchive zip, string name, int limit)
    {
        var entry = zip.GetEntry(name) ?? throw new InvalidDataException("缺少 " + name);
        Require(entry.Length > 0 && entry.Length <= limit, "清单或签名长度无效。");
        using var stream = entry.Open();
        using var data = new MemoryStream();
        CopyExactly(stream,data,entry.Length);
        return data.ToArray();
    }
    public static (Receipt Stamp, Release Manifest) Read(string zipPath, string? stage = null, string? current = null, bool verifyContents = false)
    {
        using var fs = File.OpenRead(zipPath);
        Require(fs.Length <= MaxPackageBytes, "升级包超过容量限制。");
        using var zip = new ZipArchive(fs, ZipArchiveMode.Read);
        var receipt = new Receipt(Small(zip,"manifest.json",1_000_000), Small(zip,"manifest.sig",1024));
        var m = Verify(receipt);
        Require(zip.Entries.Count == 2 + m.Files.Count(f => f.Included) &&
            zip.Entries.Select(e => e.FullName).Distinct(StringComparer.OrdinalIgnoreCase).Count() == zip.Entries.Count, "包内存在重复、遗漏或额外文件。");
        foreach (var file in m.Files)
        {
            var entry = zip.GetEntry("files/" + file.Path);
            Require(file.Included ? entry?.Length == file.Size : entry == null, "包与清单不符，" + file.Path);
            if (stage == null)
            {
                if (verifyContents && file.Included)
                {
                    using var input = entry!.Open();
                    using var digest = SHA256.Create();
                    using var sink = new CryptoStream(Stream.Null, digest, CryptoStreamMode.Write);
                    CopyExactly(input, sink, file.Size);
                    sink.FlushFinalBlock();
                    Require(Convert.ToHexString(digest.Hash!) == file.Sha256, "文件校验失败，" + file.Path);
                }
                continue;
            }
            var target = Path.Combine(stage, file.Path);
            Directory.CreateDirectory(Path.GetDirectoryName(target)!);
            if (!file.Included) File.Copy(Path.Combine(current!, file.Path),target);
            else
            {
                using var input = entry!.Open();
                using var output = new FileStream(target,FileMode.CreateNew,FileAccess.Write,FileShare.None);
                CopyExactly(input,output,file.Size);
                output.Flush(true);
            }
        }
        if (stage != null)
        {
            CheckTree(stage,m);
            File.WriteAllBytes(Path.Combine(stage,Stamp),JsonSerializer.SerializeToUtf8Bytes(receipt,Json));
        }
        return (receipt,m);
    }
}
