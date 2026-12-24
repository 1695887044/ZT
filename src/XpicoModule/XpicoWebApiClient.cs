using System.Net;
using System.Net.Http.Headers;
using System.Text;

namespace XpicoModule;

public sealed class XpicoApiException : Exception
{
    public HttpStatusCode? StatusCode { get; }
    public string? ResponseBody { get; }
    /// <summary>连接层失败（连不上、被断开、超时），设备没有给出 HTTP 应答。</summary>
    public bool IsTransportFailure { get; }

    public XpicoApiException(string message, HttpStatusCode? statusCode = null, string? responseBody = null, Exception? inner = null, bool isTransportFailure = false)
        : base(message, inner)
    {
        StatusCode = statusCode;
        ResponseBody = responseBody;
        IsTransportFailure = isTransportFailure;
    }
}

/// <summary>
/// xPico 200 系列 Web API 客户端（HTTP + Digest 认证）。
/// 负责导出配置、导入配置、保存/重启等设备动作。
/// </summary>
public sealed class XpicoWebApiClient : IDisposable
{
    private readonly HttpClient _http;
    private readonly bool _ownsHttp;
    private readonly Uri _baseUri;

    public XpicoWebApiClient(Uri baseUri, XpicoCredentials credentials, HttpClient? httpClient = null, TimeSpan? timeout = null)
    {
        ArgumentNullException.ThrowIfNull(baseUri);
        ArgumentNullException.ThrowIfNull(credentials);
        _baseUri = NormalizeBaseUri(baseUri);

        if (httpClient != null)
        {
            _http = httpClient;
            _ownsHttp = false;
        }
        else
        {
            var handler = new HttpClientHandler
            {
                Credentials = new NetworkCredential(credentials.Username, credentials.Password),
                PreAuthenticate = true
            };
            _http = new HttpClient(handler) { Timeout = timeout ?? TimeSpan.FromSeconds(10) };
            // 设备的嵌入式 Web 服务常在响应后直接关闭连接；禁止复用，避免下一个 POST 打到已断的 socket。
            _http.DefaultRequestHeaders.ConnectionClose = true;
            _ownsHttp = true;
        }
    }

    /// <summary>按设备 IP（默认 80 端口）创建设备客户端。</summary>
    public static XpicoWebApiClient ForDevice(string ipOrHost, XpicoCredentials credentials, int port = 80)
        => new(new Uri($"http://{ipOrHost}:{port}/"), credentials);

    /// <summary>POST /export/config，返回设备导出的 XML 配置。</summary>
    public async Task<string> ExportConfigAsync(string? groupList = null, CancellationToken ct = default)
    {
        using var content = groupList == null
            ? new FormUrlEncodedContent(Array.Empty<KeyValuePair<string, string>>())
            : new FormUrlEncodedContent(new Dictionary<string, string> { ["optionalGroupList"] = groupList });
        using var response = await PostAsync("/export/config", content, ct).ConfigureAwait(false);
        return await ReadTextAsync(response, ct).ConfigureAwait(false);
    }

    /// <summary>POST /export/status，返回设备导出的 XML 状态。</summary>
    public async Task<string> ExportStatusAsync(string? groupList = null, CancellationToken ct = default)
    {
        using var content = groupList == null
            ? new FormUrlEncodedContent(Array.Empty<KeyValuePair<string, string>>())
            : new FormUrlEncodedContent(new Dictionary<string, string> { ["optionalGroupList"] = groupList });
        using var response = await PostAsync("/export/status", content, ct).ConfigureAwait(false);
        return await ReadTextAsync(response, ct).ConfigureAwait(false);
    }

    private static readonly string[] ImportVariants =
    {
        "multipart（标准）",
        "multipart（无引号 boundary）",
        "原始 XML 正文",
        "表单字段 configrecord"
    };

    /// <summary>上一次成功导入用的提交方式（ImportVariants 中的名字）；标准方式成功时为 null。</summary>
    public string? LastImportVariant { get; private set; }

    /// <summary>
    /// POST /import/config。标准方式是 multipart/form-data（字段 configrecord）。
    /// 真机实测标准方式在发送阶段就被设备断开连接（ResponseEnded），因此标准方式失败后依次退回到
    /// 手工拼的 multipart（boundary 不带引号、不带 part 的 Content-Type）、原始 XML 正文、表单字段 configrecord；
    /// 任一种被设备正常应答即返回，全部失败时抛出汇总了各方式结果的异常。
    /// </summary>
    public async Task ImportConfigAsync(string xml, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(xml)) throw new ArgumentException("配置 XML 不能为空", nameof(xml));

        LastImportVariant = null;
        var failures = new List<string>();
        for (var variant = 0; variant < ImportVariants.Length; variant++)
        {
            try
            {
                using var content = BuildImportContent(variant, xml);
                // 标准方式沿用原做法：第一次断连后再等 2 秒重试一次
                using var response = await PostAsync("/import/config", content, ct, retryAfterTransportError: variant == 0)
                    .ConfigureAwait(false);
                LastImportVariant = variant == 0 ? null : ImportVariants[variant];
                return;
            }
            catch (XpicoApiException ex) when (ex.IsTransportFailure || ex.StatusCode != null)
            {
                failures.Add($"{ImportVariants[variant]}：{ex.Message}");
                if (variant < ImportVariants.Length - 1)
                    await Task.Delay(TimeSpan.FromMilliseconds(500), ct).ConfigureAwait(false);
            }
        }

        var message = $"导入配置时设备没有正常应答（已试 {ImportVariants.Length} 种提交方式）：{string.Join("；", failures)}";
        throw new XpicoApiException(message, null, null, null, isTransportFailure: true);
    }

    private static HttpContent BuildImportContent(int variant, string xml)
    {
        switch (variant)
        {
            case 0:
            {
                var form = new MultipartFormDataContent();
                var part = new ByteArrayContent(Encoding.UTF8.GetBytes(xml));
                part.Headers.ContentType = new MediaTypeHeaderValue("text/xml");
                form.Add(part, "configrecord", "config.xml");
                return form;
            }
            case 1:
            {
                var boundary = "----rgvxpico" + Guid.NewGuid().ToString("N");
                var body = new StringBuilder();
                body.Append("--").Append(boundary).Append("\r\n");
                body.Append("Content-Disposition: form-data; name=\"configrecord\"; filename=\"config.xml\"\r\n");
                body.Append("Content-Type: text/xml\r\n\r\n");
                body.Append(xml);
                body.Append("\r\n--").Append(boundary).Append("--\r\n");
                var content = new ByteArrayContent(Encoding.UTF8.GetBytes(body.ToString()));
                content.Headers.ContentType = MediaTypeHeaderValue.Parse($"multipart/form-data; boundary={boundary}");
                return content;
            }
            case 2:
            {
                var content = new ByteArrayContent(Encoding.UTF8.GetBytes(xml));
                content.Headers.ContentType = new MediaTypeHeaderValue("text/xml");
                return content;
            }
            default:
            {
                return new FormUrlEncodedContent(new Dictionary<string, string> { ["configrecord"] = xml });
            }
        }
    }

    /// <summary>POST /action/status，group=Device 的保存动作（写入 Flash，重启后不丢）。</summary>
    public Task<string> SaveAsync(CancellationToken ct = default) => DeviceActionAsync("Save", ct);

    /// <summary>POST /action/status，group=Device 的重启动动作。</summary>
    public Task<string> RebootAsync(CancellationToken ct = default) => DeviceActionAsync("Reboot", ct);

    private async Task<string> DeviceActionAsync(string action, CancellationToken ct)
    {
        using var content = new FormUrlEncodedContent(new Dictionary<string, string>
        {
            ["group"] = "Device",
            ["action"] = action
        });
        using var response = await PostAsync("/action/status", content, ct).ConfigureAwait(false);
        return await response.Content.ReadAsStringAsync(ct).ConfigureAwait(false);
    }

    /// <summary>
    /// 导出的 XML 声明的是 UTF-8，但设备会把「®」这类字符按单字节发出（xPico®240 里的 0xAE），
    /// 严格按 UTF-8 解码会变成 U+FFFD；这里先按 UTF-8 严格解码，失败再按 ISO-8859-1 重新解码。
    /// </summary>
    private static async Task<string> ReadTextAsync(HttpResponseMessage response, CancellationToken ct)
    {
        var bytes = await response.Content.ReadAsByteArrayAsync(ct).ConfigureAwait(false);
        try
        {
            return new UTF8Encoding(encoderShouldEmitUTF8Identifier: false, throwOnInvalidBytes: true).GetString(bytes);
        }
        catch (DecoderFallbackException)
        {
            return Encoding.Latin1.GetString(bytes);
        }
    }

    private async Task<HttpResponseMessage> PostAsync(string path, HttpContent content, CancellationToken ct, bool retryAfterTransportError = false)
    {
        var uri = new Uri(_baseUri, path.TrimStart('/'));
        for (var attempt = 0; ; attempt++)
        {
            HttpResponseMessage response;
            try
            {
                response = await _http.PostAsync(uri, content, ct).ConfigureAwait(false);
            }
            catch (TaskCanceledException ex) when (!ct.IsCancellationRequested)
            {
                throw new XpicoApiException($"请求超时：{path}", null, null, ex, isTransportFailure: true);
            }
            catch (HttpRequestException ex)
            {
                // 导入同一份 XML 是幂等的；设备在导入后短暂重启 Web 服务时，等它恢复再试一次。
                if (attempt == 0 && retryAfterTransportError)
                {
                    await Task.Delay(TimeSpan.FromSeconds(2), ct).ConfigureAwait(false);
                    continue;
                }

                throw BuildTransportException(path, ex);
            }

            if (response.IsSuccessStatusCode) return response;

            var body = await response.Content.ReadAsStringAsync(ct).ConfigureAwait(false);
            var status = response.StatusCode;
            var reason = response.ReasonPhrase;
            response.Dispose();
            var message = status == HttpStatusCode.Unauthorized
                ? "认证失败（用户名或密码错误）"
                : $"设备返回 {(int)status} {reason}";
            throw new XpicoApiException(message, status, body);
        }
    }

    private static XpicoApiException BuildTransportException(string path, HttpRequestException ex)
    {
        var inner = ex.InnerException?.Message;
        var detail = string.IsNullOrWhiteSpace(inner) ? ex.Message : $"{ex.Message}（底层：{inner}）";
        return new XpicoApiException($"无法连接设备（POST {path}，{ex.HttpRequestError}）：{detail}", null, null, ex, isTransportFailure: true);
    }

    private static Uri NormalizeBaseUri(Uri uri)
    {
        if (!uri.IsAbsoluteUri || (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps))
            throw new ArgumentException("设备地址必须是 http/https 绝对地址", nameof(uri));
        return new Uri(uri.GetLeftPart(UriPartial.Authority) + "/");
    }

    public void Dispose()
    {
        if (_ownsHttp) _http.Dispose();
    }
}
