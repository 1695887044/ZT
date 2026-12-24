using System.Net;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Server.Kestrel.Https;
using Microsoft.Extensions.Hosting.WindowsServices;
using Rgv.Offline;
using Rgv.UpdateCenter;

var directory = Path.TrimEndingDirectorySeparator(AppContext.BaseDirectory);
var root = Directory.GetParent(directory)?.FullName ?? throw new InvalidOperationException("缺少部署目录。");
if (!Path.GetFileName(directory).Equals("update-center",StringComparison.OrdinalIgnoreCase))
    throw new InvalidOperationException("请将升级中心放入部署目录下的 update-center 子目录。");
var service = WindowsServiceHelpers.IsWindowsService();
var config = CenterOptions.Load(directory, service);
using var certificate = config.ServerCertificate(directory, service);
var address = IPAddress.Parse(config.ListenAddress);
var builder = WebApplication.CreateSlimBuilder(new WebApplicationOptions { Args = [], ContentRootPath = directory, EnvironmentName = Environments.Production });
builder.Configuration.Sources.Clear();
builder.Host.UseWindowsService(options=>options.ServiceName = config.CollectorService + ".Updates");
builder.Services.Configure<HostOptions>(options=>options.ShutdownTimeout = TimeSpan.FromMinutes(10));
builder.Logging.AddFilter("Microsoft",LogLevel.Warning);
builder.WebHost.ConfigureKestrel(options=>
{
    options.AddServerHeader = false;
    options.Limits.MaxRequestBodySize = 4096;
    options.Limits.MaxConcurrentConnections = 24;
    options.Limits.RequestHeadersTimeout = TimeSpan.FromSeconds(12);
    options.Listen(address, config.Port, listener=>listener.UseHttps(https=>
    {
        https.ServerCertificate = certificate;
        https.ClientCertificateMode = ClientCertificateMode.RequireCertificate;
        https.ClientCertificateValidation = (cert,_,_)=>config.Administrator(cert)!=null;
    }));
});
builder.Services.AddSingleton(sp=>new UpdateJobs(root,config,service,sp.GetRequiredService<ILogger<UpdateJobs>>()));
builder.Services.AddHostedService(sp=>sp.GetRequiredService<UpdateJobs>());
var app = builder.Build();
var jobs = app.Services.GetRequiredService<UpdateJobs>();
var authority = $"{config.ListenAddress}:{config.Port}";
app.Use(async (context,next)=>
{
    var headers = context.Response.Headers;
    headers.CacheControl = "no-store";
    headers.XContentTypeOptions = "nosniff";
    headers["Referrer-Policy"] = "no-referrer";
    headers["X-Frame-Options"] = "DENY";
    headers["Content-Security-Policy"] = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
    var client = context.Connection.RemoteIpAddress?.ToString();
    var actor = config.Administrator(await context.Connection.GetClientCertificateAsync(context.RequestAborted));
    var request = context.Request;
    if (!request.IsHttps || request.Host.Value != authority || client == null || !config.AllowedClients.Contains(client) || actor == null ||
        (HttpMethods.IsPost(request.Method) && (request.Headers.Origin != "https://" + authority ||
         request.Headers["X-Rgv-Update"] != "1" || (request.Headers.TryGetValue("Sec-Fetch-Site",out var site) && site != "same-origin"))))
    {
        context.Response.StatusCode = 403;
        return;
    }
    context.Items[typeof(Operator)] = new Operator(actor,client);
    try { await next(context); }
    catch (OperationCanceledException) when (context.RequestAborted.IsCancellationRequested) { }
    catch (Exception ex) when (!context.Response.HasStarted)
    {
        app.Logger.LogWarning(ex, "升级请求未完成");
        context.Response.StatusCode = ex switch { JobException fail => fail.Code, BadHttpRequestException bad => bad.StatusCode, _ => 400 };
        await context.Response.WriteAsJsonAsync(new { error = UpdateJobs.Summary(ex) });
    }
});
static Operator UserOf(HttpContext context) => (Operator)context.Items[typeof(Operator)]!;
static IResult Page(string name,string contentType) => Results.Stream(
    typeof(CenterOptions).Assembly.GetManifestResourceStream("page." + name)!,contentType);
app.MapGet("/",()=>Page("index.html","text/html; charset=utf-8"));
app.MapGet("/update.css",()=>Page("update.css","text/css; charset=utf-8"));
app.MapGet("/update.js",()=>Page("update.js","text/javascript; charset=utf-8"));
app.MapGet("/api/status", async Task<IResult> (HttpContext c)=>Results.Ok(await jobs.Status(UserOf(c))));
app.MapPost("/api/preview/upload", async Task<IResult> (HttpContext c)=>
{
    var length = c.Request.ContentLength;
    if (length is null or <= 0 or > Package.MaxPackageBytes) throw new JobException(413,"升级包为空、缺少长度或超出容量限制。");
    if (c.Request.ContentType != "application/octet-stream" || c.Request.Headers.ContentEncoding.Count != 0)
        throw new JobException(415,"请以原始二进制格式上传 .rgvupdate 升级包。");
    var feature = c.Features.Get<IHttpMaxRequestBodySizeFeature>();
    if (feature is { IsReadOnly:false }) feature.MaxRequestBodySize = Package.MaxPackageBytes;
    return Results.Ok(await jobs.Preview(UserOf(c),"upload",c.Request.Body,length.Value,c.RequestAborted));
});
foreach (var op in new[]{"rollback","recover","start"})
    app.MapPost("/api/preview/" + op,async Task<IResult> (HttpContext c)=>Results.Ok(await jobs.Preview(UserOf(c),op,null,0,c.RequestAborted)));
app.MapPost("/api/apply", (HttpContext c)=>jobs.Confirm(UserOf(c), c.Request.Headers["X-Rgv-Confirm"].ToString(), c.Request.Headers["X-Rgv-Maintenance"] == "confirmed"));
app.MapPost("/api/cancel", (HttpContext c)=>jobs.Cancel(UserOf(c),c.Request.Headers["X-Rgv-Confirm"].ToString()));
await app.RunAsync();
