using System.IO.Compression;
using System.Security.Cryptography;
using System.Text.Json;
using Rgv.Offline;
using static Rgv.Offline.Package;

try
{
    if (args.Length is < 5 or > 6) throw new ArgumentException("用法 RgvPack full|web|delta 版本 干净的程序目录 输出.rgvupdate 说明 [基线目录]");
    var (kind, version, input, output, notes) = (args[0], args[1], Path.GetFullPath(args[2]), Path.GetFullPath(args[3]), args[4]);
    Require(kind is "full" or "web" or "delta" && (kind == "full") == (args.Length == 5), "完整包无需基线。网页和增量包需要上一版的发行目录。");
    Require(output.EndsWith(".rgvupdate",StringComparison.OrdinalIgnoreCase) && !File.Exists(output), "输出文件已存在或扩展名错误。");
    var target = Parse(version);
    Receipt? baseline = null;
    Release? old = null;
    if (args.Length == 6)
    {
        baseline = ReadStamp(args[5]);
        old = Verify(baseline);
        Require(target > Parse(old.Version), "新版本必须更高。");
        if (kind == "web") CheckTree(args[5], old);
    }
    var files = new List<Asset>();
    if (kind == "web") files.Add(old!.Files.Single(f => f.Path == Exe) with { Included = false });
    else files.Add(Describe(Exe));
    foreach (var path in Directory.EnumerateFiles(Path.Combine(input,Web),"*",new EnumerationOptions { RecurseSubdirectories=true, IgnoreInaccessible=false, AttributesToSkip=FileAttributes.ReparsePoint }).Order(StringComparer.Ordinal))
        files.Add(Describe(Path.GetRelativePath(input,path).Replace('\\','/')));
    Asset Describe(string rel)
    {
        var path = Path.Combine(input,rel);
        var hash = HashFile(path);
        return new(rel, new FileInfo(path).Length, hash, old?.Files.Any(f => f.Path == rel && f.Sha256 == hash) != true);
    }
    var core = kind == "web" ? old!.Core : CoreVersion(input);
    Require(files.Any(f => f.Included), "未检测到可发布的变更。");
    var release = new Release(Format,kind,version,core,1,baseline == null ? null : Hash(baseline.Content),notes,files.ToArray());
    var content = JsonSerializer.SerializeToUtf8Bytes(release,Json);
    using var pub = PublicKey();
    var fingerprint = Hash(pub.ExportSubjectPublicKeyInfo()).ToLowerInvariant();
    var keyFile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"RgvCollector","Signing",fingerprint+".dpapi");
    using var rsa = RSA.Create();
    var privateBytes = ProtectedData.Unprotect(File.ReadAllBytes(keyFile), null, DataProtectionScope.CurrentUser);
    try { rsa.ImportPkcs8PrivateKey(privateBytes, out _); }
    finally { CryptographicOperations.ZeroMemory(privateBytes); }
    var receipt = new Receipt(content,rsa.SignData(content,HashAlgorithmName.SHA256,RSASignaturePadding.Pss));
    Verify(receipt);
    var temp = output + "." + Guid.NewGuid().ToString("N") + ".tmp";
    try
    {
        using (var zip = ZipFile.Open(temp,ZipArchiveMode.Create))
        {
            using (var stream = zip.CreateEntry("manifest.json").Open()) stream.Write(content);
            using (var stream = zip.CreateEntry("manifest.sig").Open()) stream.Write(receipt.Signature);
            foreach (var f in files.Where(f => f.Included)) zip.CreateEntryFromFile(Path.Combine(input,f.Path), "files/" + f.Path,
                f.Path == Exe ? CompressionLevel.NoCompression : CompressionLevel.Optimal);
        }
        Read(temp);
        if (kind == "web") File.Copy(Path.Combine(args[5],Exe),Path.Combine(input,Exe));
        CheckTree(input,release);
        File.WriteAllBytes(Path.Combine(input,Stamp),JsonSerializer.SerializeToUtf8Bytes(receipt,Json));
        File.Move(temp,output);
    }
    finally { if (File.Exists(temp)) File.Delete(temp); }
    Console.WriteLine($"已签发 {kind} {version}，携带 {files.Count(f => f.Included)}/{files.Count} 项，公钥指纹 {fingerprint}");
}
catch (Exception e) { Console.Error.WriteLine(e.Message); return 1; }
return 0;
