using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace XpicoSimulator;

/// <summary>模拟 xPico 的 HTTP Digest 认证（RFC 2617，MD5，qop=auth）。</summary>
public sealed class DigestAuth
{
    private readonly string _realm;
    private readonly string _username;
    private readonly string _password;
    private readonly string _nonce;
    private readonly string _opaque;

    public DigestAuth(string realm, string username, string password)
    {
        _realm = realm;
        _username = username;
        _password = password;
        _nonce = Convert.ToHexString(RandomNumberGenerator.GetBytes(16)).ToLowerInvariant();
        _opaque = Convert.ToHexString(RandomNumberGenerator.GetBytes(8)).ToLowerInvariant();
    }

    public string Challenge =>
        $"Digest realm=\"{_realm}\", qop=\"auth\", nonce=\"{_nonce}\", opaque=\"{_opaque}\", algorithm=MD5";

    public bool IsAuthorized(HttpRequest request)
    {
        var header = request.Headers.Authorization.ToString();
        if (!header.StartsWith("Digest ", StringComparison.OrdinalIgnoreCase)) return false;

        var values = ParseParameters(header["Digest ".Length..]);
        if (!values.TryGetValue("username", out var username) || !string.Equals(username, _username, StringComparison.Ordinal)) return false;
        if (!values.TryGetValue("realm", out var realm) || !string.Equals(realm, _realm, StringComparison.Ordinal)) return false;
        if (!values.TryGetValue("nonce", out var nonce) || !string.Equals(nonce, _nonce, StringComparison.Ordinal)) return false;
        if (!values.TryGetValue("uri", out var uri) || !values.TryGetValue("response", out var response)) return false;

        var ha1 = Md5Hex($"{_username}:{_realm}:{_password}");
        var ha2 = Md5Hex($"{request.Method}:{uri}");

        string expected;
        if (values.TryGetValue("qop", out var qop) && !string.IsNullOrEmpty(qop))
        {
            if (!values.TryGetValue("nc", out var nc) || !values.TryGetValue("cnonce", out var cnonce)) return false;
            expected = Md5Hex($"{ha1}:{nonce}:{nc}:{cnonce}:{qop}:{ha2}");
        }
        else
        {
            expected = Md5Hex($"{ha1}:{nonce}:{ha2}");
        }

        var a = Encoding.ASCII.GetBytes(expected.ToLowerInvariant());
        var b = Encoding.ASCII.GetBytes(response.ToLowerInvariant());
        return a.Length == b.Length && CryptographicOperations.FixedTimeEquals(a, b);
    }

    private static Dictionary<string, string> ParseParameters(string input)
    {
        var dict = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (Match match in Regex.Matches(input, @"(\w+)\s*=\s*(?:""([^""]*)""|([^,\s]+))"))
        {
            var key = match.Groups[1].Value;
            var value = match.Groups[2].Success ? match.Groups[2].Value : match.Groups[3].Value;
            dict[key] = value;
        }
        return dict;
    }

    private static string Md5Hex(string text)
        => Convert.ToHexString(MD5.HashData(Encoding.UTF8.GetBytes(text))).ToLowerInvariant();
}
