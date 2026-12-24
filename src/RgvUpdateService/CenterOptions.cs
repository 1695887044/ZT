using System.Net;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text.Json;
using System.Text.RegularExpressions;
using Rgv.Offline;
using static Rgv.Offline.Package;

namespace Rgv.UpdateCenter;

// 受保护的本机配置。远端不提供目录、服务名、证书、命令行或监听参数。
internal sealed record CenterOptions(string ListenAddress, int Port, string CollectorService,
    string ServerCertificateSha256, Dictionary<string,string> Administrators, string[] AllowedClients)
{
    public static CenterOptions Load(string directory, bool service)
    {
        var options = JsonSerializer.Deserialize<CenterOptions>(File.ReadAllBytes(Path.Combine(directory,"settings.json")), Json)
            ?? throw new InvalidDataException("缺少升级中心配置。");
        Require(ValidAddress(options.ListenAddress) && options.Port is >= 1024 and <= 65535,
            "升级服务需要明确的本机回环或私网 IPv4 地址及端口。");
        Require(service || options.ListenAddress == "127.0.0.1", "控制台调试仅限本机回环。远程升级请安装 Windows 服务。");
        Require(Regex.IsMatch(options.CollectorService ?? "", @"\A[a-zA-Z0-9_.-]{1,80}\z"), "服务名不合法。");
        Require(options.AllowedClients is { Length: >= 1 and <= 64 } && options.AllowedClients.All(ValidAddress),
            "请指定允许访问的管理电脑 IPv4 地址。");
        Require(ValidHash(options.ServerCertificateSha256) && options.Administrators is { Count: >= 1 and <= 64 } &&
            options.Administrators.All(a => Regex.IsMatch(a.Key,@"\A[\p{L}\p{N}._ -]{1,50}\z") && ValidHash(a.Value)) &&
            options.Administrators.Values.Distinct(StringComparer.OrdinalIgnoreCase).Count() == options.Administrators.Count,
            "请配置有效的服务器和管理员证书 SHA-256 指纹，每张管理员证书只能对应一个人。");
        return options;
    }
    private static bool ValidHash(string? hash) => hash is { Length:64 } && hash.All(Uri.IsHexDigit);
    private static bool ValidAddress(string ip) => IPAddress.TryParse(ip,out var address) && address.ToString() == ip &&
        (ip == "127.0.0.1" || address.GetAddressBytes() is [10,_,_,_] or [172,>=16 and <=31,_,_] or [192,168,_,_]);
    private static bool Usable(X509Certificate2 cert, string purpose) =>
        cert.NotBefore.ToUniversalTime() <= DateTime.UtcNow && DateTime.UtcNow < cert.NotAfter.ToUniversalTime() &&
        cert.Extensions.OfType<X509EnhancedKeyUsageExtension>().Any(e=>e.EnhancedKeyUsages.Cast<Oid>().Any(o=>o.Value==purpose)) &&
        !cert.Extensions.OfType<X509BasicConstraintsExtension>().Any(e=>e.CertificateAuthority);
    private static string Fingerprint(X509Certificate2 cert) => cert.GetCertHashString(HashAlgorithmName.SHA256);
    // 显式钉住管理员叶证书。TLS 验证持有者的私钥，完全离线，无需为客户建立在线 CA。
    public string? Administrator(X509Certificate2? certificate)
    {
        if (certificate == null || !Usable(certificate,"1.3.6.1.5.5.7.3.2")) return null;
        var hash = Fingerprint(certificate);
        return Administrators.FirstOrDefault(a=>StringComparer.OrdinalIgnoreCase.Equals(a.Value,hash)).Key;
    }
    public X509Certificate2 ServerCertificate(string directory, bool service)
    {
        X509Certificate2 cert;
        if (service)
        {
            using var store = new X509Store(StoreName.My,StoreLocation.LocalMachine);
            store.Open(OpenFlags.ReadOnly | OpenFlags.OpenExistingOnly);
            cert = store.Certificates.SingleOrDefault(c=>StringComparer.OrdinalIgnoreCase.Equals(Fingerprint(c),ServerCertificateSha256))
                ?? throw new InvalidOperationException("未找到本机服务器证书。");
        }
        else
        {
            using var store = new X509Store(StoreName.My,StoreLocation.CurrentUser);
            store.Open(OpenFlags.ReadOnly | OpenFlags.OpenExistingOnly);
            cert = store.Certificates.SingleOrDefault(c=>StringComparer.OrdinalIgnoreCase.Equals(Fingerprint(c),ServerCertificateSha256))
                ?? throw new InvalidOperationException("未找到当前用户的调试服务器证书。");
        }
        Require(cert.HasPrivateKey && StringComparer.OrdinalIgnoreCase.Equals(Fingerprint(cert),ServerCertificateSha256) &&
            Usable(cert,"1.3.6.1.5.5.7.3.1") && cert.MatchesHostname(ListenAddress,allowWildcards:false,allowCommonName:false),
            "服务器证书、有效期、用途、私钥或 IP 地址与配置不匹配。");
        return cert;
    }
    internal void CheckTarget(Collector host, bool service)
    {
        Require(host.ServiceName == CollectorService, "采集服务名与安装记录不一致，请在部署机核对。");
        if (service) Require(host.RegisteredHere && (!host.Running || host.Mode == "Windows 服务"),
            "仅可管理本目录注册的 Windows 采集服务。请核对运行方式和注册路径。");
        else Require(!host.RegisteredHere && (!host.Running || host.PortableInSession),
            "本机调试只能管理同一会话的免安装实例。");
    }
}
