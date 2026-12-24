using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace RgvCollector.Api;

// 程序集固定两个内置模块和签发公钥。验过的同一份字节直接用于 HTTP 响应。
internal sealed record PayloadModule(string Id, string Name, string Release, string Anchor,
    string[] HostIds, string Notes, JsonElement? Fields, [property:JsonIgnore] byte[] Bytes, bool Builtin = false)
{
    public string File => Id + ".payload.js";
    public string Version { get; } = Release + "-" + Convert.ToHexString(SHA256.HashData(Bytes));
}

internal sealed class PayloadTrust
{
    private static readonly JsonSerializerOptions Json = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase, MaxDepth = 16 };
    private sealed record Envelope(byte[] Content, byte[] Signature);
    private sealed record Manifest(string Format, int PlatformMajor, string Version, string Notes, Part Part, byte[] Module);
    private sealed record Part(string Id, string Name, string Category, string Capability, Connection Connections,
        Compatibility Compatibility, Display Display, Dictionary<string, JsonElement> Parameters);
    private sealed record Connection(string Type, int ApiVersion, string Anchor, bool ReadOnly, JsonElement Fields);
    private sealed record Compatibility(string[] HostIds);
    private sealed record Display(string PreviewId, bool? Map2d, bool? Map3d, string WhenInvalid);
    private static readonly Regex Release = new(@"\A(0|[1-9][0-9]{0,5})(\.(0|[1-9][0-9]{0,5})){2}\z");
    internal static readonly Regex Identifier = new(@"\A[A-Za-z][A-Za-z0-9_-]{0,63}\z");
    private static readonly string[] Prototype = ["constructor", "toString", "valueOf", "hasOwnProperty", "isPrototypeOf", "propertyIsEnumerable", "toLocaleString"];
    private static readonly string[] Reserved = ["side-lift", "xyz-stage", "none", "pallet", "three_axis", "lift_dual_belt", ..Prototype];
    private readonly byte[]? _publicKey;
    public string? Fingerprint => _publicKey == null ? null : Convert.ToHexString(SHA256.HashData(_publicKey)).ToLowerInvariant();
    public int PlatformMajor => typeof(PayloadTrust).Assembly.GetName().Version!.Major;
    public readonly PayloadModule[] Builtins = [
        Builtin("side-lift", "侧挂升降双夹爪", "side-mount", ["rgv-side-mounted"]),
        Builtin("xyz-stage", "三轴取放台", "payloadMount", ["rgv-dual", "rgv-pin-rack"])
    ];

    private static PayloadModule Builtin(string id, string name, string anchor, string[] hosts)
    {
        using var stream = typeof(PayloadTrust).Assembly.GetManifestResourceStream("payload." + id)!;
        using var buffer = new MemoryStream();
        stream.CopyTo(buffer);
        return new(id, name, "1.0.0", anchor, hosts, "随平台发布", null, buffer.ToArray(), true);
    }

    public PayloadTrust()
    {
        using var stream = typeof(PayloadTrust).Assembly.GetManifestResourceStream("payload.signer");
        if (stream == null) return;
        using var key = RSA.Create();
        using var reader = new StreamReader(stream);
        key.ImportFromPem(reader.ReadToEnd());
        _publicKey = key.ExportSubjectPublicKeyInfo();
    }

    public PayloadModule Verify(string? package)
    {
        if (_publicKey == null) throw new InvalidDataException("此版本未内置审核公钥，暂不接受外部代码。");
        if (string.IsNullOrEmpty(package) || Encoding.UTF8.GetByteCount(package) > 2 * 1024 * 1024)
            throw new InvalidDataException("请选择不超过 2 MiB 的签名包。");
        try
        {
            var envelope = JsonSerializer.Deserialize<Envelope>(package, Json);
            using var key = RSA.Create();
            key.ImportSubjectPublicKeyInfo(_publicKey, out _);
            if (envelope is not { Content.Length: > 0, Signature.Length: > 0 } ||
                !key.VerifyData(envelope.Content, envelope.Signature, HashAlgorithmName.SHA256, RSASignaturePadding.Pss))
                throw new InvalidDataException("签名无效，请核对签发方及文件完整性。");
            var m = JsonSerializer.Deserialize<Manifest>(envelope.Content, Json);
            if (m is not { Format: "rgv.payload/1", Version: not null, Notes.Length: <= 500, Module.Length: > 0 and <= 1048576 } ||
                m.PlatformMajor != PlatformMajor || !Release.IsMatch(m.Version))
                throw new InvalidDataException("包格式、版本或平台主版本不兼容。");
            if (m.Part is not { Category: "payload", Capability: "plugin", Parameters.Count: > 0,
                Id: not null, Name.Length: > 0 and <= 80, Display: { Map2d: false, Map3d: false, WhenInvalid: "freeze" },
                Connections: { Type: "plugin", ApiVersion: 1, Anchor: "payloadMount", ReadOnly: true, Fields.ValueKind: JsonValueKind.Array },
                Compatibility.HostIds.Length: > 0 } p || !Identifier.IsMatch(p.Id) || p.Display.PreviewId != p.Id ||
                Reserved.Contains(p.Id, StringComparer.OrdinalIgnoreCase) || Regex.IsMatch(p.Id, @"\Aload-[a-f0-9]{12}\z", RegexOptions.IgnoreCase) || string.IsNullOrWhiteSpace(p.Name))
                throw new InvalidDataException("仅接受独立 ID、接口 v1 的只读顶装负载，禁止覆盖内置部件。");
            var hosts = p.Compatibility.HostIds;
            if (hosts.Distinct().Count() != hosts.Length || hosts.Any(id => id is not ("rgv-dual" or "rgv-pin-rack")))
                throw new InvalidDataException("宿主车型或安装面未确认。");
            var keys = new HashSet<string>();
            foreach (var field in p.Connections.Fields.EnumerateArray())
            {
                static string? Text(JsonElement element, string name) => element.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null;
                if (field.ValueKind != JsonValueKind.Object || Text(field,"key") is not { } id || !Identifier.IsMatch(id) ||
                    Prototype.Contains(id) || !keys.Add(id) || string.IsNullOrWhiteSpace(Text(field,"label")) ||
                    Text(field,"type") is not ("number" or "string" or "boolean") || Text(field,"unit") == null ||
                    !field.TryGetProperty("optional", out var optional) || optional.ValueKind is not (JsonValueKind.True or JsonValueKind.False))
                    throw new InvalidDataException("插件变量声明无效或重复。");
            }
            return new(p.Id, p.Name, m.Version, p.Connections.Anchor, hosts, m.Notes, p.Connections.Fields, m.Module);
        }
        catch (Exception e) when (e is JsonException or CryptographicException or FormatException)
        {
            throw new InvalidDataException("签名包损坏或格式不正确，请重新导入 .rgvplugin 文件。");
        }
    }
}
